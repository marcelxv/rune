import path from "node:path";
import {
  appendFile,
  mkdir,
  readFile,
  readdir,
  stat,
  writeFile,
} from "node:fs/promises";
import {
  DATA_DIR,
  DEFAULT_DELAY_MS,
  DEFAULT_MODEL,
  DEFAULT_REPETITIONS,
  RESULTS_DIR,
  RUNE_POLICY_PATH,
  SOP_DOCUMENT_PATH,
  TEST_INPUTS_PATH,
  ensureResultsDir,
  sleep,
} from "./config";
import { computePipelineMetrics } from "./analysis/metrics";
import { writeReports } from "./analysis/report";
import { runBaselineCase } from "./pipelines/baseline";
import { buildRunePipeline } from "./pipelines/rune-pipeline";
import type {
  ExperimentReport,
  PipelineName,
  PipelineRunRecord,
  TestCase,
  TestCaseFile,
} from "./types";

interface CliOptions {
  baselineOnly: boolean;
  runeOnly: boolean;
  analyzeOnly: boolean;
  repetitions: number;
  delayMs: number;
  limitCases?: number;
  runId?: string;
  model: string;
}

interface RunMetadata {
  runId: string;
  startedAt: string;
  completedAt?: string;
  model: string;
  repetitions: number;
  delayMs: number;
  totalCases: number;
  activePipelines: PipelineName[];
  caseIds: number[];
  dataDir: string;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  await ensureResultsDir();

  if (options.analyzeOnly) {
    await runAnalyzeOnly(options);
    return;
  }

  const [sopDocument, policySource, testCases] = await Promise.all([
    readFile(SOP_DOCUMENT_PATH, "utf-8"),
    readFile(RUNE_POLICY_PATH, "utf-8"),
    loadTestCases(TEST_INPUTS_PATH),
  ]);

  const activeCases = options.limitCases ? testCases.slice(0, options.limitCases) : testCases;
  const activePipelines = selectedPipelines(options);
  if (!process.env.DEEPSEEK_API_KEY) {
    throw new Error(
      "Missing DEEPSEEK_API_KEY. Set it before running experiments, or use --analyze-only.",
    );
  }

  const runId = makeRunId();
  const runDir = path.join(RESULTS_DIR, runId);
  await mkdir(runDir, { recursive: true });

  const metadata: RunMetadata = {
    runId,
    startedAt: new Date().toISOString(),
    model: options.model,
    repetitions: options.repetitions,
    delayMs: options.delayMs,
    totalCases: activeCases.length,
    activePipelines,
    caseIds: activeCases.map((testCase) => testCase.id),
    dataDir: DATA_DIR,
  };

  await writeMetadata(runDir, metadata);

  console.log(`Starting SOP-Bench run ${runId}`);
  console.log(`Pipelines: ${activePipelines.join(", ")}`);
  console.log(`Cases: ${activeCases.length} | Repetitions: ${options.repetitions} | Delay: ${options.delayMs}ms`);

  const baselineRecords: PipelineRunRecord[] = [];
  const runeRecords: PipelineRunRecord[] = [];
  const totalPlannedCalls = activePipelines.length * activeCases.length * options.repetitions;
  let completedCalls = 0;

  const runeRunner = activePipelines.includes("rune")
    ? buildRunePipeline(policySource)
    : null;

  for (const pipeline of activePipelines) {
    const outputFile = path.join(runDir, `${pipeline}.jsonl`);
    await writeFile(outputFile, "", "utf-8");

    for (const testCase of activeCases) {
      for (let repetition = 1; repetition <= options.repetitions; repetition += 1) {
        const result = pipeline === "baseline"
          ? await runBaselineCase({
            sopDocument,
            testCase,
            model: options.model,
          })
          : await runeRunner!({
            testCase,
            model: options.model,
          });

        const record: PipelineRunRecord = {
          runId,
          timestamp: new Date().toISOString(),
          pipeline,
          repetition,
          caseId: testCase.id,
          category: testCase.category,
          description: testCase.description,
          groundTruth: testCase.groundTruth,
          decision: result.decision,
          isCorrect: result.decision === testCase.groundTruth,
          reasoning: result.reasoning,
          rawResponse: result.rawResponse,
          extractedFacts: result.extractedFacts,
          latencyMs: result.latencyMs,
          usage: result.usage,
          error: result.error,
        };

        if (pipeline === "baseline") {
          baselineRecords.push(record);
        } else {
          runeRecords.push(record);
        }

        await appendFile(outputFile, `${JSON.stringify(record)}\n`, "utf-8");

        completedCalls += 1;
        if (completedCalls % 25 === 0 || completedCalls === totalPlannedCalls) {
          console.log(`Progress: ${completedCalls}/${totalPlannedCalls}`);
        }

        if (options.delayMs > 0 && completedCalls < totalPlannedCalls) {
          await sleep(options.delayMs);
        }
      }
    }
  }

  metadata.completedAt = new Date().toISOString();
  await writeMetadata(runDir, metadata);

  const report = buildReport({
    runId,
    generatedAt: new Date().toISOString(),
    model: options.model,
    repetitions: options.repetitions,
    delayMs: options.delayMs,
    totalCases: activeCases.length,
    baselineRecords,
    runeRecords,
    activeCases,
  });

  const reportPaths = await writeReports(runDir, report);

  console.log("Run complete.");
  console.log(`- Results dir: ${runDir}`);
  console.log(`- JSON report: ${reportPaths.jsonPath}`);
  console.log(`- Markdown report: ${reportPaths.markdownPath}`);
}

async function runAnalyzeOnly(options: CliOptions): Promise<void> {
  const runId = options.runId ?? await getLatestRunId();
  if (!runId) {
    throw new Error("No run folder found under experiments/sop-bench/results.");
  }

  const runDir = path.join(RESULTS_DIR, runId);
  const metadata = await readMetadata(runDir);
  const allCases = await loadTestCases(TEST_INPUTS_PATH);

  const [baselineRecords, runeRecords] = await Promise.all([
    readJsonl(path.join(runDir, "baseline.jsonl")),
    readJsonl(path.join(runDir, "rune.jsonl")),
  ]);

  const caseIds = new Set<number>(
    metadata?.caseIds
      ?? [...baselineRecords, ...runeRecords].map((record) => record.caseId),
  );
  const activeCases = allCases.filter((testCase) => caseIds.has(testCase.id));

  const repetitions = metadata?.repetitions ?? inferRepetitions(baselineRecords, runeRecords);
  const report = buildReport({
    runId,
    generatedAt: new Date().toISOString(),
    model: metadata?.model ?? options.model,
    repetitions,
    delayMs: metadata?.delayMs ?? options.delayMs,
    totalCases: activeCases.length,
    baselineRecords,
    runeRecords,
    activeCases,
  });

  const reportPaths = await writeReports(runDir, report);
  console.log(`Analyzed run ${runId}`);
  console.log(`- JSON report: ${reportPaths.jsonPath}`);
  console.log(`- Markdown report: ${reportPaths.markdownPath}`);
}

function buildReport(params: {
  runId: string;
  generatedAt: string;
  model: string;
  repetitions: number;
  delayMs: number;
  totalCases: number;
  baselineRecords: PipelineRunRecord[];
  runeRecords: PipelineRunRecord[];
  activeCases: TestCase[];
}): ExperimentReport {
  const report: ExperimentReport = {
    runId: params.runId,
    generatedAt: params.generatedAt,
    model: params.model,
    repetitions: params.repetitions,
    delayMs: params.delayMs,
    totalCases: params.totalCases,
  };

  if (params.baselineRecords.length > 0) {
    report.baseline = computePipelineMetrics({
      pipeline: "baseline",
      records: params.baselineRecords,
      testCases: params.activeCases,
      repetitions: params.repetitions,
    });
  }

  if (params.runeRecords.length > 0) {
    report.rune = computePipelineMetrics({
      pipeline: "rune",
      records: params.runeRecords,
      testCases: params.activeCases,
      repetitions: params.repetitions,
    });
  }

  return report;
}

async function loadTestCases(filePath: string): Promise<TestCase[]> {
  const raw = await readFile(filePath, "utf-8");
  const parsed = JSON.parse(raw) as TestCaseFile;
  if (!parsed?.cases || !Array.isArray(parsed.cases)) {
    throw new Error(`Invalid test case file: ${filePath}`);
  }
  return parsed.cases;
}

async function writeMetadata(runDir: string, metadata: RunMetadata): Promise<void> {
  await writeFile(path.join(runDir, "metadata.json"), JSON.stringify(metadata, null, 2), "utf-8");
}

async function readMetadata(runDir: string): Promise<RunMetadata | null> {
  try {
    const raw = await readFile(path.join(runDir, "metadata.json"), "utf-8");
    return JSON.parse(raw) as RunMetadata;
  } catch {
    return null;
  }
}

async function readJsonl(filePath: string): Promise<PipelineRunRecord[]> {
  try {
    const raw = await readFile(filePath, "utf-8");
    const lines = raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    return lines.map((line) => JSON.parse(line) as PipelineRunRecord);
  } catch {
    return [];
  }
}

function inferRepetitions(
  baselineRecords: PipelineRunRecord[],
  runeRecords: PipelineRunRecord[],
): number {
  const records = baselineRecords.length > 0 ? baselineRecords : runeRecords;
  const countsByCase = new Map<number, number>();
  for (const record of records) {
    countsByCase.set(record.caseId, (countsByCase.get(record.caseId) ?? 0) + 1);
  }
  const values = [...countsByCase.values()];
  return values.length > 0 ? Math.max(...values) : DEFAULT_REPETITIONS;
}

function selectedPipelines(options: CliOptions): PipelineName[] {
  if (options.baselineOnly && options.runeOnly) {
    throw new Error("Use either --baseline-only or --rune-only, not both.");
  }
  if (options.baselineOnly) return ["baseline"];
  if (options.runeOnly) return ["rune"];
  return ["baseline", "rune"];
}

function parseArgs(args: string[]): CliOptions {
  if (args.includes("--help") || args.includes("-h")) {
    printUsage();
    process.exit(0);
  }

  const options: CliOptions = {
    baselineOnly: false,
    runeOnly: false,
    analyzeOnly: false,
    repetitions: DEFAULT_REPETITIONS,
    delayMs: DEFAULT_DELAY_MS,
    model: DEFAULT_MODEL,
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--baseline-only":
        options.baselineOnly = true;
        break;
      case "--rune-only":
        options.runeOnly = true;
        break;
      case "--analyze-only":
        options.analyzeOnly = true;
        break;
      case "--reps":
        options.repetitions = parsePositiveInt(args[++i], "--reps");
        break;
      case "--delay-ms":
        options.delayMs = parseNonNegativeInt(args[++i], "--delay-ms");
        break;
      case "--limit":
        options.limitCases = parsePositiveInt(args[++i], "--limit");
        break;
      case "--run-id":
        options.runId = args[++i];
        break;
      case "--model":
        options.model = args[++i] ?? DEFAULT_MODEL;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function printUsage(): void {
  console.log("SOP-Bench runner");
  console.log("Requires DEEPSEEK_API_KEY for non-analysis runs.");
  console.log("");
  console.log("Usage:");
  console.log("  npx tsx experiments/sop-bench/run.ts [options]");
  console.log("");
  console.log("Options:");
  console.log("  --baseline-only       Run only the baseline pipeline");
  console.log("  --rune-only           Run only the Rune pipeline");
  console.log("  --analyze-only        Recompute report from an existing run folder");
  console.log("  --run-id <id>         Analyze a specific run id (with --analyze-only)");
  console.log("  --reps <n>            Repetitions per input (default: 10)");
  console.log("  --delay-ms <n>        Delay between calls in milliseconds");
  console.log("  --limit <n>           Run only the first N test cases");
  console.log("  --model <name>        DeepSeek model name");
  console.log("  -h, --help            Show help");
}

function parsePositiveInt(value: string | undefined, flag: string): number {
  if (!value) throw new Error(`Missing value for ${flag}`);
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid value for ${flag}: ${value}`);
  }
  return parsed;
}

function parseNonNegativeInt(value: string | undefined, flag: string): number {
  if (!value) throw new Error(`Missing value for ${flag}`);
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid value for ${flag}: ${value}`);
  }
  return parsed;
}

function makeRunId(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function getLatestRunId(): Promise<string | null> {
  const entries = await readdir(RESULTS_DIR, { withFileTypes: true });
  const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  if (dirs.length === 0) {
    return null;
  }

  const enriched = await Promise.all(
    dirs.map(async (name) => {
      const fullPath = path.join(RESULTS_DIR, name);
      const info = await stat(fullPath);
      return { name, mtimeMs: info.mtimeMs };
    }),
  );

  enriched.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return enriched[0]?.name ?? null;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
