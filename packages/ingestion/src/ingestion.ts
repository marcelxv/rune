import {
  parse,
  validateStructural,
  typeCheck,
  formatError,
  RuneParseError,
} from "@rune/core";
import type { IngestionOptions, IngestionResult } from "./types.js";
import { preProcess } from "./pre-parser.js";

const SYSTEM_PROMPT = `You are a policy extraction assistant. Given a filtered document describing a process or policy, extract a policy file in the RUNE format to be used for policy enforcement and logic evaluation.

STRICT SYNTAX RULES — follow exactly:

1. First line must be:          version "0.1"
2. Input declarations:          input <name>: <type>
   Types allowed: number | boolean | string | enum("v1", "v2", ...)
3. Initial state:               initial <state_name>
4. State blocks:
     state <name> {
       when <condition> then <target>
       when <condition> then <target>
       else <target>
     }
5. Terminal declarations:       terminal <name>
6. Conditions use ONLY these comparison operators: == != > >= < <=
   Combined with: && ||
   CRITICAL: use == for equality, never a single =
7. Targets are state names or terminal names — no quotes, no parentheses
   CRITICAL: write "then approve" NOT "then terminal approve" — the keyword "terminal"
   is ONLY used in declarations at the bottom (terminal approve), NEVER inside a rule
8. No comments, no extra syntax, no markdown, no explanation
9. TRANSLATION: Output entirely in English. Translate all concepts from the source document.
10. NAMING CONVENTIONS: Use English snake_case for all input names, state names, and terminal names (e.g., input is_valid_user: boolean).
11. COMPLETENESS: Ensure every declared input appears in the generated policy logic.

MODELING RULES — how to map document concepts to inputs:

A. SIDE EFFECTS ARE NOT INPUTS — logging, audit trails, notifications, and recording
   who/when/result are actions the calling system performs AFTER the policy returns.
   Do NOT model them as inputs. Only model information that drives a decision.

B. CHECKS BECOME BOOLEAN INPUTS — when the document describes a check, lookup, or
   validation step, model the RESULT of that check as a boolean input. The caller
   performs the check; Rune consumes the result.
   Examples:
     "verify the ID number is consistent across pages"   → input id_consistent: boolean
     "check if ID appears in records for another person" → input id_already_registered: boolean
     "verify license follows official pattern"           → input license_pattern_valid: boolean
     "compare with historical records"                   → input history_consistent: boolean

C. CONDITIONAL CHECKS NEED CONDITIONAL INPUTS — if a check only applies in certain
   conditions (e.g. license-specific validation), declare both the condition input and
   the check result input, then combine them in the rule:
     when doc_type == "license" && license_pattern_valid == false then escalate

D. NO PASS-THROUGH STATES — do not create states whose only rule is an else pointing
   to a terminal. Transition directly to the terminal instead.
   BAD:
     state approve_step { else approved }
     terminal approved
   GOOD:
     → replace "then approve_step" with "then approved" everywhere, remove the state

EXAMPLE (use this exact structure):

version "0.1"

input amount: number
input role: enum("analyst", "manager", "director")
input flagged: boolean

initial triage

state triage {
  when flagged == true then security_review
  when amount > 100000 then director_review
  when amount > 10000 then manager_review
  else auto_approve
}

state security_review {
  when role == "director" then director_review
  else manual_approve
}

state director_review {
  when amount <= 500000 then approve
  else deny
}

state auto_approve {
  when amount > 0 then approve
  else deny
}

terminal approve
terminal manual_approve
terminal deny

Respond ONLY with the .rune policy text. No markdown fences, no explanation.`;

export async function ingest(
  documentText: string,
  options: IngestionOptions,
): Promise<IngestionResult> {
  // ── Step 1: Deterministic pre-processing (no LLM) ──────────────────────────
  const { filteredText, critique, droppedParagraphs: _ } = preProcess(documentText);

  // ── Step 2: Build context header for the extraction prompt ─────────────────
  const contextLines: string[] = [];
  if (options.context?.target) {
    contextLines.push(`TARGET CONSUMER: ${options.context.target}`);
  }
  if (options.context?.scope) {
    contextLines.push(`POLICY SCOPE: ${options.context.scope}`);
  }
  if (critique.length > 0) {
    contextLines.push(
      `\nPRE-PARSE CRITIQUE (address these when modeling inputs and rules):`,
      ...critique.map((c) => `  - ${c}`),
    );
  }
  const contextBlock = contextLines.length > 0
    ? `\n\n${contextLines.join("\n")}`
    : "";

  // ── Step 3: Policy extraction with retry ───────────────────────────────────
  let lastPolicy = "";
  let lastErrors: string[] = [];

  for (let attempt = 0; attempt <= options.maxRetries; attempt++) {
    const prompt = attempt === 0
      ? `${SYSTEM_PROMPT}${contextBlock}\n\n---\n\n${filteredText}`
      : `${SYSTEM_PROMPT}${contextBlock}\n\nYour previous attempt failed validation with these errors:\n${lastErrors.join("\n")}\n\nCommon mistake: writing "then terminal <name>" inside a rule — write "then <name>" only.\nFix ALL errors and output the complete corrected policy.\n\n---\n\n${filteredText}`;

    const generated = await options.provider.generate(prompt);
    lastPolicy = generated.trim().replace(/^```[\w]*\n?/, "").replace(/\n?```$/, "").trim();

    if (!options.validateOutput) {
      return {
        policy: lastPolicy,
        valid: true,
        errors: [],
        warnings: [],
        retries: attempt,
        critique,
      };
    }

    try {
      const ast = parse(lastPolicy);
      const all = [...validateStructural(ast), ...typeCheck(ast)];
      const hardErrors = all.filter((e) => e.severity === "error");
      const warnings   = all.filter((e) => e.severity === "warning");

      if (hardErrors.length === 0) {
        return {
          policy: lastPolicy,
          valid: true,
          errors: [],
          warnings: warnings.map(formatError),
          retries: attempt,
          critique,
        };
      }

      lastErrors = hardErrors.map(formatError);
    } catch (e) {
      if (e instanceof RuneParseError) {
        lastErrors = [formatError(e.error)];
      } else {
        lastErrors = [e instanceof Error ? e.message : String(e)];
      }
    }
  }

  return {
    policy: lastPolicy,
    valid: false,
    errors: lastErrors,
    warnings: [],
    retries: options.maxRetries,
    critique,
  };
}
