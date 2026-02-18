import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, basename, extname, join } from "node:path";
import {
  parse,
  validateStructural,
  typeCheck,
  formatError,
  evaluate,
  RuneParseError,
} from "@rune/core";
import type { PolicyNode, InputNode, ExprNode, ComparisonOp, EvalInput } from "@rune/core";
import { Command } from "commander";
import { printError, printBoxed, theme } from "../ui.js";

// ── Constraint types ──────────────────────────────────────────────────────────

type Constraint =
  | { kind: "eq";  name: string; value: boolean | number | string }
  | { kind: "neq"; name: string; value: boolean | number | string }
  | { kind: "gt";  name: string; value: number }
  | { kind: "gte"; name: string; value: number }
  | { kind: "lt";  name: string; value: number }
  | { kind: "lte"; name: string; value: number };

type InputValues = Record<string, boolean | number | string>;

export interface TestCase {
  case: number;
  kind: "path" | "boundary";
  description: string;
  expected: string;
  path: string[];
  inputs: InputValues;
}

// ── Constraint extraction ─────────────────────────────────────────────────────

const NEGATED_OP: Record<string, ComparisonOp> = {
  "==": "!=", "!=": "==", ">": "<=", ">=": "<", "<": ">=", "<=": ">",
};

function extractConstraints(expr: ExprNode, positive: boolean): Constraint[] {
  switch (expr.kind) {
    case "And":
      // positive: both sides must be true
      // negative: one side false is enough — negate left (simpler satisfiable choice)
      return positive
        ? [...extractConstraints(expr.left, true), ...extractConstraints(expr.right, true)]
        : extractConstraints(expr.left, false);

    case "Or":
      // positive: one side true — satisfy left
      // negative: both sides must be false
      return positive
        ? extractConstraints(expr.left, true)
        : [...extractConstraints(expr.left, false), ...extractConstraints(expr.right, false)];

    case "Group":
      return extractConstraints(expr.expr, positive);

    case "Comparison": {
      if (expr.left.kind !== "Identifier") return [];
      const name = expr.left.name;
      let op = expr.op as ComparisonOp;
      let value: boolean | number | string | undefined;
      if (expr.right.kind === "BooleanLiteral") value = expr.right.value;
      else if (expr.right.kind === "NumberLiteral") value = expr.right.value;
      else if (expr.right.kind === "StringLiteral") value = expr.right.value;
      else return [];

      if (!positive) op = NEGATED_OP[op]!;

      switch (op) {
        case "==":  return [{ kind: "eq",  name, value }];
        case "!=":  return [{ kind: "neq", name, value }];
        case ">":   return [{ kind: "gt",  name, value: value as number }];
        case ">=":  return [{ kind: "gte", name, value: value as number }];
        case "<":   return [{ kind: "lt",  name, value: value as number }];
        case "<=":  return [{ kind: "lte", name, value: value as number }];
        default:    return [];
      }
    }

    default:
      return [];
  }
}

// ── Constraint solver ─────────────────────────────────────────────────────────

function solveInput(input: InputNode, constraints: Constraint[]): boolean | number | string {
  const mine = constraints.filter((c) => c.name === input.name);

  if (input.type === "boolean") {
    const eq = mine.find((c) => c.kind === "eq");
    if (eq) return eq.value as boolean;
    const neq = mine.find((c) => c.kind === "neq");
    if (neq) return !(neq.value as boolean);
    return true;
  }

  if (input.type === "enum") {
    const eq = mine.find((c) => c.kind === "eq");
    if (eq) return eq.value as string;
    const neqs = new Set(mine.filter((c) => c.kind === "neq").map((c) => c.value as string));
    const available = (input.enumValues ?? []).filter((v) => !neqs.has(v));
    return available[0] ?? input.enumValues?.[0] ?? "";
  }

  if (input.type === "string") {
    const eq = mine.find((c) => c.kind === "eq");
    if (eq) return eq.value as string;
    return "test_value";
  }

  if (input.type === "number") {
    const eq = mine.find((c) => c.kind === "eq");
    if (eq) return eq.value as number;

    let lo = -Infinity, hi = Infinity;
    let loInc = false, hiInc = false;

    for (const c of mine) {
      if (c.kind === "gt"  && (c.value > lo || (c.value === lo && !loInc))) { lo = c.value; loInc = false; }
      if (c.kind === "gte" && (c.value > lo || (c.value === lo &&  loInc))) { lo = c.value; loInc = true;  }
      if (c.kind === "lt"  && (c.value < hi || (c.value === hi && !hiInc))) { hi = c.value; hiInc = false; }
      if (c.kind === "lte" && (c.value < hi || (c.value === hi &&  hiInc))) { hi = c.value; hiInc = true;  }
    }

    if (lo === -Infinity && hi === Infinity) return 1;
    if (lo === -Infinity) return hiInc ? hi : hi - 1;
    if (hi === Infinity)  return loInc ? lo : lo + 1;
    return loInc ? lo : lo + 1;
  }

  return "";
}

function solveAll(inputs: InputNode[], constraints: Constraint[]): InputValues {
  const result: InputValues = {};
  for (const inp of inputs) {
    result[inp.name] = solveInput(inp, constraints);
  }
  return result;
}

// ── Default values (no constraints) ──────────────────────────────────────────

function defaultValue(input: InputNode): boolean | number | string {
  switch (input.type) {
    case "boolean": return true;
    case "number":  return 0;
    case "enum":    return input.enumValues?.[0] ?? "";
    case "string":  return "test_value";
    default:        return "";
  }
}

function defaultAll(inputs: InputNode[]): InputValues {
  const result: InputValues = {};
  for (const inp of inputs) result[inp.name] = defaultValue(inp);
  return result;
}

// ── FSM path walker ───────────────────────────────────────────────────────────

interface PathResult {
  constraints: Constraint[];
  terminal: string;
  path: string[];
}

function collectPaths(policy: PolicyNode): PathResult[] {
  const stateMap = new Map(policy.states.map((s) => [s.name, s]));
  const terminalSet = new Set(policy.terminals);
  const results: PathResult[] = [];
  const found = new Set<string>();

  function dfs(
    state: string,
    constraints: Constraint[],
    path: string[],
    visited: Set<string>,
  ): void {
    if (path.length > 30) return; // cycle guard

    if (terminalSet.has(state)) {
      if (!found.has(state)) {
        found.add(state);
        results.push({ constraints: [...constraints], terminal: state, path: [...path] });
      }
      return;
    }

    if (visited.has(state)) return;
    const stateNode = stateMap.get(state);
    if (!stateNode) return;

    const next = new Set(visited);
    next.add(state);

    const skipped: ExprNode[] = [];

    for (const rule of stateNode.rules) {
      if (rule.kind === "WhenRule" && rule.condition) {
        const pos = extractConstraints(rule.condition, true);
        dfs(rule.target, [...constraints, ...pos], [...path, state], next);
        skipped.push(rule.condition);
      } else if (rule.kind === "ElseRule") {
        const neg = skipped.flatMap((c) => extractConstraints(c, false));
        dfs(rule.target, [...constraints, ...neg], [...path, state], next);
      }
    }
  }

  dfs(policy.initial, [], [], new Set());
  return results;
}

// ── Threshold extractor ───────────────────────────────────────────────────────

function extractThresholds(policy: PolicyNode): Map<string, Set<number>> {
  const map = new Map<string, Set<number>>();

  function walk(expr: ExprNode): void {
    switch (expr.kind) {
      case "And": case "Or": walk(expr.left); walk(expr.right); break;
      case "Group": walk(expr.expr); break;
      case "Comparison":
        if (expr.left.kind === "Identifier" && expr.right.kind === "NumberLiteral") {
          const s = map.get(expr.left.name) ?? new Set<number>();
          s.add(expr.right.value);
          map.set(expr.left.name, s);
        }
        break;
    }
  }

  for (const state of policy.states) {
    for (const rule of state.rules) {
      if (rule.kind === "WhenRule" && rule.condition) walk(rule.condition);
    }
  }

  return map;
}

// ── Safe evaluate wrapper ─────────────────────────────────────────────────────

function safeEval(policy: PolicyNode, inputs: InputValues): string | null {
  try {
    const result = evaluate(policy, inputs as EvalInput);
    return result.terminal;
  } catch {
    return null;
  }
}

// ── Main generator ────────────────────────────────────────────────────────────

function generateTestCases(policy: PolicyNode): TestCase[] {
  const cases: TestCase[] = [];
  let idx = 1;

  // ── 1. Path coverage: one case per terminal ────────────────────────────────
  const paths = collectPaths(policy);

  for (const p of paths) {
    const inputs = solveAll(policy.inputs, p.constraints);
    const expected = safeEval(policy, inputs) ?? p.terminal;
    cases.push({
      case: idx++,
      kind: "path",
      description: `reaches ${expected} via ${p.path.join(" → ")}`,
      expected,
      path: p.path,
      inputs,
    });
  }

  // ── 2. Boundary cases: T-1, T, T+1 for every numeric threshold ────────────
  const thresholds = extractThresholds(policy);
  const numericInputs = policy.inputs.filter((i) => i.type === "number");

  for (const inp of numericInputs) {
    const ts = thresholds.get(inp.name);
    if (!ts) continue;

    for (const t of ts) {
      for (const delta of [-1, 0, 1]) {
        const v = t + delta;
        const base = defaultAll(policy.inputs);
        base[inp.name] = v;

        const expected = safeEval(policy, base);
        if (!expected) continue;

        const label = delta === 0 ? `at` : delta < 0 ? `below` : `above`;
        cases.push({
          case: idx++,
          kind: "boundary",
          description: `${inp.name} = ${v} (${label} threshold ${t})`,
          expected,
          path: [],
          inputs: base,
        });
      }
    }
  }

  return cases;
}

// ── Command ───────────────────────────────────────────────────────────────────

export function registerGsi(program: Command): void {
  program
    .command("gsi <file>")
    .description("Generate synthetic test inputs from a .rune policy")
    .option("--out <file>",    "Write JSON output to a specific file")
    .option("--print",         "Print JSON to stdout (overrides default file output)")
    .option("--no-boundary",   "Skip boundary value cases for numeric inputs")
    .action((file: string, opts: { out?: string; print?: boolean; boundary: boolean }) => {
      let source: string;
      try {
        source = readFileSync(file, "utf-8");
      } catch {
        printError(`Cannot read file: ${file}`);
        process.exit(1);
      }

      let policy: PolicyNode;
      try {
        policy = parse(source);
      } catch (e: any) {
        if (e instanceof RuneParseError) {
          printError(`Parse error in ${file}:`);
          console.error(theme.error(formatError(e.error)));
        } else {
          printError(`Parse error: ${e.message}`);
        }
        process.exit(1);
      }

      const allDiag = [...validateStructural(policy), ...typeCheck(policy)];
      const errors  = allDiag.filter((e) => e.severity === "error");
      if (errors.length > 0) {
        printError(`Policy has validation errors:`);
        for (const e of errors) console.error(`  ${theme.error(formatError(e))}`);
        process.exit(1);
      }

      let cases = generateTestCases(policy);
      if (!opts.boundary) {
        cases = cases.filter((c) => c.kind !== "boundary");
      }

      // Re-number after filtering
      cases.forEach((c, i) => { c.case = i + 1; });

      const json = JSON.stringify(cases, null, 2);

      // Determine output destination
      const toStdout = opts.print || (!opts.out && !file);
      const outPath = opts.out ?? (() => {
        const dir = dirname(file);
        const name = basename(file, extname(file));
        return join(dir, "tests", `${name}.test.json`);
      })();

      if (toStdout && !opts.out) {
        process.stdout.write(json + "\n");
      } else {
        const targetPath = opts.out ?? outPath;
        mkdirSync(dirname(targetPath), { recursive: true });
        writeFileSync(targetPath, json, "utf-8");

        const byKind = cases.reduce<Record<string, number>>((acc, c) => {
          acc[c.kind] = (acc[c.kind] ?? 0) + 1;
          return acc;
        }, {});

        const kindSummary = Object.entries(byKind)
          .map(([k, n]) => `${n} ${k}`)
          .join(", ");

        const summary = [
          `${theme.dim("Output".padEnd(14))} ${targetPath}`,
          `${theme.dim("Total cases".padEnd(14))} ${cases.length}  ${theme.dim(`(${kindSummary})`)}`,
          ``,
          `${theme.dim("Terminals covered:")}`,
          ...policy.terminals.map((t) => {
            const covered = cases.some((c) => c.expected === t);
            return `  ${covered ? theme.success("✓") : theme.warning("✗")} ${t}`;
          }),
        ].join("\n");

        printBoxed("GSI — Synthetic Inputs Generated", summary);
      }
    });
}
