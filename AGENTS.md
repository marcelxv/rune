# Rune — Agent Reference

This file is the authoritative reference for AI agents working in this repository.
It covers the Rune DSL syntax, CLI commands, common workflows, and hard rules to follow.

---

## What Rune Is

Rune is a deterministic rule engine for AI agent systems. It encodes decision logic as
finite state machines — given typed inputs, a Rune policy **always** produces the same
terminal output. No ambiguity, no side effects, no infinite loops.

**Core idea:** LLMs reason probabilistically. Business decisions (approve/reject/escalate)
must be deterministic and auditable. Rune is the layer that enforces this.

**Dependency rule:** `@rune/core` has no LLM dependency, no I/O, no side effects. It takes
typed inputs and returns a terminal. `rune compile` uses an LLM to *produce* a policy, but
once compiled the policy is fully independent — portable, testable, and evaluatable anywhere
without network access or API keys. Embed it in a hot path, a serverless function, an edge
runtime, or a Wasm module. The LLM cost and variance is paid once at authoring time, not at
inference time.

---

## Rune in an Agent System

Most agent frameworks position LLMs as the decision-makers for complex business logic.
Rune's architecture is different: **use the LLM once to compile the policy, then run it
deterministically forever.**

```
Common pattern:   Input → LLM (re-reasons every time) → Action

Rune pattern:     Document → LLM (rune compile, once) → .rune policy
                  Input    → Rune evaluator (deterministic) → Terminal → Action
```

This matters because:
- LLMs are probabilistic — the same inputs can produce different decisions across runs
- Rune terminals are always the same for the same inputs — auditable and testable
- Policy files are version-controlled and reviewable by non-engineers

### Three integration points

An agent loop looks like: `Input → [guardrails] → Agent → [tool calls] → Output`

Rune fits in three places:

**1. As a guardrail** — evaluated before or concurrently with the agent, blocking an action
if the policy denies it. Stronger than regex or blocklists: a `.rune` policy expresses full
FSM decision logic, covering every input combination with typed constraints.

```typescript
const result = evaluate(policy, { amount, customer_tier, has_receipt });
if (result.terminal === "reject") throw new PolicyDeniedError(result);
// agent only proceeds if policy allows
```

**2. As a tool in the manager pattern** — instead of delegating to a "Refund agent" LLM,
the manager calls `evaluate_policy`. Context-gathering is probabilistic; the decision is not.

```
Manager agent
  → gathers context conversationally (LLM)
  → calls evaluate_policy("policies/refund.rune", { amount, tier, receipt })
  → gets "approve" / "reject" / "escalate"   ← deterministic, same every time
  → acts or escalates accordingly
```

**3. As the output of the ingestion step** — `rune compile` turns unstructured documents
(SOPs, policy manuals, contracts) into `.rune` policies. The LLM does interpretation once at
authoring time; the evaluator runs at inference time with no LLM cost or variance.

### Testing agent decisions

Agent decision-making backed by an LLM is non-deterministic — exhaustive test coverage is
impossible. Rune policies are fully testable: `gsi` generates path coverage cases and
numeric boundary cases automatically, and they can be committed and run in CI.

```bash
rune gsi policies/refund.rune
# → policies/tests/refund.test.json
# Same inputs must always produce the same terminal — assert in CI on every policy change.
```

---

## `.rune` File — Complete Syntax

```
version "0.1"

[optional: name "my-policy"]

input <name>: <type>
  types: number | boolean | string | enum("val1", "val2", ...)

initial <state_name>

state <name> {
  when <condition> then <target>
  when <condition> then <target>
  else <target>
}

terminal <name>
```

### Condition operators

```
==   !=   >   >=   <   <=    (comparison)
&&   ||                      (logical — && binds tighter than ||)
( )                          (grouping)
```

### Full example

```
version "0.1"

input amount: number
input customer_tier: enum("standard", "gold", "vip")
input has_valid_receipt: boolean

initial triage

state triage {
  when has_valid_receipt == false then reject
  when amount > 500 && customer_tier == "standard" then escalate
  when amount > 1000 then escalate
  else approve
}

state escalate {
  when customer_tier == "vip" then approve
  else manual_review
}

terminal approve
terminal reject
terminal escalate
terminal manual_review
```

---

## Hard Rules — Never Violate These

1. **`then <name>` not `then terminal <name>`** — the word `terminal` is only used in
   declarations at the bottom, never inside a rule.
   - BAD:  `when x == true then terminal approve`
   - GOOD: `when x == true then approve`

2. **Use `==` not `=`** — single `=` is not valid in conditions.

3. **Every state needs an `else`** — or every possible input combination must be covered
   by explicit `when` rules. Uncovered paths are a structural error.

4. **No pass-through states** — don't create a state whose only rule is `else <terminal>`.
   Just point the previous target directly at the terminal.
   - BAD:  `state done { else approved }  terminal approved`
   - GOOD: replace `then done` with `then approved` everywhere, delete the state.

5. **No comments, no markdown, no extra syntax** in `.rune` files — plain text only.

6. **Targets are identifiers** — no quotes, no parentheses around target names.

7. **Enum values are quoted strings** — `enum("a", "b")` in declaration,
   `x == "a"` in conditions.

8. **Every declared input must appear in at least one condition** — unused inputs are
   a warning; the policy should be complete.

---

## CLI Commands

### Build (development)
```bash
npm run build          # build all packages
npm run build -w @rune/cli    # build only CLI
```

### Lint a policy
```bash
node packages/cli/dist/index.js lint <file.rune>
# options: --plain-en (English explanation)  --mermaid (Mermaid diagram)
```

### Evaluate a policy
```bash
node packages/cli/dist/index.js eval <file.rune> --input <input.json>
# input.json: { "amount": 450, "customer_tier": "gold", "has_valid_receipt": true }
```

### Generate synthetic test inputs
```bash
node packages/cli/dist/index.js gsi <file.rune>
# Default: writes to <dir-of-policy>/tests/<basename>.test.json
# options: --out <file.json>   write to a specific path
#          --print             force stdout (for piping / CI)
#          --no-boundary       skip boundary value cases
#
# Output: JSON array of test cases
# Each case: { case, kind, description, expected, path, inputs }
# "path" cases: one per reachable terminal (FSM path coverage)
# "boundary" cases: T-1, T, T+1 for every numeric threshold in the policy
```

### Compile a policy from a document (LLM-powered)
```bash
node packages/cli/dist/index.js compile <recipe.txt> \
  --provider deepseek \
  --api-key $DEEPSEEK_API_KEY \
  --draft-dir .rune/drafts/my-policy

# Interactive wizard (no args):
node packages/cli/dist/index.js compile

# Resume and refine an existing draft:
node packages/cli/dist/index.js compile --resume .rune/drafts/my-policy
```

**Draft package output** (`--draft-dir`):
- `policy.rune` — extracted policy
- `report.md` — human-readable extraction report
- `warnings.json` — structured warnings with codes
- `trace.json` — source document → rule mapping
- `source.txt` — original document text

---

## Common Agent Tasks

### Task: Write a new policy from a description

1. Identify all **inputs** — only information that directly drives a decision.
   Checks and lookups become `boolean` inputs (caller computes, policy consumes).
2. Identify all **terminals** — the exhaustive set of possible outcomes.
3. Model the FSM — start with an `initial` state, add states for each decision branch.
4. Verify with `lint`.

### Task: Fix a lint error

Run `lint`, read the error code and message, apply the fix directly to the `.rune` file.
Common errors:
- `RUNE001` — parse error (syntax problem, check operators and brackets)
- `RUNE002` — undefined state reference (target name doesn't match any state or terminal)
- `RUNE003` — unreachable state (no rule points to this state)
- `RUNE004` — missing else (state has when-rules but no else and not all paths covered)
- `RUNE005` — undeclared input used in condition
- `RUNE101` — type mismatch (comparing number to string, etc.)

### Task: Evaluate and verify

Create an `input.json`:
```json
{
  "amount": 450,
  "customer_tier": "gold",
  "has_valid_receipt": true
}
```
Run `eval`. The output shows the terminal reached, the full path through states, and step count.

### Task: Generate and run tests

```bash
# Generate test cases (writes to policies/tests/refund.test.json by default)
node packages/cli/dist/index.js gsi policies/refund.rune

# Force stdout for piping
node packages/cli/dist/index.js gsi policies/refund.rune --print | jq length

# Each case has an "expected" terminal — feed inputs to eval and assert
# Test cases cover all reachable terminals + numeric boundary values
```

### Task: Compile a policy from a document

Use `compile` with `--draft-dir`. After compilation, read `warnings.json` for issues.
The wizard (`compile` with no args) guides through provider selection and refinement.

---

## Project Structure

### Repository layout

```
packages/
  core/        @rune/core — parser, validator, type checker, evaluator
    src/
      parser/      lexer.ts, parser.ts
      validator/   structural.ts, type-checker.ts
      evaluator/   evaluator.ts
      types.ts     All AST and runtime types
      index.ts     Public API

  cli/         @rune/cli — all commands
    src/
      commands/
        lint.ts
        eval.ts
        gsi.ts          Generate synthetic inputs
        compile.ts      LLM compilation wizard
      wizard.ts         Interactive compile wizard
      recipe-interview.ts  Recipe interview (AI-assisted)
      resolution.ts     Warning resolution UI
      ui.ts             Theme, printBoxed, etc.

  ingestion/   @rune/ingestion — LLM extraction pipeline
    src/
      ingestion.ts      Main extraction pipeline
      pre-parser.ts     Deterministic relevance filter + critique
      analyzer.ts       Draft analyzer
      refiner.ts        Policy refiner
      recipe-generator.ts  Recipe/policy draft generation
      provider.ts       LLM provider adapters (DeepSeek, OpenAI)

spec/          Language specification documents
test-suite/    Integration tests and fixtures
```

### Embedded-project convention

When Rune policies live inside a larger project, use this layout:

```
<project-root>/
  policies/             ← versioned .rune files (checked in)
    refund.rune
    tests/              ← gsi outputs (checked in alongside policies)
      refund.test.json

  recipes/              ← source documents compiled into policies (checked in)
    refund.txt

  .rune/                ← tool-generated artifacts (gitignored)
    drafts/             ← compile draft packages
      refund/
        policy.rune  report.md  warnings.json  trace.json
```

---

## TypeScript API (`@rune/core`)

```typescript
import { parse, validateStructural, typeCheck, evaluate, formatError } from "@rune/core";
import type { PolicyNode, EvalInput, EvalResult } from "@rune/core";

const ast: PolicyNode = parse(source);

const errors = [...validateStructural(ast), ...typeCheck(ast)];
// errors[n].severity: "error" | "warning"
// errors[n].code, .message, .line, .column

const result: EvalResult = evaluate(ast, { amount: 450, customer_tier: "gold" });
// result.terminal: string
// result.path: string[]
// result.steps: number
```

---

## What Rune Is NOT

- Not a general-purpose scripting language — no variables, no loops, no functions
- Not a rule engine with priorities or salience — rules fire in declaration order, first match wins
- Not a workflow engine — no async, no callbacks, no side effects
- Not a validator for external data — it consumes pre-computed boolean results, not raw data

---

## Modeling Cheatsheet

| Document says | Model as |
|---------------|----------|
| "verify the ID matches" | `input id_matches: boolean` |
| "check if flagged" | `input is_flagged: boolean` |
| "amount over $500" | `input amount: number` + `when amount > 500` |
| "document type is invoice or receipt" | `input doc_type: enum("invoice", "receipt", "other")` |
| "log the result to audit trail" | ← NOT an input. Side effect, caller's responsibility. |
| "send notification if rejected" | ← NOT an input. Post-decision action, not a decision driver. |
