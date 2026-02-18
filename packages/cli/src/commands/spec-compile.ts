import { readFileSync, writeFileSync } from "node:fs";
import { compileSpec, formatError, RuneValidationError } from "@rune/core";
import { Command } from "commander";
import { printSuccess, printError, printkv, theme } from "../ui.js";

export function registerSpecCompile(program: Command): void {
  program
    .command("spec:compile <file>")
    .description("Compile a .runespec.json to a .rune rule file and AST JSON")
    .requiredOption("--out-rule <path>", "Output path for .rune rule file")
    .requiredOption("--out-ast <path>", "Output path for AST JSON file")
    .action((file: string, opts: { outRule: string; outAst: string }) => {
      try {
        const raw = JSON.parse(readFileSync(file, "utf-8"));
        const result = compileSpec(raw);

        writeFileSync(opts.outRule, result.rule, "utf-8");
        writeFileSync(opts.outAst, JSON.stringify(result.ast, null, 2), "utf-8");

        printSuccess(`Compiled successfully`);
        printkv("Rule", opts.outRule);
        printkv("AST", opts.outAst);
        process.exit(0);
      } catch (e) {
        if (e instanceof RuneValidationError) {
          printError(`Compilation failed:`);
          for (const err of e.errors) {
            console.error(`  ${theme.warning(formatError(err))}`);
          }
          process.exit(1);
        }
        if (e instanceof SyntaxError) {
          printError(`${theme.bold(file)} — invalid JSON: ${e.message}`);
          process.exit(1);
        }
        throw e;
      }
    });
}
