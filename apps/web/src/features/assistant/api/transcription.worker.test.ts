import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// jsdom runs the worker module on the window, so its `self` is the window here.
const { pipeline } = vi.hoisted(() => ({ pipeline: vi.fn() }));
vi.mock("@huggingface/transformers", () => ({ pipeline }));

const postMessage = vi.spyOn(window, "postMessage").mockImplementation(() => {});

beforeAll(async () => {
  await import("./transcription.worker");
});

afterEach(() => {
  postMessage.mockClear();
  pipeline.mockReset();
});

function send(audio = new Float32Array([0.1])) {
  window.dispatchEvent(new MessageEvent("message", { data: { audio } }));
}

describe("transcription worker", () => {
  it("fails without caching the failure, so the next message loads the model again", async () => {
    pipeline.mockRejectedValue(new Error("offline"));

    send();

    await vi.waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith({ type: "error", message: "offline" }),
    );
  });

  it("reports the download, then posts the cleaned text", async () => {
    const run = vi.fn().mockResolvedValue({ text: " [BLANK_AUDIO] I feel dizzy" });
    pipeline.mockImplementation(async (_task, _model, options) => {
      options.progress_callback({ status: "progress", progress: 10 });
      options.progress_callback({ status: "progress_total", progress: 55 });
      return run;
    });
    const audio = new Float32Array([0.1, 0.2]);

    send(audio);

    await vi.waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith({ type: "result", text: "I feel dizzy" }),
    );
    expect(postMessage).toHaveBeenCalledWith({ type: "loading", progress: 55 });
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenCalledWith(audio, expect.objectContaining({ language: "english" }));
  });

  it("loads the model once for later messages", async () => {
    send();
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalled());

    expect(pipeline).not.toHaveBeenCalled();
  });
});
