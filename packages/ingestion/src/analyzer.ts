import type { LLMProvider, DraftAnalysis, IngestionWarning } from "./types.js";

const ANALYSIS_PROMPT = `You are a policy analysis assistant. You were given a source document and generated a RUNE policy from it.

Now analyze BOTH the source document and the generated policy, and identify the following:

1. **ING001_UNUSED_ENUM_VALUE** (warning) — enum inputs declared with values never referenced in any rule
2. **ING002_STATE_IS_PASS_THROUGH** (warning) — states with no conditional rules (only else), which should be terminals
3. **ING003_INFERRED_PRECEDENCE** (warning) — rule ordering that was inferred, not explicitly stated in the document
4. **ING004_AMBIGUOUS_TERM** (info) — vague language in the document ("reasonable", "clearly", "may", "sufficient", etc.) that required interpretation
5. **ING005_MISSING_INPUT** (blocker) — concepts mentioned in the document that are NOT modeled as inputs in the policy
6. **ING006_TERMINAL_INFERRED** (info) — actions described as outcomes in the document that were modeled as states instead of terminals

Also provide:
- **assumptions**: explicit list of decisions you made while generating the policy (normalization, ordering, interpretation)
- **trace**: mapping of document excerpts to the rule they produced

Respond ONLY with a valid JSON object — no markdown, no explanation:

{
  "assumptions": ["string", ...],
  "warnings": [
    {
      "code": "ING00X_CODE_NAME",
      "severity": "blocker" | "warning" | "info",
      "message": "short description",
      "excerpt": "relevant text from the source document or null"
    }
  ],
  "trace": [
    {
      "excerpt": "text from source document",
      "rule": "when ... then ..."
    }
  ]
}`;

/** Strip JSON out of a response that may be wrapped in markdown fences. */
function extractJson(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\n?/, "")
    .replace(/\n?```$/, "")
    .trim();
}

function isValidAnalysis(val: unknown): val is DraftAnalysis {
  if (!val || typeof val !== "object") return false;
  const v = val as Record<string, unknown>;
  return (
    Array.isArray(v["assumptions"]) &&
    Array.isArray(v["warnings"]) &&
    Array.isArray(v["trace"])
  );
}

export async function analyzeDraft(
  sourceDocument: string,
  generatedPolicy: string,
  provider: LLMProvider
): Promise<DraftAnalysis> {
  const prompt = `${ANALYSIS_PROMPT}

--- SOURCE DOCUMENT ---
${sourceDocument}

--- GENERATED POLICY ---
${generatedPolicy}`;

  let raw: string;
  try {
    raw = await provider.generate(prompt);
  } catch (e) {
    return emptyAnalysis(`Provider error during analysis: ${e instanceof Error ? e.message : String(e)}`);
  }

  const json = extractJson(raw);

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return emptyAnalysis("Analysis response was not valid JSON");
  }

  if (!isValidAnalysis(parsed)) {
    return emptyAnalysis("Analysis response had unexpected shape");
  }

  // Normalise warnings — coerce unknown severities to "info"
  const warnings: IngestionWarning[] = (parsed.warnings as IngestionWarning[]).map((w) => ({
    code: String(w.code ?? "ING000_UNKNOWN"),
    severity: ["blocker", "warning", "info"].includes(w.severity as string)
      ? w.severity
      : "info",
    message: String(w.message ?? ""),
    excerpt: w.excerpt ? String(w.excerpt) : undefined,
  }));

  return {
    assumptions: (parsed.assumptions as string[]).map(String),
    warnings,
    trace: (parsed.trace as Array<{ excerpt: string; rule: string }>).map((t) => ({
      excerpt: String(t.excerpt ?? ""),
      rule: String(t.rule ?? ""),
    })),
  };
}

function emptyAnalysis(reason: string): DraftAnalysis {
  return {
    assumptions: [],
    warnings: [
      {
        code: "ING000_ANALYSIS_FAILED",
        severity: "info",
        message: `Draft analysis skipped — ${reason}`,
      },
    ],
    trace: [],
  };
}
