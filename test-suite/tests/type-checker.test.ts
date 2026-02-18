import { describe, it, expect } from "vitest";
import { parse, typeCheck } from "@rune/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const FIXTURES = resolve(__dirname, "../fixtures");

function check(source: string) {
  const ast = parse(source);
  return typeCheck(ast);
}

describe("Type Checker", () => {
  it("returns no errors for valid policies", () => {
    const source = readFileSync(resolve(FIXTURES, "valid/basic.rune"), "utf-8");
    const errors = check(source);
    expect(errors).toHaveLength(0);
  });

  it("RUNE101: detects type mismatch (number == string)", () => {
    const source = readFileSync(resolve(FIXTURES, "invalid/type-mismatch.rune"), "utf-8");
    const errors = check(source);
    expect(errors.some((e) => e.code === "RUNE101")).toBe(true);
  });

  it("RUNE102: detects invalid enum value", () => {
    const source = readFileSync(resolve(FIXTURES, "invalid/invalid-enum-value.rune"), "utf-8");
    const errors = check(source);
    expect(errors.some((e) => e.code === "RUNE102")).toBe(true);
  });

  it("RUNE103: detects invalid operator for boolean", () => {
    const errors = check(
      `version "0.1"\ninput flag: boolean\ninitial s\nstate s {\n  when flag > true then t\n  else t\n}\nterminal t`,
    );
    expect(errors.some((e) => e.code === "RUNE103")).toBe(true);
  });

  it("RUNE103: detects invalid operator for enum", () => {
    const errors = check(
      `version "0.1"\ninput cat: enum("A", "B")\ninitial s\nstate s {\n  when cat > "A" then t\n  else t\n}\nterminal t`,
    );
    expect(errors.some((e) => e.code === "RUNE103")).toBe(true);
  });

  it("RUNE011: detects undefined input reference", () => {
    const errors = check(
      `version "0.1"\ninput score: number\ninitial s\nstate s {\n  when unknown_var > 5 then t\n  else t\n}\nterminal t`,
    );
    expect(errors.some((e) => e.code === "RUNE011")).toBe(true);
  });

  it("allows valid number comparisons", () => {
    const errors = check(
      `version "0.1"\ninput score: number\ninitial s\nstate s {\n  when score >= 50 then t\n  else t\n}\nterminal t`,
    );
    expect(errors).toHaveLength(0);
  });

  it("allows valid boolean equality", () => {
    const errors = check(
      `version "0.1"\ninput flag: boolean\ninitial s\nstate s {\n  when flag == true then t\n  else t\n}\nterminal t`,
    );
    expect(errors).toHaveLength(0);
  });

  it("allows valid enum equality", () => {
    const errors = check(
      `version "0.1"\ninput cat: enum("A", "B")\ninitial s\nstate s {\n  when cat == "A" then t\n  else t\n}\nterminal t`,
    );
    expect(errors).toHaveLength(0);
  });
});
