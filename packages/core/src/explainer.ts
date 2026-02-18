import {
  PolicyNode,
  ExprNode,
  ComparisonOp,
  EvalInput,
} from "./types.js";

type Language = "en" | "pt";

const TRANSLATIONS = {
  en: {
    input: "Input",
    initial: "Initial state",
    state: "State",
    terminal: "Terminal",
    when: "when",
    then: "then",
    else: "otherwise",
    and: "and",
    or: "or",
    equals: "is",
    notEquals: "is not",
    greater: "is greater than",
    greaterEq: "is greater than or equal to",
    less: "is less than",
    lessEq: "is less than or equal to",
    transition: "transition to",
    policyFor: "Policy for",
    version: "Version",
    inputs: "Inputs",
    logic: "Logic",
    terminals: "Terminals",
    since: "Since",
    executionTrace: "Execution Trace",
    pass: "pass",
    fail: "fail",
  },
  pt: {
    input: "Entrada",
    initial: "Estado inicial",
    state: "Estado",
    terminal: "Terminal",
    when: "quando",
    then: "então",
    else: "caso contrário",
    and: "e",
    or: "ou",
    equals: "é",
    notEquals: "não é",
    greater: "for maior que",
    greaterEq: "for maior ou igual a",
    less: "for menor que",
    lessEq: "for menor ou igual a",
    transition: "ir para",
    policyFor: "Política",
    version: "Versão",
    inputs: "Entradas",
    logic: "Lógica",
    terminals: "Terminais",
    since: "Visto que",
    executionTrace: "Rastro de Execução",
    pass: "passou",
    fail: "falhou",
  },
};

function getOpText(op: ComparisonOp, lang: Language): string {
  const t = TRANSLATIONS[lang];
  switch (op) {
    case "==":
      return t.equals;
    case "!=":
      return t.notEquals;
    case ">":
      return t.greater;
    case ">=":
      return t.greaterEq;
    case "<":
      return t.less;
    case "<=":
      return t.lessEq;
  }
}

function explainExpr(expr: ExprNode, lang: Language): string {
  const t = TRANSLATIONS[lang];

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
      return `${explainExpr(expr.left, lang)} ${getOpText(expr.op, lang)} ${explainExpr(
        expr.right,
        lang
      )}`;
    case "And":
      return `${explainExpr(expr.left, lang)} ${t.and} ${explainExpr(expr.right, lang)}`;
    case "Or":
      return `${explainExpr(expr.left, lang)} ${t.or} ${explainExpr(expr.right, lang)}`;
    case "Group":
      return `(${explainExpr(expr.expr, lang)})`;
  }
}

function resolveValue(expr: ExprNode, input: EvalInput): number | boolean | string | undefined {
  switch (expr.kind) {
    case "Identifier":
      return input[expr.name];
    case "NumberLiteral":
      return expr.value;
    case "BooleanLiteral":
      return expr.value;
    case "StringLiteral":
      return expr.value;
    case "Group":
      return resolveValue(expr.expr, input);
    default:
      return undefined;
  }
}

function explainExprWithValues(expr: ExprNode, input: EvalInput, lang: Language): string {
  const t = TRANSLATIONS[lang];

  switch (expr.kind) {
    case "Identifier": {
      const val = input[expr.name];
      return val !== undefined ? `${expr.name} (${val})` : expr.name;
    }
    case "NumberLiteral":
      return String(expr.value);
    case "BooleanLiteral":
      return String(expr.value);
    case "StringLiteral":
      return `"${expr.value}"`;
    case "Comparison":
      return `${explainExprWithValues(expr.left, input, lang)} ${getOpText(expr.op, lang)} ${explainExprWithValues(
        expr.right,
        input,
        lang
      )}`;
    case "And":
      return `${explainExprWithValues(expr.left, input, lang)} ${t.and} ${explainExprWithValues(expr.right, input, lang)}`;
    case "Or":
      return `${explainExprWithValues(expr.left, input, lang)} ${t.or} ${explainExprWithValues(expr.right, input, lang)}`;
    case "Group":
      return `(${explainExprWithValues(expr.expr, input, lang)})`;
  }
}

// Simple evaluator for condition to check truthiness during trace
function evaluateCondition(expr: ExprNode, input: EvalInput): boolean {
  try {
     switch (expr.kind) {
    case "Or":
      return evaluateCondition(expr.left, input) || evaluateCondition(expr.right, input);

    case "And":
      return evaluateCondition(expr.left, input) && evaluateCondition(expr.right, input);

    case "Comparison": {
      const left = resolveValue(expr.left, input);
      const right = resolveValue(expr.right, input);
      if (left === undefined || right === undefined) return false;
      switch (expr.op) {
        case "==": return left === right;
        case "!=": return left !== right;
        case ">":  return (left as number) > (right as number);
        case ">=": return (left as number) >= (right as number);
        case "<":  return (left as number) < (right as number);
        case "<=": return (left as number) <= (right as number);
      }
      return false;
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
  } catch {
    return false;
  }
  return false;
}

export function explainPolicy(ast: PolicyNode, lang: Language = "en"): string {
  const t = TRANSLATIONS[lang];
  const lines: string[] = [];

  // Metadata
  if (ast.name) {
    lines.push(`${t.policyFor}: ${ast.name}`);
  }
  lines.push(`${t.version}: ${ast.version}`);
  lines.push("");

  // Inputs
  if (ast.inputs.length > 0) {
    lines.push(`${t.inputs}:`);
    for (const input of ast.inputs) {
      lines.push(`- ${input.name} (${input.type})`);
    }
    lines.push("");
  }

  // Initial State
  lines.push(`${t.initial}: ${ast.initial}`);
  lines.push("");

  // States Logic
  lines.push(`${t.logic}:`);
  for (const state of ast.states) {
    lines.push(`${t.state} "${state.name}":`);
    for (const rule of state.rules) {
      if (rule.kind === "WhenRule" && rule.condition) {
        lines.push(
          `  - ${t.when} ${explainExpr(rule.condition, lang)}, ${t.then} ${
            t.transition
          } ${rule.target}`
        );
      } else {
        lines.push(`  - ${t.else}, ${t.transition} ${rule.target}`);
      }
    }
    lines.push("");
  }

  // Terminals
  if (ast.terminals.length > 0) {
    lines.push(`${t.terminals}: ${ast.terminals.join(", ")}`);
  }

  return lines.join("\n");
}

export function explainEvaluation(policy: PolicyNode, input: EvalInput, lang: Language = "en"): string {
  const t = TRANSLATIONS[lang];
  const lines: string[] = [];
  const terminalSet = new Set(policy.terminals);
  const stateMap = new Map(policy.states.map((s) => [s.name, s]));

  // Metadata
  if (policy.name) {
    lines.push(`${t.policyFor}: ${policy.name}`);
  }
  lines.push(`${t.version}: ${policy.version}`);
  lines.push("");

  let currentState = policy.initial;
  const visited = new Set<string>();

  lines.push(t.executionTrace + ":");

  while (!terminalSet.has(currentState)) {
    if (visited.has(currentState)) {
       lines.push(`Error: Loop detected at state '${currentState}'`);
       break;
    }
    visited.add(currentState);

    const state = stateMap.get(currentState);
    if (!state) {
       lines.push(`Error: State '${currentState}' not found`);
       break;
    }

    let nextState: string | null = null;
    let matchedRuleExplanation = "";

    for (const rule of state.rules) {
      if (rule.kind === "ElseRule") {
        nextState = rule.target;
        matchedRuleExplanation = `${t.since} ${t.else} (${t.state} ${currentState}), ${t.transition} ${rule.target}`;
        break;
      }
      if (rule.condition && evaluateCondition(rule.condition, input)) {
        nextState = rule.target;
        matchedRuleExplanation = `${t.since} ${explainExprWithValues(rule.condition, input, lang)}, ${t.then} ${t.transition} ${rule.target}`;
        break;
      }
    }

    if (nextState) {
      lines.push(matchedRuleExplanation);
      currentState = nextState;
    } else {
       lines.push(`Error: No rule matched in state '${currentState}'`);
       break;
    }
  }

  if (terminalSet.has(currentState)) {
      lines.push(`${t.terminal}: ${currentState}`);
  }

  return lines.join("\n");
}
