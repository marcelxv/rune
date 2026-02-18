import type { PolicyNode, RuneError, ExprNode, ComparisonOp } from "../types.js";
import { runeError, runeWarning } from "../errors.js";

// ── Helpers for heuristic warnings ──────────────────────────

/** Collect every string literal compared with == against a named enum input. */
function collectUsedEnumValues(policy: PolicyNode): Map<string, Set<string>> {
  const enumInputs = new Map(
    policy.inputs.filter((i) => i.type === "enum").map((i) => [i.name, i])
  );
  const used = new Map<string, Set<string>>(
    [...enumInputs.keys()].map((k) => [k, new Set()])
  );

  function walk(expr: ExprNode): void {
    if (expr.kind === "Comparison" && (expr.op === "==" || expr.op === "!=")) {
      const [id, lit] =
        expr.left.kind === "Identifier" && expr.right.kind === "StringLiteral"
          ? [expr.left, expr.right]
          : expr.right.kind === "Identifier" && expr.left.kind === "StringLiteral"
            ? [expr.right, expr.left]
            : [null, null];
      if (id && lit && enumInputs.has(id.name)) {
        used.get(id.name)!.add(lit.value);
      }
    } else if (expr.kind === "And" || expr.kind === "Or") {
      walk(expr.left);
      walk(expr.right);
    } else if (expr.kind === "Group") {
      walk(expr.expr);
    }
  }

  for (const state of policy.states) {
    for (const rule of state.rules) {
      if (rule.condition) walk(rule.condition);
    }
  }
  return used;
}

interface NumericCmp { input: string; op: ComparisonOp; value: number }

/** Extract a simple single-variable numeric comparison, or null. */
function asNumericCmp(expr: ExprNode): NumericCmp | null {
  if (
    expr.kind === "Comparison" &&
    expr.left.kind === "Identifier" &&
    expr.right.kind === "NumberLiteral"
  ) {
    return { input: expr.left.name, op: expr.op, value: expr.right.value };
  }
  return null;
}

/**
 * Returns true if C1 (earlier rule) makes C2 (later rule) unreachable,
 * i.e. range(C2) ⊆ range(C1) on the number line.
 */
function shadows(c1: NumericCmp, c2: NumericCmp): boolean {
  if (c1.input !== c2.input) return false;
  const v1 = c1.value, v2 = c2.value;
  switch (c1.op) {
    case ">":  return (c2.op === ">" && v1 <= v2) || (c2.op === ">=" && v1 < v2);
    case ">=": return (c2.op === ">" && v1 <= v2) || (c2.op === ">=" && v1 <= v2);
    case "<":  return (c2.op === "<" && v1 >= v2) || (c2.op === "<=" && v1 > v2);
    case "<=": return (c2.op === "<" && v1 >= v2) || (c2.op === "<=" && v1 >= v2);
    case "==": return c2.op === "==" && v1 === v2;
    default:   return false;
  }
}

export function validateStructural(policy: PolicyNode): RuneError[] {
  const errors: RuneError[] = [];

  // RUNE001: Missing version
  if (!policy.version) {
    errors.push(runeError("RUNE001"));
  }

  // RUNE002: Missing initial
  if (!policy.initial) {
    errors.push(runeError("RUNE002"));
  }

  // RUNE003: Missing terminal
  if (policy.terminals.length === 0) {
    errors.push(runeError("RUNE003"));
  }

  // RUNE004: Missing state
  if (policy.states.length === 0) {
    errors.push(runeError("RUNE004"));
  }

  // Build name sets for further checks
  const stateNames = new Set(policy.states.map((s) => s.name));
  const terminalNames = new Set(policy.terminals);
  const allNames = new Set([...stateNames, ...terminalNames]);

  // RUNE006: Duplicate state names
  const seenNames = new Set<string>();
  for (const state of policy.states) {
    if (seenNames.has(state.name)) {
      errors.push(runeError("RUNE006", { line: state.line, column: state.column, details: `Duplicate state: '${state.name}'` }));
    }
    seenNames.add(state.name);
  }
  for (const terminal of policy.terminals) {
    if (seenNames.has(terminal)) {
      errors.push(runeError("RUNE006", { details: `Duplicate name: '${terminal}' (declared as both state and terminal)` }));
    }
    seenNames.add(terminal);
  }

  // RUNE010: Initial state is terminal
  if (terminalNames.has(policy.initial)) {
    errors.push(runeError("RUNE010", { details: `Initial state '${policy.initial}' is declared as terminal` }));
  }

  // RUNE005: State missing else clause
  for (const state of policy.states) {
    if (state.rules.length === 0) {
      errors.push(runeError("RUNE005", { line: state.line, column: state.column, details: `State '${state.name}' has no rules` }));
      continue;
    }
    const lastRule = state.rules[state.rules.length - 1];
    if (!lastRule || lastRule.kind !== "ElseRule") {
      errors.push(runeError("RUNE005", { line: state.line, column: state.column, details: `State '${state.name}' missing else clause` }));
    }
  }

  // RUNE007: Undefined state references
  // Check initial
  if (policy.initial && !allNames.has(policy.initial)) {
    errors.push(runeError("RUNE007", { details: `Initial state '${policy.initial}' is not declared` }));
  }
  // Check rule targets
  for (const state of policy.states) {
    for (const rule of state.rules) {
      if (!allNames.has(rule.target)) {
        errors.push(runeError("RUNE007", { line: rule.line, column: rule.column, details: `State '${rule.target}' referenced in '${state.name}' is not declared` }));
      }
    }
  }

  // RUNE008: Unreachable states (BFS from initial)
  if (policy.initial && stateNames.has(policy.initial)) {
    const reachable = new Set<string>();
    const queue = [policy.initial];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (reachable.has(current)) continue;
      reachable.add(current);
      const stateNode = policy.states.find((s) => s.name === current);
      if (stateNode) {
        for (const rule of stateNode.rules) {
          if (!reachable.has(rule.target)) {
            queue.push(rule.target);
          }
        }
      }
    }
    for (const state of policy.states) {
      if (!reachable.has(state.name)) {
        errors.push(runeError("RUNE008", { line: state.line, column: state.column, details: `State '${state.name}' is unreachable from initial state '${policy.initial}'` }));
      }
    }
  }

  // RUNE009: No terminal path (BFS from initial looking for a terminal)
  if (policy.initial && stateNames.has(policy.initial) && terminalNames.size > 0) {
    const visited = new Set<string>();
    const queue = [policy.initial];
    let foundTerminal = false;
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);
      if (terminalNames.has(current)) {
        foundTerminal = true;
        break;
      }
      const stateNode = policy.states.find((s) => s.name === current);
      if (stateNode) {
        for (const rule of stateNode.rules) {
          if (!visited.has(rule.target)) {
            queue.push(rule.target);
          }
        }
      }
    }
    if (!foundTerminal) {
      errors.push(runeError("RUNE009"));
    }
  }

  // ── Heuristic warnings ────────────────────────────────────

  // RUNE_W001: Unused enum values
  const usedEnumValues = collectUsedEnumValues(policy);
  for (const input of policy.inputs) {
    if (input.type === "enum" && input.enumValues) {
      for (const val of input.enumValues) {
        if (!usedEnumValues.get(input.name)?.has(val)) {
          errors.push(
            runeWarning("RUNE_W001", {
              line: input.line,
              column: input.column,
              details: `Enum value '${val}' of input '${input.name}' is never referenced in any rule`,
            })
          );
        }
      }
    }
  }

  // RUNE_W002: Pass-through state (no when-rules — just an else)
  for (const state of policy.states) {
    const whenRules = state.rules.filter((r) => r.kind === "WhenRule");
    if (whenRules.length === 0) {
      errors.push(
        runeWarning("RUNE_W002", {
          line: state.line,
          column: state.column,
          details: `State '${state.name}' has no conditional rules — consider replacing it with a terminal`,
        })
      );
    }
  }

  // RUNE_W003: Shadowed rules (earlier rule makes a later one unreachable)
  for (const state of policy.states) {
    const whenRules = state.rules.filter((r) => r.kind === "WhenRule");
    for (const ruleI of whenRules) {
      const ci = ruleI.condition ? asNumericCmp(ruleI.condition) : null;
      if (!ci) continue;
      let seenI = false;
      for (const ruleJ of whenRules) {
        if (!seenI) { seenI = ruleJ === ruleI; continue; }
        const cj = ruleJ.condition ? asNumericCmp(ruleJ.condition) : null;
        if (!cj) continue;
        if (shadows(ci, cj)) {
          errors.push(
            runeWarning("RUNE_W003", {
              line: ruleJ.line,
              column: ruleJ.column,
              details: `Rule '${ci.input} ${ci.op} ${ci.value}' (line ${ruleI.line}) shadows this rule — it can never be reached`,
            })
          );
        }
      }
    }
  }

  return errors;
}
