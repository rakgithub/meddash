import { Router } from "express";
import { compare, loadCompareProducts, sendMessage } from "../controllers/assistant.controller.js";
import { transcribe } from "../controllers/transcription.controller.js";
import { recordAssistantTurn, recordTranscription } from "../db/assistantTurns.repo.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import { readAudio } from "../middleware/readAudio.js";
import { requireAssistant } from "../middleware/requireAssistant.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireTranscription } from "../middleware/requireTranscription.js";
import { validateBody } from "../middleware/validate.js";
import {
  assistantCompareBodySchema,
  assistantMessageBodySchema,
} from "../schemas/assistant.schema.js";

const MINUTE = 60 * 1000;

export const ASSISTANT_RATE_LIMITS = [
  { max: 20, windowMs: 10 * MINUTE },
  { max: 200, windowMs: 24 * 60 * MINUTE },
];

// Each recording costs money too; counted apart from turns, so speaking a message doesn't count twice.
export const TRANSCRIPTION_RATE_LIMITS = [
  { max: 20, windowMs: 10 * MINUTE },
  { max: 200, windowMs: 24 * 60 * MINUTE },
];

export const assistantRouter = Router();

// Every turn costs money, so: signed in, configured, then rate limited. Only valid turns count,
// because only they reach the model; an invalid request is rejected before it is counted.
assistantRouter.post(
  "/messages",
  requireAuth,
  requireAssistant,
  validateBody(assistantMessageBodySchema),
  createRateLimiter(ASSISTANT_RATE_LIMITS, recordAssistantTurn),
  sendMessage,
);

// A compare question costs about as much as a turn, so it counts in the same window. Unknown
// products are rejected before it is counted.
assistantRouter.post(
  "/compare",
  requireAuth,
  requireAssistant,
  validateBody(assistantCompareBodySchema),
  loadCompareProducts,
  createRateLimiter(ASSISTANT_RATE_LIMITS, recordAssistantTurn),
  compare,
);

// Voice input: the raw recording in, its text out (Groq Whisper large v3 turbo).
assistantRouter.post(
  "/transcriptions",
  requireAuth,
  requireTranscription,
  readAudio,
  createRateLimiter(TRANSCRIPTION_RATE_LIMITS, recordTranscription),
  transcribe,
);
