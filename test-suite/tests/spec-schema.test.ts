import { describe, it, expect } from "vitest";
import { RuneSpecSchema } from "@rune/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const FIXTURES = resolve(__dirname, "../fixtures");

describe("SOP Schema", () => {
  it("validates a valid SOP", () => {
    const raw = JSON.parse(readFileSync(resolve(FIXTURES, "spec/valid.runespec.json"), "utf-8"));
    const result = RuneSpecSchema.safeParse(raw);
    expect(result.success).toBe(true);
  });

  it("rejects an invalid SOP (empty arrays)", () => {
    const raw = JSON.parse(readFileSync(resolve(FIXTURES, "spec/invalid-schema.runespec.json"), "utf-8"));
    const result = RuneSpecSchema.safeParse(raw);
    expect(result.success).toBe(false);
  });

  it("rejects missing required fields", () => {
    const result = RuneSpecSchema.safeParse({ name: "test" });
    expect(result.success).toBe(false);
  });

  it("validates input name format", () => {
    const result = RuneSpecSchema.safeParse({
      name: "test",
      version: "0.1",
      inputs: [{ name: "123invalid", type: "number" }],
      initial: "s",
      states: [{ name: "s", rules: [], elseTarget: "t" }],
      terminals: ["t"],
    });
    expect(result.success).toBe(false);
  });

  it("validates input type values", () => {
    const result = RuneSpecSchema.safeParse({
      name: "test",
      version: "0.1",
      inputs: [{ name: "x", type: "invalid_type" }],
      initial: "s",
      states: [{ name: "s", rules: [], elseTarget: "t" }],
      terminals: ["t"],
    });
    expect(result.success).toBe(false);
  });
});
