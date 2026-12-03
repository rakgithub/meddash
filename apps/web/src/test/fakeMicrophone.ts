import { vi } from "vitest";

/** jsdom has no MediaRecorder; this one "records" one chunk and fires its events like a browser. */
export class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  mimeType = "audio/webm";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  constructor(public stream: MediaStream) {
    FakeMediaRecorder.instances.push(this);
  }

  start() {}

  stop() {
    this.ondataavailable?.({ data: new Blob(["audio"]) });
    this.onstop?.();
  }
}

/** jsdom has no Web Audio; every analyser bin reads `level` (0–255), which a test can change. */
export class FakeAudioContext {
  static level = 0;
  static instances: FakeAudioContext[] = [];
  close = vi.fn().mockResolvedValue(undefined);

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  createAnalyser() {
    return {
      fftSize: 2048,
      smoothingTimeConstant: 0.8,
      frequencyBinCount: 128,
      getByteFrequencyData: (bins: Uint8Array) => bins.fill(FakeAudioContext.level),
    };
  }

  createMediaStreamSource() {
    return { connect: () => {} };
  }
}

/**
 * Gives jsdom the browser APIs voice input needs. Returns the mic track's `stop`, to check the mic is
 * released, and `getUserMedia`, to make it fail.
 */
export function installFakeMicrophone() {
  FakeMediaRecorder.instances = [];
  FakeAudioContext.instances = [];
  FakeAudioContext.level = 0;
  const stopTrack = vi.fn();
  const stream = { getTracks: () => [{ stop: stopTrack }] };
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("Worker", class {});
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  return { stopTrack, getUserMedia };
}

export function removeFakeMicrophone() {
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
}
