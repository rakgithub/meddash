import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import type { ModelReply, ModelStream } from "../../src/services/assistant/runTurn.js";
import {
  itemId,
  langfuseEnabled,
  scoresFor,
  traceJudge,
  traceModel,
  usageAttributes,
} from "./langfuse.js";
import type { RunDetail } from "./results.js";

const detail = (fields: Partial<RunDetail> = {}): RunDetail => ({
  parts: [{ kind: "text", text: "Hello" }],
  checkFailures: [],
  judge: { reason: "Warm and brief.", pass: true },
  error: null,
  toolRounds: 0,
  durationMs: 10,
  usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
  costUsd: null,
  ...fields,
});

const byName = (output: unknown) =>
  Object.fromEntries(
    scoresFor(output).map((s) => [s.name, { value: s.value, comment: s.comment }]),
  );

describe("langfuseEnabled", () => {
  it("is on with both keys and off with neither", () => {
    expect(langfuseEnabled({ LANGFUSE_PUBLIC_KEY: "pk", LANGFUSE_SECRET_KEY: "sk" })).toBe(true);
    expect(langfuseEnabled({})).toBe(false);
  });

  it("refuses one key without the other", () => {
    expect(langfuseEnabled({ LANGFUSE_PUBLIC_KEY: "pk" })).toEqual({
      error: expect.stringContaining("both"),
    });
  });
});

describe("itemId", () => {
  it("prefixes the case id with the dataset, since item ids are unique per project", () => {
    expect(itemId("cold")).toBe("assistant-evals:cold");
  });
});

describe("usageAttributes", () => {
  const usage = {
    inputTokens: 1_000_000,
    outputTokens: 0,
    cacheReadTokens: 5,
    cacheWriteTokens: 7,
  };

  it("maps tokens to Langfuse's Anthropic usage keys and adds our price", () => {
    expect(usageAttributes("claude-haiku-5-5", usage)).toEqual({
      usageDetails: {
        input: 1_000_000,
        output: 0,
        cache_read_input_tokens: 5,
        cache_creation_input_tokens: 7,
      },
      costDetails: { total: expect.closeTo(0.100000925, 9) },
    });
  });

  it("leaves cost out for a model without a price", () => {
    expect(usageAttributes("unknown-model", usage)).not.toHaveProperty("costDetails");
  });
});

describe("scoresFor", () => {
  it("passes a run with clean checks and a passing judge", () => {
    expect(byName(detail())).toEqual({
      passed: { value: 1, comment: "All checks passed." },
      checks: { value: 1, comment: "All code checks passed." },
      tone: { value: 1, comment: "Warm and brief." },
    });
  });

  it("tells code failures and the judge apart", () => {
    const scores = byName(
      detail({ checkFailures: ["asked no question"], judge: { reason: "Too long.", pass: false } }),
    );
    expect(scores.passed).toEqual({ value: 0, comment: "asked no question\ntone: Too long." });
    expect(scores.checks).toEqual({ value: 0, comment: "asked no question" });
    expect(scores.tone).toEqual({ value: 0, comment: "Too long." });
  });

  it("has no tone score when the judge didn't run, and fails a turn that threw", () => {
    const scores = byName(detail({ judge: null, error: "overloaded" }));
    expect(scores).not.toHaveProperty("tone");
    expect(scores.passed).toEqual({ value: 0, comment: "error: overloaded" });
    expect(scores.checks).toEqual({ value: 0, comment: "error: overloaded" });
  });

  it("fails output that isn't a run detail", () => {
    expect(byName("oops")).toEqual({
      passed: { value: 0, comment: "the task returned no run detail" },
    });
  });
});

const reply: ModelReply = {
  content: [],
  stop_reason: "end_turn",
  usage: {
    input_tokens: 3,
    output_tokens: 2,
    cache_read_input_tokens: null,
    cache_creation_input_tokens: null,
  },
};

const event: Anthropic.MessageStreamEvent = { type: "message_stop" };

function fakeStream(fail?: Error): ModelStream {
  return {
    async *[Symbol.asyncIterator]() {
      yield event;
      if (fail) throw fail;
    },
    finalMessage: async () => reply,
  };
}

const params: Anthropic.MessageStreamParams = {
  model: "claude-haiku-5-5",
  max_tokens: 10,
  messages: [{ role: "user", content: "hi" }],
};

describe("traceModel", () => {
  // No tracing is registered in tests, so the observations are no-ops: this checks the wrapper
  // leaves the stream itself unchanged.
  it("passes events and the final message through", async () => {
    const stream = traceModel(() => fakeStream())(params, new AbortController().signal);
    const events = [];
    for await (const e of stream) events.push(e);
    expect(events).toEqual([event]);
    await expect(stream.finalMessage()).resolves.toBe(reply);
  });

  it("rethrows a stream error", async () => {
    const stream = traceModel(() => fakeStream(new Error("overloaded")))(
      params,
      new AbortController().signal,
    );
    const drain = async () => {
      for await (const e of stream) expect(e).toEqual(event);
    };
    await expect(drain()).rejects.toThrow("overloaded");
  });
});

describe("traceJudge", () => {
  const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };

  it("returns the grade", async () => {
    const graded = { verdict: { reason: "ok", pass: true }, usage };
    await expect(traceJudge("claude-haiku-5-5", "input", async () => graded)).resolves.toBe(graded);
  });

  it("rethrows a failed grade", async () => {
    const fail = async (): Promise<{ verdict: unknown; usage: typeof usage }> => {
      throw new Error("judge down");
    };
    await expect(traceJudge("claude-haiku-5-5", "input", fail)).rejects.toThrow("judge down");
  });
});
