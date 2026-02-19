import { DECISIONS, estimateCostUsd } from "../config";
import type {
  CaseCategory,
  Decision,
  DecisionOrInvalid,
  PipelineMetrics,
  PipelineName,
  PipelineRunRecord,
  TestCase,
  TokenUsage,
} from "../types";

const EDGE_CATEGORIES = new Set<CaseCategory>(["boundary", "edge_ambiguous"]);

export interface ComputeMetricsOptions {
  pipeline: PipelineName;
  records: PipelineRunRecord[];
  testCases: TestCase[];
  repetitions: number;
}

export function computePipelineMetrics(options: ComputeMetricsOptions): PipelineMetrics {
  const { pipeline, records, testCases, repetitions } = options;
  const totalCalls = records.length;
  const totalInputs = testCases.length;
  const byCase = groupByCase(records);

  let consistencyInputs = 0;
  for (const testCase of testCases) {
    const bucket = byCase.get(testCase.id) ?? [];
    if (bucket.length !== repetitions) {
      continue;
    }
    const uniqueDecisions = new Set(bucket.map((record) => record.decision));
    if (uniqueDecisions.size === 1) {
      consistencyInputs += 1;
    }
  }

  const invalidCount = records.filter((record) => record.decision === "invalid").length;
  const correctCount = records.filter((record) => record.isCorrect).length;

  const edgeRecords = records.filter((record) => EDGE_CATEGORIES.has(record.category));
  const edgeCorrect = edgeRecords.filter((record) => record.isCorrect).length;

  const categoryAccuracyPct = computeCategoryAccuracy(records);
  const reasoningVariance = computeReasoningVariance(byCase);
  const latency = computeLatencyStats(records.map((record) => record.latencyMs));
  const tokenStats = computeTokenStats(records);
  const decisionDistributionPct = computeDecisionDistribution(records);
  const confusionMatrix = computeConfusionMatrix(records);
  const falsePositiveRateByDecision = computeFalsePositiveRates(records);
  const falseNegativeRateByDecision = computeFalseNegativeRates(records);

  return {
    pipeline,
    totalCalls,
    totalInputs,
    repetitions,
    consistencyPct: toPct(consistencyInputs, totalInputs),
    consistencyInputs,
    accuracyPct: toPct(correctCount, totalCalls),
    edgeCaseAccuracyPct: toPct(edgeCorrect, edgeRecords.length),
    categoryAccuracyPct,
    invalidCount,
    invalidRate: toPct(invalidCount, totalCalls),
    responseVarianceAvg: average(reasoningVariance.values),
    responseVarianceMedian: median(reasoningVariance.values),
    responseVarianceMax: max(reasoningVariance.values),
    uniqueReasoningByInput: reasoningVariance.byInput,
    latency,
    tokenStats,
    decisionDistributionPct,
    falsePositiveRateByDecision,
    falseNegativeRateByDecision,
    confusionMatrix,
  };
}

function groupByCase(records: PipelineRunRecord[]): Map<number, PipelineRunRecord[]> {
  const map = new Map<number, PipelineRunRecord[]>();
  for (const record of records) {
    const bucket = map.get(record.caseId) ?? [];
    bucket.push(record);
    map.set(record.caseId, bucket);
  }
  return map;
}

function computeCategoryAccuracy(records: PipelineRunRecord[]): Record<CaseCategory, number> {
  const categories: CaseCategory[] = [
    "clear_approval",
    "clear_rejection",
    "clear_escalation",
    "boundary",
    "edge_ambiguous",
  ];

  const result = Object.fromEntries(categories.map((category) => [category, 0])) as Record<CaseCategory, number>;

  for (const category of categories) {
    const categoryRecords = records.filter((record) => record.category === category);
    const categoryCorrect = categoryRecords.filter((record) => record.isCorrect).length;
    result[category] = toPct(categoryCorrect, categoryRecords.length);
  }

  return result;
}

function normalizeReasoning(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function computeReasoningVariance(byCase: Map<number, PipelineRunRecord[]>): {
  byInput: Record<string, number>;
  values: number[];
} {
  const byInput: Record<string, number> = {};
  const values: number[] = [];

  for (const [caseId, records] of byCase.entries()) {
    const set = new Set(
      records
        .map((record) => record.reasoning || record.rawResponse || "")
        .map(normalizeReasoning)
        .filter(Boolean),
    );
    const uniqueCount = Math.max(set.size, 0);
    byInput[String(caseId)] = uniqueCount;
    values.push(uniqueCount);
  }

  return { byInput, values };
}

function computeLatencyStats(latencies: number[]) {
  if (latencies.length === 0) {
    return { avgMs: 0, medianMs: 0, p95Ms: 0, minMs: 0, maxMs: 0 };
  }

  const sorted = [...latencies].sort((a, b) => a - b);
  return {
    avgMs: average(sorted),
    medianMs: median(sorted),
    p95Ms: percentile(sorted, 0.95),
    minMs: sorted[0],
    maxMs: sorted[sorted.length - 1],
  };
}

function computeTokenStats(records: PipelineRunRecord[]) {
  const total = records.reduce<TokenUsage>((acc, record) => {
    acc.promptTokens += record.usage.promptTokens;
    acc.completionTokens += record.usage.completionTokens;
    acc.totalTokens += record.usage.totalTokens;
    return acc;
  }, { promptTokens: 0, completionTokens: 0, totalTokens: 0 });

  return {
    ...total,
    estimatedCostUsd: estimateCostUsd(total),
  };
}

function computeDecisionDistribution(records: PipelineRunRecord[]): Record<DecisionOrInvalid, number> {
  const counts: Record<DecisionOrInvalid, number> = {
    approve: 0,
    reject: 0,
    escalate: 0,
    invalid: 0,
  };

  for (const record of records) {
    counts[record.decision] += 1;
  }

  return {
    approve: toPct(counts.approve, records.length),
    reject: toPct(counts.reject, records.length),
    escalate: toPct(counts.escalate, records.length),
    invalid: toPct(counts.invalid, records.length),
  };
}

function computeConfusionMatrix(
  records: PipelineRunRecord[],
): Record<Decision, Record<DecisionOrInvalid, number>> {
  const matrix: Record<Decision, Record<DecisionOrInvalid, number>> = {
    approve: { approve: 0, reject: 0, escalate: 0, invalid: 0 },
    reject: { approve: 0, reject: 0, escalate: 0, invalid: 0 },
    escalate: { approve: 0, reject: 0, escalate: 0, invalid: 0 },
  };

  for (const record of records) {
    matrix[record.groundTruth][record.decision] += 1;
  }

  return matrix;
}

function computeFalsePositiveRates(records: PipelineRunRecord[]): Record<Decision, number> {
  const result: Record<Decision, number> = {
    approve: 0,
    reject: 0,
    escalate: 0,
  };

  for (const decision of DECISIONS) {
    let fp = 0;
    let tn = 0;

    for (const record of records) {
      if (record.decision === decision && record.groundTruth !== decision) {
        fp += 1;
      } else if (record.decision !== decision && record.groundTruth !== decision) {
        tn += 1;
      }
    }

    result[decision] = toPct(fp, fp + tn);
  }

  return result;
}

function computeFalseNegativeRates(records: PipelineRunRecord[]): Record<Decision, number> {
  const result: Record<Decision, number> = {
    approve: 0,
    reject: 0,
    escalate: 0,
  };

  for (const decision of DECISIONS) {
    let fn = 0;
    let tp = 0;

    for (const record of records) {
      if (record.groundTruth === decision && record.decision !== decision) {
        fn += 1;
      } else if (record.groundTruth === decision && record.decision === decision) {
        tp += 1;
      }
    }

    result[decision] = toPct(fn, fn + tp);
  }

  return result;
}

function toPct(part: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Number(((part / total) * 100).toFixed(2));
}

function average(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sum = values.reduce((acc, value) => acc + value, 0);
  return Number((sum / values.length).toFixed(2));
}

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Number((((sorted[middle - 1] + sorted[middle]) / 2)).toFixed(2));
  }
  return Number(sorted[middle].toFixed(2));
}

function percentile(sortedValues: number[], quantile: number): number {
  if (sortedValues.length === 0) {
    return 0;
  }
  const index = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil(sortedValues.length * quantile) - 1),
  );
  return Number(sortedValues[index].toFixed(2));
}

function max(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  return Math.max(...values);
}
