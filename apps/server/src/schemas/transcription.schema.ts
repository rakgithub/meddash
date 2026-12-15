import { z } from "zod";
import "../openapi/extend.js";

/** Recording types the browser's MediaRecorder produces (webm on Chrome, mp4 on Safari) and Groq reads. */
export const AUDIO_TYPES = [
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/mpeg",
  "audio/wav",
] as const;

export type AudioType = (typeof AUDIO_TYPES)[number];

/**
 * Vercel refuses request bodies over 4.5 MB, so stay under it. A 60 second recording is about
 * 0.5 MB as webm/opus and 1 MB as mp4.
 */
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

export const transcriptionResponseSchema = z
  .object({
    text: z.string().openapi({
      description: "What was said; empty when nothing was heard",
      example: "I have a sore throat and a mild fever",
    }),
  })
  .openapi("TranscriptionResponse");

/** The part of Groq's response we use. */
export const groqTranscriptionSchema = z.object({ text: z.string() });

export type TranscriptionResponse = z.infer<typeof transcriptionResponseSchema>;
