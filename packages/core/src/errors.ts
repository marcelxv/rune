import type { RuneError } from "./types.js";

// ── Error codes ─────────────────────────────────────────────

export const RUNE_ERRORS = {
  RUNE001: "Missing version declaration",
  RUNE002: "Missing initial declaration",
  RUNE003: "Missing terminal declaration",
  RUNE004: "Missing state declaration",
  RUNE005: "State missing else clause",
  RUNE006: "Duplicate state name",
  RUNE007: "Undefined state reference",
  RUNE008: "Unreachable state",
  RUNE009: "No terminal path",
  RUNE010: "Initial state is terminal",
  RUNE011: "Undefined input reference",
  RUNE012: "Infinite loop detected",
} as const;

export const RUNE_TYPE_ERRORS = {
  RUNE101: "Type mismatch in comparison",
  RUNE102: "Invalid enum value",
  RUNE103: "Invalid operator for type",
  RUNE104: "Syntax error",
} as const;

export const SPEC_ERRORS = {
  SPEC001: "Invalid spec schema",
  SPEC002: "Spec state machine invalid",
  SPEC003: "Spec input type invalid",
  SPEC004: "Spec compilation failed",
} as const;

export const RUNE_WARNINGS = {
  RUNE_W001: "Unused enum value",
  RUNE_W002: "Pass-through state",
  RUNE_W003: "Shadowed rule",
} as const;

// ── Error builder ───────────────────────────────────────────

export function runeError(
  code: keyof typeof RUNE_ERRORS | keyof typeof RUNE_TYPE_ERRORS | keyof typeof SPEC_ERRORS,
  options?: { line?: number; column?: number; details?: string },
): RuneError {
  const allErrors = { ...RUNE_ERRORS, ...RUNE_TYPE_ERRORS, ...SPEC_ERRORS };
  return {
    code,
    severity: "error",
    message: allErrors[code],
    line: options?.line,
    column: options?.column,
    details: options?.details,
  };
}

export function runeWarning(
  code: keyof typeof RUNE_WARNINGS,
  options?: { line?: number; column?: number; details?: string },
): RuneError {
  return {
    code,
    severity: "warning",
    message: RUNE_WARNINGS[code],
    line: options?.line,
    column: options?.column,
    details: options?.details,
  };
}

// ── Error formatting ────────────────────────────────────────

export function formatError(error: RuneError): string {
  let msg = `[${error.code}] ${error.message}`;
  if (error.line !== undefined) {
    msg += ` at line ${error.line}`;
    if (error.column !== undefined) {
      msg += `:${error.column}`;
    }
  }
  if (error.details) {
    msg += ` — ${error.details}`;
  }
  return msg;
}

// ── RuneValidationError ─────────────────────────────────────

export class RuneValidationError extends Error {
  public readonly errors: RuneError[];

  constructor(errors: RuneError[]) {
    const formatted = errors.map(formatError).join("\n");
    super(formatted);
    this.name = "RuneValidationError";
    this.errors = errors;
  }
}

export class RuneParseError extends Error {
  public readonly error: RuneError;

  constructor(error: RuneError) {
    super(formatError(error));
    this.name = "RuneParseError";
    this.error = error;
  }
}

export class RuneEvalError extends Error {
  public readonly error: RuneError;

  constructor(error: RuneError) {
    super(formatError(error));
    this.name = "RuneEvalError";
    this.error = error;
  }
}
