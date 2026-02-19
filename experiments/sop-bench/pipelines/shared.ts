import type { Decision, DecisionOrInvalid } from "../types";

export function stripCodeFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\n?/, "")
    .replace(/\n?```$/, "")
    .trim();
}

export function extractFirstJsonObject(raw: string): string | null {
  const text = stripCodeFences(raw);
  const start = text.indexOf("{");
  if (start < 0) {
    return null;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];

    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }

    if (ch === "\"") {
      inString = true;
      continue;
    }

    if (ch === "{") {
      depth += 1;
      continue;
    }

    if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }

  return null;
}

export function tryParseJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = stripCodeFences(raw);

  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore
  }

  const firstObject = extractFirstJsonObject(cleaned);
  if (!firstObject) {
    return null;
  }

  try {
    const parsed = JSON.parse(firstObject) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore
  }

  return null;
}

export function normalizeDecision(value: unknown): DecisionOrInvalid {
  if (typeof value !== "string") {
    return "invalid";
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "approve" || normalized === "reject" || normalized === "escalate") {
    return normalized as Decision;
  }
  return "invalid";
}

export function inferDecisionFromText(raw: string): DecisionOrInvalid {
  const normalized = raw.toLowerCase();
  if (/\breject\b/.test(normalized)) return "reject";
  if (/\bescalate\b/.test(normalized)) return "escalate";
  if (/\bapprove\b/.test(normalized)) return "approve";
  return "invalid";
}

export function coerceBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "yes" || normalized === "1") return true;
    if (normalized === "false" || normalized === "no" || normalized === "0") return false;
  }
  return null;
}

export function coerceNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const stripped = value.replace(/[$,]/g, "").trim();
    const parsed = Number(stripped);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

export function normalizeTier(value: unknown): "standard" | "vip" | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "standard" || normalized === "vip") {
    return normalized;
  }
  return null;
}
