import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeMicrophone, removeFakeMicrophone } from "../../../../test/fakeMicrophone";
import { transcribe } from "../../api/transcribe";
import { Composer } from "./Composer";

vi.mock("../../api/transcribe", () => ({ transcribe: vi.fn() }));

function setup(props: Partial<Parameters<typeof Composer>[0]> = {}) {
  const onSend = vi.fn();
  const onStop = vi.fn();
  render(<Composer isStreaming={false} onSend={onSend} onStop={onStop} {...props} />);
  return { onSend, onStop, box: screen.getByRole("textbox", { name: "Describe your symptoms" }) };
}

describe("Composer", () => {
  it("sends on Enter and clears the box", async () => {
    const { onSend, box } = setup();

    await userEvent.type(box, "Headache{Enter}");

    expect(onSend).toHaveBeenCalledWith("Headache");
    expect(box).toHaveValue("");
  });

  it("adds a new line on Shift+Enter instead of sending", async () => {
    const { onSend, box } = setup();

    await userEvent.type(box, "Headache{Shift>}{Enter}{/Shift}since Monday");

    expect(onSend).not.toHaveBeenCalled();
    expect(box).toHaveValue("Headache\nsince Monday");
  });

  it("sends with the Send button", async () => {
    const { onSend, box } = setup();

    await userEvent.type(box, "Cough");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(onSend).toHaveBeenCalledWith("Cough");
  });

  it("doesn't send blank text", async () => {
    const { onSend, box } = setup();

    await userEvent.type(box, "   {Enter}");

    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("starts with the pre-filled text", () => {
    const { box } = setup({ initialValue: "ibuprofen" });

    expect(box).toHaveValue("ibuprofen");
  });

  it("cuts a pre-filled text to the length the API accepts", () => {
    const { box } = setup({ initialValue: "a".repeat(1200) });

    expect(box).toHaveValue("a".repeat(1000));
  });

  it("offers Stop instead of Send while a reply streams, and keeps the typed text", async () => {
    const { onSend, onStop, box } = setup({ isStreaming: true });

    await userEvent.type(box, "And a cough{Enter}");
    expect(onSend).not.toHaveBeenCalled();
    expect(box).toHaveValue("And a cough");
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("shows the hint it is given, e.g. for the stage of the consultation", () => {
    const { box } = setup({ placeholder: "Ask about these suggestions…" });
    expect(box).toHaveAttribute("placeholder", "Ask about these suggestions…");
  });

  describe("voice input", () => {
    afterEach(() => removeFakeMicrophone());

    it("hides the mic where the browser can't record", () => {
      setup();
      expect(
        screen.queryByRole("button", { name: "Speak instead of typing" }),
      ).not.toBeInTheDocument();
    });

    it("adds what was said to the typed text, ready to send", async () => {
      installFakeMicrophone();
      vi.mocked(transcribe).mockResolvedValue("since Monday");
      const { onSend, box } = setup();

      await userEvent.type(box, "Headache ");
      await userEvent.click(screen.getByRole("button", { name: "Speak instead of typing" }));
      const stopButton = screen.getByRole("button", { name: "Stop recording" });
      expect(screen.getByRole("img", { name: "Microphone level" })).toBeInTheDocument();
      expect(stopButton).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("status")).toHaveTextContent(/listening/i);

      await userEvent.click(stopButton);

      expect(box).toHaveValue("Headache since Monday");
      expect(screen.queryByRole("img", { name: "Microphone level" })).not.toBeInTheDocument();
      expect(box).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      expect(onSend).toHaveBeenCalledWith("Headache since Monday");
    });

    it("shows the one-time model download and waits to send until the text is in", async () => {
      installFakeMicrophone();
      let finish: (text: string) => void = () => {};
      vi.mocked(transcribe).mockImplementation((_recording, onProgress) => {
        onProgress(42.4);
        return new Promise((resolve) => (finish = resolve));
      });
      const { box } = setup({ initialValue: "Cough" });

      await userEvent.click(screen.getByRole("button", { name: "Speak instead of typing" }));
      await userEvent.click(screen.getByRole("button", { name: "Stop recording" }));

      expect(screen.getByRole("status")).toHaveTextContent("Preparing voice input 42%…");
      const busyMic = screen.getByRole("button", { name: "Turning speech into text" });
      expect(busyMic).toBeDisabled();
      expect(busyMic).toHaveAttribute("aria-busy", "true");
      expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();

      await act(async () => finish("and a fever"));
      expect(box).toHaveValue("Cough and a fever");
      expect(screen.getByRole("status")).toBeEmptyDOMElement();
    });

    it("says what went wrong when the mic is blocked", async () => {
      const { getUserMedia } = installFakeMicrophone();
      getUserMedia.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
      setup();

      await userEvent.click(screen.getByRole("button", { name: "Speak instead of typing" }));

      expect(screen.getByRole("alert")).toHaveTextContent(/microphone access is blocked/i);
    });

    it("shows that it is working as soon as the recording stops", async () => {
      installFakeMicrophone();
      vi.mocked(transcribe).mockReturnValue(new Promise(() => {}));
      const { box } = setup({ initialValue: "Cough" });

      await userEvent.click(screen.getByRole("button", { name: "Speak instead of typing" }));
      await userEvent.click(screen.getByRole("button", { name: "Stop recording" }));

      // Visible even with text in the box, where a placeholder would be hidden.
      expect(box).toHaveValue("Cough");
      expect(screen.getByRole("status")).toHaveTextContent("Turning your speech into text…");
    });
  });
});
