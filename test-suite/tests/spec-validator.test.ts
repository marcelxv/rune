import { describe, it, expect } from "vitest";
import { validateSpec } from "@rune/core";
import type { RuneSpec } from "@rune/core";

describe("SOP Validator", () => {
  it("returns no errors for valid SOP", () => {
    const sop: RuneSpec = {
      name: "test",
      version: "0.1",
      inputs: [{ name: "score", type: "number" }],
      initial: "check",
      states: [
        { name: "check", rules: [{ condition: "score > 50", target: "pass" }], elseTarget: "fail" },
      ],
      terminals: ["pass", "fail"],
    };
    expect(validateSpec(sop)).toHaveLength(0);
  });

  it("SOP002: detects undefined initial state", () => {
    const sop: RuneSpec = {
      name: "test",
      version: "0.1",
      inputs: [{ name: "score", type: "number" }],
      initial: "nonexistent",
      states: [
        { name: "check", rules: [], elseTarget: "done" },
      ],
      terminals: ["done"],
    };
    const errors = validateSpec(sop);
    expect(errors.some((e: { code: string }) => e.code === "SPEC002")).toBe(true);
  });

  it("SOP002: detects initial state as terminal", () => {
    const sop: RuneSpec = {
      name: "test",
      version: "0.1",
      inputs: [{ name: "score", type: "number" }],
      initial: "done",
      states: [
        { name: "check", rules: [], elseTarget: "done" },
      ],
      terminals: ["done"],
    };
    const errors = validateSpec(sop);
    expect(errors.some((e: { code: string }) => e.code === "SPEC002")).toBe(true);
  });

  it("SOP002: detects undefined rule target", () => {
    const sop: RuneSpec = {
      name: "test",
      version: "0.1",
      inputs: [{ name: "score", type: "number" }],
      initial: "check",
      states: [
        { name: "check", rules: [{ condition: "score > 50", target: "nowhere" }], elseTarget: "done" },
      ],
      terminals: ["done"],
    };
    const errors = validateSpec(sop);
    expect(errors.some((e: { code: string }) => e.code === "SPEC002")).toBe(true);
  });

  it("SOP003: detects enum without values", () => {
    const sop: RuneSpec = {
      name: "test",
      version: "0.1",
      inputs: [{ name: "cat", type: "enum" }],
      initial: "check",
      states: [
        { name: "check", rules: [], elseTarget: "done" },
      ],
      terminals: ["done"],
    };
    const errors = validateSpec(sop);
    expect(errors.some((e: { code: string }) => e.code === "SPEC003")).toBe(true);
  });
});
