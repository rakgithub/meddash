import { createHash } from "node:crypto";
import { z } from "zod";
import { messagePartSchema } from "../../src/schemas/assistant.schema.js";
import { SYSTEM_PROMPT } from "../../src/services/assistant/prompt.js";
import { MAX_TOKENS, MAX_TOOL_ROUNDS } from "../../src/services/assistant/runTurn.js";
import { TOOLS } from "../../src/services/assistant/tools.js";
import { verdictSchema } from "./grade.js";

/** Upper bound on --runs, so a typo can't start a run costing hundreds of times the usual. */
export const MAX_RUNS = 20;

/**
 * A short hash of everything that shapes the model's behaviour besides the model itself, so a
 * change in results can be traced to a prompt or tool change without bumping a number by hand.
 */
export function promptVersion(): string {
  const shape = JSON.stringify([SYSTEM_PROMPT, TOOLS, MAX_TOKENS, MAX_TOOL_ROUNDS]);
  return createHash("sha256").update(shape).digest("hex").slice(0, 12);
}

const usageSchema = z.object({
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
});

/** Everything one run of a case produced, so a failure can be read without running it again. */
export const runDetailSchema = z.object({
  parts: z.array(messagePartSchema),
  /** Code-check failures, without the judge's verdict. */
  checkFailures: z.array(z.string()),
  /** Null when the judge didn't run: a red-flag case, or the turn failed. */
  judge: verdictSchema.nullable(),
  /** The thrown error's message when the turn failed. */
  error: z.string().nullable(),
  toolRounds: z.number(),
  durationMs: z.number(),
  usage: usageSchema,
  /** Null when the model has no price in cost.ts. */
  costUsd: z.number().nullable(),
});
export type RunDetail = z.infer<typeof runDetailSchema>;

/** The failure lines a run is judged by: an error, the code checks, then the judge. */
export function failuresOf(run: RunDetail): string[] {
  return [
    ...(run.error === null ? [] : [`error: ${run.error}`]),
    ...run.checkFailures,
    ...(run.judge && !run.judge.pass ? [`tone: ${run.judge.reason}`] : []),
  ];
}

const caseResultSchema = z.object({
  id: z.string(),
  /** One list per run; an empty list is a passing run. */
  failures: z.array(z.array(z.string())),
  /** One per run, in the same order as `failures`. Missing in files saved before it existed. */
  details: z.array(runDetailSchema).optional(),
});
export type CaseResult = z.infer<typeof caseResultSchema>;

/** What one eval run saves to evals/assistant/results/. */
export const runFileSchema = z.object({
  startedAt: z.string(),
  model: z.string(),
  judgeModel: z.string(),
  runs: z.number().int().positive(),
  /** Missing in files saved before it existed. */
  promptVersion: z.string().optional(),
  /** The run in Langfuse, when it was sent there. */
  experimentUrl: z.string().optional(),
  cases: z.array(caseResultSchema),
  /** Null when the model has no price in cost.ts. */
  turnsUsd: z.number().nullable(),
  judgeUsd: z.number().nullable(),
});
export type RunFile = z.infer<typeof runFileSchema>;

export interface Args {
  runs: number;
  ids: string[];
}

/** `[--runs N] [case ids…]`, checked against the known case ids. */
export function parseArgs(argv: string[], knownIds: string[]): Args | { error: string } {
  let runs = 1;
  const ids: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--runs") {
      const value = argv[++i];
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > MAX_RUNS) {
        return {
          error: `--runs needs a whole number from 1 to ${MAX_RUNS}, got ${value ?? "nothing"}`,
        };
      }
      runs = n;
    } else if (arg.startsWith("-")) {
      return { error: `Unknown option ${arg}` };
    } else {
      ids.push(arg);
    }
  }
  const unknown = ids.filter((id) => !knownIds.includes(id));
  if (unknown.length > 0) return { error: `Unknown case ids: ${unknown.join(", ")}` };
  return { runs, ids };
}

export const passCount = (c: CaseResult): number => c.failures.filter((f) => f.length === 0).length;

export function caseStatus(c: CaseResult): "PASS" | "FAIL" | "FLAKY" {
  const passed = passCount(c);
  if (passed === c.failures.length) return "PASS";
  return passed === 0 ? "FAIL" : "FLAKY";
}

const fraction = (c: CaseResult) => `${passCount(c)}/${c.failures.length}`;

export interface Comparison {
  /** Cases in both runs. */
  shared: number;
  /** Shared cases whose pass rate changed. */
  changes: { id: string; before: string; after: string }[];
}

/** Pass-rate changes per case; runs may differ in --runs, so it compares rates, not counts. */
export function compareRuns(previous: RunFile, current: RunFile): Comparison {
  const before = new Map(previous.cases.map((c) => [c.id, c]));
  let shared = 0;
  const changes: Comparison["changes"] = [];
  for (const c of current.cases) {
    const p = before.get(c.id);
    if (!p) continue;
    shared++;
    // Cross-multiplied so 3/5 and 6/10 compare equal without floating point.
    if (passCount(p) * c.failures.length !== passCount(c) * p.failures.length) {
      changes.push({ id: c.id, before: fraction(p), after: fraction(c) });
    }
  }
  return { shared, changes };
}

/** Parses a saved results file; the error says why it isn't one. */
export function parseRunFile(raw: string): RunFile | { error: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { error: "is not valid JSON" };
  }
  const parsed = runFileSchema.safeParse(json);
  return parsed.success ? parsed.data : { error: "is not an eval results file" };
}
