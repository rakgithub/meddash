import { describe, expect, it } from "vitest";
import { cleanTranscript } from "./cleanTranscript";

describe("cleanTranscript", () => {
  it("trims the leading space Whisper adds", () => {
    expect(cleanTranscript(" I have a headache.")).toBe("I have a headache.");
  });

  it("drops non-speech markers", () => {
    expect(cleanTranscript(" (coughing) I have a cough [Music] since Monday")).toBe(
      "I have a cough since Monday",
    );
  });

  it("turns silence into an empty string", () => {
    expect(cleanTranscript(" [BLANK_AUDIO]")).toBe("");
  });
});
