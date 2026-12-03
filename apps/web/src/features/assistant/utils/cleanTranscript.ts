/**
 * Whisper marks non-speech as "[BLANK_AUDIO]", "(coughing)" or "[Music]"; none of it belongs in a
 * message. What is left is trimmed and has its spaces collapsed, so silence becomes "".
 */
export function cleanTranscript(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
