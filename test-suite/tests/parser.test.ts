import { describe, it, expect } from "vitest";
import { tokenize, parse, RuneParseError } from "@rune/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const FIXTURES = resolve(__dirname, "../fixtures");

describe("Lexer", () => {
  it("tokenizes a simple policy", () => {
    const tokens = tokenize('version "0.1"');
    expect(tokens.length).toBe(3); // Version, StringLiteral, EOF
    expect(tokens[0]!.type).toBe("Version");
    expect(tokens[1]!.type).toBe("StringLiteral");
    expect(tokens[1]!.value).toBe("0.1");
  });

  it("tokenizes operators", () => {
    const tokens = tokenize("== != > >= < <= && ||");
    const types = tokens.filter((t) => t.type !== "EOF").map((t) => t.type);
    expect(types).toEqual(["Eq", "Neq", "Gt", "Gte", "Lt", "Lte", "And", "Or"]);
  });

  it("tokenizes numbers", () => {
    const tokens = tokenize("42 3.14");
    expect(tokens[0]!.value).toBe("42");
    expect(tokens[1]!.value).toBe("3.14");
  });

  it("tokenizes keywords", () => {
    const tokens = tokenize("version input initial state terminal when then else enum true false number boolean string");
    const types = tokens.filter((t) => t.type !== "EOF").map((t) => t.type);
    expect(types).toEqual([
      "Version", "Input", "Initial", "State", "Terminal",
      "When", "Then", "Else", "Enum", "True", "False",
      "NumberType", "BooleanType", "StringType",
    ]);
  });

  it("skips line comments", () => {
    const tokens = tokenize('version "0.1" // this is a comment\ninitial review');
    const types = tokens.filter((t) => t.type !== "EOF").map((t) => t.type);
    expect(types).toEqual(["Version", "StringLiteral", "Initial", "Identifier"]);
  });

  it("throws on unterminated string", () => {
    expect(() => tokenize('"hello')).toThrow(RuneParseError);
  });

  it("throws on unexpected character", () => {
    expect(() => tokenize("@")).toThrow(RuneParseError);
  });

  it("tracks line and column", () => {
    const tokens = tokenize("version\n  \"0.1\"");
    expect(tokens[0]!.line).toBe(1);
    expect(tokens[0]!.column).toBe(1);
    expect(tokens[1]!.line).toBe(2);
    expect(tokens[1]!.column).toBe(3);
  });
});

describe("Parser", () => {
  it("parses a simple policy", () => {
    const source = readFileSync(resolve(FIXTURES, "valid/simple.rune"), "utf-8");
    const ast = parse(source);
    expect(ast.kind).toBe("Policy");
    expect(ast.version).toBe("0.1");
    expect(ast.inputs).toHaveLength(1);
    expect(ast.inputs[0]!.name).toBe("score");
    expect(ast.inputs[0]!.type).toBe("number");
    expect(ast.initial).toBe("check");
    expect(ast.states).toHaveLength(1);
    expect(ast.terminals).toEqual(["pass", "fail"]);
  });

  it("parses the basic policy with all features", () => {
    const source = readFileSync(resolve(FIXTURES, "valid/basic.rune"), "utf-8");
    const ast = parse(source);
    expect(ast.version).toBe("0.1");
    expect(ast.inputs).toHaveLength(3);
    expect(ast.inputs[2]!.type).toBe("enum");
    expect(ast.inputs[2]!.enumValues).toEqual(["A", "B", "C"]);
    expect(ast.initial).toBe("review");
    expect(ast.states).toHaveLength(3);
    expect(ast.terminals).toEqual(["approve", "reject"]);
  });

  it("parses compound conditions with && and ||", () => {
    const source = readFileSync(resolve(FIXTURES, "valid/basic.rune"), "utf-8");
    const ast = parse(source);
    const reviewState = ast.states.find((s) => s.name === "review")!;
    const firstRule = reviewState.rules[0]!;
    expect(firstRule.condition!.kind).toBe("And");
  });

  it("parses grouped expressions", () => {
    const source = `version "0.1"
input a: number
input b: boolean
initial s
state s {
  when (a > 1) || b == true then t
  else t
}
terminal t`;
    const ast = parse(source);
    const rule = ast.states[0]!.rules[0]!;
    expect(rule.condition!.kind).toBe("Or");
  });

  it("throws on missing version", () => {
    expect(() => parse("input x: number")).toThrow(RuneParseError);
  });

  it("throws on invalid syntax", () => {
    expect(() => parse('version "0.1"\ninvalid_keyword')).toThrow(RuneParseError);
  });

  it("parses string input types", () => {
    const source = readFileSync(resolve(FIXTURES, "valid/string-input.rune"), "utf-8");
    const ast = parse(source);
    expect(ast.inputs[0]!.type).toBe("string");
  });
});
