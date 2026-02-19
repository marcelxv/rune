import path from "node:path";
import { writeFile } from "node:fs/promises";
import type { ExperimentReport, PipelineMetrics } from "../types";

export interface WriteReportResult {
  jsonPath: string;
  markdownPath: string;
}

export async function writeReports(runDir: string, report: ExperimentReport): Promise<WriteReportResult> {
  const jsonPath = path.join(runDir, "report.json");
  const markdownPath = path.join(runDir, "report.md");

  await writeFile(jsonPath, JSON.stringify(report, null, 2), "utf-8");
  await writeFile(markdownPath, renderMarkdownReport(report), "utf-8");

  return { jsonPath, markdownPath };
}

export function renderMarkdownReport(report: ExperimentReport): string {
  const lines: string[] = [];

  lines.push("# SOP-Bench Replica Report");
  lines.push("");
  lines.push(`- Run ID: \`${report.runId}\``);
  lines.push(`- Generated at: \`${report.generatedAt}\``);
  lines.push(`- Model: \`${report.model}\``);
  lines.push(`- Test cases: ${report.totalCases}`);
  lines.push(`- Repetitions per input: ${report.repetitions}`);
  lines.push(`- Inter-call delay: ${report.delayMs} ms`);
  lines.push("");

  lines.push("## Headline Metrics");
  lines.push("");
  lines.push("| Pipeline | Consistency | Accuracy | Edge Accuracy | Invalid Rate | Avg Latency | Est. Cost |");
  lines.push("|---|---:|---:|---:|---:|---:|---:|");

  if (report.baseline) {
    lines.push(metricRow(report.baseline));
  }
  if (report.rune) {
    lines.push(metricRow(report.rune));
  }

  lines.push("");

  if (report.baseline && report.rune) {
    const consistencyDelta = report.rune.consistencyPct - report.baseline.consistencyPct;
    const accuracyDelta = report.rune.accuracyPct - report.baseline.accuracyPct;
    const edgeDelta = report.rune.edgeCaseAccuracyPct - report.baseline.edgeCaseAccuracyPct;

    lines.push("## Rune vs Baseline Delta");
    lines.push("");
    lines.push(`- Consistency delta: ${fmtPct(consistencyDelta)} pp`);
    lines.push(`- Accuracy delta: ${fmtPct(accuracyDelta)} pp`);
    lines.push(`- Edge-case accuracy delta: ${fmtPct(edgeDelta)} pp`);
    lines.push("");
  }

  if (report.baseline) {
    lines.push(renderPipelineDetail(report.baseline));
    lines.push("");
  }

  if (report.rune) {
    lines.push(renderPipelineDetail(report.rune));
    lines.push("");
  }

  return lines.join("\n");
}

function metricRow(metrics: PipelineMetrics): string {
  return `| ${metrics.pipeline} | ${metrics.consistencyPct.toFixed(2)}% | ${metrics.accuracyPct.toFixed(2)}% | ${metrics.edgeCaseAccuracyPct.toFixed(2)}% | ${metrics.invalidRate.toFixed(2)}% | ${metrics.latency.avgMs.toFixed(2)} ms | $${metrics.tokenStats.estimatedCostUsd.toFixed(4)} |`;
}

function renderPipelineDetail(metrics: PipelineMetrics): string {
  const lines: string[] = [];
  lines.push(`## ${capitalize(metrics.pipeline)} Details`);
  lines.push("");
  lines.push("- Decision distribution:");
  lines.push(`  - approve: ${metrics.decisionDistributionPct.approve.toFixed(2)}%`);
  lines.push(`  - reject: ${metrics.decisionDistributionPct.reject.toFixed(2)}%`);
  lines.push(`  - escalate: ${metrics.decisionDistributionPct.escalate.toFixed(2)}%`);
  lines.push(`  - invalid: ${metrics.decisionDistributionPct.invalid.toFixed(2)}%`);
  lines.push("- Latency:");
  lines.push(`  - avg/median/p95: ${metrics.latency.avgMs.toFixed(2)} / ${metrics.latency.medianMs.toFixed(2)} / ${metrics.latency.p95Ms.toFixed(2)} ms`);
  lines.push(`  - min/max: ${metrics.latency.minMs.toFixed(2)} / ${metrics.latency.maxMs.toFixed(2)} ms`);
  lines.push("- Token usage:");
  lines.push(`  - prompt/completion/total: ${metrics.tokenStats.promptTokens} / ${metrics.tokenStats.completionTokens} / ${metrics.tokenStats.totalTokens}`);
  lines.push(`  - estimated cost: $${metrics.tokenStats.estimatedCostUsd.toFixed(4)}`);
  lines.push("- Category accuracy:");
  lines.push(`  - clear_approval: ${metrics.categoryAccuracyPct.clear_approval.toFixed(2)}%`);
  lines.push(`  - clear_rejection: ${metrics.categoryAccuracyPct.clear_rejection.toFixed(2)}%`);
  lines.push(`  - clear_escalation: ${metrics.categoryAccuracyPct.clear_escalation.toFixed(2)}%`);
  lines.push(`  - boundary: ${metrics.categoryAccuracyPct.boundary.toFixed(2)}%`);
  lines.push(`  - edge_ambiguous: ${metrics.categoryAccuracyPct.edge_ambiguous.toFixed(2)}%`);
  lines.push("- One-vs-rest error rates:");
  lines.push(`  - approve FP/FN: ${metrics.falsePositiveRateByDecision.approve.toFixed(2)}% / ${metrics.falseNegativeRateByDecision.approve.toFixed(2)}%`);
  lines.push(`  - reject FP/FN: ${metrics.falsePositiveRateByDecision.reject.toFixed(2)}% / ${metrics.falseNegativeRateByDecision.reject.toFixed(2)}%`);
  lines.push(`  - escalate FP/FN: ${metrics.falsePositiveRateByDecision.escalate.toFixed(2)}% / ${metrics.falseNegativeRateByDecision.escalate.toFixed(2)}%`);
  lines.push("- Response variance:");
  lines.push(`  - avg/median/max unique reasoning strings per input: ${metrics.responseVarianceAvg.toFixed(2)} / ${metrics.responseVarianceMedian.toFixed(2)} / ${metrics.responseVarianceMax.toFixed(2)}`);
  lines.push("");
  lines.push("Confusion matrix (ground truth rows, predicted columns):");
  lines.push("");
  lines.push("| Ground Truth \\ Predicted | approve | reject | escalate | invalid |");
  lines.push("|---|---:|---:|---:|---:|");
  lines.push(matrixRow("approve", metrics));
  lines.push(matrixRow("reject", metrics));
  lines.push(matrixRow("escalate", metrics));

  return lines.join("\n");
}

function matrixRow(
  label: "approve" | "reject" | "escalate",
  metrics: PipelineMetrics,
): string {
  const row = metrics.confusionMatrix[label];
  return `| ${label} | ${row.approve} | ${row.reject} | ${row.escalate} | ${row.invalid} |`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function fmtPct(value: number): string {
  const sign = value >= 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}`;
}
