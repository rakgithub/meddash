import { apiPostBlob } from "../../../lib/apiClient";
import type { TranscriptionResponse } from "../types";
import { cleanTranscript } from "../utils/cleanTranscript";

/**
 * Turns a recording into text on the server (Groq's Whisper large v3 turbo). The recording is sent
 * as recorded: webm on Chrome, mp4 on Safari. Resolves "" when nothing was said.
 */
export async function transcribe(recording: Blob): Promise<string> {
  const { text } = await apiPostBlob<TranscriptionResponse>("/assistant/transcriptions", recording);
  return cleanTranscript(text);
}
