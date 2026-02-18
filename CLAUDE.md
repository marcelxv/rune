# Claude Code — Rune Project

See **[AGENTS.md](./AGENTS.md)** for the complete Rune language reference, CLI commands,
modeling rules, and common agent workflows. Read it before editing any `.rune` file or
any package in this repo.

---

## Dev workflow

```bash
npm run build          # build all packages (always do this after edits)
npm run build -w @rune/core       # build only core
npm run build -w @rune/cli        # build only CLI
npm run build -w @rune/ingestion  # build only ingestion

# Run CLI during development
node packages/cli/dist/index.js <command>
```

## Key rules for this repo

- After editing any TypeScript file, run `npm run build` before testing
- Policy files use `.rune` extension — lint before evaluating
- Never commit `node_modules/` or `dist/` directories
- All packages are TypeScript strict mode — no `any` without explicit cast
- CLI uses `@clack/prompts` for interactive UI — see existing commands for patterns
- LLM provider calls go through `@rune/ingestion`'s `LLMProvider` interface, never direct

## Package boundaries

| Package | Owns |
|---------|------|
| `@rune/core` | Language: parse, validate, type-check, evaluate. No I/O, no LLM. |
| `@rune/ingestion` | LLM extraction, pre-parsing, analysis, refinement. No CLI concerns. |
| `@rune/cli` | All user-facing commands and TUI. Depends on core + ingestion. |
