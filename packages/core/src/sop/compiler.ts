import type { RuneSpec, SpecCompileResult, RuneError } from "../types.js";
import { runeError, RuneValidationError } from "../errors.js";
import { RuneSpecSchema } from "./schema.js";
import { validateSpec } from "./validator.js";
import { parse } from "../parser/parser.js";
import { validateStructural } from "../validator/structural.js";
import { typeCheck } from "../validator/type-checker.js";

export function compileSpec(json: unknown): SpecCompileResult {
  // Step 1: Schema validation
  const parseResult = RuneSpecSchema.safeParse(json);
  if (!parseResult.success) {
    throw new RuneValidationError([
      runeError("SPEC001", { details: parseResult.error.issues.map((i) => i.message).join("; ") }),
    ]);
  }
  const spec = parseResult.data as RuneSpec;

  // Step 2: Spec-level validation
  const specErrors = validateSpec(spec);
  if (specErrors.length > 0) {
    throw new RuneValidationError(specErrors);
  }

  // Step 3: Generate .rune rule text
  const ruleText = generateRule(spec);

  // Step 4: Parse generated rule to get AST
  let ast;
  try {
    ast = parse(ruleText);
  } catch (e) {
    throw new RuneValidationError([
      runeError("SPEC004", { details: `Generated rule failed to parse: ${e instanceof Error ? e.message : String(e)}` }),
    ]);
  }

  // Step 5: Validate generated AST (warnings are non-blocking)
  const structuralResults = validateStructural(ast);
  const typeResults = typeCheck(ast);
  const hardErrors: RuneError[] = [...structuralResults, ...typeResults].filter(
    (e) => e.severity === "error"
  );
  if (hardErrors.length > 0) {
    throw new RuneValidationError([
      runeError("SPEC004", { details: `Generated rule has validation errors` }),
      ...hardErrors,
    ]);
  }

  return { rule: ruleText, ast };
}

function generateRule(spec: RuneSpec): string {
  const lines: string[] = [];

  lines.push(`version "${spec.version}"`);
  lines.push("");

  for (const input of spec.inputs) {
    if (input.type === "enum" && input.enumValues) {
      const vals = input.enumValues.map((v) => `"${v}"`).join(", ");
      lines.push(`input ${input.name}: enum(${vals})`);
    } else {
      lines.push(`input ${input.name}: ${input.type}`);
    }
  }
  lines.push("");

  lines.push(`initial ${spec.initial}`);
  lines.push("");

  for (const state of spec.states) {
    lines.push(`state ${state.name} {`);
    for (const rule of state.rules) {
      lines.push(`  when ${rule.condition} then ${rule.target}`);
    }
    lines.push(`  else ${state.elseTarget}`);
    lines.push("}");
    lines.push("");
  }

  for (const terminal of spec.terminals) {
    lines.push(`terminal ${terminal}`);
  }

  return lines.join("\n") + "\n";
}
