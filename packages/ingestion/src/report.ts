import type { IngestionReport, IngestionResult } from "./types.js";

export function generateReport(
  source: string,
  sourceType: string,
  provider: string,
  result: IngestionResult,
  durationMs: number,
): IngestionReport {
  return {
    source,
    sourceType,
    provider,
    result,
    timestamp: new Date().toISOString(),
    durationMs,
  };
}

export function formatReport(report: IngestionReport): string {
  const lines: string[] = [
    `=== RUNE Ingestion Report ===`,
    `Source:    ${report.source}`,
    `Type:     ${report.sourceType}`,
    `Provider: ${report.provider}`,
    `Time:     ${report.timestamp}`,
    `Duration: ${report.durationMs}ms`,
    `Retries:  ${report.result.retries}`,
    `Valid:    ${report.result.valid}`,
  ];

  if (report.result.errors.length > 0) {
    lines.push(`Errors:`);
    for (const err of report.result.errors) {
      lines.push(`  - ${err}`);
    }
  }

  lines.push(``, `--- Generated Policy ---`, report.result.policy);

  return lines.join("\n");
}
