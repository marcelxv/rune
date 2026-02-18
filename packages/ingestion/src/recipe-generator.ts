import type { LLMProvider } from "./types.js";

// ── Spec types ────────────────────────────────────────────────────────────────

export interface RecipeInputSpec {
  name: string;
  type: "boolean" | "number" | "string" | "enum";
  enumValues?: string[];
  description: string;
}

export interface RecipeRuleSpec {
  conditions: string;
  outcome: string;
}

export interface RecipeSpec {
  topic: string;
  decisionSummary: string;
  outcomes: string[];
  inputs: RecipeInputSpec[];
  rules: RecipeRuleSpec[];
  edgeCases: string[];
}

// ── Generation prompt ─────────────────────────────────────────────────────────

const GENERATION_PROMPT = `You are a policy recipe writer specializing in documents designed for deterministic rule extraction.

You will receive structured interview answers describing a business decision process. Generate a clean, complete policy recipe in plain text.

STRICT WRITING RULES — violating any of these makes the document impossible to extract correctly:

1. Every condition must name an explicit concrete value.
   BAD:  "if the amount is high"
   GOOD: "if amount > 10000"

2. Every possible outcome must be explicitly named (use the exact names provided).

3. The document must be fully self-contained. Do NOT reference other recipes, guidelines, or external documents. All logic must be inline.

4. Every obligation must name who or what performs it.
   BAD:  "the form should be reviewed"
   GOOD: "the agent reviews the form"

5. Every conditional branch must be exhaustive — every IF needs an ELSE or all cases covered.

6. Never use vague qualifiers: "clearly", "properly", "appropriate", "as needed", "sufficient", "reasonable", "review per guidelines".

7. All numeric thresholds must be explicit numbers.

8. Each section covers exactly ONE decision path from start to output.

OUTPUT FORMAT — use this exact structure:

[TOPIC] Policy Recipe

OVERVIEW

[Two to three sentences: what decision this policy makes, what inputs it uses, what outputs it produces, and who/what executes it.]

INPUTS REQUIRED

[For each input:]
- [name] ([type]): [description]. [If enum: valid values are: val1, val2, ...]

SECTION 1: [OUTCOME NAME] — WHEN AND HOW

Conditions:
[List every condition that must be true for this outcome, with explicit values]

Steps:
[Numbered steps the executor takes, each naming a concrete action]

Output: [outcome name]

SECTION 2: [OUTCOME NAME] — WHEN AND HOW

[same structure]

[continue for all outcomes]

SECTION [N]: EDGE CASES

[For each edge case provided: explicit condition + exact outcome + steps]

OUTPUT REFERENCE

[outcome name] — [what it means and what action it triggers]
[repeat for each outcome]`;

// ── Helpers ───────────────────────────────────────────────────────────────────

function buildPrompt(spec: RecipeSpec): string {
  const lines: string[] = [
    `Topic: ${spec.topic}`,
    `Decision: ${spec.decisionSummary}`,
    ``,
    `Possible outcomes (${spec.outcomes.length}): ${spec.outcomes.join(", ")}`,
    ``,
    `Inputs (${spec.inputs.length}):`,
  ];

  for (let i = 0; i < spec.inputs.length; i++) {
    const inp = spec.inputs[i]!;
    const typeStr =
      inp.type === "enum" && inp.enumValues?.length
        ? `enum(${inp.enumValues.join(", ")})`
        : inp.type;
    lines.push(`  ${i + 1}. ${inp.name}: ${typeStr} — ${inp.description}`);
  }

  lines.push(``, `Rules (${spec.rules.length}):`);
  for (let i = 0; i < spec.rules.length; i++) {
    const r = spec.rules[i]!;
    lines.push(`  ${i + 1}. WHEN ${r.conditions}  →  outcome: ${r.outcome}`);
  }

  if (spec.edgeCases.length > 0) {
    lines.push(``, `Edge cases (${spec.edgeCases.length}):`);
    spec.edgeCases.forEach((ec, i) => lines.push(`  ${i + 1}. ${ec}`));
  }

  return lines.join("\n");
}

// ── Suggestion prompts ────────────────────────────────────────────────────────

const ANALYZE_PROMPT = `You are helping design a deterministic policy. Given a short description, infer the complete policy spec.

OUTPUT: A single JSON object. No explanation, no markdown fences.

RULES for inference:
- outcomes: 2-5 named terminals, lowercase snake_case
- inputs: only what DIRECTLY drives a decision. No side effects, no logging, no audit fields.
  Checks become boolean inputs (caller computes, policy consumes result).
  Use snake_case names, 3-7 inputs typical.
- rules: cover every outcome. Reference exact input names and values. Specific before general.
- edgeCases: 2-5 real operational exceptions with explicit condition + outcome.

JSON schema:
{
  "outcomes": ["approve", "reject", "escalate"],
  "inputs": [
    {"name": "test_result", "type": "enum", "enumValues": ["clear", "positive", "consider"], "description": "Result of the background check"},
    {"name": "identity_match", "type": "boolean", "description": "Identity details on document match the professional profile"}
  ],
  "rules": [
    {"conditions": "test_result is \"clear\" and identity_match is true", "outcome": "approve"},
    {"conditions": "test_result is \"positive\"", "outcome": "reject"},
    {"conditions": "identity_match is false", "outcome": "reject"},
    {"conditions": "test_result is \"consider\"", "outcome": "escalate"}
  ],
  "edgeCases": [
    "If SSN is absent from both profile and document, verify using date of birth and full name. Approve if both match, reject otherwise.",
    "If document date is more than 365 days ago, reject as expired regardless of result."
  ]
}`;

// ── Helpers ───────────────────────────────────────────────────────────────────

function parseJsonSafely<T>(raw: string, fallback: T): T {
  try {
    const cleaned = raw.trim().replace(/^```[\w]*\n?/, "").replace(/\n?```$/, "").trim();
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

// ── Suggestion function ───────────────────────────────────────────────────────

export interface RecipeDraft {
  outcomes: string[];
  inputs: RecipeInputSpec[];
  rules: RecipeRuleSpec[];
  edgeCases: string[];
}

/**
 * From just a topic + one-sentence description, infer a complete recipe draft.
 * Single LLM call. Returns structured data the user reviews and adjusts.
 */
export async function analyzeRecipeDescription(
  topic: string,
  decisionSummary: string,
  provider: LLMProvider
): Promise<RecipeDraft> {
  const prompt = [
    ANALYZE_PROMPT,
    ``,
    `Topic: ${topic}`,
    `Decision: ${decisionSummary}`,
  ].join("\n");

  const raw = await provider.generate(prompt);
  return parseJsonSafely<RecipeDraft>(raw, {
    outcomes: [],
    inputs: [],
    rules: [],
    edgeCases: [],
  });
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Generate a complete, extraction-friendly policy recipe from structured interview answers.
 * The generated recipe follows all rules that make it clean to extract into Rune.
 */
export async function generateRecipeFromSpec(
  spec: RecipeSpec,
  provider: LLMProvider
): Promise<string> {
  const prompt = [
    GENERATION_PROMPT,
    ``,
    `--- INTERVIEW ANSWERS ---`,
    buildPrompt(spec),
    ``,
    `Generate the complete policy recipe now. Plain text only, no markdown fences.`,
  ].join("\n");

  const raw = await provider.generate(prompt);
  return raw.trim().replace(/^```[\w]*\n?/, "").replace(/\n?```$/, "").trim();
}
