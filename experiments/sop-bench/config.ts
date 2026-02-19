import path from "node:path";
import { mkdir } from "node:fs/promises";
import type { Decision, TokenUsage } from "./types";

export const DECISIONS: Decision[] = ["approve", "reject", "escalate"];

export const DEFAULT_REPETITIONS = 10;
export const DEFAULT_DELAY_MS = 120;
export const DEFAULT_MODEL = process.env.DEEPSEEK_MODEL ?? "deepseek-chat";
export const DEFAULT_TEMPERATURE = 0;
export const DEFAULT_TIMEOUT_MS = 45_000;

export const DEEPSEEK_BASE_URL = process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com/v1";

// Tune these if DeepSeek pricing changes.
export const PRICING_USD_PER_1M = {
  input: Number(process.env.DEEPSEEK_INPUT_USD_PER_1M ?? "0.14"),
  output: Number(process.env.DEEPSEEK_OUTPUT_USD_PER_1M ?? "0.28"),
};

export const EXPERIMENT_ROOT = path.resolve(process.cwd(), "experiments/sop-bench");
export const DATA_DIR = path.join(EXPERIMENT_ROOT, "data");
export const RESULTS_DIR = path.join(EXPERIMENT_ROOT, "results");

export const SOP_DOCUMENT_PATH = path.join(DATA_DIR, "sop-document.txt");
export const RUNE_POLICY_PATH = path.join(DATA_DIR, "refund.rune");
export const TEST_INPUTS_PATH = path.join(DATA_DIR, "test-inputs.json");

export const BASELINE_SYSTEM_PROMPT = `You are a strict refund policy decision engine.
You must follow the provided SOP exactly and return only JSON.
Never return markdown fences.`;

export const RUNE_EXTRACTION_SYSTEM_PROMPT = `You are a strict information extraction engine.
Extract only facts from the provided refund case and return valid JSON only.
Never infer missing facts unless explicitly present in the input.
Never return markdown fences.`;

export const ZERO_USAGE: TokenUsage = {
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
};

export interface DeepSeekRawCallOptions {
  prompt: string;
  systemPrompt?: string;
  model?: string;
  temperature?: number;
  timeoutMs?: number;
  apiKey?: string;
  baseUrl?: string;
}

export interface DeepSeekRawCallResult {
  content: string;
  usage: TokenUsage;
  raw: unknown;
}

interface DeepSeekApiResponse {
  choices?: Array<{ message?: { content?: unknown } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

function contentToString(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === "string") {
          return item;
        }
        if (item && typeof item === "object" && "text" in item) {
          const text = (item as { text?: unknown }).text;
          return typeof text === "string" ? text : "";
        }
        return "";
      })
      .join("");
  }

  return "";
}

export async function callDeepSeekRaw(options: DeepSeekRawCallOptions): Promise<DeepSeekRawCallResult> {
  const apiKey = options.apiKey ?? process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    throw new Error("Missing DEEPSEEK_API_KEY");
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${options.baseUrl ?? DEEPSEEK_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: options.model ?? DEFAULT_MODEL,
        temperature: options.temperature ?? DEFAULT_TEMPERATURE,
        messages: [
          ...(options.systemPrompt
            ? [{ role: "system", content: options.systemPrompt }]
            : []),
          { role: "user", content: options.prompt },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`DeepSeek API error ${response.status}: ${body}`);
    }

    const payload = (await response.json()) as DeepSeekApiResponse;
    const content = contentToString(payload.choices?.[0]?.message?.content).trim();
    if (!content) {
      throw new Error("DeepSeek returned empty content");
    }

    const promptTokens = payload.usage?.prompt_tokens ?? 0;
    const completionTokens = payload.usage?.completion_tokens ?? 0;
    const totalTokens = payload.usage?.total_tokens ?? promptTokens + completionTokens;

    return {
      content,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
      },
      raw: payload,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function estimateCostUsd(usage: TokenUsage): number {
  const inputCost = (usage.promptTokens / 1_000_000) * PRICING_USD_PER_1M.input;
  const outputCost = (usage.completionTokens / 1_000_000) * PRICING_USD_PER_1M.output;
  return inputCost + outputCost;
}

export async function ensureResultsDir(): Promise<void> {
  await mkdir(RESULTS_DIR, { recursive: true });
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
