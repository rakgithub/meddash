import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FakeAudioContext,
  installFakeMicrophone,
  removeFakeMicrophone,
} from "../../../../test/fakeMicrophone";
import { VoiceWave } from "./VoiceWave";

beforeEach(() => {
  installFakeMicrophone();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  removeFakeMicrophone();
});

async function setup() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const view = render(<VoiceWave stream={stream} />);
  const bars = [...screen.getByRole("img", { name: "Microphone level" }).children];
  const levels = () =>
    bars.map((bar) => bar instanceof HTMLElement && bar.style.getPropertyValue("--level"));
  return { ...view, levels };
}

describe("VoiceWave", () => {
  it("keeps short bars while the mic is silent, so it still reads as on", async () => {
    const { levels } = await setup();

    expect(levels()).toEqual(Array(7).fill("0.150"));
  });

  it("raises the bars with the voice, frame by frame", async () => {
    const { levels } = await setup();

    FakeAudioContext.level = 255;
    act(() => vi.advanceTimersByTime(20));

    expect(levels()).toEqual(Array(7).fill("1.000"));
  });

  it("stops listening when it goes away", async () => {
    const { unmount } = await setup();
    const context = FakeAudioContext.instances[0];

    unmount();

    expect(context?.close).toHaveBeenCalled();
  });
});
