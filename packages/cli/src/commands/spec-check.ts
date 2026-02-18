import { readFileSync } from "node:fs";
import { RuneSpecSchema } from "@rune/core";
import { Command } from "commander";
import { printSuccess, printError, theme } from "../ui.js";

export function registerSpecCheck(program: Command): void {
  program
    .command("spec:check <file>")
    .description("Validate a .runespec.json file against the schema")
    .action((file: string) => {
      try {
        const raw = JSON.parse(readFileSync(file, "utf-8"));
        const result = RuneSpecSchema.safeParse(raw);

        if (result.success) {
          printSuccess(`${theme.bold(file)} — valid spec schema`);
          process.exit(0);
        } else {
          printError(`${theme.bold(file)} — schema errors:`);
          for (const issue of result.error.issues) {
            console.error(`  [SPEC001] ${issue.path.join(".")}: ${theme.warning(issue.message)}`);
          }
          process.exit(1);
        }
      } catch (e) {
        if (e instanceof SyntaxError) {
          printError(`${theme.bold(file)} — invalid JSON: ${e.message}`);
          process.exit(1);
        }
        throw e;
      }
    });
}
