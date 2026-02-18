import type { PolicyNode, ExprNode, InputNode, RuneError, ComparisonOp } from "../types.js";
import { runeError } from "../errors.js";

type ResolvedType = "number" | "boolean" | "string" | "enum" | "unknown";

interface InputMap {
  [name: string]: InputNode;
}

export function typeCheck(policy: PolicyNode): RuneError[] {
  const errors: RuneError[] = [];
  const inputMap: InputMap = {};
  for (const input of policy.inputs) {
    inputMap[input.name] = input;
  }

  for (const state of policy.states) {
    for (const rule of state.rules) {
      if (rule.condition) {
        checkExpr(rule.condition, inputMap, errors);
      }
    }
  }

  return errors;
}

function resolveType(expr: ExprNode, inputMap: InputMap): ResolvedType {
  switch (expr.kind) {
    case "Identifier": {
      const input = inputMap[expr.name];
      if (!input) return "unknown";
      return input.type;
    }
    case "NumberLiteral":
      return "number";
    case "BooleanLiteral":
      return "boolean";
    case "StringLiteral":
      return "string";
    case "Group":
      return resolveType(expr.expr, inputMap);
    case "Comparison":
      return "boolean";
    case "And":
    case "Or":
      return "boolean";
  }
}

const NUMERIC_OPS = new Set<ComparisonOp>([">", ">=", "<", "<="]);
const EQUALITY_OPS = new Set<ComparisonOp>(["==", "!="]);

function checkExpr(expr: ExprNode, inputMap: InputMap, errors: RuneError[]): void {
  switch (expr.kind) {
    case "Or":
    case "And":
      checkExpr(expr.left, inputMap, errors);
      checkExpr(expr.right, inputMap, errors);
      break;

    case "Comparison": {
      checkExpr(expr.left, inputMap, errors);
      checkExpr(expr.right, inputMap, errors);

      const leftType = resolveType(expr.left, inputMap);
      const rightType = resolveType(expr.right, inputMap);

      // RUNE011: Check for undefined input references
      if (expr.left.kind === "Identifier" && !inputMap[expr.left.name]) {
        errors.push(runeError("RUNE011", { details: `Input '${expr.left.name}' is not declared` }));
        break;
      }
      if (expr.right.kind === "Identifier" && !inputMap[expr.right.name]) {
        errors.push(runeError("RUNE011", { details: `Input '${expr.right.name}' is not declared` }));
        break;
      }

      // Don't type-check if we have unknowns
      if (leftType === "unknown" || rightType === "unknown") break;

      // RUNE103: Invalid operator for type
      if (leftType === "boolean" && NUMERIC_OPS.has(expr.op)) {
        errors.push(runeError("RUNE103", { details: `Operator '${expr.op}' is not valid for boolean type` }));
        break;
      }
      if (leftType === "enum" && NUMERIC_OPS.has(expr.op)) {
        errors.push(runeError("RUNE103", { details: `Operator '${expr.op}' is not valid for enum type` }));
        break;
      }
      if (leftType === "string" && NUMERIC_OPS.has(expr.op)) {
        errors.push(runeError("RUNE103", { details: `Operator '${expr.op}' is not valid for string type` }));
        break;
      }

      // RUNE101: Type mismatch
      const leftBaseType = leftType === "enum" ? "string" : leftType;
      const rightBaseType = rightType === "enum" ? "string" : rightType;
      if (leftBaseType !== rightBaseType) {
        errors.push(runeError("RUNE101", { details: `Cannot compare ${leftType} with ${rightType} using '${expr.op}'` }));
        break;
      }

      // RUNE102: Invalid enum value
      if (leftType === "enum" && EQUALITY_OPS.has(expr.op) && expr.right.kind === "StringLiteral") {
        const inputNode = expr.left.kind === "Identifier" ? inputMap[expr.left.name] : undefined;
        if (inputNode?.enumValues && !inputNode.enumValues.includes(expr.right.value)) {
          errors.push(runeError("RUNE102", { details: `Value '${expr.right.value}' is not in enum (${inputNode.enumValues.map((v) => `"${v}"`).join(", ")})` }));
        }
      }
      if (rightType === "enum" && EQUALITY_OPS.has(expr.op) && expr.left.kind === "StringLiteral") {
        const inputNode = expr.right.kind === "Identifier" ? inputMap[expr.right.name] : undefined;
        if (inputNode?.enumValues && !inputNode.enumValues.includes(expr.left.value)) {
          errors.push(runeError("RUNE102", { details: `Value '${expr.left.value}' is not in enum (${inputNode.enumValues.map((v) => `"${v}"`).join(", ")})` }));
        }
      }
      break;
    }

    case "Identifier":
      if (!inputMap[expr.name]) {
        errors.push(runeError("RUNE011", { details: `Input '${expr.name}' is not declared` }));
      }
      break;

    case "Group":
      checkExpr(expr.expr, inputMap, errors);
      break;

    case "NumberLiteral":
    case "BooleanLiteral":
    case "StringLiteral":
      break;
  }
}
