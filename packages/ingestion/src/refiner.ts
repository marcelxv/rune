import {
  parse,
  validateStructural,
  typeCheck,
  formatError,
  RuneParseError,
} from "@rune/core";
import type { LLMProvider, IngestionResult } from "./types.js";

export interface ResolutionItem {
  code: string;
  severity: string;
  message: string;
  excerpt?: string;
  answer: string;  // user's guidance
  dismissed?: boolean; // true when user chose keep/not-relevant — suppress from future rounds
}

const REFINE_SYSTEM = `You are a RUNE policy refinement assistant. You have already extracted a policy from a document, but the policy has issues identified by analysis. The user has provided guidance on how to resolve each issue.

Your job: produce a corrected, complete .rune policy that incorporates all user guidance.

STRICT SYNTAX RULES — same as extraction:
1. version "0.1" must be the first line
2. input <name>: <type>   — types: number | boolean | string | enum("v1", ...)
3. initial <state>
4. state <name> { when <cond> then <target> ... else <target> }
5. terminal <name>
6. Operators: == != > >= < <= && ||  — use == not =
7. "then <name>" NEVER "then terminal <name>"
8. No pass-through states (states with only else → use terminal directly)
9. Every declared input must appear in at least one rule
10. No markdown fences, no explanation — output ONLY the .rune policy text`;

function buildRefinePrompt(
  document: string,
  currentPolicy: string,
  resolutions: ResolutionItem[]
): string {
  const guidance = resolutions
    .map((r) => {
      const excerpt = r.excerpt ? `\n     Source: "${r.excerpt}"` : "";
      return `  [${r.code}] ${r.message}${excerpt}\n  → User: ${r.answer}`;
    })
    .join("\n\n");

  return `${REFINE_SYSTEM}

--- ORIGINAL DOCUMENT ---
${document}

--- CURRENT POLICY (has issues) ---
${currentPolicy}

--- ISSUES AND USER GUIDANCE ---
${guidance}

Produce the corrected policy now:`;
}

export async function refinePolicy(
  document: string,
  currentPolicy: string,
  resolutions: ResolutionItem[],
  provider: LLMProvider,
  maxRetries = 3
): Promise<IngestionResult> {
  let lastPolicy = currentPolicy;
  let lastErrors: string[] = [];

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const prompt =
      attempt === 0
        ? buildRefinePrompt(document, currentPolicy, resolutions)
        : buildRefinePrompt(document, lastPolicy, resolutions) +
          `\n\nYour previous attempt failed:\n${lastErrors.join("\n")}\nCommon mistake: "then terminal <name>" should be "then <name>". Fix all errors.`;

    const raw = await provider.generate(prompt);
    lastPolicy = raw.trim().replace(/^```[\w]*\n?/, "").replace(/\n?```$/, "").trim();

    try {
      const ast = parse(lastPolicy);
      const all = [...validateStructural(ast), ...typeCheck(ast)];
      const hardErrors = all.filter((e) => e.severity === "error");
      const warnings   = all.filter((e) => e.severity === "warning");

      if (hardErrors.length === 0) {
        return {
          policy:   lastPolicy,
          valid:    true,
          errors:   [],
          warnings: warnings.map(formatError),
          retries:  attempt,
          critique: [],
        };
      }
      lastErrors = hardErrors.map(formatError);
    } catch (e) {
      lastErrors = [
        e instanceof RuneParseError
          ? formatError(e.error)
          : e instanceof Error ? e.message : String(e),
      ];
    }
  }

  return {
    policy:  lastPolicy,
    valid:   false,
    errors:  lastErrors,
    warnings: [],
    retries: maxRetries,
    critique: [],
  };
}
