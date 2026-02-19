import {
  BASELINE_SYSTEM_PROMPT,
  DEFAULT_MODEL,
  callDeepSeekRaw,
  ZERO_USAGE,
} from "../config";
import type { PipelineExecutionResult, TestCase } from "../types";
import {
  inferDecisionFromText,
  normalizeDecision,
  stripCodeFences,
  tryParseJsonObject,
} from "./shared";

export interface BaselineRunOptions {
  sopDocument: string;
  testCase: TestCase;
  model?: string;
}

export async function runBaselineCase(options: BaselineRunOptions): Promise<PipelineExecutionResult> {
  const startedAt = Date.now();
  const prompt = buildBaselinePrompt(options.sopDocument, options.testCase);

  try {
    const llm = await callDeepSeekRaw({
      model: options.model ?? DEFAULT_MODEL,
      systemPrompt: BASELINE_SYSTEM_PROMPT,
      prompt,
    });

    const parsed = tryParseJsonObject(llm.content);
    const parsedDecision = normalizeDecision(parsed?.decision);
    const decision = parsedDecision === "invalid"
      ? inferDecisionFromText(llm.content)
      : parsedDecision;

    const reasoning = extractReasoning(parsed, llm.content);

    return {
      decision,
      reasoning,
      rawResponse: llm.content,
      usage: llm.usage,
      latencyMs: Date.now() - startedAt,
      error: decision === "invalid" ? "Could not parse a valid decision from baseline response" : undefined,
    };
  } catch (error) {
    return {
      decision: "invalid",
      reasoning: "",
      rawResponse: "",
      usage: ZERO_USAGE,
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function buildBaselinePrompt(sopDocument: string, testCase: TestCase): string {
  return [
    "Decide the refund outcome using the SOP and case facts.",
    "Return only JSON with this exact shape:",
    "{",
    '  "decision": "approve|reject|escalate",',
    '  "reasoning": "1-2 sentences justifying the decision"',
    "}",
    "",
    "SOP:",
    sopDocument.trim(),
    "",
    "Case JSON:",
    JSON.stringify(testCase.input, null, 2),
  ].join("\n");
}

function extractReasoning(parsed: Record<string, unknown> | null, rawContent: string): string {
  const candidates = [
    parsed?.reasoning,
    parsed?.rationale,
    parsed?.explanation,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }

  return stripCodeFences(rawContent).slice(0, 300);
}
