import { readFileSync } from "node:fs";
import {
  RuneSpecSchema,
  validateSpec,
  formatError,
} from "@rune/core";
import type { RuneSpec } from "@rune/core";
import { Command } from "commander";
import { printSuccess, printError, theme } from "../ui.js";

export function registerSpecLint(program: Command): void {
  program
    .command("spec:lint <file>")
    .description("Lint a .runespec.json for schema and semantic errors")
    .action((file: string) => {
      try {
        const raw = JSON.parse(readFileSync(file, "utf-8"));
        const schemaResult = RuneSpecSchema.safeParse(raw);

        if (!schemaResult.success) {
          printError(`${theme.bold(file)} — schema errors:`);
          for (const issue of schemaResult.error.issues) {
            console.error(`  [SPEC001] ${issue.path.join(".")}: ${theme.warning(issue.message)}`);
          }
          process.exit(1);
          return;
        }

        const spec: RuneSpec = schemaResult.data;
        const errors = validateSpec(spec);

        if (errors.length === 0) {
          printSuccess(`${theme.bold(file)} — no errors`);
          process.exit(0);
        } else {
          printError(`${theme.bold(file)} — ${errors.length} error(s):`);
          for (const err of errors) {
            console.error(`  ${theme.warning(formatError(err))}`);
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
