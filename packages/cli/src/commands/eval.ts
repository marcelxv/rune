import {
  readFileSync,
} from "fs";
import {
  parse,
  validateStructural,
  typeCheck,
  formatError,
  evaluate,
  RuneValidationError,
  explainEvaluation,
  RuneParseError,
  RuneEvalError,
} from "@rune/core";
import type { EvalInput } from "@rune/core";
import { Command } from "commander";
import {
  printError,
  theme,
  printBoxed,
  formatExplanation,
} from "../ui.js";

export function registerEval(program: Command): void {
  program
    .command("eval <file>")
    .description("Evaluate a .rune policy with given inputs")
    .requiredOption("--input <inputFile>", "JSON file with input values")
    .option("--plain-en", "Output the policy logic in plain English")
    .option("--plain-pt", "Output the policy logic in plain Portuguese")
    .action((file: string, opts: { input: string; plainEn?: boolean; plainPt?: boolean }) => {
      try {
        const source = readFileSync(file, "utf-8");
        const ast = parse(source);

        const allDiagnostics = [...validateStructural(ast), ...typeCheck(ast)];
        const errors = allDiagnostics.filter((e) => e.severity === "error");
        if (errors.length > 0) {
          printError(`Policy has validation errors:`);
          for (const err of errors) {
            console.error(`  ${theme.warning(formatError(err))}`);
          }
          process.exit(1);
        }

        const inputData: EvalInput = JSON.parse(readFileSync(opts.input, "utf-8"));
        const result = evaluate(ast, inputData);

        const resultText = [
          `${theme.dim("Terminal".padEnd(20))} ${result.terminal === "pass" ? theme.success(result.terminal) : theme.error(result.terminal)}`,
          `${theme.dim("Path".padEnd(20))} ${theme.primary(result.path.join(" ➜ "))}`,
          `${theme.dim("Steps".padEnd(20))} ${theme.primary(String(result.steps))}`,
        ].join("\n");

        printBoxed("Evaluation Result", resultText);

        if (opts.plainEn) {
          printBoxed("English Explanation", formatExplanation(explainEvaluation(ast, inputData, "en")));
        }

        if (opts.plainPt) {
          printBoxed("Explicação em Português", formatExplanation(explainEvaluation(ast, inputData, "pt")));
        }

        process.exit(0);
      } catch (e: any) {
        if (e instanceof RuneParseError) {
          printError(`${theme.bold(file)} — parse error:`);
          console.error(theme.error(formatError(e.error)));
          process.exit(1);
        } else if (e instanceof RuneValidationError) {
          printError(`${theme.bold(file)} — validation errors:`);
          for (const err of e.errors) {
            console.error(theme.error(formatError(err)));
          }
          process.exit(1);
        } else if (e instanceof RuneEvalError) {
          printError("Eval error:");
          console.error(theme.error(formatError(e.error)));
          process.exit(1);
        } else {
          printError("Unexpected error", e);
          process.exit(1);
        }
      }
    });
}
