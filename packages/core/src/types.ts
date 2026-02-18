// ── Token types ─────────────────────────────────────────────

export enum TokenType {
  // Keywords
  Name = "Name",
  Version = "Version",
  Input = "Input",
  Initial = "Initial",
  State = "State",
  Terminal = "Terminal",
  When = "When",
  Then = "Then",
  Else = "Else",
  Enum = "Enum",
  True = "True",
  False = "False",

  // Types
  NumberType = "NumberType",
  BooleanType = "BooleanType",
  StringType = "StringType",

  // Literals
  Identifier = "Identifier",
  NumberLiteral = "NumberLiteral",
  StringLiteral = "StringLiteral",

  // Operators
  Eq = "Eq",           // ==
  Neq = "Neq",         // !=
  Gt = "Gt",           // >
  Gte = "Gte",         // >=
  Lt = "Lt",           // <
  Lte = "Lte",         // <=
  And = "And",         // &&
  Or = "Or",           // ||

  // Punctuation
  Colon = "Colon",
  LParen = "LParen",
  RParen = "RParen",
  LBrace = "LBrace",
  RBrace = "RBrace",
  Comma = "Comma",

  // Special
  EOF = "EOF",
}

export interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

// ── AST nodes ───────────────────────────────────────────────

export type InputType = "number" | "boolean" | "string" | "enum";

export interface InputNode {
  kind: "Input";
  name: string;
  type: InputType;
  enumValues?: string[];
  line: number;
  column: number;
}

export interface ConditionNode {
  kind: "Or" | "And" | "Comparison" | "Identifier" | "NumberLiteral" | "BooleanLiteral" | "StringLiteral" | "Group";
}

export interface OrNode extends ConditionNode {
  kind: "Or";
  left: ExprNode;
  right: ExprNode;
}

export interface AndNode extends ConditionNode {
  kind: "And";
  left: ExprNode;
  right: ExprNode;
}

export type ComparisonOp = "==" | "!=" | ">" | ">=" | "<" | "<=";

export interface ComparisonNode extends ConditionNode {
  kind: "Comparison";
  left: ExprNode;
  op: ComparisonOp;
  right: ExprNode;
}

export interface IdentifierNode extends ConditionNode {
  kind: "Identifier";
  name: string;
}

export interface NumberLiteralNode extends ConditionNode {
  kind: "NumberLiteral";
  value: number;
}

export interface BooleanLiteralNode extends ConditionNode {
  kind: "BooleanLiteral";
  value: boolean;
}

export interface StringLiteralNode extends ConditionNode {
  kind: "StringLiteral";
  value: string;
}

export interface GroupNode extends ConditionNode {
  kind: "Group";
  expr: ExprNode;
}

export type ExprNode =
  | OrNode
  | AndNode
  | ComparisonNode
  | IdentifierNode
  | NumberLiteralNode
  | BooleanLiteralNode
  | StringLiteralNode
  | GroupNode;

export interface RuleNode {
  kind: "WhenRule" | "ElseRule";
  condition: ExprNode | null; // null for else
  target: string;
  line: number;
  column: number;
}

export interface StateNode {
  kind: "State";
  name: string;
  rules: RuleNode[];
  line: number;
  column: number;
}

export interface PolicyNode {
  kind: "Policy";
  name: string;
  version: string;
  inputs: InputNode[];
  initial: string;
  states: StateNode[];
  terminals: string[];
}

// ── Evaluation types ────────────────────────────────────────

export interface EvalInput {
  [key: string]: number | boolean | string;
}

export interface EvalResult {
  terminal: string;
  path: string[];
  steps: number;
}

// ── Error types ─────────────────────────────────────────────

export interface RuneError {
  code: string;
  message: string;
  severity: "error" | "warning";
  line?: number;
  column?: number;
  details?: string;
}

// ── Spec types ──────────────────────────────────────────────

export interface RuneSpecInput {
  name: string;
  type: "number" | "boolean" | "string" | "enum";
  enumValues?: string[];
  description?: string;
}

export interface RuneSpecRule {
  condition: string;
  target: string;
}

export interface RuneSpecState {
  name: string;
  rules: RuneSpecRule[];
  elseTarget: string;
}

export interface RuneSpec {
  name: string;
  version: string;
  description?: string;
  inputs: RuneSpecInput[];
  initial: string;
  states: RuneSpecState[];
  terminals: string[];
}

export interface SpecCompileResult {
  rule: string;
  ast: PolicyNode;
}
