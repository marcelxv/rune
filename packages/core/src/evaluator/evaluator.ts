import type { PolicyNode, ExprNode, EvalInput, EvalResult } from "../types.js";
import { runeError, RuneEvalError } from "../errors.js";

export function evaluate(policy: PolicyNode, input: EvalInput): EvalResult {
  const terminalSet = new Set(policy.terminals);
  const stateMap = new Map(policy.states.map((s) => [s.name, s]));

  let currentState = policy.initial;
  const visited = new Set<string>();
  const path: string[] = [];

  while (!terminalSet.has(currentState)) {
    if (visited.has(currentState)) {
      throw new RuneEvalError(
        runeError("RUNE012", { details: `State '${currentState}' visited twice. Path: ${path.join(" -> ")}` }),
      );
    }
    visited.add(currentState);
    path.push(currentState);

    const state = stateMap.get(currentState);
    if (!state) {
      throw new RuneEvalError(
        runeError("RUNE007", { details: `State '${currentState}' is not declared` }),
      );
    }

    let nextState: string | null = null;

    for (const rule of state.rules) {
      if (rule.kind === "ElseRule") {
        nextState = rule.target;
        break;
      }
      if (rule.condition && evaluateCondition(rule.condition, input)) {
        nextState = rule.target;
        break;
      }
    }

    if (nextState === null) {
      throw new RuneEvalError(
        runeError("RUNE005", { details: `No rule matched in state '${currentState}' and no else clause` }),
      );
    }

    currentState = nextState;
  }

  path.push(currentState);
  return { terminal: currentState, path, steps: path.length };
}

function evaluateCondition(expr: ExprNode, input: EvalInput): boolean {
  switch (expr.kind) {
    case "Or":
      return evaluateCondition(expr.left, input) || evaluateCondition(expr.right, input);

    case "And":
      return evaluateCondition(expr.left, input) && evaluateCondition(expr.right, input);

    case "Comparison": {
      const left = resolveValue(expr.left, input);
      const right = resolveValue(expr.right, input);
      switch (expr.op) {
        case "==": return left === right;
        case "!=": return left !== right;
        case ">":  return (left as number) > (right as number);
        case ">=": return (left as number) >= (right as number);
        case "<":  return (left as number) < (right as number);
        case "<=": return (left as number) <= (right as number);
      }
      break;
    }

    case "Identifier": {
      const val = input[expr.name];
      return Boolean(val);
    }

    case "BooleanLiteral":
      return expr.value;

    case "Group":
      return evaluateCondition(expr.expr, input);

    case "NumberLiteral":
      return expr.value !== 0;

    case "StringLiteral":
      return expr.value !== "";
  }
}

function resolveValue(expr: ExprNode, input: EvalInput): number | boolean | string {
  switch (expr.kind) {
    case "Identifier": {
      const val = input[expr.name];
      if (val === undefined) {
        throw new RuneEvalError(
          runeError("RUNE011", { details: `Input '${expr.name}' not provided` }),
        );
      }
      return val;
    }
    case "NumberLiteral":
      return expr.value;
    case "BooleanLiteral":
      return expr.value;
    case "StringLiteral":
      return expr.value;
    case "Group":
      return resolveValue(expr.expr, input);
    default:
      throw new RuneEvalError(
        runeError("RUNE104", { details: `Cannot resolve value from expression kind '${expr.kind}'` }),
      );
  }
}
