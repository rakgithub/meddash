import { pipeline } from "@huggingface/transformers";
import { cleanTranscript } from "../utils/cleanTranscript";

/**
 * Runs Whisper in the browser, off the main thread. The model is downloaded once from the Hugging Face
 * hub and cached by the browser; the audio never leaves the device.
 */

export interface TranscribeRequest {
  /** Mono audio at 16 kHz, the rate Whisper expects. */
  audio: Float32Array;
}

export type TranscribeResponse =
  | { type: "loading"; progress: number }
  | { type: "result"; text: string }
  | { type: "error"; message: string };

// whisper-base, 8-bit: about 80 MB to download, and clearly better than the tiny model on drug names.
const MODEL = "onnx-community/whisper-base";

function post(message: TranscribeResponse) {
  self.postMessage(message);
}

function loadTranscriber() {
  return pipeline("automatic-speech-recognition", MODEL, {
    device: "wasm",
    dtype: "q8",
    progress_callback: (info) => {
      if (info.status === "progress_total") post({ type: "loading", progress: info.progress });
    },
  });
}

let transcriber: ReturnType<typeof loadTranscriber> | null = null;

self.addEventListener("message", async (event: MessageEvent<TranscribeRequest>) => {
  try {
    transcriber ??= loadTranscriber();
    const run = await transcriber;
    // Without chunking Whisper stops at 30 seconds; the hook caps a recording at a minute.
    const output = await run(event.data.audio, {
      language: "english",
      task: "transcribe",
      chunk_length_s: 30,
    });
    post({ type: "result", text: cleanTranscript(output.text) });
  } catch (error) {
    // A failed download must not stick: the next try loads the model again.
    transcriber = null;
    post({
      type: "error",
      message: error instanceof Error ? error.message : "Transcription failed",
    });
  }
});
