# Plan — Voice to text on the server with Groq (Whisper large v3 turbo)

Status: In progress (2026-12-15).
Roadmap entry: [Track — Symptom assistant (AI chat)](../../PLAN.md#track--symptom-assistant-ai-chat).
Builds on: the in-browser voice input in `apps/web/src/features/assistant` (`useVoiceInput`, `transcribe`,
`transcription.worker`).

Provider: **Groq** (`api.groq.com`), model `whisper-large-v3-turbo` (confirmed 2026-12-15).

## Goal

The mic in the chat composer sends the recording to our API, which turns it into text with Groq's
`whisper-large-v3-turbo` and returns it. This replaces today's in-browser Whisper (`whisper-base`, an 80 MB
download on first use, slow on phones, weak on drug names).

- No model download: the first tap works as fast as every other.
- Better accuracy on medicine names (large v3 vs base, plus a spelling prompt).
- The key stays on the server (`GROQ_API_KEY` in `apps/server/.env`), never in the browser.
- Same UX as today: tap, speak (max 60 s), tap again, text lands in the composer for the user to edit and send.

## Current state

| What            | Today                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| Recording       | `useVoiceInput` records with `MediaRecorder` (webm/opus on Chrome, mp4 on Safari), 60 s cap             |
| Transcription   | `transcribe.ts` decodes to 16 kHz PCM, posts to a worker running `onnx-community/whisper-base` (q8)    |
| Download        | ~80 MB on first use, with a progress bar in `Composer.tsx` (`downloadProgress`)                         |
| Cleanup         | `utils/cleanTranscript` strips Whisper artefacts                                                        |
| Privacy         | Audio never leaves the device                                                                           |
| Dependency      | `@huggingface/transformers` in `apps/web`, and `worker: { format: "es" }` in `vite.config.ts` for it    |

## Groq API (checked 2026-12-15)

- `POST https://api.groq.com/openai/v1/audio/transcriptions`, `Authorization: Bearer <GROQ_API_KEY>`,
  multipart/form-data.
- Fields used: `file`, `model=whisper-large-v3-turbo`, `language=en`, `response_format=json`, `temperature=0`,
  `prompt` (≤ 224 tokens, spelling hints).
- Accepts flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav, webm, so the browser recording goes as-is (no decoding).
- Max 25 MB (free tier). Our cap is much lower anyway (see Vercel below).
- Response: `{ "text": "...", "x_groq": { "id": "req_..." } }`.
- Price: $0.04 per audio hour, minimum 10 s billed per request → about $0.0001 per clip. At the limits below,
  worst case is about $0.02 per user per day.

## Design

### Endpoint

`POST /api/assistant/transcriptions` — body is the raw recording, `Content-Type` is the recording's type
(`audio/webm;codecs=opus`, `audio/mp4`, `audio/ogg`, `audio/mpeg`, `audio/wav`). Response `200 { text: string }`.

Raw body instead of multipart: the browser already has one `Blob`, `fetch(url, { body: blob })` sends it with its
type, and the server needs only `express.raw()` (built in). No `multer`, no new dependency.

Middleware order, like `/messages`:

1. `requireAuth` → 401
2. `requireTranscription` → 503 "Voice input is not configured" when `GROQ_API_KEY` is unset
3. `express.raw({ type: AUDIO_TYPES, limit: "4mb" })` on this route only → 413 when too large
4. Validation: 415 for a type outside the list, 400 for an empty body
5. Rate limit (below) → 429 with `Retry-After`
6. Controller → service → `res.json({ text })`

**Vercel caps a function request body at 4.5 MB**, hence the 4 MB limit. A 60 s webm/opus clip is about
0.5 MB and Safari mp4 about 1 MB, so there is plenty of room.

### Service: `services/transcription/transcribe.ts`

`transcribeAudio(audio: Buffer, mimeType: string, send = fetch): Promise<string>`

- Builds `FormData` with a `Blob` (Node 22 built-ins). The file name carries the extension Groq reads the
  format from: `audio.webm`, `audio.mp4`, `audio.ogg`, `audio.mp3`, `audio.wav` from the MIME type.
- `language: "en"` (matches today), `temperature: 0`, and a `prompt` of common medicine names from the catalogue
  (ibuprofen, paracetamol, cetirizine, loratadine, omeprazole, …), kept as a constant under 224 tokens.
- `AbortSignal.timeout(15_000)`.
- Parses the response with zod (`{ text: z.string() }`); never trusts the shape.
- Error mapping, all through `AppError`:
  - Groq 429 → 503 "Voice input is busy, try again in a moment" (our limit is per user; theirs is per key)
  - Groq 401/403 → 503 "Voice input is not configured" (bad key; logged server-side without the key)
  - other Groq 4xx/5xx, timeout, network error, bad JSON → 502 "Couldn't transcribe the recording"
- Returns trimmed text; `""` when nothing was said (the web already handles that with "Didn't catch that").
- `cleanTranscript` stays on the web side; it is already tested there and the server returns Groq's text as-is.

### Config: `config/env.ts`

- `GROQ_API_KEY`: optional, `emptyToUndefined`, like `ANTHROPIC_API_KEY`. Without it the app runs and the
  endpoint answers 503. Never echoed in the env error (test it, like the Anthropic key).
- No model env var: the model is the constant `whisper-large-v3-turbo` in the service. Add one only if we need
  to switch without a deploy.
- Add `GROQ_API_KEY=` with a comment to `apps/server/.env.example` and the Vercel project env.

### Rate limit

Every clip costs money and Groq has per-key limits, so limit per user, in Postgres like the assistant:
`{ max: 20, windowMs: 10 min }` and `{ max: 200, windowMs: 24 h }`.

It must not share the assistant's count (one spoken message would count twice). `recordAssistantTurn` writes to
the assistant turns table, so add a sibling store `recordTranscription` over a new `transcription_requests`
table (`id`, `user_id`, `created_at`, index on `(user_id, created_at)`) via `db:generate` — a new migration,
none edited. Same lock-then-count transaction as `recordAssistantTurn`.

### Privacy

This changes a stated guarantee: **the user's voice, describing symptoms, now goes to Groq.**

- Never log audio or transcript text; log only status, duration, byte size and Groq's request id
  (fits the [observability](../observability/README.md) "no health data" rule).
- Turn on Groq's zero data retention in the Groq console (Data Controls) before production, and check their
  data processing terms for health data.
- Update the comments and any UI copy that say "audio never leaves the device", and mention voice in the
  privacy text, if the app has one.

### OpenAPI

Register the route in `openapi/document.ts`: request body `audio/*` as binary (`type: string, format: binary`),
`200` with the zod response schema, and 400, 401, 413, 415, 429, 502, 503.

### Web: `apps/web/src/features/assistant`

- `api/transcribe.ts`: becomes `transcribe(recording: Blob): Promise<string>` — `fetch` POST of the blob to
  `/api/assistant/transcriptions` with `credentials` as the other API calls, then `cleanTranscript(text)`.
  Non-OK responses throw (429 can show "Too many voice messages, try again later").
- Delete `api/transcription.worker.ts` and its test, the `decode` step, `downloadProgress` in `useVoiceInput`
  and the download progress UI in `Composer.tsx`.
- Remove `@huggingface/transformers` with `pnpm --filter web remove @huggingface/transformers`, and
  `worker: { format: "es" }` from `vite.config.ts` if nothing else needs it. Smaller bundle, no 80 MB model.
- `isSupported()` no longer needs `AudioContext` or `Worker`.
- Add `TranscriptionResponse` to `features/assistant/types.ts`, matching the zod schema.

## Steps (one PR)

Use the `add-endpoint` skill for the server half.

1. Env: `GROQ_API_KEY` in `env.ts`, `.env.example`, tests.
2. Migration + `recordTranscription` store + tests.
3. Service `transcribeAudio` with injected `send`, tests for form fields, model id, file name per type, empty
   text, every error mapping and the timeout.
4. Route, controller, `requireTranscription`, OpenAPI entry; supertest: 200, 401, 503, 415, 400 empty,
   413 over 4 MB, 429, 502 from the service, OpenAPI assertion.
5. Web: new `transcribe.ts` (+ test with mocked `fetch`), trim `useVoiceInput` and `Composer`, remove the worker
   and the dependency, update their tests.
6. Privacy comments and copy.
7. `pnpm verify`, then a manual run with a real key: Chrome (webm) and Safari (mp4), a drug name, silence, and a
   60 s clip.

## Done when

- Speaking into the mic fills the composer with the text from `whisper-large-v3-turbo`, on Chrome and Safari.
- No model download in the browser; `@huggingface/transformers` is gone from `apps/web`.
- Without `GROQ_API_KEY` the app starts and the mic shows the "couldn't transcribe" error.
- `pnpm verify` passes; coverage does not drop.

## Open questions

- Keep the in-browser Whisper as an offline fallback? Recommended no: it keeps the 80 MB download path and a
  second code path for little gain.
- Rate limit numbers (20 / 10 min, 200 / day) — same as the assistant; fine?
