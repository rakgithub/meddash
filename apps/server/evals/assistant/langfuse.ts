/**
 * Sends eval runs to Langfuse (https://langfuse.com) when LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY are
 * set: the cases become the `assistant-evals` dataset, each `pnpm assistant:eval` becomes one experiment
 * run on it, and every model call is a generation with its tokens and cost. Without the keys nothing here
 * runs and the eval only saves its local JSON. The cases are synthetic, so no health data is sent.
 */
import type { Evaluation, Evaluator, ExperimentTask, LangfuseClient } from "@langfuse/client";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { createTraceId, startObservation } from "@langfuse/tracing";
import { NodeSDK } from "@opentelemetry/sdk-node";
import type { ModelReply, StreamModel } from "../../src/services/assistant/runTurn.js";
import type { EvalCase } from "./cases.js";
import { costUsd, type Usage } from "./cost.js";
import { failuresOf, runDetailSchema, type RunDetail } from "./results.js";

export const DATASET_NAME = "assistant-evals";

/** Dataset item ids are unique per Langfuse project, so they carry the dataset's name. */
export const itemId = (caseId: string) => `${DATASET_NAME}:${caseId}`;

/** Whether to send this run to Langfuse; the error names a half-done setup instead of ignoring it. */
export function langfuseEnabled(env: NodeJS.ProcessEnv): boolean | { error: string } {
  const hasPublic = Boolean(env.LANGFUSE_PUBLIC_KEY);
  const hasSecret = Boolean(env.LANGFUSE_SECRET_KEY);
  if (hasPublic !== hasSecret) {
    return { error: "Set both LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY, or neither." };
  }
  return hasPublic;
}

/**
 * Registers OpenTelemetry with the Langfuse exporter. Shut it down at the end of the run: that sends
 * the spans still buffered. The processor reads the LANGFUSE_* variables itself.
 */
export function startTracing(): NodeSDK {
  const sdk = new NodeSDK({ spanProcessors: [new LangfuseSpanProcessor()] });
  sdk.start();
  return sdk;
}

export const toUsage = (usage: ModelReply["usage"]): Usage => ({
  inputTokens: usage.input_tokens,
  outputTokens: usage.output_tokens,
  cacheReadTokens: usage.cache_read_input_tokens ?? 0,
  cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
});

/** Langfuse's names for Anthropic's token counts, and our own price, as its usage and cost fields. */
export function usageAttributes(model: string, usage: Usage) {
  const cost = costUsd(model, usage);
  return {
    usageDetails: {
      input: usage.inputTokens,
      output: usage.outputTokens,
      cache_read_input_tokens: usage.cacheReadTokens,
      cache_creation_input_tokens: usage.cacheWriteTokens,
    },
    ...(cost === undefined ? {} : { costDetails: { total: cost } }),
  };
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Records every model call of a turn as a generation: the messages sent, the reply (tool calls
 * included), tokens and cost. Without registered tracing the observations are no-ops, so the local
 * run can use it too.
 */
export function traceModel(stream: StreamModel): StreamModel {
  return (params, signal) => {
    const generation = startObservation(
      "assistant-model",
      {
        model: params.model,
        input: params.messages,
        modelParameters: { max_tokens: params.max_tokens },
      },
      { asType: "generation" },
    );
    const failed = (err: unknown) =>
      generation.update({ level: "ERROR", statusMessage: errorMessage(err) }).end();
    const inner = stream(params, signal);
    return {
      async *[Symbol.asyncIterator]() {
        try {
          yield* inner;
        } catch (err) {
          failed(err);
          throw err;
        }
      },
      async finalMessage() {
        try {
          const reply = await inner.finalMessage();
          generation
            .update({
              output: reply.content,
              metadata: { stopReason: reply.stop_reason },
              ...usageAttributes(params.model, toUsage(reply.usage)),
            })
            .end();
          return reply;
        } catch (err) {
          failed(err);
          throw err;
        }
      },
    };
  };
}

/** Records the tone judge's call as a generation, so its verdict and cost sit next to the turn. */
export async function traceJudge<T extends { verdict: unknown; usage: Usage }>(
  model: string,
  input: string,
  grade: () => Promise<T>,
): Promise<T> {
  const generation = startObservation("tone-judge", { model, input }, { asType: "generation" });
  try {
    const graded = await grade();
    generation.update({ output: graded.verdict, ...usageAttributes(model, graded.usage) }).end();
    return graded;
  } catch (err) {
    generation.update({ level: "ERROR", statusMessage: errorMessage(err) }).end();
    throw err;
  }
}

/** Creates the dataset on first use and upserts one item per case; items of removed cases are archived. */
export async function syncDataset(langfuse: LangfuseClient, cases: EvalCase[]): Promise<void> {
  try {
    await langfuse.api.datasets.get(DATASET_NAME);
  } catch (err) {
    if (!(err instanceof Error && "statusCode" in err && err.statusCode === 404)) throw err;
    await langfuse.api.datasets.create({
      name: DATASET_NAME,
      description: "Scripted assistant conversations from apps/server/evals/assistant/cases.ts",
    });
  }
  const current = new Set(cases.map((c) => itemId(c.id)));
  for (const c of cases) {
    await langfuse.dataset.createItem({
      datasetName: DATASET_NAME,
      id: itemId(c.id),
      input: c.input,
      expectedOutput: c.expect,
      metadata: { caseId: c.id },
    });
  }
  const dataset = await langfuse.dataset.get(DATASET_NAME);
  for (const item of dataset.items) {
    if (current.has(item.id) || item.status === "ARCHIVED") continue;
    await langfuse.dataset.createItem({
      datasetName: DATASET_NAME,
      id: item.id,
      status: "ARCHIVED",
    });
  }
}

const boolean = (name: string, pass: boolean, comment: string): Evaluation => ({
  name,
  value: pass ? 1 : 0,
  dataType: "BOOLEAN",
  comment,
});

/**
 * The scores Langfuse shows per item, read from the task's output: `passed` overall, then `checks`
 * and `tone` apart, so a failing run shows at a glance whether code or the judge failed it.
 */
export function scoresFor(output: unknown): Evaluation[] {
  const parsed = runDetailSchema.safeParse(output);
  if (!parsed.success) return [boolean("passed", false, "the task returned no run detail")];
  const run = parsed.data;
  const failures = failuresOf(run);
  const checks = run.error === null ? run.checkFailures : [`error: ${run.error}`];
  const scores = [
    boolean("passed", failures.length === 0, failures.join("\n") || "All checks passed."),
    boolean("checks", checks.length === 0, checks.join("\n") || "All code checks passed."),
  ];
  if (run.judge) scores.push(boolean("tone", run.judge.pass, run.judge.reason));
  return scores;
}

const scoreRun: Evaluator = async ({ output }) => scoresFor(output);

export interface ExperimentOptions {
  cases: EvalCase[];
  runs: number;
  model: string;
  judgeModel: string;
  promptVersion: string;
  startedAt: string;
  runCase: (c: EvalCase, run: number) => Promise<RunDetail>;
}

/**
 * Runs the cases as one experiment on the dataset, `runs` times. The repeats share one experiment id,
 * so Langfuse averages scores and cost over all of them. One task at a time, as in a local run, so
 * later calls read the prompt cache the first one wrote. Returns the experiment's URL.
 */
export async function runExperiment(
  langfuse: LangfuseClient,
  options: ExperimentOptions,
): Promise<string | undefined> {
  const { cases, runs, model, judgeModel, promptVersion, startedAt, runCase } = options;
  const byItemId = new Map(cases.map((c) => [itemId(c.id), c]));
  const dataset = await langfuse.dataset.get(DATASET_NAME);
  const items = dataset.items.filter((item) => byItemId.has(item.id));
  const runName = `${model} · prompt ${promptVersion} · ${startedAt}`;
  const experimentId = await createTraceId(runName);

  let url: string | undefined;
  for (let run = 1; run <= runs; run++) {
    const task: ExperimentTask = async (item) => {
      const c = "id" in item ? byItemId.get(item.id) : undefined;
      if (!c) throw new Error("Experiment item is not one of this run's cases");
      return runCase(c, run);
    };
    const result = await langfuse.experiment.run({
      name: DATASET_NAME,
      runName,
      experimentId,
      description: `${cases.length} cases x ${runs} run(s) on ${model}, tone judged by ${judgeModel}`,
      metadata: { model, judgeModel, promptVersion, runs },
      data: items,
      task,
      evaluators: [scoreRun],
      maxConcurrency: 1,
    });
    url = result.experimentUrl;
  }
  return url;
}
