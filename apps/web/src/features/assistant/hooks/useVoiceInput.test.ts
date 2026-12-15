import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FakeMediaRecorder,
  installFakeMicrophone,
  removeFakeMicrophone,
} from "../../../test/fakeMicrophone";
import { ApiError } from "../../../lib/apiClient";
import { transcribe } from "../api/transcribe";
import { useVoiceInput } from "./useVoiceInput";

vi.mock("../api/transcribe", () => ({ transcribe: vi.fn() }));

let mic: ReturnType<typeof installFakeMicrophone>;

beforeEach(() => {
  mic = installFakeMicrophone();
  vi.mocked(transcribe).mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  removeFakeMicrophone();
});

function setup() {
  const onText = vi.fn();
  const hook = renderHook(() => useVoiceInput(onText));
  return { onText, ...hook };
}

describe("useVoiceInput", () => {
  it("records, then hands over the transcribed text and releases the mic", async () => {
    vi.mocked(transcribe).mockResolvedValue("I have a headache");
    const { result, onText } = setup();

    await act(() => result.current.start());
    expect(result.current.status).toBe("recording");

    await act(async () => result.current.stop());

    expect(onText).toHaveBeenCalledWith("I have a headache");
    expect(mic.stopTrack).toHaveBeenCalled();
    expect(result.current.status).toBe("idle");
    expect(result.current.error).toBeNull();
  });

  it("says so when voice input was used too often", async () => {
    vi.mocked(transcribe).mockRejectedValue(new ApiError(429, "Too many messages."));
    const { result } = setup();

    await act(() => result.current.start());
    await act(async () => result.current.stop());

    expect(result.current.status).toBe("idle");
    expect(result.current.error).toMatch(/used voice input a lot/);
  });

  it("says so when the mic is blocked", async () => {
    mic.getUserMedia.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    const { result } = setup();

    await act(() => result.current.start());

    expect(result.current.status).toBe("idle");
    expect(result.current.error).toMatch(/microphone access is blocked/i);
  });

  it("says so when nothing was heard", async () => {
    vi.mocked(transcribe).mockResolvedValue("");
    const { result, onText } = setup();

    await act(() => result.current.start());
    await act(async () => result.current.stop());

    expect(onText).not.toHaveBeenCalled();
    expect(result.current.error).toMatch(/didn't catch that/i);
  });

  it("says so when transcription fails", async () => {
    vi.mocked(transcribe).mockRejectedValue(new Error("download failed"));
    const { result } = setup();

    await act(() => result.current.start());
    await act(async () => result.current.stop());

    expect(result.current.error).toMatch(/couldn't turn your speech into text/i);
    expect(result.current.status).toBe("idle");
  });

  it("stops by itself after a minute", async () => {
    vi.useFakeTimers();
    vi.mocked(transcribe).mockResolvedValue("long story");
    const { result, onText } = setup();

    await act(() => result.current.start());
    await act(async () => vi.advanceTimersByTime(60_000));

    expect(onText).toHaveBeenCalledWith("long story");
  });

  it("opens one stream when tapped twice while the browser asks for permission", async () => {
    const { result } = setup();

    await act(() => Promise.all([result.current.start(), result.current.start()]));

    expect(mic.getUserMedia).toHaveBeenCalledOnce();
  });

  it("releases the mic without transcribing when unmounted mid-recording", async () => {
    const { result, unmount } = setup();

    await act(() => result.current.start());
    unmount();
    FakeMediaRecorder.instances[0]?.stop();

    expect(mic.stopTrack).toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("is unsupported without the browser APIs it needs", () => {
    removeFakeMicrophone();
    const { result } = setup();

    expect(result.current.isSupported).toBe(false);
  });
});
