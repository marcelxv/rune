#!/usr/bin/env node
import { Command } from "commander";
import { registerLint } from "./commands/lint.js";
import { registerEval } from "./commands/eval.js";
import { registerSpecCheck } from "./commands/spec-check.js";
import { registerSpecLint } from "./commands/spec-lint.js";
import { registerSpecCompile } from "./commands/spec-compile.js";
import { registerCompile } from "./commands/compile.js";
import { registerGsi } from "./commands/gsi.js";
import { printBanner } from "./ui.js";

const program = new Command();

// Show banner if no args or --help is passed
if (process.argv.length <= 2 || process.argv.includes('--help') || process.argv.includes('-h')) {
  printBanner();
}

program
  .name("rune")
  .description("RUNE — Deterministic rule engine for agent systems")
  .version("0.1.0");

registerLint(program);
registerEval(program);
registerSpecCheck(program);
registerSpecLint(program);
registerSpecCompile(program);
registerCompile(program);
registerGsi(program);

program.parse();
