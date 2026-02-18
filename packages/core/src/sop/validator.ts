import type { RuneSpec, RuneError } from "../types.js";
import { runeError } from "../errors.js";

export function validateSpec(spec: RuneSpec): RuneError[] {
  const errors: RuneError[] = [];

  const stateNames = new Set(spec.states.map((s) => s.name));
  const terminalNames = new Set(spec.terminals);
  const allNames = new Set([...stateNames, ...terminalNames]);

  // SPEC002: State machine structural checks
  if (!stateNames.has(spec.initial) && !terminalNames.has(spec.initial)) {
    errors.push(runeError("SPEC002", { details: `Initial state '${spec.initial}' is not declared` }));
  }

  if (terminalNames.has(spec.initial)) {
    errors.push(runeError("SPEC002", { details: `Initial state '${spec.initial}' cannot be a terminal` }));
  }

  for (const state of spec.states) {
    if (!allNames.has(state.elseTarget)) {
      errors.push(runeError("SPEC002", { details: `Else target '${state.elseTarget}' in state '${state.name}' is not declared` }));
    }
    for (const rule of state.rules) {
      if (!allNames.has(rule.target)) {
        errors.push(runeError("SPEC002", { details: `Rule target '${rule.target}' in state '${state.name}' is not declared` }));
      }
    }
  }

  // SPEC003: Input type validation
  for (const input of spec.inputs) {
    if (input.type === "enum" && (!input.enumValues || input.enumValues.length === 0)) {
      errors.push(runeError("SPEC003", { details: `Input '${input.name}' is enum type but has no enumValues` }));
    }
  }

  return errors;
}
