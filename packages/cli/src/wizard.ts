import * as p from "@clack/prompts";
import chalk from "chalk";
import { readFileSync, existsSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { createProvider } from "@rune/ingestion";
import { theme } from "./ui.js";
import { runRecipeInterview } from "./recipe-interview.js";

// ── Step breadcrumb ──────────────────────────────────────────────────────────

type StepStatus = "pending" | "current" | "done";

interface Step {
  id: string;
  label: string;
  status: StepStatus;
}

function renderStepper(steps: Step[]): void {
  const parts = steps.map((s) => {
    if (s.status === "done")    return theme.success(`✓ ${s.label}`);
    if (s.status === "current") return chalk.bgCyan.black(` ${s.label} `);
    return theme.dim(`□ ${s.label}`);
  });
  process.stdout.write("\n" + parts.join(theme.dim("  →  ")) + "\n\n");
}

function advance(steps: Step[], doneId: string): void {
  for (let i = 0; i < steps.length; i++) {
    if (steps[i]?.id === doneId) {
      if (steps[i]) steps[i]!.status = "done";
      if (steps[i + 1]) steps[i + 1]!.status = "current";
      return;
    }
  }
}

// ── Wizard result ────────────────────────────────────────────────────────────

export interface WizardResult {
  documentText: string;
  sourcePath: string;
  provider: string;
  apiKey: string;
  outputMode: "print" | "file" | "draft";
  outputPath: string;
  maxRetries: number;
  validate: boolean;
}

// ── Main wizard ──────────────────────────────────────────────────────────────

export async function runExtractWizard(): Promise<WizardResult | null> {
  const steps: Step[] = [
    { id: "source",   label: "Source",   status: "current" },
    { id: "provider", label: "Provider", status: "pending" },
    { id: "output",   label: "Output",   status: "pending" },
    { id: "run",      label: "Extract",  status: "pending" },
  ];

  console.clear();
  renderStepper(steps);

  // ── Step 1: Source ───────────────────────────────────────────────────────

  const sourceMode = await p.select({
    message: "What is the source document?",
    options: [
      { value: "file",      label: "Provide a file path",       hint: "PDF, markdown, or plain text" },
      { value: "text",      label: "Enter text directly",        hint: "Paste the document content inline" },
      { value: "interview", label: "I don't have a document yet", hint: "Answer questions and Rune writes the recipe for you" },
    ],
  });
  if (p.isCancel(sourceMode)) { p.cancel("Cancelled."); return null; }

  let documentText = "";
  let sourcePath = "";

  if (sourceMode === "file") {
    const filePath = await p.text({
      message: "File path:",
      placeholder: "./sop.txt",
      validate: (v) => {
        if (!v?.trim()) return "Path is required";
        if (!existsSync(v.trim())) return `File not found: ${v.trim()}`;
      },
    });
    if (p.isCancel(filePath)) { p.cancel("Cancelled."); return null; }
    sourcePath = (filePath as string).trim();
    documentText = readFileSync(sourcePath, "utf-8");
  } else if (sourceMode === "text") {
    const inlineText = await p.text({
      message: "Document text:",
      placeholder: "Paste or type the document content here…",
      validate: (v) => (!v?.trim() ? "Text is required" : undefined),
    });
    if (p.isCancel(inlineText)) { p.cancel("Cancelled."); return null; }
    documentText = (inlineText as string).trim();
    sourcePath = "<inline text>";
  }
  // "interview" — documentText filled after provider step

  advance(steps, "source");
  console.clear();
  renderStepper(steps);

  // ── Step 2: Provider ─────────────────────────────────────────────────────

  const providerChoice = await p.select({
    message: "Which LLM provider?",
    options: [
      { value: "deepseek", label: "DeepSeek", hint: "deepseek-chat · fast & cheap" },
      { value: "openai",   label: "OpenAI",   hint: "gpt-4o · highest quality" },
      { value: "custom",   label: "Custom…",  hint: "Enter a provider name manually" },
    ],
  });
  if (p.isCancel(providerChoice)) { p.cancel("Cancelled."); return null; }

  let providerName = providerChoice as string;
  if (providerChoice === "custom") {
    const custom = await p.text({
      message: "Provider name:",
      placeholder: "my-provider",
      validate: (v) => (!v?.trim() ? "Required" : undefined),
    });
    if (p.isCancel(custom)) { p.cancel("Cancelled."); return null; }
    providerName = (custom as string).trim();
  }

  // API key — check env first
  const envKey =
    process.env.DEEPSEEK_API_KEY ??
    process.env.OPENAI_API_KEY ??
    process.env.LLM_API_KEY;

  let apiKey = envKey ?? "";
  if (!apiKey) {
    const keyInput = await p.password({
      message: `API key for ${providerName}:`,
      validate: (v) => (!v?.trim() ? "API key is required" : undefined),
    });
    if (p.isCancel(keyInput)) { p.cancel("Cancelled."); return null; }
    apiKey = (keyInput as string).trim();
  } else {
    p.note(
      `Found in environment  ${theme.dim("(DEEPSEEK_API_KEY / OPENAI_API_KEY / LLM_API_KEY)")}`,
      "API key"
    );
  }

  advance(steps, "provider");

  // ── Interview (when no document) ─────────────────────────────────────────
  // Runs after provider is known since it needs the LLM to generate the recipe.

  if (sourceMode === "interview") {
    let provider;
    try {
      provider = createProvider(providerName, apiKey ? { apiKey } : undefined);
    } catch (e: any) {
      p.cancel(`Provider error: ${e.message}`);
      return null;
    }

    const interviewResult = await runRecipeInterview(provider);
    if (!interviewResult) return null;

    documentText = interviewResult.recipeText;
    sourcePath   = interviewResult.sourcePath;
  }

  console.clear();
  renderStepper(steps);

  // ── Step 3: Output ───────────────────────────────────────────────────────

  const outputMode = await p.select({
    message: "Where should the extracted policy go?",
    options: [
      { value: "draft", label: "Full draft package", hint: "policy.rune + report.md + warnings.json + trace.json" },
      { value: "file",  label: "Save to .rune file", hint: "Write only the policy file" },
      { value: "print", label: "Print to terminal",  hint: "No files written" },
    ],
  });
  if (p.isCancel(outputMode)) { p.cancel("Cancelled."); return null; }

  let outputPath = "";
  if (outputMode === "draft") {
    const defaultBase =
      sourcePath && sourcePath !== "<inline text>" && !sourcePath.startsWith("<generated")
        ? basename(sourcePath, extname(sourcePath))
        : sourcePath.startsWith("<generated")
          ? sourcePath.replace(/^<generated: /, "").replace(/>$/, "").replace(/\s+/g, "_")
          : "inline";
    const defaultDir = join(".rune/drafts", defaultBase);
    const dir = await p.text({
      message: "Draft directory:",
      placeholder: defaultDir,
      initialValue: defaultDir,
      validate: (v) => (!v?.trim() ? "Required" : undefined),
    });
    if (p.isCancel(dir)) { p.cancel("Cancelled."); return null; }
    outputPath = (dir as string).trim();
  } else if (outputMode === "file") {
    const defaultFile =
      sourcePath && sourcePath !== "<inline text>" && !sourcePath.startsWith("<generated")
        ? join("./policies", basename(sourcePath, extname(sourcePath)) + ".rune")
        : "./policies/policy.rune";
    const outFile = await p.text({
      message: "Output file path:",
      placeholder: defaultFile,
      initialValue: defaultFile,
      validate: (v) => (!v?.trim() ? "Required" : undefined),
    });
    if (p.isCancel(outFile)) { p.cancel("Cancelled."); return null; }
    outputPath = (outFile as string).trim();
  }

  const retriesStr = await p.select({
    message: "Max retries on validation failure:",
    options: [
      { value: "3", label: "3 retries", hint: "recommended" },
      { value: "1", label: "1 retry",   hint: "faster, less forgiving" },
      { value: "5", label: "5 retries", hint: "more patient" },
      { value: "0", label: "No retries",hint: "first attempt only" },
    ],
  });
  if (p.isCancel(retriesStr)) { p.cancel("Cancelled."); return null; }

  advance(steps, "output");
  advance(steps, "run");
  console.clear();
  renderStepper(steps);

  // ── Confirmation summary ─────────────────────────────────────────────────

  const shortSource = sourcePath.length > 60 ? `…${sourcePath.slice(-57)}` : sourcePath;
  const summary = [
    `${theme.dim("Source")}    ${shortSource}`,
    `${theme.dim("Provider")}  ${providerName}`,
    `${theme.dim("Output")}    ${outputMode === "print" ? "terminal" : outputPath}`,
    `${theme.dim("Retries")}   ${retriesStr}`,
  ].join("\n");

  p.note(summary, "Ready to extract");

  const confirmed = await p.confirm({ message: "Start extraction?" });
  if (p.isCancel(confirmed) || !confirmed) { p.cancel("Cancelled."); return null; }

  console.log();

  return {
    documentText,
    sourcePath,
    provider:     providerName,
    apiKey,
    outputMode:   outputMode as "print" | "file" | "draft",
    outputPath,
    maxRetries:   parseInt(retriesStr as string, 10),
    validate:     true,
  };
}
