import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../../lib/apiClient";
import { transcribe } from "../api/transcribe";

export type VoiceStatus = "idle" | "recording" | "transcribing";

/** A forgotten mic stops itself; a minute of speech is well past the 1000-character message limit. */
const MAX_RECORDING_MS = 60_000;

const MIC_BLOCKED = "Microphone access is blocked. Allow it in your browser settings to speak.";
const NOTHING_HEARD = "Didn't catch that. Try again, closer to the mic.";
const FAILED = "Couldn't turn your speech into text. Try again, or type instead.";
const TOO_MANY = "You've used voice input a lot just now. Type instead, or try again later.";

function isSupported() {
  return typeof MediaRecorder !== "undefined" && navigator.mediaDevices?.getUserMedia !== undefined;
}

/**
 * Records from the mic and turns it into text on the server. `onText` gets what was said once the
 * recording is stopped and transcribed.
 */
export function useVoiceInput(onText: (text: string) => void) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  /** The live mic, only while recording, for the level meter. */
  const [stream, setStream] = useState<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const startingRef = useRef(false);

  // Leaving the page mid-recording releases the mic without transcribing.
  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      const recorder = recorderRef.current;
      if (!recorder) return;
      recorder.onstop = null;
      recorder.stream.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  async function finish(recording: Blob) {
    setStatus("transcribing");
    try {
      const text = await transcribe(recording);
      if (text === "") setError(NOTHING_HEARD);
      else onText(text);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? TOO_MANY : FAILED);
    } finally {
      setStatus("idle");
    }
  }

  async function start() {
    // A second tap while the browser asks for mic permission must not open a second stream.
    if (status !== "idle" || startingRef.current) return;
    startingRef.current = true;
    setError(null);

    let micStream: MediaStream;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError(MIC_BLOCKED);
      return;
    } finally {
      startingRef.current = false;
    }

    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(micStream);
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onstop = () => {
      window.clearTimeout(timerRef.current);
      recorderRef.current = null;
      setStream(null);
      micStream.getTracks().forEach((track) => track.stop());
      void finish(new Blob(chunks, { type: recorder.mimeType }));
    };
    recorder.start();
    recorderRef.current = recorder;
    timerRef.current = window.setTimeout(() => recorder.stop(), MAX_RECORDING_MS);
    setStream(micStream);
    setStatus("recording");
  }

  function stop() {
    recorderRef.current?.stop();
  }

  return { isSupported: isSupported(), status, stream, error, start, stop };
}
