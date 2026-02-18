# Rune

**Deterministic rule engine for agent systems**

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Version](https://img.shields.io/badge/version-0.1.0-purple.svg)
![Status](https://img.shields.io/badge/status-experimental-orange.svg)

Rune is a language for encoding decision logic as deterministic finite state machines. It is designed to sit between LLM reasoning and real-world actions — guaranteeing that the same inputs always produce the same outcome.

Rune policies take typed inputs and **always** terminate. There are no loops, no side effects, no ambiguity.

## Why Rune

LLMs reason probabilistically. Real-world actions (approvals, rejections, escalations) must be deterministic. Rune is the layer that enforces this — a tiny, auditable runtime where business rules are explicit, testable, and version-controlled.

## Features

- **Determinism** — same inputs, same terminal. Always.
- **Type safety** — `number`, `boolean`, `string`, and `enum` inputs
- **Lint + type checker** — catches structural and semantic errors before runtime
- **Spec format** — define policies as JSON (`.runespec.json`) and compile to `.rune`
- **LLM extraction** — extract policies from natural language documents using an LLM

## Getting Started

```bash
npm install
npm run build
```

Run the CLI:

```bash
npm run rune -- <command> [options]
```

Or directly:

```bash
node packages/cli/dist/index.js <command> [options]
```

## Write a Policy

Create `policy.rune`:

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

## CLI Commands

| Command | Description |
|---------|-------------|
| `lint <file>` | Validate a `.rune` policy file |
| `eval <file>` | Evaluate a policy against a JSON input |
| `spec:check <file>` | Validate a `.runespec.json` schema |
| `spec:lint <file>` | Semantic lint of a `.runespec.json` |
| `spec:compile <file>` | Compile a `.runespec.json` to `.rune` |
| `compile [file]` | Compile a document into a policy using an LLM |

### Lint

```bash
npm run rune -- lint policy.rune
```

### Evaluate

```bash
npm run rune -- eval policy.rune --input input.json
```

Output:
```
Terminal   approve
Path       review -> manual_check -> approve
Steps      3
```

### Compile (LLM)

```bash
npm run rune -- compile recipe.txt --provider openai --api-key $OPENAI_API_KEY --out policy.rune
npm run rune -- compile --text "approve if score < 50, else reject" --provider deepseek --api-key $DEEPSEEK_API_KEY
```

Use `--draft-dir ./draft` to write a full analysis package:
- `policy.rune` — the extracted policy
- `report.md` — human-readable extraction report
- `warnings.json` — structured warnings
- `trace.json` — document → rule mapping

## Project Structure

```
packages/
  core/         Parser, validator, type checker, evaluator, spec compiler
  cli/          Command-line interface
  ingestion/    LLM-based policy extraction
test-suite/     Integration tests and fixtures
spec/           Language specification
```

## Documentation

See [HANDBOOK.md](docs/HANDBOOK.md) for the full language reference, grammar, error codes, and the spec format.

## Origin

Rune was extracted from production work on an AI-driven document validation platform
processing ~1,000 documents daily. It is the layer that makes the final decision
deterministic inside an otherwise probabilistic agent system.

## License

MIT — [LICENSE](./LICENSE)

---

Built by [Marcel Scognamiglio](https://marcelscog.vercel.app)
