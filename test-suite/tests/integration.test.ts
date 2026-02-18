import { describe, it, expect } from "vitest";
import {
  parse,
  validateStructural,
  typeCheck,
  evaluate,
  compileSpec,
} from "@rune/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const FIXTURES = resolve(__dirname, "../fixtures");

describe("Integration: parse -> validate -> evaluate", () => {
  it("full pipeline with basic policy and basic input", () => {
    const source = readFileSync(resolve(FIXTURES, "valid/basic.rune"), "utf-8");
    const input = JSON.parse(readFileSync(resolve(FIXTURES, "inputs/basic.json"), "utf-8"));

    const ast = parse(source);
    const structural = validateStructural(ast).filter((e) => e.severity === "error");
    const types = typeCheck(ast).filter((e) => e.severity === "error");
    expect(structural).toHaveLength(0);
    expect(types).toHaveLength(0);

    const result = evaluate(ast, input);
    expect(result.terminal).toBe("reject");
    expect(result.path[0]).toBe("review");
  });

  it("full pipeline with low-risk input", () => {
    const source = readFileSync(resolve(FIXTURES, "valid/basic.rune"), "utf-8");
    const input = JSON.parse(readFileSync(resolve(FIXTURES, "inputs/low-risk.json"), "utf-8"));

    const ast = parse(source);
    const result = evaluate(ast, input);
    expect(result.terminal).toBe("approve");
  });

  it("full pipeline with escalate input", () => {
    const source = readFileSync(resolve(FIXTURES, "valid/basic.rune"), "utf-8");
    const input = JSON.parse(readFileSync(resolve(FIXTURES, "inputs/escalate.json"), "utf-8"));

    const ast = parse(source);
    const result = evaluate(ast, input);
    expect(result.terminal).toBe("approve");
    expect(result.path).toContain("escalate");
  });

  it("SOP compile -> evaluate round-trip", () => {
    const sopRaw = JSON.parse(readFileSync(resolve(FIXTURES, "spec/valid.runespec.json"), "utf-8"));
    const compiled = compileSpec(sopRaw);

    // Re-parse the generated policy
    const ast = parse(compiled.rule);
    const structural = validateStructural(ast).filter((e) => e.severity === "error");
    const types = typeCheck(ast).filter((e) => e.severity === "error");
    expect(structural).toHaveLength(0);
    expect(types).toHaveLength(0);

    // Evaluate with basic input
    const input = JSON.parse(readFileSync(resolve(FIXTURES, "inputs/basic.json"), "utf-8"));
    const result = evaluate(ast, input);
    expect(result.terminal).toBe("reject");
  });

  it("all valid fixtures parse and validate", () => {
    const validDir = resolve(FIXTURES, "valid");
    const files = ["basic.rune", "simple.rune", "string-input.rune"];

    for (const file of files) {
      const source = readFileSync(resolve(validDir, file), "utf-8");
      const ast = parse(source);
      const structural = validateStructural(ast).filter((e) => e.severity === "error");
      const types = typeCheck(ast).filter((e) => e.severity === "error");
      expect(structural, `${file} structural errors`).toHaveLength(0);
      expect(types, `${file} type errors`).toHaveLength(0);
    }
  });

  it("all invalid fixtures produce errors", () => {
    const invalidDir = resolve(FIXTURES, "invalid");
    const files = [
      "missing-else.rune",
      "duplicate-state.rune",
      "undefined-state.rune",
      "unreachable-state.rune",
      "type-mismatch.rune",
      "invalid-enum-value.rune",
      "initial-is-terminal.rune",
    ];

    for (const file of files) {
      const source = readFileSync(resolve(invalidDir, file), "utf-8");
      const ast = parse(source);
      const structural = validateStructural(ast).filter((e) => e.severity === "error");
      const types = typeCheck(ast).filter((e) => e.severity === "error");
      const allErrors = [...structural, ...types];
      expect(allErrors.length, `${file} should have errors`).toBeGreaterThan(0);
    }
  });
});
