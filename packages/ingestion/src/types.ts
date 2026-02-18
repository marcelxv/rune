export interface ExtractionResult {
  text: string;
  sourceType: "pdf" | "doc" | "markdown" | "text";
  metadata: Record<string, string>;
}

export interface LLMProvider {
  name: string;
  generate(prompt: string): Promise<string>;
}

export interface PolicyContext {
  /**
   * Who or what will consume this policy at runtime.
   * Free text — fed directly into the extraction prompt.
   * Examples:
   *   "AI agent processing document review tickets"
   *   "Human specialist validating TB test results"
   *   "REST API service enforcing loan approval rules"
   */
  target?: string;
  /**
   * The domain or process this policy governs.
   * Examples: "TB test validation", "refund eligibility", "access control"
   */
  scope?: string;
}

export interface IngestionOptions {
  provider: LLMProvider;
  maxRetries: number;
  validateOutput: boolean;
  /** Optional context about who/what will use the extracted policy. */
  context?: PolicyContext;
}

export interface IngestionResult {
  policy: string;
  valid: boolean;
  errors: string[];
  warnings: string[];
  retries: number;
  critique: string[];
}

export interface IngestionReport {
  source: string;
  sourceType: string;
  provider: string;
  result: IngestionResult;
  timestamp: string;
  durationMs: number;
}

// ── Draft / analysis types ───────────────────────────────────

export type IngestionWarningSeverity = "blocker" | "warning" | "info";

export interface IngestionWarning {
  code: string;
  severity: IngestionWarningSeverity;
  message: string;
  excerpt?: string;
}

export interface TraceEntry {
  excerpt: string;
  rule: string;
}

export interface DraftAnalysis {
  assumptions: string[];
  warnings: IngestionWarning[];
  trace: TraceEntry[];
}

export interface DraftSummary {
  inputs: string[];
  states: string[];
  terminals: string[];
  ruleCount: number;
}
