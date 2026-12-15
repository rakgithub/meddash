import { AppError } from "../errors/AppError.js";
import { groqTranscriptionSchema, type AudioType } from "../schemas/transcription.schema.js";

export const GROQ_TRANSCRIPTION_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
export const TRANSCRIPTION_MODEL = "whisper-large-v3-turbo";
const TIMEOUT_MS = 15_000;

/**
 * Spelling hints for Whisper (Groq allows 224 tokens). Medicine names are where a general model
 * slips most, and they are what users name in this app.
 */
export const TRANSCRIPTION_PROMPT =
  "Symptoms and medicines: ibuprofen, paracetamol, acetaminophen, aspirin, naproxen, cetirizine, " +
  "loratadine, fexofenadine, chlorphenamine, omeprazole, esomeprazole, ranitidine, loperamide, " +
  "simethicone, guaifenesin, dextromethorphan, pseudoephedrine, phenylephrine, oxymetazoline, " +
  "hydrocortisone, clotrimazole, miconazole, diclofenac, lidocaine, melatonin, antihistamine.";

/** Groq reads the format from the file name's extension. */
const EXTENSIONS: Record<AudioType, string> = {
  "audio/webm": "webm",
  "audio/mp4": "mp4",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

const NOT_CONFIGURED = "Voice input is not configured";
const FAILED = "Couldn't transcribe the recording";

/**
 * Turns a recording into text with Groq's Whisper large v3 turbo. Returns "" when nothing was said.
 * `send` is `fetch` in production and a fake in tests.
 */
export async function transcribeAudio(
  audio: Buffer,
  type: AudioType,
  apiKey: string,
  send: typeof fetch = fetch,
): Promise<string> {
  const form = new FormData();
  // Copied into a plain Uint8Array: a Buffer may sit on a pooled or shared ArrayBuffer, which Blob refuses.
  form.append("file", new Blob([new Uint8Array(audio)], { type }), `recording.${EXTENSIONS[type]}`);
  form.append("model", TRANSCRIPTION_MODEL);
  form.append("language", "en");
  form.append("response_format", "json");
  form.append("temperature", "0");
  form.append("prompt", TRANSCRIPTION_PROMPT);

  let response: Response;
  try {
    response = await send(GROQ_TRANSCRIPTION_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    // Network failure or timeout. The error never contains the audio or the key.
    console.error("Groq transcription request failed:", err instanceof Error ? err.name : err);
    throw new AppError(502, FAILED);
  }

  if (!response.ok) throw failure(response);

  const parsed = groqTranscriptionSchema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) {
    console.error("Groq transcription returned an unexpected body");
    throw new AppError(502, FAILED);
  }
  return parsed.data.text.trim();
}

/** Maps a Groq error status to ours. Logs the status only: the body may echo the request. */
function failure(response: Response): AppError {
  console.error(`Groq transcription failed with status ${response.status}`);
  // Our limit is per user; theirs is per key, so it is a capacity problem, not the user's.
  if (response.status === 429) return new AppError(503, "Voice input is busy, try again shortly");
  if (response.status === 401 || response.status === 403) return new AppError(503, NOT_CONFIGURED);
  return new AppError(502, FAILED);
}
