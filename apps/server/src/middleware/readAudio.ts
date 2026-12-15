import express, { type RequestHandler } from "express";
import { AppError } from "../errors/AppError.js";
import { AUDIO_TYPES, MAX_AUDIO_BYTES, type AudioType } from "../schemas/transcription.schema.js";

export type RecordedAudio = { data: Buffer; type: AudioType };

/** "audio/webm;codecs=opus" -> "audio/webm", or undefined for a type we don't take. */
export function audioTypeOf(contentType: string | undefined): AudioType | undefined {
  const base = contentType?.split(";")[0].trim().toLowerCase();
  return AUDIO_TYPES.find((type) => type === base);
}

const checkType: RequestHandler = (req, _res, next) => {
  const type = audioTypeOf(req.headers["content-type"]);
  if (!type)
    return next(new AppError(415, `Send the recording as one of: ${AUDIO_TYPES.join(", ")}`));
  next();
};

const checkBody: RequestHandler = (req, res, next) => {
  const type = audioTypeOf(req.headers["content-type"]);
  const data: unknown = req.body;
  if (!type || !Buffer.isBuffer(data) || data.length === 0) {
    return next(new AppError(400, "The recording is empty"));
  }
  const audio: RecordedAudio = { data, type };
  res.locals.audio = audio;
  next();
};

/**
 * Reads a raw audio body into `res.locals.audio`: 415 for another type, 413 over the size limit
 * (from `express.raw`, formatted by `errorHandler`), 400 when empty.
 */
export const readAudio: RequestHandler[] = [
  checkType,
  express.raw({ type: [...AUDIO_TYPES], limit: MAX_AUDIO_BYTES }),
  checkBody,
];
