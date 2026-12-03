import { Button, IconButton } from "@meddash/design-system/components";
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useVoiceInput, type VoiceStatus } from "../../hooks/useVoiceInput";
import { VoiceWave } from "../VoiceWave/VoiceWave";
import styles from "./Composer.module.css";

interface ComposerProps {
  initialValue?: string;
  /** Changes with the stage of the consultation, e.g. "Ask about these suggestions…". */
  placeholder?: string;
  isStreaming: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}

/**
 * The message box. Typing stays possible while a reply streams (so focus is never lost), but sending
 * waits until the reply ends or is stopped.
 */
/** The API rejects longer messages (`MAX_USER_TEXT` on the server). */
const MAX_MESSAGE_LENGTH = 1000;

function voiceHint(status: VoiceStatus, downloadProgress: number | null): string | null {
  if (status === "recording") return "Listening… tap the mic again when you're done";
  if (status !== "transcribing") return null;
  // The model loads once per page: downloaded on first use, read from the browser's cache after
  // that. Neither is worth a "download" message, so the wording covers both.
  if (downloadProgress !== null && downloadProgress < 100) {
    return `Preparing voice input ${Math.round(downloadProgress)}%…`;
  }
  return "Turning your speech into text…";
}

export function Composer({
  initialValue = "",
  placeholder = "Describe how you feel…",
  isStreaming,
  onSend,
  onStop,
}: ComposerProps) {
  // A ?q= prefill can be longer than typing allows.
  const [value, setValue] = useState(initialValue.slice(0, MAX_MESSAGE_LENGTH));
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const voice = useVoiceInput(addSpokenText);
  const hint = voiceHint(voice.status, voice.downloadProgress);
  const isTranscribing = voice.status === "transcribing";
  const canSend = !isStreaming && voice.status === "idle" && value.trim() !== "";

  function addSpokenText(text: string) {
    // Speech adds to what was typed rather than replacing it.
    setValue((current) =>
      (current.trim() === "" ? text : `${current.trimEnd()} ${text}`).slice(0, MAX_MESSAGE_LENGTH),
    );
    inputRef.current?.focus();
  }

  function send() {
    if (!canSend) return;
    onSend(value);
    setValue("");
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    send();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Shift+Enter adds a line; Enter while an IME is composing confirms the composition instead.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  }

  return (
    <div className={styles.root}>
      <form className={styles.composer} onSubmit={handleSubmit}>
        {/* The hidden copy of the text sizes the grid cell, so the textarea grows without script. */}
        <div className={styles.grow} data-value={value}>
          <textarea
            ref={inputRef}
            className={styles.input}
            aria-label="Describe your symptoms"
            placeholder={voice.status === "recording" && hint ? hint : placeholder}
            rows={1}
            maxLength={MAX_MESSAGE_LENGTH}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>
        {voice.stream && <VoiceWave stream={voice.stream} />}
        {voice.isSupported && (
          <IconButton
            label={
              isTranscribing
                ? "Turning speech into text"
                : voice.status === "recording"
                  ? "Stop recording"
                  : "Speak instead of typing"
            }
            aria-pressed={voice.status === "recording"}
            aria-busy={isTranscribing}
            disabled={isTranscribing}
            onClick={voice.status === "recording" ? voice.stop : voice.start}
            icon={
              isTranscribing ? (
                <svg className={styles.spinner} viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M10 3a7 7 0 1 1-7 7" />
                </svg>
              ) : voice.status === "recording" ? (
                <svg className={styles.recording} viewBox="0 0 20 20" aria-hidden="true">
                  <rect x="5" y="5" width="10" height="10" rx="2" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <rect x="7.5" y="2.5" width="5" height="9" rx="2.5" />
                  <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" />
                </svg>
              )
            }
          />
        )}
        {isStreaming ? (
          <Button variant="secondary" onClick={onStop}>
            <svg className={styles.icon} viewBox="0 0 16 16" aria-hidden="true">
              <rect x="4" y="4" width="8" height="8" rx="1.5" />
            </svg>
            Stop
          </Button>
        ) : (
          <IconButton
            variant="primary"
            type="submit"
            label="Send"
            disabled={!canSend}
            icon={
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M10 16V4M5 9l5-5 5 5" />
              </svg>
            }
          />
        )}
      </form>
      {/* While speech turns into text the status is shown, so the wait after "stop" is never blank;
          while recording, the wave and the placeholder already show it. */}
      <p className={isTranscribing ? styles.status : "visually-hidden"} role="status">
        {hint}
      </p>
      {voice.error && (
        <p className={styles.error} role="alert">
          {voice.error}
        </p>
      )}
    </div>
  );
}
