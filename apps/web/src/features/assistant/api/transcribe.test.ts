import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../lib/apiClient";
import { transcribe } from "./transcribe";

function mockFetch(response: Partial<Response>) {
  const fn = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe("transcribe", () => {
  it("posts the recording as recorded and returns the cleaned text", async () => {
    const fetchMock = mockFetch({
      ok: true,
      json: async () => ({ text: " I have a  cough [BLANK_AUDIO] " }),
    });
    const recording = new Blob(["audio"], { type: "audio/mp4" });

    await expect(transcribe(recording)).resolves.toBe("I have a cough");

    expect(fetchMock).toHaveBeenCalledWith("/api/assistant/transcriptions", {
      method: "POST",
      headers: { "Content-Type": "audio/mp4" },
      body: recording,
    });
  });

  it("resolves an empty string when nothing was said", async () => {
    mockFetch({ ok: true, json: async () => ({ text: "" }) });
    await expect(transcribe(new Blob(["a"], { type: "audio/webm" }))).resolves.toBe("");
  });

  it("rejects with the server's error", async () => {
    mockFetch({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
      json: async () => ({ error: { message: "Voice input is not configured" } }),
    });
    const error = await transcribe(new Blob(["a"], { type: "audio/webm" })).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 503, message: "Voice input is not configured" });
  });
});
