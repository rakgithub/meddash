import type { Request, Response } from "express";
import { config } from "../config/env.js";
import { AppError } from "../errors/AppError.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { RecordedAudio } from "../middleware/readAudio.js";
import type { TranscriptionResponse } from "../schemas/transcription.schema.js";
import { transcribeAudio } from "../services/transcription.service.js";

export const transcribe = asyncHandler(
  async (_req: Request, res: Response<TranscriptionResponse, { audio: RecordedAudio }>) => {
    // `requireTranscription` already answered 503; this narrows the type.
    const apiKey = config.groqApiKey;
    if (!apiKey) throw new AppError(503, "Voice input is not configured");
    const { data, type } = res.locals.audio;
    res.json({ text: await transcribeAudio(data, type, apiKey) });
  },
);
