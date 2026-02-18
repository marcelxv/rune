# Rune Handbook

Complete language reference, grammar, error codes, and tooling guide.

---

## Table of Contents

1. [Language Overview](#1-language-overview)
2. [Grammar](#2-grammar)
3. [Input Types](#3-input-types)
4. [Expressions](#4-expressions)
5. [Evaluation Semantics](#5-evaluation-semantics)
6. [Structural Validation](#6-structural-validation)
7. [Type Checking](#7-type-checking)
8. [Warnings](#8-warnings)
9. [Spec Format (.runespec.json)](#9-spec-format-runespecjson)
10. [LLM Extraction](#10-llm-extraction)
11. [Error Code Reference](#11-error-code-reference)
12. [CLI Reference](#12-cli-reference)
13. [Programmatic API](#13-programmatic-api)

---

## 1. Language Overview

A Rune policy is a finite state machine. It declares:

- **Inputs** — typed variables provided at evaluation time
- **States** — decision nodes with ordered rules
- **Terminals** — final outcomes (no transitions out)
- **Initial** — the state where evaluation begins

Every evaluation starts at `initial` and follows transitions until it reaches a `terminal`. Because every state has a mandatory `else` clause, evaluation always terminates.

```
version "0.1"

input risk_score: number
input has_docs: boolean

initial review

state review {
  when risk_score > 80 && has_docs == false then reject
  when risk_score <= 30 then approve
  else manual_check
}

state manual_check {
  when has_docs == true then approve
  else reject
}

terminal approve
terminal reject
```

---

## 2. Grammar

```
policy     ::= name? version input* initial state* terminal+
name       ::= "name" STRING
version    ::= "version" STRING
input      ::= "input" IDENT ":" type
type       ::= "number" | "boolean" | "string" | "enum" "(" STRING ("," STRING)* ")"
initial    ::= "initial" IDENT
state      ::= "state" IDENT "{" when_rule* else_rule "}"
when_rule  ::= "when" expr "then" IDENT
else_rule  ::= "else" IDENT
terminal   ::= "terminal" IDENT
expr       ::= or_expr
or_expr    ::= and_expr ("||" and_expr)*
and_expr   ::= cmp_expr ("&&" cmp_expr)*
cmp_expr   ::= primary (op primary)?
primary    ::= IDENT | NUMBER | STRING | "true" | "false" | "(" expr ")"
op         ::= "==" | "!=" | ">" | ">=" | "<" | "<="
```

### Notes

- `name` is optional and used for identification only (no effect on evaluation)
- `STRING` is a double-quoted string literal
- `IDENT` is an alphanumeric identifier (underscores allowed). The keyword `name` is also valid as an input identifier.
- Ordering of `when` rules matters — first match wins
- Every `state` must end with exactly one `else` clause

---

## 3. Input Types

| Type | Values | Example |
|------|--------|---------|
| `number` | IEEE 754 float | `input score: number` |
| `boolean` | `true` or `false` | `input active: boolean` |
| `string` | any string | `input category: string` |
| `enum` | declared string set | `input tier: enum("A", "B", "C")` |

Enum values must be string literals. An enum input can only be compared with `==` or `!=`, and only to values declared in its definition.

---

## 4. Expressions

Conditions in `when` clauses are boolean expressions.

### Operators

| Operator | Types | Description |
|----------|-------|-------------|
| `==` | all | equality |
| `!=` | all | inequality |
| `>` | number | greater than |
| `>=` | number | greater than or equal |
| `<` | number | less than |
| `<=` | number | less than or equal |
| `&&` | boolean subexpressions | logical AND |
| `\|\|` | boolean subexpressions | logical OR |

Parentheses are supported for grouping: `(a > 10 && b == true) || c == false`.

### Type Rules

- Comparisons must be between compatible types
- `boolean` inputs can be compared with `== true` / `== false` or `!= true` / `!= false`
- `enum` inputs can only use `==` or `!=`, and only against their declared values
- `number` inputs support all six comparison operators
- `string` inputs support `==` and `!=` only

---

## 5. Evaluation Semantics

Given an `EvalInput` (a flat key/value map), evaluation proceeds:

1. Start at the `initial` state
2. For each state, evaluate `when` rules in order — first condition that is `true` wins and transitions to its target
3. If no `when` rule matches, follow the `else` target
4. Repeat until a `terminal` state is reached
5. Return `{ terminal, path, steps }`

A cycle guard prevents infinite loops (RUNE012). The maximum number of steps is bounded by the number of states × a safety factor.

### EvalResult

```typescript
interface EvalResult {
  terminal: string;   // name of the terminal reached
  path: string[];     // ordered list of states visited
  steps: number;      // number of transitions taken
}
```

---

## 6. Structural Validation

Structural validation checks the state machine's shape — independent of input values.

| Code | Severity | Description |
|------|----------|-------------|
| RUNE001 | error | Missing `version` declaration |
| RUNE002 | error | Missing `initial` declaration |
| RUNE003 | error | No `terminal` declared |
| RUNE004 | error | No `state` declared |
| RUNE005 | error | State missing `else` clause |
| RUNE006 | error | Duplicate state name |
| RUNE007 | error | Transition targets undefined state |
| RUNE008 | error | State is unreachable from initial |
| RUNE009 | error | No path from initial to any terminal |
| RUNE010 | error | Initial state is also declared terminal |
| RUNE011 | error | `when` references undefined input |
| RUNE012 | error | Infinite loop detected during evaluation |

---

## 7. Type Checking

Type checking validates that conditions are semantically correct given the declared input types.

| Code | Severity | Description |
|------|----------|-------------|
| RUNE101 | error | Type mismatch — comparing incompatible types |
| RUNE102 | error | Invalid enum value — value not in enum declaration |
| RUNE103 | error | Invalid operator for type (e.g. `>` on a string) |
| RUNE104 | error | Syntax error — parse failure |

---

## 8. Warnings

Warnings are returned alongside errors but do not block evaluation. They indicate potential policy quality issues.

| Code | Severity | Description |
|------|----------|-------------|
| RUNE_W001 | warning | Enum value declared but never referenced in any rule |
| RUNE_W002 | warning | State has no `when` rules — only an `else` clause (pass-through) |
| RUNE_W003 | warning | Earlier rule's condition is a superset of a later rule's — the later rule is shadowed |

---

## 9. Spec Format (.runespec.json)

The Spec format is a structured JSON representation of a Rune policy. It is more verbose than `.rune` and intended for machine generation (e.g. from forms, APIs, or LLM output).

### Schema

```jsonc
{
  "name": "risk-assessment",          // required, string
  "version": "0.1",                   // required, "0.1"
  "description": "...",               // optional
  "inputs": [
    {
      "name": "risk_score",           // required, identifier
      "type": "number",               // required, one of: number | boolean | string | enum
      "enumValues": ["A", "B"],       // required when type == "enum"
      "description": "..."            // optional
    }
  ],
  "initial": "review",               // required, must match a state name
  "states": [
    {
      "name": "review",              // required, unique
      "rules": [
        {
          "condition": "risk_score > 80",  // required, Rune expression string
          "target": "reject"               // required, state or terminal name
        }
      ],
      "elseTarget": "manual_review"  // required
    }
  ],
  "terminals": ["approve", "reject"] // required, at least one
}
```

### Example

```json
{
  "name": "risk-assessment",
  "version": "0.1",
  "inputs": [
    { "name": "risk_score", "type": "number" },
    { "name": "has_documentation", "type": "boolean" },
    { "name": "category", "type": "enum", "enumValues": ["A", "B", "C"] }
  ],
  "initial": "review",
  "states": [
    {
      "name": "review",
      "rules": [
        { "condition": "risk_score > 80 && has_documentation == false", "target": "reject" },
        { "condition": "risk_score <= 30", "target": "approve" },
        { "condition": "category == \"A\"", "target": "escalate" }
      ],
      "elseTarget": "manual_review"
    },
    {
      "name": "escalate",
      "rules": [
        { "condition": "risk_score > 90", "target": "reject" }
      ],
      "elseTarget": "approve"
    },
    {
      "name": "manual_review",
      "rules": [
        { "condition": "has_documentation == true", "target": "approve" }
      ],
      "elseTarget": "reject"
    }
  ],
  "terminals": ["approve", "reject"]
}
```

### Spec CLI Commands

```bash
# Validate schema shape
npm run rune -- spec:check policy.runespec.json

# Semantic lint (state machine correctness)
npm run rune -- spec:lint policy.runespec.json

# Compile to .rune
npm run rune -- spec:compile policy.runespec.json --out-rule policy.rune
```

### Spec Error Codes

| Code | Description |
|------|-------------|
| SPEC001 | Invalid schema — JSON does not match the expected shape |
| SPEC002 | Invalid state machine — state reference or initial/terminal issue |
| SPEC003 | Invalid input type — enum without enumValues |
| SPEC004 | Compilation failed — generated rule failed to parse or validate |

---

## 10. LLM Extraction

The `extract` command uses an LLM to generate a Rune policy from a natural language document (PDF, markdown, plain text).

```bash
npm run rune -- extract document.pdf \
  --provider openai \
  --api-key $OPENAI_API_KEY \
  --out policy.rune

npm run rune -- extract \
  --text "approve if score < 50, else reject" \
  --provider deepseek \
  --api-key $DEEPSEEK_API_KEY \
  --out policy.rune
```

### Providers

| Provider | Flag | Notes |
|----------|------|-------|
| `openai` | `--provider openai` | Uses `gpt-4o` by default |
| `deepseek` | `--provider deepseek` | Uses `deepseek-chat` by default, OpenAI-compatible |

Both providers accept `--api-key`. DeepSeek additionally accepts `--base-url` to point at a self-hosted endpoint.

### Draft Mode

Pass `--draft-dir <path>` to write a full extraction analysis package:

```bash
npm run rune -- extract sop.pdf --provider openai --api-key $KEY --draft-dir ./draft
```

Writes four files to `./draft/`:

| File | Contents |
|------|----------|
| `policy.rune` | The extracted policy |
| `report.md` | Human-readable report: summary, warnings, assumptions, trace |
| `warnings.json` | Structured warnings array |
| `trace.json` | Document excerpt → rule mapping |

### Ingestion Warning Codes

These are produced by the second LLM analysis pass and appear in `warnings.json` and `report.md`.

| Code | Severity | Description |
|------|----------|-------------|
| ING001_UNUSED_ENUM_VALUE | warning | Enum value declared but never referenced in any rule |
| ING002_STATE_IS_PASS_THROUGH | warning | State has no conditional rules — consider making it a terminal |
| ING003_INFERRED_PRECEDENCE | warning | Rule ordering was inferred, not explicit in the source document |
| ING004_AMBIGUOUS_TERM | info | Vague language required interpretation ("reasonable", "may", etc.) |
| ING005_MISSING_INPUT | blocker | Concept mentioned in the document not modeled as an input |
| ING006_TERMINAL_INFERRED | info | Outcome described in document was modeled as a state rather than a terminal |

Blockers indicate the policy may not faithfully represent the source document.

---

## 11. Error Code Reference

### Structural Errors (RUNE001–RUNE012)

| Code | Message |
|------|---------|
| RUNE001 | Missing version declaration |
| RUNE002 | Missing initial declaration |
| RUNE003 | Missing terminal declaration |
| RUNE004 | Missing state declaration |
| RUNE005 | State missing else clause |
| RUNE006 | Duplicate state name |
| RUNE007 | Undefined state reference |
| RUNE008 | Unreachable state |
| RUNE009 | No terminal path |
| RUNE010 | Initial state is terminal |
| RUNE011 | Undefined input reference |
| RUNE012 | Infinite loop detected |

### Type Errors (RUNE101–RUNE104)

| Code | Message |
|------|---------|
| RUNE101 | Type mismatch in comparison |
| RUNE102 | Invalid enum value |
| RUNE103 | Invalid operator for type |
| RUNE104 | Syntax error |

### Structural Warnings (RUNE_W001–RUNE_W003)

| Code | Message |
|------|---------|
| RUNE_W001 | Unused enum value |
| RUNE_W002 | Pass-through state |
| RUNE_W003 | Shadowed rule |

### Spec Errors (SPEC001–SPEC004)

| Code | Message |
|------|---------|
| SPEC001 | Invalid spec schema |
| SPEC002 | Spec state machine invalid |
| SPEC003 | Spec input type invalid |
| SPEC004 | Spec compilation failed |

---

## 12. CLI Reference

All commands are run via `npm run rune -- <command>` or directly via the compiled binary.

### `lint <file>`

Validates a `.rune` policy. Reports structural errors, type errors, and warnings.

```bash
npm run rune -- lint policy.rune
```

Exit code `1` on errors. Warnings are shown but exit code is `0`.

### `eval <file>`

Evaluates a `.rune` policy against a JSON input file.

```bash
npm run rune -- eval policy.rune --input input.json
```

Options:
- `--input <file>` — JSON file with input values (required)

### `spec:check <file>`

Validates the JSON schema of a `.runespec.json` file.

```bash
npm run rune -- spec:check policy.runespec.json
```

### `spec:lint <file>`

Runs semantic validation (state machine correctness) on a `.runespec.json` file.

```bash
npm run rune -- spec:lint policy.runespec.json
```

### `spec:compile <file>`

Compiles a `.runespec.json` to a `.rune` policy.

```bash
npm run rune -- spec:compile policy.runespec.json --out-rule policy.rune
```

Options:
- `--out-rule <file>` — output path for the `.rune` file (default: stdout)

### `extract [file]`

Extracts a Rune policy from a document using an LLM.

```bash
npm run rune -- extract document.pdf --provider openai --api-key $KEY --out policy.rune
npm run rune -- extract --text "..." --provider deepseek --api-key $KEY
```

Options:
- `--text <string>` — inline text input (alternative to a file)
- `--provider <name>` — `openai` or `deepseek` (required)
- `--api-key <key>` — LLM API key (required)
- `--base-url <url>` — custom API endpoint (DeepSeek / self-hosted)
- `--out <file>` — output path for the `.rune` file
- `--draft-dir <path>` — write full analysis package to this directory
- `--max-retries <n>` — max LLM retries on validation failure (default: 3)

---

## 13. Programmatic API

All packages export TypeScript types and functions.

### `@rune/core`

```typescript
import {
  parse,             // (source: string) => PolicyNode
  validateStructural,// (ast: PolicyNode) => RuneError[]
  typeCheck,         // (ast: PolicyNode) => RuneError[]
  evaluate,          // (ast: PolicyNode, input: EvalInput) => EvalResult
  compileSpec,       // (json: unknown) => SpecCompileResult
  validateSpec,      // (spec: RuneSpec) => RuneError[]
} from "@rune/core";
```

#### Parse

```typescript
const ast = parse(source);
// throws RuneParseError on syntax errors
```

#### Validate

```typescript
const errors = validateStructural(ast);
const warnings = errors.filter((e) => e.severity === "warning");
const hardErrors = errors.filter((e) => e.severity === "error");
```

#### Evaluate

```typescript
const result = evaluate(ast, { risk_score: 85, has_docs: false });
// { terminal: "reject", path: ["review"], steps: 2 }
```

#### Compile from Spec

```typescript
const { rule, ast } = compileSpec(specJson);
// throws RuneValidationError on schema or semantic errors
```

### `@rune/ingestion`

```typescript
import {
  ingest,         // main extraction function
  createProvider, // factory for LLM providers
  analyzeDraft,   // second-pass LLM analysis
  writeDraft,     // write draft output package
} from "@rune/ingestion";
```

#### Extract a policy

```typescript
const provider = createProvider("openai", { apiKey: "..." });
const result = await ingest(text, { provider, maxRetries: 3, validateOutput: true });
// result.policy — the .rune source
// result.warnings — RUNE_W* warning strings
```

#### Full draft pipeline

```typescript
const analysis = await analyzeDraft(sourceText, result.policy, provider);
await writeDraft({
  draftDir: "./draft",
  policy: result.policy,
  analysis,
  source: sourceText,
  providerName: "openai",
  durationMs: elapsed,
});
```

### Error Types

```typescript
interface RuneError {
  code: string;
  message: string;
  severity: "error" | "warning";
  line?: number;
  column?: number;
  details?: string;
}

class RuneParseError extends Error      // thrown by parse()
class RuneValidationError extends Error // thrown by compileSpec()
class RuneEvalError extends Error       // thrown by evaluate()
```
