import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname, basename, extname } from "node:path";
import {
  parse,
  validateStructural,
  typeCheck,
  formatError,
  RuneParseError,
  explainPolicy,
  generateMermaid,
} from "@rune/core";
import { Command } from "commander";
import {
  printSuccess,
  printError,
  theme,
  printBoxed,
  formatExplanation,
} from "../ui.js";

export function registerLint(program: Command): void {
  program
    .command("lint <file>")
    .description("Lint a .rune policy file for structural and type errors")
    .option("--plain-en", "Output the policy logic in plain English")
    .option("--plain-pt", "Output the policy logic in plain Portuguese")
    .option("--mermaid", "Generate a Mermaid diagram file (.mmd)")
    .action((file: string, options: { plainEn?: boolean; plainPt?: boolean; mermaid?: boolean }) => {
      try {
        const source = readFileSync(file, "utf-8");
        const ast = parse(source);
        const all = [...validateStructural(ast), ...typeCheck(ast)];

        const errors   = all.filter((e) => e.severity === "error");
        const warnings = all.filter((e) => e.severity === "warning");

        if (warnings.length > 0) {
          console.log(`${theme.warning("⚠")} ${theme.bold(file)} — ${warnings.length} warning(s):`);
          for (const w of warnings) {
            console.log(`  ${theme.warning(formatError(w))}`);
          }
        }

        if (errors.length > 0) {
          printError(`${theme.bold(file)} — ${errors.length} error(s):`);
          for (const err of errors) {
            console.error(`  ${theme.error(formatError(err))}`);
          }
          process.exit(1);
        }

        printSuccess(
          `${theme.bold(file)} — no errors` +
          (warnings.length > 0 ? `, ${warnings.length} warning(s)` : "")
        );

        if (options.plainEn) {
          printBoxed("English Explanation", formatExplanation(explainPolicy(ast, "en")));
        }

        if (options.plainPt) {
          printBoxed("Explicação em Português", formatExplanation(explainPolicy(ast, "pt")));
        }

        if (options.mermaid) {
          const mermaidSource = generateMermaid(ast);
          const dir = dirname(file);
          const name = basename(file, extname(file));
          const outputPath = resolve(dir, `${name}.mmd`);
          
          writeFileSync(outputPath, mermaidSource);
          printSuccess(`Mermaid diagram generated: ${theme.bold(outputPath)}`);
        }

        process.exit(0);
      } catch (e: any) {
        if (e instanceof RuneParseError) {
          printError(`${theme.bold(file)} — parse error:`);
          console.error(`  ${theme.error(formatError(e.error))}`);
          process.exit(1);
        }
        throw e;
      }
    });
}
