import { describe, it, expect } from "vitest";
import { parse, validateStructural } from "@rune/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const FIXTURES = resolve(__dirname, "../fixtures");

function lint(source: string) {
  const ast = parse(source);
  return validateStructural(ast).filter((e) => e.severity === "error");
}

function lintFile(path: string) {
  const source = readFileSync(resolve(FIXTURES, path), "utf-8");
  return lint(source);
}

describe("Structural Validator", () => {
  it("returns no errors for valid basic policy", () => {
    const errors = lintFile("valid/basic.rune");
    expect(errors).toHaveLength(0);
  });

  it("returns no errors for valid simple policy", () => {
    const errors = lintFile("valid/simple.rune");
    expect(errors).toHaveLength(0);
  });

  it("RUNE003: detects missing terminal", () => {
    const errors = lint(`version "0.1"\ninput s: number\ninitial a\nstate a {\n  when s > 1 then a\n  else a\n}`);
    expect(errors.some((e) => e.code === "RUNE003")).toBe(true);
  });

  it("RUNE004: detects missing state", () => {
    const errors = lint(`version "0.1"\ninitial a\nterminal a`);
    expect(errors.some((e) => e.code === "RUNE004")).toBe(true);
  });

  it("RUNE005: detects state missing else clause", () => {
    const errors = lintFile("invalid/missing-else.rune");
    expect(errors.some((e) => e.code === "RUNE005")).toBe(true);
  });

  it("RUNE006: detects duplicate state names", () => {
    const errors = lintFile("invalid/duplicate-state.rune");
    expect(errors.some((e) => e.code === "RUNE006")).toBe(true);
  });

  it("RUNE007: detects undefined state references", () => {
    const errors = lintFile("invalid/undefined-state.rune");
    expect(errors.some((e) => e.code === "RUNE007")).toBe(true);
  });

  it("RUNE008: detects unreachable states", () => {
    const errors = lintFile("invalid/unreachable-state.rune");
    expect(errors.some((e) => e.code === "RUNE008")).toBe(true);
  });

  it("RUNE009: detects no terminal path", () => {
    const errors = lint(
      `version "0.1"\ninput s: number\ninitial a\nstate a {\n  when s > 1 then b\n  else b\n}\nstate b {\n  when s > 1 then a\n  else a\n}\nterminal c`,
    );
    expect(errors.some((e) => e.code === "RUNE009")).toBe(true);
  });

  it("RUNE010: detects initial state is terminal", () => {
    const errors = lintFile("invalid/initial-is-terminal.rune");
    expect(errors.some((e) => e.code === "RUNE010")).toBe(true);
  });
});
