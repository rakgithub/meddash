import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Config } from "../config/env.js";
import { createApp } from "../createApp.js";
import { MAX_AUDIO_BYTES } from "../schemas/transcription.schema.js";

// Tests never have a real key; switch it on and off per test, keeping the rest of the config.
const groq = vi.hoisted(() => ({ key: undefined as string | undefined }));
vi.mock("../config/env.js", async (importOriginal) => {
  const original = await importOriginal<{ config: Config }>();
  return {
    ...original,
    config: new Proxy(original.config, {
      get: (target, prop) => (prop === "groqApiKey" ? groq.key : Reflect.get(target, prop)),
    }),
  };
});

const app = createApp();
const path = "/assistant/transcriptions";
const recording = Buffer.from("fake webm audio");

async function signedIn() {
  const agent = request.agent(app);
  await agent
    .post("/auth/register")
    .send({ email: `voice-${randomUUID()}@example.com`, password: "correct horse", name: "Ana" })
    .expect(201);
  return agent;
}

function groqReplies(status: number, body: unknown) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json(body, { status }));
}

beforeEach(() => {
  groq.key = "gsk_test";
});

afterEach(() => vi.restoreAllMocks());

describe("POST /assistant/transcriptions", () => {
  it("returns the text of the recording", async () => {
    const fetch = groqReplies(200, { text: " Sore throat since Monday. " });
    const agent = await signedIn();

    const res = await agent
      .post(path)
      .set("Content-Type", "audio/webm;codecs=opus")
      .send(recording);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ text: "Sore throat since Monday." });
    expect(fetch).toHaveBeenCalledOnce();
    const [, init] = fetch.mock.calls[0];
    expect(init?.headers).toEqual({ Authorization: "Bearer gsk_test" });
  });

  it("needs a signed-in user", async () => {
    const res = await request(app).post(path).set("Content-Type", "audio/webm").send(recording);
    expect(res.status).toBe(401);
  });

  it("is 503 without GROQ_API_KEY", async () => {
    groq.key = undefined;
    const agent = await signedIn();
    const res = await agent.post(path).set("Content-Type", "audio/webm").send(recording);
    expect(res.status).toBe(503);
    expect(res.body.error.message).toBe("Voice input is not configured");
  });

  it.each([
    ["text/plain", "not audio"],
    ["application/json", '{"text":"hi"}'],
    ["video/webm", "not audio"],
  ])("rejects %s with 415", async (type, body) => {
    const agent = await signedIn();
    const res = await agent.post(path).set("Content-Type", type).send(body);
    expect(res.status).toBe(415);
  });

  it("rejects a request without a Content-Type with 415", async () => {
    const agent = await signedIn();
    expect((await agent.post(path)).status).toBe(415);
  });

  it("rejects an empty recording with 400", async () => {
    const agent = await signedIn();
    const res = await agent.post(path).set("Content-Type", "audio/mp4").send(Buffer.alloc(0));
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("The recording is empty");
  });

  it("rejects a recording over 4 MB with 413", async () => {
    const agent = await signedIn();
    const res = await agent
      .post(path)
      .set("Content-Type", "audio/webm")
      .send(Buffer.alloc(MAX_AUDIO_BYTES + 1));
    expect(res.status).toBe(413);
  });

  it("is 502 when Groq fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    groqReplies(500, { error: { message: "boom" } });
    const agent = await signedIn();
    const res = await agent.post(path).set("Content-Type", "audio/webm").send(recording);
    expect(res.status).toBe(502);
  });

  it("does not count invalid requests toward the rate limit", async () => {
    groqReplies(200, { text: "hi" });
    const agent = await signedIn();
    for (let i = 0; i < 20; i++) {
      expect(
        (await agent.post(path).set("Content-Type", "audio/webm").send(Buffer.alloc(0))).status,
      ).toBe(400);
    }
    expect((await agent.post(path).set("Content-Type", "audio/webm").send(recording)).status).toBe(
      200,
    );
  });

  it("returns 429 with Retry-After after 20 recordings in 10 minutes", async () => {
    groqReplies(200, { text: "hi" });
    const agent = await signedIn();
    for (let i = 0; i < 20; i++) {
      expect(
        (await agent.post(path).set("Content-Type", "audio/webm").send(recording)).status,
      ).toBe(200);
    }
    const res = await agent.post(path).set("Content-Type", "audio/webm").send(recording);
    expect(res.status).toBe(429);
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });
});
