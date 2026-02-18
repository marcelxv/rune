import { describe, it, expect } from "vitest";
import { parse, evaluate, RuneEvalError } from "@rune/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const FIXTURES = resolve(__dirname, "../fixtures");

function evalPolicy(policyPath: string, input: Record<string, number | boolean | string>) {
  const source = readFileSync(resolve(FIXTURES, policyPath), "utf-8");
  const ast = parse(source);
  return evaluate(ast, input);
}

describe("Evaluator", () => {
  it("evaluates basic policy — high risk, no docs => reject", () => {
    const result = evalPolicy("valid/basic.rune", {
      risk_score: 85,
      has_documentation: false,
      category: "B",
    });
    expect(result.terminal).toBe("reject");
    expect(result.path).toEqual(["review", "reject"]);
  });

  it("evaluates basic policy — low risk => approve", () => {
    const result = evalPolicy("valid/basic.rune", {
      risk_score: 20,
      has_documentation: true,
      category: "B",
    });
    expect(result.terminal).toBe("approve");
    expect(result.path).toEqual(["review", "approve"]);
  });

  it("evaluates basic policy — category A => escalate => approve", () => {
    const result = evalPolicy("valid/basic.rune", {
      risk_score: 50,
      has_documentation: true,
      category: "A",
    });
    expect(result.terminal).toBe("approve");
    expect(result.path).toEqual(["review", "escalate", "approve"]);
  });

  it("evaluates basic policy — medium risk, no docs => manual_review => reject", () => {
    const result = evalPolicy("valid/basic.rune", {
      risk_score: 50,
      has_documentation: false,
      category: "B",
    });
    expect(result.terminal).toBe("reject");
    expect(result.path).toEqual(["review", "manual_review", "reject"]);
  });

  it("evaluates simple policy — above threshold", () => {
    const result = evalPolicy("valid/simple.rune", { score: 75 });
    expect(result.terminal).toBe("pass");
    expect(result.steps).toBe(2);
  });

  it("evaluates simple policy — below threshold", () => {
    const result = evalPolicy("valid/simple.rune", { score: 25 });
    expect(result.terminal).toBe("fail");
  });

  it("evaluates simple policy — at threshold (50 is not > 50)", () => {
    const result = evalPolicy("valid/simple.rune", { score: 50 });
    expect(result.terminal).toBe("fail");
  });

  it("detects infinite loop (RUNE012)", () => {
    const source = `version "0.1"
input x: number
initial a
state a {
  when x > 0 then b
  else b
}
state b {
  when x > 0 then a
  else a
}
terminal c`;
    const ast = parse(source);
    expect(() => evaluate(ast, { x: 1 })).toThrow(RuneEvalError);
  });

  it("throws on undefined input (RUNE011)", () => {
    expect(() => evalPolicy("valid/simple.rune", {})).toThrow(RuneEvalError);
  });

  it("handles string comparisons", () => {
    const result = evalPolicy("valid/string-input.rune", {
      name: "admin",
      active: true,
    });
    expect(result.terminal).toBe("allow");
  });

  it("handles string inequality", () => {
    const result = evalPolicy("valid/string-input.rune", {
      name: "user",
      active: false,
    });
    expect(result.terminal).toBe("deny");
    expect(result.path).toEqual(["check", "review", "deny"]);
  });
});
