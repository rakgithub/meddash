import type { RequestHandler } from "express";
import { config } from "../config/env.js";
import { AppError } from "../errors/AppError.js";

/** 503 when no GROQ_API_KEY is set, so the rest of the app works without one. */
export const requireTranscription: RequestHandler = (_req, _res, next) => {
  next(config.groqApiKey ? undefined : new AppError(503, "Voice input is not configured"));
};
