export type Decision = "approve" | "reject" | "escalate";
export type DecisionOrInvalid = Decision | "invalid";
export type PipelineName = "baseline" | "rune";

export type CaseCategory =
  | "clear_approval"
  | "clear_rejection"
  | "clear_escalation"
  | "boundary"
  | "edge_ambiguous";

export interface RefundCaseInput {
  hasReceipt: boolean;
  daysSincePurchase: number;
  amount: number;
  customerTier: "standard" | "vip";
  isFlagged: boolean;
}

export interface TestCase {
  id: number;
  category: CaseCategory;
  description: string;
  input: RefundCaseInput;
  groundTruth: Decision;
}

export interface TestCaseFile {
  cases: TestCase[];
}

export interface RuneFacts {
  has_receipt: boolean;
  days_since_purchase: number;
  amount: number;
  customer_tier: "standard" | "vip";
  is_flagged: boolean;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface PipelineExecutionResult {
  decision: DecisionOrInvalid;
  reasoning: string;
  rawResponse: string;
  usage: TokenUsage;
  latencyMs: number;
  extractedFacts?: RuneFacts;
  error?: string;
}

export interface PipelineRunRecord {
  runId: string;
  timestamp: string;
  pipeline: PipelineName;
  repetition: number;
  caseId: number;
  category: CaseCategory;
  description: string;
  groundTruth: Decision;
  decision: DecisionOrInvalid;
  isCorrect: boolean;
  reasoning: string;
  rawResponse: string;
  extractedFacts?: RuneFacts;
  latencyMs: number;
  usage: TokenUsage;
  error?: string;
}

export interface LatencyStats {
  avgMs: number;
  medianMs: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
}

export interface TokenStats extends TokenUsage {
  estimatedCostUsd: number;
}

export interface PipelineMetrics {
  pipeline: PipelineName;
  totalCalls: number;
  totalInputs: number;
  repetitions: number;
  consistencyPct: number;
  consistencyInputs: number;
  accuracyPct: number;
  edgeCaseAccuracyPct: number;
  categoryAccuracyPct: Record<CaseCategory, number>;
  invalidCount: number;
  invalidRate: number;
  responseVarianceAvg: number;
  responseVarianceMedian: number;
  responseVarianceMax: number;
  uniqueReasoningByInput: Record<string, number>;
  latency: LatencyStats;
  tokenStats: TokenStats;
  decisionDistributionPct: Record<DecisionOrInvalid, number>;
  falsePositiveRateByDecision: Record<Decision, number>;
  falseNegativeRateByDecision: Record<Decision, number>;
  confusionMatrix: Record<Decision, Record<DecisionOrInvalid, number>>;
}

export interface ExperimentReport {
  runId: string;
  generatedAt: string;
  model: string;
  repetitions: number;
  delayMs: number;
  totalCases: number;
  baseline?: PipelineMetrics;
  rune?: PipelineMetrics;
}
