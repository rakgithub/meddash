import type { TranscribeRequest, TranscribeResponse } from "./transcription.worker";

/** Whisper is trained on 16 kHz audio. */
const SAMPLE_RATE = 16_000;

// One worker for the page, so the model loads once however many times the mic is used.
let worker: Worker | null = null;

function getWorker() {
  worker ??= new Worker(new URL("./transcription.worker.ts", import.meta.url), { type: "module" });
  return worker;
}

/** Decodes a recording (webm on Chrome, mp4 on Safari) to mono 16 kHz samples. */
async function decode(recording: Blob): Promise<Float32Array> {
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  try {
    const buffer = await context.decodeAudioData(await recording.arrayBuffer());
    // A microphone track is mono; the first channel is all of it.
    return buffer.getChannelData(0);
  } finally {
    void context.close();
  }
}

/**
 * Turns a recording into text in the browser. `onProgress` gets the model download in percent, which
 * only happens on first use. Resolves "" when nothing was said.
 */
export async function transcribe(
  recording: Blob,
  onProgress: (percent: number) => void,
): Promise<string> {
  const audio = await decode(recording);
  const current = getWorker();

  return new Promise((resolve, reject) => {
    function settle() {
      current.removeEventListener("message", handleMessage);
      current.removeEventListener("error", handleError);
    }

    function handleMessage(event: MessageEvent<TranscribeResponse>) {
      const message = event.data;
      if (message.type === "loading") {
        onProgress(message.progress);
        return;
      }
      settle();
      if (message.type === "result") resolve(message.text);
      else reject(new Error(message.message));
    }

    function handleError(event: ErrorEvent) {
      settle();
      // The worker script itself failed (e.g. it couldn't load); start a fresh one next time.
      current.terminate();
      worker = null;
      reject(new Error(event.message || "The transcription worker failed"));
    }

    current.addEventListener("message", handleMessage);
    current.addEventListener("error", handleError);
    const request: TranscribeRequest = { audio };
    current.postMessage(request, [audio.buffer]);
  });
}
