import { describe, it, expect } from "vitest";
import { compileSpec, RuneValidationError } from "@rune/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const FIXTURES = resolve(__dirname, "../fixtures");

describe("SOP Compiler", () => {
  it("compiles a valid SOP to policy and AST", () => {
    const raw = JSON.parse(readFileSync(resolve(FIXTURES, "spec/valid.runespec.json"), "utf-8"));
    const result = compileSpec(raw);

    expect(result.rule).toContain('version "0.1"');
    expect(result.rule).toContain("initial review");
    expect(result.rule).toContain("terminal approve");
    expect(result.rule).toContain("terminal reject");
    expect(result.ast.kind).toBe("Policy");
    expect(result.ast.states).toHaveLength(3);
  });

  it("generates valid .rune policy text", () => {
    const raw = JSON.parse(readFileSync(resolve(FIXTURES, "spec/valid.runespec.json"), "utf-8"));
    const result = compileSpec(raw);

    // The generated policy should contain all the expected sections
    expect(result.rule).toContain("input risk_score: number");
    expect(result.rule).toContain("input has_documentation: boolean");
    expect(result.rule).toContain('input category: enum("A", "B", "C")');
    expect(result.rule).toContain("state review {");
    expect(result.rule).toContain("state escalate {");
    expect(result.rule).toContain("state manual_review {");
  });

  it("throws on invalid schema", () => {
    expect(() => compileSpec({ name: "bad" })).toThrow(RuneValidationError);
  });

  it("throws on invalid state machine", () => {
    const raw = JSON.parse(readFileSync(resolve(FIXTURES, "spec/invalid-state-machine.runespec.json"), "utf-8"));
    expect(() => compileSpec(raw)).toThrow(RuneValidationError);
  });

  it("compiles a minimal SOP", () => {
    const sop = {
      name: "minimal",
      version: "0.1",
      inputs: [{ name: "score", type: "number" }],
      initial: "check",
      states: [
        {
          name: "check",
          rules: [{ condition: "score > 50", target: "pass" }],
          elseTarget: "fail",
        },
      ],
      terminals: ["pass", "fail"],
    };

    const result = compileSpec(sop);
    expect(result.ast.states).toHaveLength(1);
    expect(result.ast.terminals).toEqual(["pass", "fail"]);
  });
});
