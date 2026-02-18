import * as p from "@clack/prompts";
import type { IngestionWarning, ResolutionItem } from "@rune/ingestion";
import { theme } from "./ui.js";

// ── Per-code question strategies ─────────────────────────────────────────────

type ResolveResult = { answer: string; dismissed: boolean } | null;

async function resolveING005(w: IngestionWarning): Promise<ResolveResult> {
  const choice = await p.select({
    message: `[ING005] ${w.message}`,
    options: [
      { value: "boolean",      label: "Add as boolean input",          hint: "Caller pre-computes this check → result is true/false" },
      { value: "number",       label: "Add as number input",           hint: "Caller provides a numeric value for this concept" },
      { value: "enum",         label: "Add as enum input",             hint: "Concept has a fixed set of possible values" },
      { value: "side_effect",  label: "It's a side effect — skip",    hint: "Logging, notifications, audit trails — not a decision input" },
      { value: "not_relevant", label: "Not relevant to the decision",  hint: "Mentioned in passing, doesn't affect the outcome" },
      { value: "custom",       label: "Describe how to model it…" },
    ],
  });
  if (p.isCancel(choice)) return null;

  if (choice === "side_effect")  return { answer: "This is a side effect (logging/audit/notification). Do not model as input. The calling system handles this after the policy returns.", dismissed: true };
  if (choice === "not_relevant") return { answer: "This concept is not relevant to the decision logic. Skip it.", dismissed: true };

  if (choice === "custom") {
    const desc = await p.text({
      message: "How should we model this?",
      placeholder: "e.g. add as boolean input named `has_valid_signature`",
      validate: (v) => (!v?.trim() ? "Required" : undefined),
    });
    if (p.isCancel(desc)) return null;
    return { answer: (desc as string).trim(), dismissed: false };
  }

  const inputName = await p.text({
    message: `Name for the ${choice} input:`,
    placeholder: choice === "boolean" ? "concept_valid" : choice === "number" ? "concept_score" : "concept_type",
    validate: (v) => {
      if (!v?.trim()) return "Required";
      if (!/^[a-z][a-z0-9_]*$/.test(v.trim())) return "Use lowercase snake_case";
    },
  });
  if (p.isCancel(inputName)) return null;

  if (choice === "enum") {
    const values = await p.text({
      message: "Enum values (comma-separated):",
      placeholder: "value_a, value_b, value_c",
      validate: (v) => (!v?.trim() ? "Required" : undefined),
    });
    if (p.isCancel(values)) return null;
    const vals = (values as string).split(",").map((v) => v.trim()).filter(Boolean);
    return { answer: `Add input ${(inputName as string).trim()}: enum(${vals.map((v) => `"${v}"`).join(", ")}) and add rules that use each relevant value.`, dismissed: false };
  }

  return { answer: `Add input ${(inputName as string).trim()}: ${choice} and add at least one rule that uses it in the decision logic.`, dismissed: false };
}

async function resolveING004(w: IngestionWarning): Promise<ResolveResult> {
  const choice = await p.select({
    message: `[ING004] ${w.message}`,
    options: [
      { value: "keep",    label: "Keep the current interpretation", hint: "The extracted policy handles this correctly" },
      { value: "clarify", label: "Clarify the interpretation…" },
    ],
  });
  if (p.isCancel(choice)) return null;
  if (choice === "keep") return { answer: "The current interpretation is correct. Keep as-is.", dismissed: true };

  const clarification = await p.text({
    message: "How should this term be interpreted?",
    placeholder: "e.g. 'reasonable' means score > 70",
    validate: (v) => (!v?.trim() ? "Required" : undefined),
  });
  if (p.isCancel(clarification)) return null;
  return { answer: (clarification as string).trim(), dismissed: false };
}

async function resolveING003(w: IngestionWarning): Promise<ResolveResult> {
  const choice = await p.select({
    message: `[ING003] ${w.message}`,
    options: [
      { value: "keep", label: "Rule order is correct", hint: "The inferred ordering matches the document intent" },
      { value: "fix",  label: "Specify the correct order…" },
    ],
  });
  if (p.isCancel(choice)) return null;
  if (choice === "keep") return { answer: "The inferred rule ordering is correct. Keep as-is.", dismissed: true };

  const order = await p.text({
    message: "Describe the correct rule ordering:",
    placeholder: "e.g. check positive first, then consider status, then clear",
    validate: (v) => (!v?.trim() ? "Required" : undefined),
  });
  if (p.isCancel(order)) return null;
  return { answer: (order as string).trim(), dismissed: false };
}

async function resolveING001(w: IngestionWarning): Promise<ResolveResult> {
  const choice = await p.select({
    message: `[ING001] ${w.message}`,
    options: [
      { value: "add_rule", label: "Add a rule that uses this value", hint: "Describe what should happen when this enum value is present" },
      { value: "remove",   label: "Remove this value from the enum", hint: "It's not relevant to the decision logic" },
      { value: "keep",     label: "Keep as-is",                     hint: "Intentional — used for documentation or future use" },
    ],
  });
  if (p.isCancel(choice)) return null;
  if (choice === "remove") return { answer: "Remove this enum value — it is not relevant to the decision logic.", dismissed: false };
  if (choice === "keep")   return { answer: "Keep this enum value as declared — it is intentional even if unused in rules.", dismissed: true };

  const rule = await p.text({
    message: "What should happen when this value is present?",
    placeholder: "e.g. when doc_type == 'RG_digital' → requires additional verification → escalate",
    validate: (v) => (!v?.trim() ? "Required" : undefined),
  });
  if (p.isCancel(rule)) return null;
  return { answer: (rule as string).trim(), dismissed: false };
}

async function resolveING002(w: IngestionWarning): Promise<ResolveResult> {
  const choice = await p.select({
    message: `[ING002] ${w.message}`,
    options: [
      { value: "terminal",  label: "Convert to terminal",               hint: "Replace state with a direct terminal declaration" },
      { value: "add_rules", label: "It needs conditions — describe them…" },
      { value: "keep",      label: "Keep as-is" },
    ],
  });
  if (p.isCancel(choice)) return null;
  if (choice === "terminal") return { answer: "Convert this state to a terminal — replace all transitions to it with direct terminal references.", dismissed: false };
  if (choice === "keep")     return { answer: "Keep this state as-is.", dismissed: true };

  const conditions = await p.text({
    message: "What conditions should this state evaluate?",
    placeholder: "e.g. when has_documentation == true then approve, else reject",
    validate: (v) => (!v?.trim() ? "Required" : undefined),
  });
  if (p.isCancel(conditions)) return null;
  return { answer: (conditions as string).trim(), dismissed: false };
}

async function resolveGeneric(w: IngestionWarning): Promise<ResolveResult> {
  const answer = await p.text({
    message: `[${w.code}] ${w.message}`,
    placeholder: "Provide guidance for the orchestrator…",
    validate: (v) => (!v?.trim() ? "Required" : undefined),
  });
  if (p.isCancel(answer)) return null;
  return { answer: (answer as string).trim(), dismissed: false };
}

// ── Main resolution form ─────────────────────────────────────────────────────

export async function runResolutionForm(
  warnings: IngestionWarning[]
): Promise<ResolutionItem[] | null> {
  // Group: blockers first, then warnings, then info
  const order: Record<string, number> = { blocker: 0, warning: 1, info: 2 };
  const sorted = [...warnings].sort(
    (a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9)
  );

  // Show overview
  const blockers = sorted.filter((w) => w.severity === "blocker");
  const warns    = sorted.filter((w) => w.severity === "warning");
  const infos    = sorted.filter((w) => w.severity === "info");

  const lines = [
    blockers.length > 0 ? `${theme.error(`${blockers.length} blocker(s)`)}  —  must resolve before policy is usable` : "",
    warns.length > 0    ? `${theme.warning(`${warns.length} warning(s)`)}  —  recommended to review` : "",
    infos.length > 0    ? `${theme.dim(`${infos.length} info`)}  —  optional` : "",
  ].filter(Boolean).join("\n");

  p.note(lines, "Issues to resolve");

  // Which to resolve
  const toResolve = await p.multiselect({
    message: "Which issues should the orchestrator fix?",
    options: sorted.map((w, i) => ({
      value: String(i),
      label: `[${w.code}] ${w.message}`,
      hint:  w.severity,
    })),
    initialValues: sorted
      .map((w, i) => ({ w, i }))
      .filter(({ w }) => w.severity === "blocker" || w.severity === "warning")
      .map(({ i }) => String(i)),
  });
  if (p.isCancel(toResolve)) { p.cancel("Cancelled."); return null; }

  const selected = (toResolve as unknown as string[]).map((idx) => sorted[parseInt(idx, 10)]!);
  if (selected.length === 0) {
    p.note("No issues selected. Policy will be used as-is.", "Skipped");
    return [];
  }

  console.log(`\n${theme.bold("Resolving")} ${selected.length} issue(s) — answer each question:\n`);

  const resolutions: ResolutionItem[] = [];

  for (const w of selected) {
    let result: ResolveResult = null;
    const code = w.code.split("_")[0] ?? w.code;

    if (code === "ING005")      result = await resolveING005(w);
    else if (code === "ING004") result = await resolveING004(w);
    else if (code === "ING003") result = await resolveING003(w);
    else if (code === "ING001") result = await resolveING001(w);
    else if (code === "ING002") result = await resolveING002(w);
    else                        result = await resolveGeneric(w);

    if (result === null) { p.cancel("Cancelled."); return null; }

    resolutions.push({
      code:      w.code,
      severity:  w.severity,
      message:   w.message,
      excerpt:   w.excerpt,
      answer:    result.answer,
      dismissed: result.dismissed,
    });
  }

  return resolutions;
}
