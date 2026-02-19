# SOP-Bench Replica Experiment

This experiment compares two refund decision pipelines:

- **Baseline**: SOP text + case JSON -> LLM returns final decision.
- **Rune**: case JSON -> LLM extracts facts -> Rune `evaluate()` returns deterministic decision.

## Run

```bash
npx tsx experiments/sop-bench/run.ts
```

## Useful flags

- `--baseline-only`
- `--rune-only`
- `--analyze-only`
- `--run-id <id>`
- `--reps <n>`
- `--delay-ms <n>`
- `--limit <n>`
- `--model <deepseek-model>`

## Validation commands

```bash
node packages/cli/dist/index.js lint experiments/sop-bench/data/refund.rune
node packages/cli/dist/index.js gsi experiments/sop-bench/data/refund.rune
```
