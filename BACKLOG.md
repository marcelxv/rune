# Rune Backlog

## Milestone: Public Beta (v0.1.0)

### 1. Core Language & Stability
- [ ] **Feature Parity**: Ensure `spec/LANGUAGE.md` is fully implemented in `@rune/core`.
- [ ] **Error Handling**: Audit all error codes in `spec/ERRORS.md` and ensure they are thrown correctly with helpful messages.
- [ ] **Type System**: Verify type checking for all supported types (boolean, number, string, enum).

### 2. CLI Experience (Polish)
- [x] **Eval Command**: Enhance output with boxed results and dynamic execution traces.
- [x] **Lint Command**: Enhance output with boxed results and syntax highlighting.
- [x] **Compile Command**: Full wizard, resolution loop, refiner, draft package output, `--resume` flag. (renamed from `extract`)
- [x] **GSI Command**: `rune gsi <file>` — generate synthetic test inputs (path coverage + boundary cases). Default output: `<dir>/tests/<basename>.test.json`; `--print` for stdout.
- [x] **File Management Conventions**: `.rune/drafts/` for compile artifacts, `policies/` for checked-in `.rune` files, `recipes/` for input documents, `policies/tests/` for gsi outputs. Wizard defaults updated; `.gitignore` updated.
- [ ] **Spec Commands**: Update `spec:lint`, `spec:check`, and `spec:compile` to use the new `printBoxed` and `formatExplanation` UI helpers for consistency.
- [ ] **Help Command**: Polish `--help` output for all commands.
- [ ] **Init Command**: Create a `rune init` command to scaffold a new policy file.
- [ ] **Version Command**: Add `rune version` to display CLI and Core versions.

### 3. Documentation & Onboarding
- [ ] **README**: Update root README with clear installation, usage, and "What is Rune?" sections.
- [ ] **Getting Started Guide**: Create a step-by-step tutorial for writing the first policy.
- [ ] **Handbook**: Review and update `HANDBOOK.md` to reflect the latest language features.
- [ ] **Examples**: Add more diverse example policies in `examples/` directory (e.g., e-commerce, access control).

### 4. Testing & Quality
- [ ] **CLI E2E Tests**: Add end-to-end tests for the CLI commands to ensure output stability.
- [ ] **Coverage**: Aim for >90% test coverage in `@rune/core`.
- [ ] **CI/CD**: Set up GitHub Actions for automated testing and linting on PRs.

### 5. Distribution
- [ ] **NPM Packages**: Configure `package.json` for publishing `@rune/cli` and `@rune/core` to npm.
- [ ] **Changelog**: Set up automated changelog generation.

---

## Strategic Roadmap

### S1 — `rune start` (Meta entry point)
**Priority: High — easy win, big discoverability improvement**

Replace `rune compile` as the primary entry point with a `rune start` TUI router that asks
"What do you want to do?" and routes to the appropriate workflow:

```
What do you want to do today?
  ❯ Compile a recipe into a policy
    Resume and refine an existing draft
    Generate synthetic test inputs   (gsi)
    Pull a policy from the store
    Write a new recipe from scratch  (interview)
```

- All existing commands remain accessible directly via CLI flags for power users / CI
- `rune start` is the guided entry point for new users
- Implementation: a new `start.ts` command that calls the existing wizards

---

### S2 — Dev-friendly rename ✅ Done
**Completed before v0.1.0 public release**

Terminology adopted throughout CLI, docs, and packages:

| Was | Now | Rationale |
|-----|-----|-----------|
| SOP (Standard Operating Procedure) | **Recipe** | Connotes reproducibility, composability, sharing |
| `rune extract` | `rune compile` | Dev-natural: "compile this recipe into a policy" |
| `extract.ts` / `registerExtract` | `compile.ts` / `registerCompile` | Internal consistency |
| `sop-generator.ts`, `sop-interview.ts` | `recipe-generator.ts`, `recipe-interview.ts` | File naming |
| `SopSpec`, `SopInputSpec`, etc. | `RecipeSpec`, `RecipeInputSpec`, etc. | Type naming |
| Draft package | Keep `draft` | "Artifact" conflicts with CI/CD conventions |
| `ingest()` | Keep `ingest()` | Internal pipeline function, not user-facing |
| `.rune` extension | Keep `.rune` | Already clean |

---

### S3 — Policy Store (Registry)
**Priority: Low — platform play, needs critical mass of users first**

A public registry for sharing Rune policies. Model: npm-style registry with semantic versioning.

**User workflow:**
```bash
rune store push org/tb-validation@1.2.0
rune store pull org/tb-validation
rune store search "access control"
```

**Key design decisions:**
- **Namespacing**: `org/policy-name` or `user/policy-name`
- **Trust model**: anyone can publish public policies; org scoping for private
- **Validation gate**: policy must pass `rune lint` with zero errors before publish
- **Versioning**: semver on the policy file; breaking = new major (changed inputs or terminals)
- **Content format**: plain `.rune` text + optional metadata file (`rune.toml`) with description, author, tags
- **Discovery**: search by tag, terminal names, input types

**Infrastructure needed:**
- Registry API (REST or GraphQL)
- Auth (GitHub OAuth as simplest path)
- Storage (S3 or similar for policy files)
- CLI `store` subcommand group

Do this after:
1. The core DSL is stable (no breaking changes to `.rune` format)
2. There are real users sharing policies manually (pull request from community)

---

### S4 — Compile as a Service
**Priority: Medium — pursue when integrators ask**

Expose `@rune/ingestion` as a hosted API so teams can integrate policy compilation into their
pipelines without managing LLM keys or running the CLI.

**API surface:**
```
POST /v1/compile
  body: { document: string, provider?: "deepseek"|"openai", context?: { target, scope } }
  returns: { policy: string, valid: boolean, errors: [], warnings: [], retries: number }

POST /v1/compile/batch
  body: { documents: string[] }

GET /v1/health
```

**Why it makes sense architecturally:**
- `@rune/ingestion` is already a clean, separate package
- The stateless extraction pipeline (pre-parse → LLM → validate → retry) maps directly to a request handler
- No state to manage between calls

**Use cases enabled:**
- IDE plugins (VS Code extension triggers extraction on save)
- CI/CD pipelines (`curl /extract` with document, get back `.rune`)
- No-code tools (Make.com, Zapier connectors)
- API customers who don't want to manage LLM provider keys

**Deployment:** Docker image of a thin Express/Hono wrapper around `@rune/ingestion`. Self-hostable or Rune Cloud.

---

### S5 — Agent Integration
**Priority: High — core value prop for AI-native teams. Ship in phases.**

Make Rune usable as a policy enforcement layer inside AI agent workflows.

#### 5a. Agent docs — `AGENTS.md` + `CLAUDE.md` ✅ Done

A canonical `AGENTS.md` at repo root covers the full DSL syntax, CLI commands, modeling
rules, and common agent workflows. `CLAUDE.md` is the Claude Code adapter that loads it
automatically. Works with every agent that reads project context — Claude Code, Cursor,
GitHub Copilot, any LLM with file access. Zero setup, zero dependencies.

**Signal strategy** — how agents discover it:

| Agent | File auto-read |
|-------|---------------|
| Claude Code | `CLAUDE.md` → references `AGENTS.md` |
| Cursor | `.cursorrules` (add: `See AGENTS.md for Rune syntax`) |
| GitHub Copilot | `.github/copilot-instructions.md` (same reference) |
| OpenAI Codex / generic | `AGENTS.md` directly (OpenAI-pushed convention) |
| Any agent | `README.md` "AI Agent Ready" section with link |

Next: add one-liner references to `.cursorrules` and `.github/copilot-instructions.md`.

---

#### 5b. MCP Server (`@rune/mcp`) — deferred

Expose Rune's runtime as a [Model Context Protocol](https://modelcontextprotocol.io) server.
Any MCP-compatible agent (Claude, Cursor, Continue.dev, etc.) can call Rune tools directly
without shell access.

**Tools exposed:**

```
evaluate_policy(policy_path, inputs)
  → { terminal, path, steps, allowed: boolean }

lint_policy(policy_path)
  → { valid: boolean, errors: [], warnings: [] }

explain_policy(policy_path, lang?)
  → plain-English description of what the policy does

list_policies(dir?)
  → array of available .rune files with their inputs and terminals

generate_test_inputs(policy_path)
  → synthetic test cases (delegates to gsi)
```

**Claude Code usage (`.claude/mcp.json`):**
```json
{
  "mcpServers": {
    "rune": {
      "command": "npx",
      "args": ["@rune/mcp", "--policies", "./policies"]
    }
  }
}
```
Now Claude can call `evaluate_policy` before performing any action the policy governs —
e.g. checking a refund approval policy before issuing a refund, or an access control
policy before reading a file.

**Implementation:**
- New package `packages/mcp/` using the `@modelcontextprotocol/sdk` TypeScript SDK
- Thin wrapper around `@rune/core` evaluate + lint + explainer
- Stateless — no DB, just reads `.rune` files from a directory

---

#### 5b. Agent config file (`rune.config.json`)

A project-level config that maps agent context to policy inputs and declares which
policies govern which operations. Agents read this file to understand the constraint
surface before acting.

**`rune.config.json` shape:**
```json
{
  "version": "0.1",
  "policies": {
    "refund_approval": {
      "file": "./policies/refund.rune",
      "description": "Governs whether a refund can be issued automatically",
      "risk": "high",
      "inputs": {
        "amount":         { "from": "context.order.total" },
        "customer_tier":  { "from": "context.customer.tier" },
        "days_since_purchase": { "from": "computed.daysSince(context.order.date)" }
      },
      "allow_terminals": ["approve", "escalate"],
      "deny_terminals":  ["reject"],
      "on_deny": "escalate_to_human"
    }
  },
  "default_deny": true
}
```

**What this enables:**
- Agent reads `rune.config.json` to know which policies apply to which actions
- Before taking an action, agent evaluates the relevant policy with current context
- `allow_terminals` / `deny_terminals` tell the agent how to interpret the result
- `default_deny: true` means if evaluation fails or policy is missing → block the action
- `risk: "low" | "medium" | "high"` — rate each policy by the reversibility and blast radius
  of its governed action; agent frameworks can use this to trigger human-in-the-loop for
  high-risk evaluations before proceeding (mirrors the tool risk rating pattern in agent
  safety literature: read-only vs. write access, reversibility, financial impact)
- `on_deny` — optional action to take when the policy denies: `"escalate_to_human"`,
  `"abort"`, or a custom handler name

**Cursor / Claude Code workflow:**
```
Agent wants to issue refund for $450
→ reads rune.config.json, finds "refund_approval" policy
→ evaluates refund.rune with { amount: 450, customer_tier: "gold", days_since_purchase: 3 }
→ gets terminal "approve"
→ proceeds with refund
→ logs { policy: "refund_approval", terminal: "approve", inputs: {...} } to audit trail
```

**Why deterministic policy evaluation matters for agents:**
- LLMs make probabilistic decisions — the same input may get different answers across runs
- Rune makes the decision deterministic and auditable — the agent's reasoning is traceable
- Policy files are human-readable, version-controlled, reviewable by compliance teams
- Separates *what the agent can do* (policy) from *how it does it* (agent logic)

**Implementation:**
- `rune config validate` — validates `rune.config.json` against schema
- `rune config eval <policy-name> --input <json>` — evaluate a named policy using the config mapping
- TypeScript SDK helper: `import { evaluate } from "@rune/agent"` — reads config, resolves inputs from context object, returns `{ terminal, allowed }`

---

## Future / Icebox

- [ ] **VS Code Extension**: Syntax highlighting, language server, and inline eval for `.rune` files.
- [ ] **LSP Server**: Language Server Protocol implementation for Rune.
- [ ] **Wasm Support**: Compile Rune runtime to WebAssembly for browser usage.
- [ ] **Playground**: Web-based playground to try Rune without installation.
- [ ] **GSI v2**: Multi-path coverage (N cases per terminal via constraint variation), LLM-generated semantically realistic values (e.g. real names, amounts, doc types instead of `test_value`).
- [ ] **Guardrail SDK helper**: A `@rune/guardrail` package (or export from `@rune/core`) that
  wraps `evaluate` in the concurrent-execution pattern used by agent guardrail systems —
  run alongside the agent, raise a typed exception on deny, attach structured audit metadata
  to the error. Target: drop-in compatibility with OpenAI Agents SDK `input_guardrail` /
  `output_guardrail` hooks and LangChain callbacks.
- [ ] **`rune explain` command**: Generate a plain-English description of what a policy does
  and what inputs lead to each terminal. Useful for compliance reviews and for injecting policy
  context into agent system prompts so the LLM understands the constraints it operates under.
- [ ] **Policy diffing**: `rune diff old.rune new.rune` — show which terminal outputs change for which input combinations.
- [ ] **Audit log format**: Standard JSON schema for policy evaluation results, enabling structured audit trails in calling systems.
