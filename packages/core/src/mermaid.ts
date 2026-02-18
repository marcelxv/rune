
import {
  PolicyNode,
  ExprNode,
  ComparisonOp,
} from "./types.js";

function getOpSymbol(op: ComparisonOp): string {
  switch (op) {
    case "==": return "==";
    case "!=": return "!=";
    case ">": return ">";
    case ">=": return ">=";
    case "<": return "<";
    case "<=": return "<=";
  }
}

function formatCondition(expr: ExprNode): string {
  switch (expr.kind) {
    case "Identifier":
      return expr.name;
    case "NumberLiteral":
      return String(expr.value);
    case "BooleanLiteral":
      return String(expr.value);
    case "StringLiteral":
      return `"${expr.value}"`;
    case "Comparison":
      return `${formatCondition(expr.left)} ${getOpSymbol(expr.op)} ${formatCondition(expr.right)}`;
    case "And":
      return `(${formatCondition(expr.left)} && ${formatCondition(expr.right)})`;
    case "Or":
      return `(${formatCondition(expr.left)} || ${formatCondition(expr.right)})`;
    case "Group":
      return `(${formatCondition(expr.expr)})`;
    default:
      return "?";
  }
}

export function generateMermaid(policy: PolicyNode): string {
  const lines: string[] = ["stateDiagram-v2"];

  // Initial state transition
  lines.push(`    [*] --> ${policy.initial}`);

  // Process all states
  for (const state of policy.states) {
    for (const rule of state.rules) {
      const target = rule.target;
      let label = "";

      if (rule.condition) {
        label = formatCondition(rule.condition);
      } else {
        label = "else";
      }

      // Escape quotes in label if necessary, though simpler is better for now.
      // Mermaid doesn't strictly require quotes for labels unless they contain special chars.
      // But adding quotes is safer for complex strings.
      // However, for simple expressions, it's often fine.
      // Let's try to keep it simple.
      
      lines.push(`    ${state.name} --> ${target} : ${label}`);
    }
  }

  // Mark terminals
  if (policy.terminals.length > 0) {
    lines.push("");
    lines.push(`    classDef terminal fill:#f96,stroke:#333,stroke-width:2px;`);
    for (const terminal of policy.terminals) {
      lines.push(`    class ${terminal} terminal`);
      // Optional: show them ending
       lines.push(`    ${terminal} --> [*]`); 
    }
  }

  return lines.join("\n");
}
