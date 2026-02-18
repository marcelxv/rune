import {
  type Token,
  TokenType,
  type PolicyNode,
  type InputNode,
  type InputType,
  type StateNode,
  type RuleNode,
  type ExprNode,
  type ComparisonOp,
} from "../types.js";
import { runeError, RuneParseError } from "../errors.js";
import { tokenize } from "./lexer.js";

class Parser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: TokenType.EOF, value: "", line: 0, column: 0 };
  }

  private advance(): Token {
    const token = this.peek();
    this.pos++;
    return token;
  }

  private expect(type: TokenType, context?: string): Token {
    const token = this.peek();
    if (token.type !== type) {
      throw new RuneParseError(
        runeError("RUNE104", {
          line: token.line,
          column: token.column,
          details: `Expected ${type}${context ? ` (${context})` : ""}, got ${token.type} '${token.value}'`,
        }),
      );
    }
    return this.advance();
  }

  private expectIdentifier(context?: string): Token {
    // Allow the `name` keyword to be used as an identifier (e.g. `input name: string`)
    if (this.peek().type === TokenType.Name) {
      return this.advance();
    }
    return this.expect(TokenType.Identifier, context);
  }

  // ── Top-level parsing ───────────────────────────────────

  parse(): PolicyNode {
    const name = this.parseName();
    const version = this.parseVersion();
    const inputs: InputNode[] = [];
    while (this.peek().type === TokenType.Input) {
      inputs.push(this.parseInput());
    }
    const initial = this.parseInitial();
    const states: StateNode[] = [];
    while (this.peek().type === TokenType.State) {
      states.push(this.parseState());
    }
    const terminals: string[] = [];
    while (this.peek().type === TokenType.Terminal) {
      terminals.push(this.parseTerminal());
    }
    this.expect(TokenType.EOF);
    return { kind: "Policy", name, version, inputs, initial, states, terminals };
  }

  private parseName(): string {
    if (this.peek().type === TokenType.Name) {
      this.expect(TokenType.Name);
      const tok = this.expect(TokenType.StringLiteral, "policy name");
      return tok.value;
    }
    // Default or empty if not present, but user requested it. 
    // To make it backward compatible, maybe optional? 
    // But user said "I feel need of name of policy on .rune file".
    // I will make it optional for now to not break existing policies immediately, 
    // or provide a default if missing.
    // Let's make it optional in grammar but default to "" in AST if missing.
    return "";
  }

  private parseVersion(): string {
    this.expect(TokenType.Version);
    const tok = this.expect(TokenType.StringLiteral, "version string");
    return tok.value;
  }

  private parseInput(): InputNode {
    const startTok = this.expect(TokenType.Input);
    const nameTok = this.expectIdentifier("input name");
    this.expect(TokenType.Colon);

    let type: InputType;
    let enumValues: string[] | undefined;

    const typeTok = this.peek();
    if (typeTok.type === TokenType.NumberType) {
      this.advance();
      type = "number";
    } else if (typeTok.type === TokenType.BooleanType) {
      this.advance();
      type = "boolean";
    } else if (typeTok.type === TokenType.StringType) {
      this.advance();
      type = "string";
    } else if (typeTok.type === TokenType.Enum) {
      this.advance();
      type = "enum";
      this.expect(TokenType.LParen);
      enumValues = [];
      enumValues.push(this.expect(TokenType.StringLiteral, "enum value").value);
      while (this.peek().type === TokenType.Comma) {
        this.advance();
        enumValues.push(this.expect(TokenType.StringLiteral, "enum value").value);
      }
      this.expect(TokenType.RParen);
    } else {
      throw new RuneParseError(
        runeError("RUNE104", {
          line: typeTok.line,
          column: typeTok.column,
          details: `Expected type (number, boolean, string, enum), got '${typeTok.value}'`,
        }),
      );
    }

    return { kind: "Input", name: nameTok.value, type, enumValues, line: startTok.line, column: startTok.column };
  }

  private parseInitial(): string {
    this.expect(TokenType.Initial);
    return this.expectIdentifier("initial state name").value;
  }

  private parseState(): StateNode {
    const startTok = this.expect(TokenType.State);
    const nameTok = this.expectIdentifier("state name");
    this.expect(TokenType.LBrace);

    const rules: RuleNode[] = [];
    while (this.peek().type !== TokenType.RBrace) {
      rules.push(this.parseRule());
    }
    this.expect(TokenType.RBrace);

    return { kind: "State", name: nameTok.value, rules, line: startTok.line, column: startTok.column };
  }

  private parseRule(): RuleNode {
    const tok = this.peek();
    if (tok.type === TokenType.When) {
      return this.parseWhenRule();
    }
    if (tok.type === TokenType.Else) {
      return this.parseElseRule();
    }
    throw new RuneParseError(
      runeError("RUNE104", {
        line: tok.line,
        column: tok.column,
        details: `Expected 'when' or 'else', got '${tok.value}'`,
      }),
    );
  }

  private parseWhenRule(): RuleNode {
    const startTok = this.expect(TokenType.When);
    const condition = this.parseExpr();
    this.expect(TokenType.Then);
    const target = this.expectIdentifier("target state").value;
    return { kind: "WhenRule", condition, target, line: startTok.line, column: startTok.column };
  }

  private parseElseRule(): RuleNode {
    const startTok = this.expect(TokenType.Else);
    const target = this.expectIdentifier("target state").value;
    return { kind: "ElseRule", condition: null, target, line: startTok.line, column: startTok.column };
  }

  private parseTerminal(): string {
    this.expect(TokenType.Terminal);
    return this.expectIdentifier("terminal state name").value;
  }

  // ── Expression parsing (precedence climbing) ────────────

  private parseExpr(): ExprNode {
    return this.parseOr();
  }

  private parseOr(): ExprNode {
    let left = this.parseAnd();
    while (this.peek().type === TokenType.Or) {
      this.advance();
      const right = this.parseAnd();
      left = { kind: "Or", left, right };
    }
    return left;
  }

  private parseAnd(): ExprNode {
    let left = this.parseComparison();
    while (this.peek().type === TokenType.And) {
      this.advance();
      const right = this.parseComparison();
      left = { kind: "And", left, right };
    }
    return left;
  }

  private parseComparison(): ExprNode {
    const left = this.parsePrimary();
    const tok = this.peek();
    if (
      tok.type === TokenType.Eq ||
      tok.type === TokenType.Neq ||
      tok.type === TokenType.Gt ||
      tok.type === TokenType.Gte ||
      tok.type === TokenType.Lt ||
      tok.type === TokenType.Lte
    ) {
      const op = this.advance().value as ComparisonOp;
      const right = this.parsePrimary();
      return { kind: "Comparison", left, op, right };
    }
    return left;
  }

  private parsePrimary(): ExprNode {
    const tok = this.peek();

    if (tok.type === TokenType.Identifier || tok.type === TokenType.Name) {
      this.advance();
      return { kind: "Identifier", name: tok.value };
    }

    if (tok.type === TokenType.NumberLiteral) {
      this.advance();
      return { kind: "NumberLiteral", value: Number(tok.value) };
    }

    if (tok.type === TokenType.True) {
      this.advance();
      return { kind: "BooleanLiteral", value: true };
    }

    if (tok.type === TokenType.False) {
      this.advance();
      return { kind: "BooleanLiteral", value: false };
    }

    if (tok.type === TokenType.StringLiteral) {
      this.advance();
      return { kind: "StringLiteral", value: tok.value };
    }

    if (tok.type === TokenType.LParen) {
      this.advance();
      const expr = this.parseExpr();
      this.expect(TokenType.RParen);
      return { kind: "Group", expr };
    }

    throw new RuneParseError(
      runeError("RUNE104", {
        line: tok.line,
        column: tok.column,
        details: `Expected expression, got '${tok.value}'`,
      }),
    );
  }
}

export function parse(source: string): PolicyNode {
  const tokens = tokenize(source);
  const parser = new Parser(tokens);
  return parser.parse();
}
