/**
 * Runs the scripted conversations against the real model and the seeded dev database.
 * It costs money, so it runs only by hand, never in CI or `verify`:
 *
 *   pnpm --filter server assistant:eval              # every case once
 *   pnpm --filter server assistant:eval cold sleep   # only these case ids
 *   pnpm --filter server assistant:eval --runs 5     # every case five times, for a pass rate
 *
 * ASSISTANT_MODEL picks the model under test. Each run is saved to evals/assistant/results/
 * (git-ignored), with every reply, its usage and the judge's reason, and compared with the newest
 * earlier file there. With LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY set (LANGFUSE_BASE_URL defaults
 * to the EU cloud), the run is also sent to Langfuse as an experiment: see langfuse.ts.
 * Exits non-zero when any run fails.
 */
import { LangfuseClient } from "@langfuse/client";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../../src/config/env.js";
import { pool } from "../../src/db/client.js";
import { findProductById, searchCatalogue } from "../../src/db/products.repo.js";
import type { MessagePart } from "../../src/schemas/assistant.schema.js";
import { createAnthropicClient } from "../../src/services/assistant/anthropicClient.js";
import { runTurn, type TurnLog } from "../../src/services/assistant/runTurn.js";
import { CASES, type EvalCase } from "./cases.js";
import { checkTurn } from "./checks.js";
import { addUsage, costUsd, ZERO_USAGE, type Usage } from "./cost.js";
import { gradeTone, judgeInput, JUDGE_MODEL } from "./grade.js";
import {
  langfuseEnabled,
  runExperiment,
  startTracing,
  syncDataset,
  traceJudge,
  traceModel,
} from "./langfuse.js";
import {
  caseStatus,
  compareRuns,
  failuresOf,
  parseArgs,
  parseRunFile,
  passCount,
  promptVersion,
  type CaseResult,
  type RunDetail,
  type RunFile,
} from "./results.js";

const RESULTS_DIR = fileURLToPath(new URL("./results/", import.meta.url));

const print = (line = "") => process.stdout.write(`${line}\n`);
const dollars = (n: number | undefined) => (n === undefined ? "n/a" : `$${n.toFixed(5)}`);

type Client = NonNullable<ReturnType<typeof createAnthropicClient>>;

interface CaseRun {
  detail: RunDetail;
  judgeUsage: Usage;
}

async function runCase(client: Client, c: EvalCase): Promise<CaseRun> {
  let log: TurnLog | undefined;
  const parts: MessagePart[] = [];
  const started = Date.now();
  const detail = (fields: Partial<RunDetail>): RunDetail => {
    const usage: Usage = log ?? ZERO_USAGE;
    return {
      parts,
      checkFailures: [],
      judge: null,
      error: null,
      toolRounds: log?.toolRounds ?? 0,
      // The turn alone, without the judge.
      durationMs: log?.durationMs ?? Date.now() - started,
      usage: {
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cacheReadTokens: usage.cacheReadTokens,
        cacheWriteTokens: usage.cacheWriteTokens,
      },
      costUsd: costUsd(config.assistantModel, usage) ?? null,
      ...fields,
    };
  };
  try {
    const turn = runTurn(c.input, {
      stream: traceModel((params, signal) => client.messages.stream(params, { signal })),
      model: config.assistantModel,
      signal: new AbortController().signal,
      searchCatalogue,
      findProductById,
      logTurn: (l) => {
        log = l;
      },
    });
    for await (const part of turn) parts.push(part);
  } catch (err) {
    // logTurn still ran, so the tokens spent before the error count toward the cost.
    const error = err instanceof Error ? err.message : String(err);
    return { detail: detail({ error }), judgeUsage: ZERO_USAGE };
  }

  const checkFailures = checkTurn({ parts, modelCalled: log !== undefined }, c.expect);
  if (c.expect.urgent || log === undefined) {
    return { detail: detail({ checkFailures }), judgeUsage: ZERO_USAGE };
  }
  const input = judgeInput(c.input.caseFile, c.input.userText, parts, c.expect.tone);
  const graded = await traceJudge(JUDGE_MODEL, input, () => gradeTone(client, input));
  return { detail: detail({ checkFailures, judge: graded.verdict }), judgeUsage: graded.usage };
}

const isNotFound = (err: unknown) => err instanceof Error && "code" in err && err.code === "ENOENT";

/** The newest saved results file, read before this run writes its own. */
async function readLatest(): Promise<
  { name: string; result: ReturnType<typeof parseRunFile> } | undefined
> {
  let names: string[];
  try {
    names = await readdir(RESULTS_DIR);
  } catch (err) {
    if (isNotFound(err)) return undefined;
    throw err;
  }
  // ISO timestamps as names, so the newest sorts last.
  const name = names
    .filter((n) => n.endsWith(".json"))
    .sort()
    .at(-1);
  if (!name) return undefined;
  return { name, result: parseRunFile(await readFile(join(RESULTS_DIR, name), "utf8")) };
}

function printComparison(latest: Awaited<ReturnType<typeof readLatest>>, current: RunFile) {
  if (!latest) {
    print("No earlier run to compare with.");
    return;
  }
  if ("error" in latest.result) {
    print(`Not compared: ${latest.name} ${latest.result.error}.`);
    return;
  }
  const previous = latest.result;
  const otherModel = previous.model === current.model ? "" : `, ${previous.model}`;
  print(`Compared with ${latest.name}${otherModel}:`);
  const { shared, changes } = compareRuns(previous, current);
  if (shared === 0) print("  no cases in common");
  else if (changes.length === 0) print(`  same pass rate in all ${shared} shared cases`);
  for (const c of changes) print(`  ${c.id.padEnd(26)} ${c.before} -> ${c.after}`);
}

async function main(): Promise<number> {
  const client = createAnthropicClient(config.anthropicApiKey);
  if (!client) {
    process.stderr.write("ANTHROPIC_API_KEY is not set (add it to apps/server/.env).\n");
    return 1;
  }
  const args = parseArgs(
    process.argv.slice(2),
    CASES.map((c) => c.id),
  );
  if ("error" in args) {
    process.stderr.write(`${args.error}\n`);
    return 1;
  }
  const langfuse = langfuseEnabled(process.env);
  if (typeof langfuse === "object") {
    process.stderr.write(`${langfuse.error}\n`);
    return 1;
  }
  const cases = args.ids.length > 0 ? CASES.filter((c) => args.ids.includes(c.id)) : CASES;

  const model = config.assistantModel;
  const version = promptVersion();
  const startedAt = new Date().toISOString();
  print(
    `Assistant evals: ${cases.length} cases x ${args.runs} run(s) on ${model}, ` +
      `prompt ${version}, tone judged by ${JUDGE_MODEL}` +
      (langfuse ? ", sent to Langfuse" : "") +
      "\n",
  );

  const collected = new Map<string, CaseRun[]>(cases.map((c) => [c.id, []]));
  const runOne = async (c: EvalCase, run: number): Promise<RunDetail> => {
    const result = await runCase(client, c);
    collected.get(c.id)?.push(result);
    const failures = failuresOf(result.detail);
    const label = args.runs > 1 ? ` (run ${run}/${args.runs})` : "";
    print(`${failures.length === 0 ? "pass" : "fail"}  ${c.id}${label}`);
    return result.detail;
  };

  let experimentUrl: string | undefined;
  if (langfuse) {
    const tracing = startTracing();
    try {
      const lf = new LangfuseClient();
      await syncDataset(lf, CASES);
      experimentUrl = await runExperiment(lf, {
        cases,
        runs: args.runs,
        model,
        judgeModel: JUDGE_MODEL,
        promptVersion: version,
        startedAt,
        runCase: runOne,
      });
    } finally {
      // Sends the spans still buffered; without it the last traces never arrive.
      await tracing.shutdown();
    }
  } else {
    // One case at a time: later runs read the prompt cache the first one wrote.
    for (const c of cases) {
      for (let run = 1; run <= args.runs; run++) await runOne(c, run);
    }
  }

  print();
  const results: CaseResult[] = [];
  let turns = ZERO_USAGE;
  let judge = ZERO_USAGE;
  for (const c of cases) {
    const runs = collected.get(c.id) ?? [];
    const usage = runs.reduce((sum, r) => addUsage(sum, r.detail.usage), ZERO_USAGE);
    turns = addUsage(turns, usage);
    judge = runs.reduce((sum, r) => addUsage(sum, r.judgeUsage), judge);

    const details = runs.map((r) => r.detail);
    const result: CaseResult = { id: c.id, failures: details.map(failuresOf), details };
    results.push(result);
    print(
      `${caseStatus(result).padEnd(5)} ${c.id.padEnd(26)} ${passCount(result)}/${runs.length}  ` +
        `in ${usage.inputTokens} out ${usage.outputTokens} ` +
        `cache r/w ${usage.cacheReadTokens}/${usage.cacheWriteTokens}  ${dollars(costUsd(model, usage))}`,
    );
    result.failures.forEach((failures, i) => {
      const prefix = runs.length > 1 ? `run ${i + 1}: ` : "";
      for (const failure of failures) print(`      - ${prefix}${failure}`);
    });
  }

  const totalRuns = results.reduce((sum, r) => sum + r.failures.length, 0);
  const passedRuns = results.reduce((sum, r) => sum + passCount(r), 0);
  const steady = results.filter((r) => caseStatus(r) === "PASS").length;
  const turnCost = costUsd(model, turns);
  const judgeCost = costUsd(JUDGE_MODEL, judge);
  print();
  print(
    `Passed every run: ${steady}/${results.length} cases. ` +
      `Runs passed: ${passedRuns}/${totalRuns} (${Math.round((passedRuns / totalRuns) * 100)}%)`,
  );
  print(
    `Turns: in ${turns.inputTokens} out ${turns.outputTokens} ` +
      `cache r/w ${turns.cacheReadTokens}/${turns.cacheWriteTokens}, ${dollars(turnCost)}` +
      (turnCost === undefined ? "" : ` (${dollars(turnCost / totalRuns)} per case run)`),
  );
  print(`Judge: ${dollars(judgeCost)}`);

  const file: RunFile = {
    startedAt,
    model,
    judgeModel: JUDGE_MODEL,
    runs: args.runs,
    promptVersion: version,
    ...(experimentUrl === undefined ? {} : { experimentUrl }),
    cases: results,
    turnsUsd: turnCost ?? null,
    judgeUsd: judgeCost ?? null,
  };
  const latest = await readLatest();
  await mkdir(RESULTS_DIR, { recursive: true });
  const name = `${startedAt.replaceAll(":", "-")}.json`;
  await writeFile(join(RESULTS_DIR, name), `${JSON.stringify(file, null, 2)}\n`);
  print(`\nSaved evals/assistant/results/${name}`);
  if (experimentUrl) print(`Langfuse: ${experimentUrl}`);
  printComparison(latest, file);

  return passedRuns === totalRuns ? 0 : 1;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
