import { type Token, TokenType } from "../types.js";
import { runeError, RuneParseError } from "../errors.js";

const KEYWORDS: Record<string, TokenType> = {
  name: TokenType.Name,
  version: TokenType.Version,
  input: TokenType.Input,
  initial: TokenType.Initial,
  state: TokenType.State,
  terminal: TokenType.Terminal,
  when: TokenType.When,
  then: TokenType.Then,
  else: TokenType.Else,
  enum: TokenType.Enum,
  true: TokenType.True,
  false: TokenType.False,
  number: TokenType.NumberType,
  boolean: TokenType.BooleanType,
  string: TokenType.StringType,
};

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let pos = 0;
  let line = 1;
  let column = 1;

  function peek(): string {
    return source[pos] ?? "";
  }

  function advance(): string {
    const ch = source[pos] ?? "";
    pos++;
    if (ch === "\n") {
      line++;
      column = 1;
    } else {
      column++;
    }
    return ch;
  }

  function skipWhitespace(): void {
    while (pos < source.length) {
      const ch = peek();
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        advance();
      } else if (ch === "/" && source[pos + 1] === "/") {
        // Line comment
        while (pos < source.length && peek() !== "\n") {
          advance();
        }
      } else {
        break;
      }
    }
  }

  function readString(): string {
    const startLine = line;
    const startCol = column;
    advance(); // opening "
    let value = "";
    while (pos < source.length && peek() !== '"') {
      if (peek() === "\n") {
        throw new RuneParseError(
          runeError("RUNE104", { line: startLine, column: startCol, details: "Unterminated string literal" }),
        );
      }
      value += advance();
    }
    if (pos >= source.length) {
      throw new RuneParseError(
        runeError("RUNE104", { line: startLine, column: startCol, details: "Unterminated string literal" }),
      );
    }
    advance(); // closing "
    return value;
  }

  function readNumber(): string {
    let value = "";
    while (pos < source.length && /[0-9]/.test(peek())) {
      value += advance();
    }
    if (pos < source.length && peek() === "." && /[0-9]/.test(source[pos + 1] ?? "")) {
      value += advance(); // .
      while (pos < source.length && /[0-9]/.test(peek())) {
        value += advance();
      }
    }
    return value;
  }

  function readIdentifier(): string {
    let value = "";
    while (pos < source.length && /[a-zA-Z0-9_]/.test(peek())) {
      value += advance();
    }
    return value;
  }

  while (pos < source.length) {
    skipWhitespace();
    if (pos >= source.length) break;

    const startLine = line;
    const startCol = column;
    const ch = peek();

    // String literal
    if (ch === '"') {
      const value = readString();
      tokens.push({ type: TokenType.StringLiteral, value, line: startLine, column: startCol });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch)) {
      const value = readNumber();
      tokens.push({ type: TokenType.NumberLiteral, value, line: startLine, column: startCol });
      continue;
    }

    // Identifier or keyword
    if (/[a-zA-Z_]/.test(ch)) {
      const value = readIdentifier();
      const kwType = KEYWORDS[value];
      if (kwType !== undefined) {
        tokens.push({ type: kwType, value, line: startLine, column: startCol });
      } else {
        tokens.push({ type: TokenType.Identifier, value, line: startLine, column: startCol });
      }
      continue;
    }

    // Two-character operators
    if (ch === "=" && source[pos + 1] === "=") {
      advance(); advance();
      tokens.push({ type: TokenType.Eq, value: "==", line: startLine, column: startCol });
      continue;
    }
    if (ch === "!" && source[pos + 1] === "=") {
      advance(); advance();
      tokens.push({ type: TokenType.Neq, value: "!=", line: startLine, column: startCol });
      continue;
    }
    if (ch === ">" && source[pos + 1] === "=") {
      advance(); advance();
      tokens.push({ type: TokenType.Gte, value: ">=", line: startLine, column: startCol });
      continue;
    }
    if (ch === "<" && source[pos + 1] === "=") {
      advance(); advance();
      tokens.push({ type: TokenType.Lte, value: "<=", line: startLine, column: startCol });
      continue;
    }
    if (ch === "&" && source[pos + 1] === "&") {
      advance(); advance();
      tokens.push({ type: TokenType.And, value: "&&", line: startLine, column: startCol });
      continue;
    }
    if (ch === "|" && source[pos + 1] === "|") {
      advance(); advance();
      tokens.push({ type: TokenType.Or, value: "||", line: startLine, column: startCol });
      continue;
    }

    // Single-character operators and punctuation
    if (ch === ">") {
      advance();
      tokens.push({ type: TokenType.Gt, value: ">", line: startLine, column: startCol });
      continue;
    }
    if (ch === "<") {
      advance();
      tokens.push({ type: TokenType.Lt, value: "<", line: startLine, column: startCol });
      continue;
    }
    if (ch === ":") {
      advance();
      tokens.push({ type: TokenType.Colon, value: ":", line: startLine, column: startCol });
      continue;
    }
    if (ch === "(") {
      advance();
      tokens.push({ type: TokenType.LParen, value: "(", line: startLine, column: startCol });
      continue;
    }
    if (ch === ")") {
      advance();
      tokens.push({ type: TokenType.RParen, value: ")", line: startLine, column: startCol });
      continue;
    }
    if (ch === "{") {
      advance();
      tokens.push({ type: TokenType.LBrace, value: "{", line: startLine, column: startCol });
      continue;
    }
    if (ch === "}") {
      advance();
      tokens.push({ type: TokenType.RBrace, value: "}", line: startLine, column: startCol });
      continue;
    }
    if (ch === ",") {
      advance();
      tokens.push({ type: TokenType.Comma, value: ",", line: startLine, column: startCol });
      continue;
    }

    throw new RuneParseError(
      runeError("RUNE104", { line: startLine, column: startCol, details: `Unexpected character: '${ch}'` }),
    );
  }

  tokens.push({ type: TokenType.EOF, value: "", line, column });
  return tokens;
}
