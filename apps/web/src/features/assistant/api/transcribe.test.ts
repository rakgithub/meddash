import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TranscribeResponse } from "./transcription.worker";

/** A worker the test drives: it records what was posted and replies when told to. */
class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  posted: unknown[] = [];
  terminate = vi.fn();

  constructor() {
    super();
    FakeWorker.instances.push(this);
  }

  postMessage(message: unknown) {
    this.posted.push(message);
  }

  reply(data: TranscribeResponse) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  crash(message: string) {
    this.dispatchEvent(new ErrorEvent("error", { message }));
  }
}

const samples = new Float32Array([0.1, 0.2]);
const close = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  vi.resetModules();
  FakeWorker.instances = [];
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal(
    "AudioContext",
    class {
      close = close;
      decodeAudioData = async () => ({ getChannelData: () => samples });
    },
  );
});

afterEach(() => vi.unstubAllGlobals());

async function start(onProgress = vi.fn()) {
  const { transcribe } = await import("./transcribe");
  const result = transcribe(new Blob(["audio"]), onProgress);
  // Let the decode finish so the request reaches the worker.
  await vi.waitFor(() => expect(FakeWorker.instances[0]?.posted).toHaveLength(1));
  const worker = FakeWorker.instances[0];
  if (!worker) throw new Error("no worker");
  return { transcribe, result, worker, onProgress };
}

describe("transcribe", () => {
  it("sends the decoded audio to the worker and resolves with its text", async () => {
    const { result, worker } = await start();

    expect(worker.posted[0]).toEqual({ audio: samples });
    worker.reply({ type: "result", text: "I have a cough" });

    await expect(result).resolves.toBe("I have a cough");
    expect(close).toHaveBeenCalled();
  });

  it("passes on the model download progress", async () => {
    const { result, worker, onProgress } = await start();

    worker.reply({ type: "loading", progress: 30 });
    worker.reply({ type: "result", text: "ok" });

    await result;
    expect(onProgress).toHaveBeenCalledWith(30);
  });

  it("rejects with the worker's error", async () => {
    const { result, worker } = await start();

    worker.reply({ type: "error", message: "out of memory" });

    await expect(result).rejects.toThrow("out of memory");
  });

  it("reuses one worker, so the model loads once", async () => {
    const { transcribe, result, worker } = await start();
    worker.reply({ type: "result", text: "one" });
    await result;

    const second = transcribe(new Blob(["audio"]), vi.fn());
    await vi.waitFor(() => expect(worker.posted).toHaveLength(2));
    worker.reply({ type: "result", text: "two" });

    await expect(second).resolves.toBe("two");
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it("starts a fresh worker after the worker itself fails", async () => {
    const { transcribe, result, worker } = await start();

    worker.crash("script failed");
    await expect(result).rejects.toThrow("script failed");
    expect(worker.terminate).toHaveBeenCalled();

    void transcribe(new Blob(["audio"]), vi.fn());
    await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(2));
  });
});
