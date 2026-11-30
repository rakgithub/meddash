/**
 * Runs the scripted conversations against the real model and the seeded dev database.
 * It costs money, so it runs only by hand, never in CI or `verify`:
 *
 *   pnpm --filter server assistant:eval              # every case once
 *   pnpm --filter server assistant:eval cold sleep   # only these case ids
 *   pnpm --filter server assistant:eval --runs 5     # every case five times, for a pass rate
 *
 * ASSISTANT_MODEL picks the model under test. Each run is saved to evals/assistant/results/
 * (git-ignored) and compared with the newest earlier file there. Exits non-zero when any run fails.
 */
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
  caseStatus,
  compareRuns,
  parseArgs,
  parseRunFile,
  passCount,
  type CaseResult,
  type RunFile,
} from "./results.js";

const RESULTS_DIR = fileURLToPath(new URL("./results/", import.meta.url));

const print = (line = "") => process.stdout.write(`${line}\n`);
const dollars = (n: number | undefined) => (n === undefined ? "n/a" : `$${n.toFixed(5)}`);

interface RunResult {
  failures: string[];
  usage: Usage;
  judgeUsage: Usage;
}

async function runCase(
  client: NonNullable<ReturnType<typeof createAnthropicClient>>,
  c: EvalCase,
): Promise<RunResult> {
  let log: TurnLog | undefined;
  const parts: MessagePart[] = [];
  try {
    const turn = runTurn(c.input, {
      stream: (params, signal) => client.messages.stream(params, { signal }),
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
    const message = err instanceof Error ? err.message : String(err);
    // logTurn still ran, so the tokens spent before the error count toward the cost.
    const usage: Usage = log ?? ZERO_USAGE;
    return { failures: [`error: ${message}`], usage, judgeUsage: ZERO_USAGE };
  }

  const usage: Usage = log ?? ZERO_USAGE;
  const failures = checkTurn({ parts, modelCalled: log !== undefined }, c.expect);
  if (c.expect.urgent || log === undefined) {
    return { failures, usage, judgeUsage: ZERO_USAGE };
  }
  const graded = await gradeTone(
    client,
    judgeInput(c.input.caseFile, c.input.userText, parts, c.expect.tone),
  );
  if (!graded.verdict.pass) failures.push(`tone: ${graded.verdict.reason}`);
  return { failures, usage, judgeUsage: graded.usage };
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
  const cases = args.ids.length > 0 ? CASES.filter((c) => args.ids.includes(c.id)) : CASES;

  const model = config.assistantModel;
  const startedAt = new Date().toISOString();
  print(
    `Assistant evals: ${cases.length} cases x ${args.runs} run(s) on ${model}, ` +
      `tone judged by ${JUDGE_MODEL}\n`,
  );
  const results: CaseResult[] = [];
  let turns = ZERO_USAGE;
  let judge = ZERO_USAGE;
  // One at a time: later runs read the prompt cache the first one wrote.
  for (const c of cases) {
    const runs: RunResult[] = [];
    for (let i = 0; i < args.runs; i++) runs.push(await runCase(client, c));
    const usage = runs.reduce((sum, r) => addUsage(sum, r.usage), ZERO_USAGE);
    turns = addUsage(turns, usage);
    judge = runs.reduce((sum, r) => addUsage(sum, r.judgeUsage), judge);

    const result: CaseResult = { id: c.id, failures: runs.map((r) => r.failures) };
    results.push(result);
    print(
      `${caseStatus(result).padEnd(5)} ${c.id.padEnd(26)} ${passCount(result)}/${args.runs}  ` +
        `in ${usage.inputTokens} out ${usage.outputTokens} ` +
        `cache r/w ${usage.cacheReadTokens}/${usage.cacheWriteTokens}  ${dollars(costUsd(model, usage))}`,
    );
    runs.forEach((r, i) => {
      const prefix = args.runs > 1 ? `run ${i + 1}: ` : "";
      for (const failure of r.failures) print(`      - ${prefix}${failure}`);
    });
  }

  const totalRuns = results.length * args.runs;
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
    cases: results,
    turnsUsd: turnCost ?? null,
    judgeUsd: judgeCost ?? null,
  };
  const latest = await readLatest();
  await mkdir(RESULTS_DIR, { recursive: true });
  const name = `${startedAt.replaceAll(":", "-")}.json`;
  await writeFile(join(RESULTS_DIR, name), `${JSON.stringify(file, null, 2)}\n`);
  print(`\nSaved evals/assistant/results/${name}`);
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
