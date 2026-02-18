import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import ora, { type Ora } from "ora";
import {
  ingest,
  extractText,
  createProvider,
  formatReport,
  generateReport,
  analyzeDraft,
  writeDraft,
  refinePolicy,
  type LLMProvider,
  type IngestionWarning,
  type IngestionResult,
  type TraceEntry,
} from "@rune/ingestion";
import {
  printError,
  printSuccess,
  printSection,
  theme,
} from "../ui.js";
import { runExtractWizard } from "../wizard.js";
import { runResolutionForm } from "../resolution.js";

interface IngestOpts {
  provider?: string;
  apiKey?: string;
  text?: string;
  out?: string;
  draftDir?: string;
  resume?: string;
  validate: boolean;
  retries: string;
  report: boolean;
}

function elapsed(startMs: number): string {
  return theme.dim(`(${((Date.now() - startMs) / 1000).toFixed(1)}s)`);
}

function observedProvider(
  base: LLMProvider,
  onAttempt: (attempt: number) => void
): LLMProvider {
  let attempt = 0;
  return {
    name: base.name,
    async generate(prompt: string): Promise<string> {
      onAttempt(++attempt);
      return base.generate(prompt);
    },
  };
}

function startTicker(spinner: Ora, startMs: number): ReturnType<typeof setInterval> {
  return setInterval(() => {
    const current = spinner.text;
    const stamp = elapsed(startMs);
    if (/\(\d+\.\d+s\)/.test(current)) {
      spinner.text = current.replace(/\(\d+\.\d+s\)/, stamp.replace(/^\s*/, ""));
    } else {
      spinner.text = `${current} ${stamp}`;
    }
  }, 500);
}

async function runExtract(opts: {
  documentText: string;
  sourcePath: string;
  provider: string;
  apiKey?: string;
  outputMode: "print" | "file" | "draft";
  outputPath: string;
  maxRetries: number;
  validate: boolean;
  report: boolean;
}) {
  const extracted = extractText(opts.sourcePath, opts.documentText);

  // ── Resolve provider ─────────────────────────────────────────────────────
  let baseProvider: LLMProvider;
  try {
    baseProvider = createProvider(opts.provider, opts.apiKey ? { apiKey: opts.apiKey } : undefined);
  } catch (e: any) {
    printError(`Provider error: ${e.message}`);
    process.exit(1);
  }

  // ── Spinner + ticker ─────────────────────────────────────────────────────
  const start = Date.now();
  const spinner = ora({ color: "cyan" }).start(
    `Connecting to ${theme.bold(baseProvider.name)}…`
  );
  let ticker = startTicker(spinner, start);

  process.on("SIGINT", () => {
    clearInterval(ticker);
    spinner.stop();
    console.log(`\n${theme.dim("Cancelled.")}`);
    process.exit(0);
  });

  const provider = observedProvider(baseProvider, (attempt) => {
    const label = attempt === 1
      ? `Generating policy`
      : `Retry ${attempt - 1}/${opts.maxRetries}`;
    spinner.text = `${theme.bold(label)} via ${baseProvider.name}`;
  });

  // ── Extract ──────────────────────────────────────────────────────────────
  let result;
  try {
    result = await ingest(extracted.text, {
      provider,
      maxRetries: opts.maxRetries,
      validateOutput: opts.validate,
    });
  } catch (e: any) {
    clearInterval(ticker);
    spinner.fail(theme.error(`Extraction error: ${e.message}`));
    process.exit(1);
  }

  // ── Handle failure ───────────────────────────────────────────────────────
  if (!result.valid) {
    clearInterval(ticker);
    spinner.fail(
      `${theme.error("Extraction failed")} after ${result.retries} retries ${elapsed(start)}`
    );
    for (const err of result.errors) {
      console.error(`  ${theme.warning(err)}`);
    }
    if (result.policy) {
      console.error(`\n${theme.dim("── Last generated policy ──────────────────────────────")}`);
      const lines = result.policy.split("\n");
      const errorLines = new Set(
        result.errors.flatMap((e) => {
          const m = e.match(/line (\d+)/g);
          return m ? m.map((s) => parseInt(s.replace("line ", ""), 10)) : [];
        })
      );
      lines.forEach((line, i) => {
        const num = String(i + 1).padStart(4, " ");
        if (errorLines.has(i + 1)) {
          console.error(`${theme.error(num)} ${theme.error("▶")} ${theme.error(line)}`);
        } else {
          console.error(`${theme.dim(num)}   ${line}`);
        }
      });
      console.error(theme.dim("───────────────────────────────────────────────────────"));
    }
    process.exit(1);
  }

  // ── Draft analysis ────────────────────────────────────────────────────────
  let analysis;
  if (opts.outputMode === "draft") {
    spinner.text = `${theme.bold("Analyzing")} draft for ING* warnings`;
    analysis = await analyzeDraft(extracted.text, result.policy, baseProvider);
  }

  // ── Final success ─────────────────────────────────────────────────────────
  clearInterval(ticker);
  spinner.succeed(
    `${theme.success("Policy extracted")} ${theme.dim(`via ${baseProvider.name}`)} ${elapsed(start)}`
  );

  // ── Structural warnings ───────────────────────────────────────────────────
  const structuralWarnings = result.warnings ?? [];
  if (structuralWarnings.length > 0) {
    console.log(`\n${theme.warning("⚠")} ${structuralWarnings.length} structural warning(s):`);
    for (const w of structuralWarnings) {
      console.log(`  ${theme.warning(w)}`);
    }
  }

  if (result.critique && result.critique.length > 0) {
    console.log(`\n${theme.bold("◇  Pre-parse critique")}`);
    for (const item of result.critique) {
      console.log(`  - ${item}`);
    }
  }

  // ── Resolution loop ───────────────────────────────────────────────────────
  if (opts.outputMode === "draft" && analysis) {
    let round = 0;
    const dismissedKeys = new Set<string>();

    while (true) {
      // Filter out warnings the user already dismissed in previous rounds
      analysis.warnings = analysis.warnings.filter(
        (w: IngestionWarning) => !dismissedKeys.has(`${w.code}:${w.message}`)
      );

      const blockers  = analysis.warnings.filter((w: IngestionWarning) => w.severity === "blocker");
      const actionable = analysis.warnings.filter(
        (w: IngestionWarning) => w.severity === "blocker" || w.severity === "warning"
      );

      if (actionable.length === 0) break;

      // After first round, show remaining state and ask if user wants to continue
      if (round > 0) {
        const summary = [
          blockers.length > 0
            ? theme.error(`${blockers.length} blocker(s) remain`)
            : theme.success("No blockers remain"),
          actionable.length - blockers.length > 0
            ? theme.warning(`${actionable.length - blockers.length} warning(s) remain`)
            : "",
        ].filter(Boolean).join("  ");
        console.log(`\n${summary}`);

        const cont = await import("@clack/prompts").then((p) =>
          p.confirm({ message: "Resolve remaining issues with another orchestrator pass?" })
        );
        const { isCancel } = await import("@clack/prompts");
        if (isCancel(cont) || !cont) break;
      }

      console.log();
      const resolutions = await runResolutionForm(analysis.warnings);
      if (!resolutions || resolutions.length === 0) break;

      // Track dismissed warnings — suppress from all future rounds
      for (const r of resolutions) {
        if (r.dismissed) dismissedKeys.add(`${r.code}:${r.message}`);
      }

      const refineSpinner = ora({ color: "cyan" }).start(
        `${theme.bold(`Refining`)} policy — pass ${round + 1}…`
      );
      const refineTicker = startTicker(refineSpinner, Date.now());

      const refined = await refinePolicy(
        extracted.text,
        result.policy,
        resolutions,
        baseProvider,
        opts.maxRetries
      );
      clearInterval(refineTicker);

      if (refined.valid) {
        refineSpinner.text = `${theme.bold("Re-analyzing")} refined policy…`;
        result = refined;
        analysis = await analyzeDraft(extracted.text, result.policy, baseProvider);
        refineSpinner.succeed(theme.success(`Pass ${round + 1} complete`));
      } else {
        refineSpinner.fail(theme.error("Refinement failed — keeping previous policy"));
        for (const err of refined.errors) {
          console.error(`  ${theme.warning(err)}`);
        }
        break;
      }

      round++;
    }

    // Final state after all rounds
    const remainingBlockers = analysis.warnings.filter((w: IngestionWarning) => w.severity === "blocker");
    if (remainingBlockers.length === 0) {
      console.log(`\n${theme.success("✓ No blockers — policy is ready to use")}`);
    }
  }

  // ── Write draft package ───────────────────────────────────────────────────
  const durationMs = Date.now() - start;
  if (opts.outputMode === "draft" && analysis) {
    writeDraft({
      draftDir: opts.outputPath,
      source: opts.sourcePath,
      sourceText: extracted.text,
      provider: baseProvider.name,
      durationMs,
      result,
      analysis,
    });
  }

  // ── Draft summary ─────────────────────────────────────────────────────────
  if (opts.outputMode === "draft" && analysis) {
    const blockers = analysis.warnings.filter((w: IngestionWarning) => w.severity === "blocker");
    const warns    = analysis.warnings.filter((w: IngestionWarning) => w.severity === "warning");
    const infos    = analysis.warnings.filter((w: IngestionWarning) => w.severity === "info");

    console.log(`\n${theme.bold("Draft package:")} ${theme.primary(opts.outputPath + "/")}`);
    console.log(`  ${theme.dim("policy.rune")}    generated policy`);
    console.log(`  ${theme.dim("report.md")}      human-readable summary`);
    console.log(`  ${theme.dim("warnings.json")}  structured warnings`);
    console.log(`  ${theme.dim("trace.json")}     document → rule mappings`);

    const warnLine = [
      blockers.length > 0 ? theme.error(`${blockers.length} blocker(s)`) : "",
      warns.length > 0    ? theme.warning(`${warns.length} warning(s)`) : "",
      infos.length > 0    ? theme.dim(`${infos.length} info`) : "",
    ].filter(Boolean).join("  ");
    if (warnLine) console.log(`\n  ${warnLine}`);

    if (blockers.length > 0) {
      console.log(`\n${theme.error("Blockers require attention before this policy can be used:")}`);
      for (const b of blockers) {
        console.log(`  ${theme.error("✖")} [${b.code}] ${b.message}`);
        if (b.excerpt) console.log(`    ${theme.dim(`"${b.excerpt}"`)}`);
      }
    }
  }

  // ── Report ─────────────────────────────────────────────────────────────────
  if (opts.report) {
    const report = generateReport(opts.sourcePath, extracted.sourceType, baseProvider.name, result, durationMs);
    console.log(formatReport(report));
  }

  // ── Write output ───────────────────────────────────────────────────────────
  if (opts.outputMode === "file") {
    writeFileSync(opts.outputPath, result.policy, "utf-8");
    printSuccess(`Written to ${theme.bold(opts.outputPath)}`);
  } else if (opts.outputMode === "print") {
    printSection("Generated Policy");
    console.log(theme.primary(result.policy));
  }
}

async function runResume(opts: {
  draftDir: string;
  provider: string;
  apiKey?: string;
  maxRetries: number;
}) {
  const { draftDir, provider: providerName, apiKey, maxRetries } = opts;

  // ── Read draft package ────────────────────────────────────────────────────
  const policyPath   = join(draftDir, "policy.rune");
  const warningsPath = join(draftDir, "warnings.json");
  const sourcePath   = join(draftDir, "source.txt");

  for (const p of [policyPath, warningsPath, sourcePath]) {
    if (!existsSync(p)) {
      printError(`Draft package missing required file: ${p}`);
      printError(`Run \`rune compile --draft-dir ${draftDir}\` first to create a complete draft.`);
      process.exit(1);
    }
  }

  let currentPolicy: string;
  let warningsData: { warnings: IngestionWarning[]; source: string };
  let documentText: string;

  try {
    currentPolicy = readFileSync(policyPath, "utf-8");
    warningsData  = JSON.parse(readFileSync(warningsPath, "utf-8"));
    documentText  = readFileSync(sourcePath, "utf-8");
  } catch (e: any) {
    printError(`Failed to read draft package: ${e.message}`);
    process.exit(1);
  }

  // Reconstruct analysis from warnings.json
  const analysis = {
    assumptions: [] as string[],
    warnings: warningsData.warnings,
    trace: [] as TraceEntry[],
  };

  // Try to load trace.json if present
  const tracePath = join(draftDir, "trace.json");
  if (existsSync(tracePath)) {
    try {
      const traceData = JSON.parse(readFileSync(tracePath, "utf-8"));
      analysis.trace = traceData.entries ?? [];
    } catch { /* ignore */ }
  }

  let result: IngestionResult = {
    policy:   currentPolicy,
    valid:    true,
    errors:   [],
    warnings: [],
    retries:  0,
    critique: [],
  };

  // ── Resolve provider ──────────────────────────────────────────────────────
  let baseProvider: LLMProvider;
  try {
    baseProvider = createProvider(providerName, apiKey ? { apiKey } : undefined);
  } catch (e: any) {
    printError(`Provider error: ${e.message}`);
    process.exit(1);
  }

  console.log(`\n${theme.bold("Resuming draft:")} ${theme.primary(draftDir + "/")}`);

  const blockerCount  = analysis.warnings.filter((w: IngestionWarning) => w.severity === "blocker").length;
  const warningCount  = analysis.warnings.filter((w: IngestionWarning) => w.severity === "warning").length;
  const infoCount     = analysis.warnings.filter((w: IngestionWarning) => w.severity === "info").length;

  const warnLine = [
    blockerCount > 0 ? theme.error(`${blockerCount} blocker(s)`) : "",
    warningCount > 0 ? theme.warning(`${warningCount} warning(s)`) : "",
    infoCount > 0    ? theme.dim(`${infoCount} info`) : "",
  ].filter(Boolean).join("  ");
  if (warnLine) console.log(`  ${warnLine}`);

  const start = Date.now();

  // ── Resolution loop (same as runExtract) ──────────────────────────────────
  let round = 0;
  const dismissedKeys = new Set<string>();

  while (true) {
    // Filter out warnings the user already dismissed in previous rounds
    analysis.warnings = analysis.warnings.filter(
      (w: IngestionWarning) => !dismissedKeys.has(`${w.code}:${w.message}`)
    );

    const blockers   = analysis.warnings.filter((w: IngestionWarning) => w.severity === "blocker");
    const actionable = analysis.warnings.filter(
      (w: IngestionWarning) => w.severity === "blocker" || w.severity === "warning"
    );

    if (actionable.length === 0) break;

    if (round > 0) {
      const summary = [
        blockers.length > 0
          ? theme.error(`${blockers.length} blocker(s) remain`)
          : theme.success("No blockers remain"),
        actionable.length - blockers.length > 0
          ? theme.warning(`${actionable.length - blockers.length} warning(s) remain`)
          : "",
      ].filter(Boolean).join("  ");
      console.log(`\n${summary}`);

      const cont = await import("@clack/prompts").then((p) =>
        p.confirm({ message: "Resolve remaining issues with another orchestrator pass?" })
      );
      const { isCancel } = await import("@clack/prompts");
      if (isCancel(cont) || !cont) break;
    }

    console.log();
    const resolutions = await runResolutionForm(analysis.warnings);
    if (!resolutions || resolutions.length === 0) break;

    // Track dismissed warnings — suppress from all future rounds
    for (const r of resolutions) {
      if (r.dismissed) dismissedKeys.add(`${r.code}:${r.message}`);
    }

    const refineSpinner = ora({ color: "cyan" }).start(
      `${theme.bold(`Refining`)} policy — pass ${round + 1}…`
    );
    const refineTicker = startTicker(refineSpinner, Date.now());

    const refined = await refinePolicy(
      documentText,
      result.policy,
      resolutions,
      baseProvider,
      maxRetries
    );
    clearInterval(refineTicker);

    if (refined.valid) {
      refineSpinner.text = `${theme.bold("Re-analyzing")} refined policy…`;
      result = refined;
      const reanalyzed = await analyzeDraft(documentText, result.policy, baseProvider);
      analysis.warnings = reanalyzed.warnings;
      analysis.trace    = reanalyzed.trace;
      analysis.assumptions = reanalyzed.assumptions;
      refineSpinner.succeed(theme.success(`Pass ${round + 1} complete`));
    } else {
      refineSpinner.fail(theme.error("Refinement failed — keeping previous policy"));
      for (const err of refined.errors) {
        console.error(`  ${theme.warning(err)}`);
      }
      break;
    }

    round++;
  }

  const remainingBlockers = analysis.warnings.filter((w: IngestionWarning) => w.severity === "blocker");
  if (remainingBlockers.length === 0) {
    console.log(`\n${theme.success("✓ No blockers — policy is ready to use")}`);
  }

  // ── Overwrite draft package with final state ──────────────────────────────
  if (round > 0) {
    writeDraft({
      draftDir,
      source:     warningsData.source,
      sourceText: documentText,
      provider:   baseProvider.name,
      durationMs: Date.now() - start,
      result,
      analysis,
    });
    console.log(`\n${theme.dim("Draft package updated:")} ${theme.primary(draftDir + "/")}`);
  }
}

export function registerCompile(program: Command): void {
  program
    .command("compile [file]")
    .description("Compile a natural-language document into a RUNE policy using an LLM")
    .option("--provider <name>", "LLM provider (openai, deepseek)")
    .option("--api-key <key>", "API key (or set DEEPSEEK_API_KEY / OPENAI_API_KEY)")
    .option("--text <string>", "Inline text input instead of a file")
    .option("--out <path>", "Output path for the .rune file")
    .option("--draft-dir <path>", "Write full draft package to this directory")
    .option("--resume <dir>", "Resume an existing draft — re-run resolution loop on saved warnings")
    .option("--no-validate", "Skip validation of the generated policy")
    .option("--retries <n>", "Max retries on validation failure", "3")
    .option("--report", "Print a full ingestion report")
    .action(async (file: string | undefined, opts: IngestOpts) => {

      // ── Resume mode ────────────────────────────────────────────────────────
      if (opts.resume) {
        if (!opts.provider) {
          printError("--provider is required for --resume.");
          process.exit(1);
        }
        const apiKey = opts.apiKey ?? process.env.DEEPSEEK_API_KEY ?? process.env.OPENAI_API_KEY ?? process.env.LLM_API_KEY;
        await runResume({
          draftDir:   opts.resume,
          provider:   opts.provider,
          apiKey,
          maxRetries: parseInt(opts.retries, 10),
        });
        return;
      }

      const isInteractive = !opts.provider && !opts.text && !file;

      // ── Interactive wizard ─────────────────────────────────────────────────
      if (isInteractive) {
        const result = await runExtractWizard();
        if (!result) process.exit(0);

        await runExtract({
          documentText: result.documentText,
          sourcePath:   result.sourcePath,
          provider:     result.provider,
          apiKey:       result.apiKey,
          outputMode:   result.outputMode,
          outputPath:   result.outputPath,
          maxRetries:   result.maxRetries,
          validate:     result.validate,
          report:       false,
        });
        return;
      }

      // ── Flag-driven mode (CI / scripting) ──────────────────────────────────
      let documentText: string;
      let sourcePath: string;

      if (opts.text) {
        documentText = opts.text;
        sourcePath = "<inline text>";
      } else if (file) {
        try {
          documentText = readFileSync(file, "utf-8");
          sourcePath = file;
        } catch {
          printError(`Cannot read file: ${file}`);
          process.exit(1);
        }
      } else {
        printError("Provide a file path, --text, or run without flags for interactive mode.");
        process.exit(1);
      }

      if (!opts.provider) {
        printError("--provider is required in non-interactive mode.");
        process.exit(1);
      }

      const apiKey = opts.apiKey ?? process.env.DEEPSEEK_API_KEY ?? process.env.OPENAI_API_KEY ?? process.env.LLM_API_KEY;

      const outputMode = opts.draftDir ? "draft" : opts.out ? "file" : "print";
      const outputPath = opts.draftDir ?? opts.out ?? "";

      await runExtract({
        documentText,
        sourcePath,
        provider:   opts.provider,
        apiKey,
        outputMode,
        outputPath,
        maxRetries: parseInt(opts.retries, 10),
        validate:   opts.validate,
        report:     opts.report ?? false,
      });
    });
}
