import * as p from "@clack/prompts";
import ora from "ora";
import {
  generateSopFromSpec,
  analyzePolicyDescription,
  type SopSpec,
  type SopInputSpec,
  type SopRuleSpec,
  type PolicyDraft,
  type LLMProvider,
} from "@rune/ingestion";
import { theme } from "./ui.js";

// ── Helpers ───────────────────────────────────────────────────────────────────

function section(title: string): void {
  console.log(`\n${theme.bold(title)}`);
  console.log(theme.dim("─".repeat(50)));
}

function aiLabel(text: string): string {
  return `${theme.dim("⚡ AI")}  ${text}`;
}

// ── Topic collection ──────────────────────────────────────────────────────────

async function collectTopic(): Promise<{ topic: string; decisionSummary: string } | null> {
  const topic = await p.text({
    message: "What is this policy about?",
    placeholder: "e.g. TB test validation, refund approval, access control",
    validate: (v) => (!v?.trim() ? "Required" : undefined),
  });
  if (p.isCancel(topic)) return null;

  const decisionSummary = await p.text({
    message: "In one sentence — what decision does this policy make?",
    placeholder: "e.g. Approve or reject a TB test submitted by a healthcare professional",
    validate: (v) => (!v?.trim() ? "Required" : undefined),
  });
  if (p.isCancel(decisionSummary)) return null;

  return {
    topic: (topic as string).trim(),
    decisionSummary: (decisionSummary as string).trim(),
  };
}

// ── Outcomes review ───────────────────────────────────────────────────────────

async function reviewOutcomes(suggested: string[]): Promise<string[] | null> {
  p.note(
    `These are the outcomes AI inferred from your description.\n` +
    theme.dim("Deselect any that don't apply, then add custom ones if needed."),
    "⚡ AI-suggested outcomes"
  );

  const kept = await p.multiselect({
    message: "Which outcomes should this policy produce?",
    options: suggested.map((o) => ({ value: o, label: aiLabel(o) })),
    initialValues: suggested,
  });
  if (p.isCancel(kept)) return null;

  const outcomes: string[] = [...(kept as unknown as string[])];

  // Add custom outcomes
  while (true) {
    const more = await p.confirm({ message: "Add a custom outcome?" });
    if (p.isCancel(more) || !more) break;

    const custom = await p.text({
      message: "Outcome name (snake_case):",
      placeholder: "e.g. manual_review",
      validate: (v) => {
        if (!v?.trim()) return "Required";
        if (!/^[a-z][a-z0-9_]*$/.test(v.trim())) return "Use lowercase snake_case";
        if (outcomes.includes(v.trim())) return "Already in the list";
      },
    });
    if (p.isCancel(custom)) return null;
    outcomes.push((custom as string).trim());
  }

  if (outcomes.length === 0) {
    p.note("At least one outcome is required.", "Error");
    return reviewOutcomes(suggested);
  }

  return outcomes;
}

// ── Inputs review ─────────────────────────────────────────────────────────────

function formatInputLabel(inp: SopInputSpec): string {
  const typeStr =
    inp.type === "enum" && inp.enumValues?.length
      ? `enum(${inp.enumValues.join(", ")})`
      : inp.type;
  return `${inp.name}  ${theme.dim(`(${typeStr})`)}  —  ${inp.description}`;
}

async function collectOneInput(index: number): Promise<SopInputSpec | null> {
  console.log(`\n${theme.dim(`Input ${index}`)}`);

  const name = await p.text({
    message: "Name (snake_case):",
    placeholder: "e.g. test_result, amount, doc_type",
    validate: (v) => {
      if (!v?.trim()) return "Required";
      if (!/^[a-z][a-z0-9_]*$/.test(v.trim())) return "Use lowercase snake_case";
    },
  });
  if (p.isCancel(name)) return null;

  const type = await p.select({
    message: "Type:",
    options: [
      { value: "boolean", label: "boolean", hint: "true / false" },
      { value: "number",  label: "number",  hint: "numeric value with thresholds" },
      { value: "enum",    label: "enum",    hint: "fixed set of named values" },
      { value: "string",  label: "string",  hint: "free-form text (rare)" },
    ],
  });
  if (p.isCancel(type)) return null;

  let enumValues: string[] | undefined;
  if (type === "enum") {
    const vals = await p.text({
      message: "Enum values (comma-separated):",
      placeholder: "e.g. clear, positive, consider",
      validate: (v) => {
        if (!v?.trim()) return "Required";
        const items = v.split(",").map((x) => x.trim()).filter(Boolean);
        if (items.length < 2) return "At least 2 values required";
      },
    });
    if (p.isCancel(vals)) return null;
    enumValues = (vals as string).split(",").map((x) => x.trim()).filter(Boolean);
  }

  const description = await p.text({
    message: "What does this represent?",
    placeholder: "e.g. Result of the TB skin test",
    validate: (v) => (!v?.trim() ? "Required" : undefined),
  });
  if (p.isCancel(description)) return null;

  return {
    name: (name as string).trim(),
    type: type as SopInputSpec["type"],
    enumValues,
    description: (description as string).trim(),
  };
}

async function reviewInputs(suggested: SopInputSpec[]): Promise<SopInputSpec[] | null> {
  p.note(
    `AI inferred these inputs based on your description.\n` +
    theme.dim("Deselect any that don't apply. You can add custom inputs after."),
    "⚡ AI-suggested inputs"
  );

  const indices = suggested.map((_, i) => String(i));

  const kept = await p.multiselect({
    message: "Which inputs should this policy accept?",
    options: suggested.map((inp, i) => ({
      value: String(i),
      label: aiLabel(formatInputLabel(inp)),
    })),
    initialValues: indices,
  });
  if (p.isCancel(kept)) return null;

  const inputs: SopInputSpec[] = (kept as unknown as string[]).map((i) => suggested[Number(i)]!);

  // Add custom inputs
  while (true) {
    const more = await p.confirm({ message: "Add a custom input?" });
    if (p.isCancel(more) || !more) break;

    const inp = await collectOneInput(inputs.length + 1);
    if (inp === null) return null;
    inputs.push(inp);
  }

  if (inputs.length === 0) {
    p.note("At least one input is required.", "Error");
    return reviewInputs(suggested);
  }

  return inputs;
}

// ── Rules review ──────────────────────────────────────────────────────────────

function formatRuleLabel(r: SopRuleSpec): string {
  return `WHEN ${r.conditions}  →  ${theme.dim(r.outcome)}`;
}

async function collectOneRule(index: number, outcomes: string[]): Promise<SopRuleSpec | null> {
  console.log(`\n${theme.dim(`Rule ${index}`)}`);

  const conditions = await p.text({
    message: "When these conditions apply:",
    placeholder: "e.g. test_result is \"negative\" AND identity_match is true",
    validate: (v) => (!v?.trim() ? "Required" : undefined),
  });
  if (p.isCancel(conditions)) return null;

  const outcome = await p.select({
    message: "The outcome is:",
    options: outcomes.map((o) => ({ value: o, label: o })),
  });
  if (p.isCancel(outcome)) return null;

  return {
    conditions: (conditions as string).trim(),
    outcome: outcome as string,
  };
}

async function reviewRules(suggested: SopRuleSpec[], outcomes: string[]): Promise<SopRuleSpec[] | null> {
  p.note(
    `AI inferred these decision rules.\n` +
    theme.dim("Deselect any that don't apply. Add custom rules after."),
    "⚡ AI-suggested rules"
  );

  const indices = suggested.map((_, i) => String(i));

  const kept = await p.multiselect({
    message: "Which rules should this policy enforce?",
    options: suggested.map((r, i) => ({
      value: String(i),
      label: aiLabel(formatRuleLabel(r)),
    })),
    initialValues: indices,
  });
  if (p.isCancel(kept)) return null;

  const rules: SopRuleSpec[] = (kept as unknown as string[]).map((i) => suggested[Number(i)]!);

  // Add custom rules
  while (true) {
    const more = await p.confirm({ message: "Add a custom rule?" });
    if (p.isCancel(more) || !more) break;

    const rule = await collectOneRule(rules.length + 1, outcomes);
    if (rule === null) return null;
    rules.push(rule);
  }

  // Coverage warning
  const covered = new Set(rules.map((r) => r.outcome));
  const uncovered = outcomes.filter((o) => !covered.has(o));
  if (uncovered.length > 0) {
    p.note(
      `These outcomes have no rule: ${uncovered.map((o) => theme.warning(o)).join(", ")}\n` +
      theme.dim("The SOP generator will treat them as the default else path."),
      "Coverage warning"
    );
  }

  return rules;
}

// ── Edge cases review ─────────────────────────────────────────────────────────

async function reviewEdgeCases(suggested: string[]): Promise<string[] | null> {
  let edgeCases: string[] = [];

  if (suggested.length > 0) {
    p.note(
      `AI identified these potential edge cases.\n` +
      theme.dim("Deselect any that don't apply."),
      "⚡ AI-suggested edge cases"
    );

    const indices = suggested.map((_, i) => String(i));

    const kept = await p.multiselect({
      message: "Which edge cases apply?",
      options: suggested.map((ec, i) => ({
        value: String(i),
        label: aiLabel(ec),
      })),
      initialValues: indices,
    });
    if (p.isCancel(kept)) return null;

    edgeCases = (kept as unknown as string[]).map((i) => suggested[Number(i)]!);
  }

  // Add custom edge cases
  while (true) {
    const more = await p.confirm({
      message: suggested.length > 0 ? "Add a custom edge case?" : "Are there any edge cases or exceptions?",
      initialValue: false,
    });
    if (p.isCancel(more) || !more) break;

    const desc = await p.text({
      message: "Describe the exception:",
      placeholder: "e.g. If SSN is missing, use DOB + full name. Approve if both match, reject otherwise.",
      validate: (v) => (!v?.trim() ? "Required" : undefined),
    });
    if (p.isCancel(desc)) return null;
    edgeCases.push((desc as string).trim());
  }

  return edgeCases;
}

// ── Main interview ────────────────────────────────────────────────────────────

export interface InterviewResult {
  sopText: string;
  sourcePath: string;
}

export async function runSopInterview(provider: LLMProvider): Promise<InterviewResult | null> {
  console.log(
    `\n${theme.bold("SOP Draft Interview")}\n` +
    theme.dim("Describe your policy in two sentences. AI will infer the full spec — you review and adjust.\n")
  );

  // ── Step 1: Topic only ───────────────────────────────────────────────────

  section("1 / 2  — Describe your policy");
  const topicResult = await collectTopic();
  if (!topicResult) { p.cancel("Cancelled."); return null; }

  // ── Step 2: AI analysis ──────────────────────────────────────────────────

  console.log();
  const analysisSpinner = ora({ color: "cyan" }).start(
    `${theme.bold("Analyzing")} your policy description…`
  );

  let draft: PolicyDraft;
  try {
    draft = await analyzePolicyDescription(
      topicResult.topic,
      topicResult.decisionSummary,
      provider
    );
    analysisSpinner.succeed(theme.success("AI draft ready — review below"));
  } catch (e: any) {
    analysisSpinner.fail(theme.error(`Analysis failed: ${e.message}`));
    return null;
  }

  p.note(
    `${theme.warning("⚡ Everything below is AI-generated and unverified.")}\n` +
    theme.dim("Review each section carefully. Deselect wrong items, add missing ones."),
    "Important"
  );

  // ── Step 3: Review outcomes ──────────────────────────────────────────────

  section("2 / 5  — Review outcomes");
  const outcomes = await reviewOutcomes(
    draft.outcomes.length > 0 ? draft.outcomes : ["approve", "reject"]
  );
  if (!outcomes) { p.cancel("Cancelled."); return null; }

  // ── Step 4: Review inputs ────────────────────────────────────────────────

  section("3 / 5  — Review inputs");
  const inputs = await reviewInputs(draft.inputs);
  if (!inputs) { p.cancel("Cancelled."); return null; }

  // ── Step 5: Review rules ─────────────────────────────────────────────────

  section("4 / 5  — Review decision rules");
  const rules = await reviewRules(draft.rules, outcomes);
  if (!rules) { p.cancel("Cancelled."); return null; }

  // ── Step 6: Review edge cases ────────────────────────────────────────────

  section("5 / 5  — Review edge cases");
  const edgeCases = await reviewEdgeCases(draft.edgeCases);
  if (!edgeCases) { p.cancel("Cancelled."); return null; }

  // ── Generate SOP ─────────────────────────────────────────────────────────

  const spec: SopSpec = {
    topic:           topicResult.topic,
    decisionSummary: topicResult.decisionSummary,
    outcomes,
    inputs,
    rules,
    edgeCases,
  };

  console.log();
  const genSpinner = ora({ color: "cyan" }).start(
    `${theme.bold("Generating SOP")} from your confirmed spec…`
  );

  let sopText: string;
  try {
    sopText = await generateSopFromSpec(spec, provider);
  } catch (e: any) {
    genSpinner.fail(theme.error(`SOP generation failed: ${e.message}`));
    return null;
  }
  genSpinner.succeed(theme.success("SOP generated"));

  // Preview — first 30 lines
  const lines = sopText.split("\n");
  const preview = lines.slice(0, 30).join("\n");
  const truncated = lines.length > 30;

  console.log(`\n${theme.dim("─".repeat(60))}`);
  console.log(preview);
  if (truncated) {
    console.log(theme.dim(`\n… ${lines.length - 30} more lines`));
  }
  console.log(theme.dim("─".repeat(60)));

  const proceed = await p.confirm({
    message: "Use this SOP for extraction?",
    initialValue: true,
  });
  if (p.isCancel(proceed) || !proceed) {
    p.note("SOP discarded. Run again to try different answers.", "Cancelled");
    return null;
  }

  return {
    sopText,
    sourcePath: `<generated: ${topicResult.topic}>`,
  };
}
