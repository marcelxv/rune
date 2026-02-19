import { evaluate, parse } from "@rune/core";
import type { EvalInput, PolicyNode } from "@rune/core";
import {
  DEFAULT_MODEL,
  RUNE_EXTRACTION_SYSTEM_PROMPT,
  ZERO_USAGE,
  callDeepSeekRaw,
} from "../config";
import type { PipelineExecutionResult, RuneFacts, TestCase } from "../types";
import {
  coerceBoolean,
  coerceNumber,
  normalizeDecision,
  normalizeTier,
  stripCodeFences,
  tryParseJsonObject,
} from "./shared";

export interface RuneRunOptions {
  testCase: TestCase;
  model?: string;
}

export type RunePipelineRunner = (options: RuneRunOptions) => Promise<PipelineExecutionResult>;

export function buildRunePipeline(policySource: string): RunePipelineRunner {
  const policyAst = parse(policySource);

  return async function runRuneCase(options: RuneRunOptions): Promise<PipelineExecutionResult> {
    const startedAt = Date.now();
    const prompt = buildExtractionPrompt(options.testCase);

    try {
      const llm = await callDeepSeekRaw({
        model: options.model ?? DEFAULT_MODEL,
        systemPrompt: RUNE_EXTRACTION_SYSTEM_PROMPT,
        prompt,
      });

      const parsed = tryParseJsonObject(llm.content);
      const facts = extractFacts(parsed);
      if (!facts) {
        return {
          decision: "invalid",
          reasoning: "",
          rawResponse: llm.content,
          usage: llm.usage,
          latencyMs: Date.now() - startedAt,
          error: "Could not parse extracted facts from Rune pipeline response",
        };
      }

      const result = evaluate(policyAst, facts as EvalInput);
      const decision = normalizeDecision(result.terminal);

      return {
        decision,
        reasoning: extractReasoning(parsed, policyAst, facts),
        rawResponse: llm.content,
        extractedFacts: facts,
        usage: llm.usage,
        latencyMs: Date.now() - startedAt,
        error: decision === "invalid" ? `Rune evaluation returned unknown terminal: ${result.terminal}` : undefined,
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
  };
}

function buildExtractionPrompt(testCase: TestCase): string {
  return [
    "Extract facts into canonical schema for deterministic Rune evaluation.",
    "Return only valid JSON with exactly these keys:",
    "{",
    '  "has_receipt": boolean,',
    '  "days_since_purchase": number,',
    '  "amount": number,',
    '  "customer_tier": "standard" | "vip",',
    '  "is_flagged": boolean,',
    '  "reasoning": "short extraction note"',
    "}",
    "",
    "Case JSON:",
    JSON.stringify(testCase.input, null, 2),
  ].join("\n");
}

function extractFacts(parsed: Record<string, unknown> | null): RuneFacts | null {
  if (!parsed) {
    return null;
  }

  const candidate = parsed.facts && typeof parsed.facts === "object" && !Array.isArray(parsed.facts)
    ? parsed.facts as Record<string, unknown>
    : parsed;

  const hasReceipt = coerceBoolean(
    candidate.has_receipt ?? candidate.hasReceipt ?? candidate.receipt ?? candidate.has_valid_receipt,
  );
  const daysSincePurchase = coerceNumber(
    candidate.days_since_purchase ?? candidate.daysSincePurchase ?? candidate.days,
  );
  const amount = coerceNumber(candidate.amount);
  const customerTier = normalizeTier(
    candidate.customer_tier ?? candidate.customerTier ?? candidate.tier,
  );
  const isFlagged = coerceBoolean(
    candidate.is_flagged ?? candidate.isFlagged ?? candidate.flagged,
  );

  if (
    hasReceipt === null ||
    daysSincePurchase === null ||
    amount === null ||
    customerTier === null ||
    isFlagged === null
  ) {
    return null;
  }

  return {
    has_receipt: hasReceipt,
    days_since_purchase: daysSincePurchase,
    amount,
    customer_tier: customerTier,
    is_flagged: isFlagged,
  };
}

function extractReasoning(
  parsed: Record<string, unknown> | null,
  policyAst: PolicyNode,
  facts: RuneFacts,
): string {
  const candidate = parsed?.reasoning ?? parsed?.note ?? parsed?.explanation;
  if (typeof candidate === "string" && candidate.trim()) {
    return candidate.trim();
  }

  const evaluated = evaluate(policyAst, facts as EvalInput);
  return `Deterministic path: ${evaluated.path.join(" -> ")}`;
}

export function compactRawForDebug(raw: string): string {
  return stripCodeFences(raw).slice(0, 400);
}
