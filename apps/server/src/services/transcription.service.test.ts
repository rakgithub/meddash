import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../errors/AppError.js";
import {
  GROQ_TRANSCRIPTION_URL,
  TRANSCRIPTION_MODEL,
  transcribeAudio,
} from "./transcription.service.js";

const audio = Buffer.from("fake audio");

function reply(status: number, body: unknown) {
  return vi.fn<typeof fetch>(async () => Response.json(body, { status }));
}

/** The request the fake `fetch` received. */
function sent(send: ReturnType<typeof reply>) {
  const [url, init] = send.mock.calls[0];
  if (!(init?.body instanceof FormData)) throw new Error("expected a FormData body");
  return { url, init, form: init.body };
}

async function failureOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (err: unknown) => err,
  );
  if (!(error instanceof AppError)) throw new Error("expected an AppError");
  return { status: error.statusCode, message: error.message };
}

afterEach(() => vi.restoreAllMocks());

describe("transcribeAudio", () => {
  it("sends the recording to Groq's turbo model and returns the trimmed text", async () => {
    const send = reply(200, { text: "  Sore throat and a fever. ", x_groq: { id: "req_1" } });

    expect(await transcribeAudio(audio, "audio/webm", "gsk_key", send)).toBe(
      "Sore throat and a fever.",
    );

    const { url, init, form } = sent(send);
    expect(url).toBe(GROQ_TRANSCRIPTION_URL);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ Authorization: "Bearer gsk_key" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(form.get("model")).toBe(TRANSCRIPTION_MODEL);
    expect(TRANSCRIPTION_MODEL).toBe("whisper-large-v3-turbo");
    expect(form.get("language")).toBe("en");
    expect(form.get("response_format")).toBe("json");
    expect(form.get("temperature")).toBe("0");
    expect(form.get("prompt")).toContain("ibuprofen");

    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("expected a file");
    expect(file.type).toBe("audio/webm");
    expect(Buffer.from(await file.arrayBuffer())).toEqual(audio);
  });

  it.each([
    ["audio/webm", "recording.webm"],
    ["audio/mp4", "recording.mp4"],
    ["audio/ogg", "recording.ogg"],
    ["audio/mpeg", "recording.mp3"],
    ["audio/wav", "recording.wav"],
  ] as const)("names a %s file %s so Groq knows the format", async (type, name) => {
    const send = reply(200, { text: "hi" });
    await transcribeAudio(audio, type, "gsk_key", send);
    const file = sent(send).form.get("file");
    expect(file instanceof File && file.name).toBe(name);
  });

  it("returns an empty string when nothing was said", async () => {
    expect(await transcribeAudio(audio, "audio/webm", "k", reply(200, { text: " " }))).toBe("");
  });

  it.each([
    [429, 503, "Voice input is busy, try again shortly"],
    [401, 503, "Voice input is not configured"],
    [403, 503, "Voice input is not configured"],
    [400, 502, "Couldn't transcribe the recording"],
    [500, 502, "Couldn't transcribe the recording"],
  ])("maps Groq %i to %i", async (groqStatus, status, message) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = transcribeAudio(audio, "audio/webm", "k", reply(groqStatus, { error: {} }));
    expect(await failureOf(result)).toEqual({ status, message });
  });

  it("is a 502 when Groq can't be reached or times out", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.fn<typeof fetch>(async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    expect(await failureOf(transcribeAudio(audio, "audio/webm", "gsk_secret", send))).toEqual({
      status: 502,
      message: "Couldn't transcribe the recording",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("gsk_secret");
  });

  it.each([
    ["an unexpected shape", Response.json({ transcript: "hi" })],
    ["no JSON", new Response("<html>", { status: 200 })],
  ])("is a 502 when Groq answers with %s", async (_name, response) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.fn<typeof fetch>(async () => response);
    expect((await failureOf(transcribeAudio(audio, "audio/webm", "k", send))).status).toBe(502);
  });
});
