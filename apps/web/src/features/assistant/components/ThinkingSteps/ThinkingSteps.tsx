import { useEffect, useState } from "react";
import type { ThinkingStep } from "../../types";
import styles from "./ThinkingSteps.module.css";

interface ThinkingStepsProps {
  steps: ThinkingStep[];
  /** False once the reply stopped or failed: nothing is being worked on any more. */
  active: boolean;
}

/**
 * What the dots say while no named step is running. Each is true of every reply (the server always
 * screens for warning signs and the suggestions are ranked for who they are for), and none claims a
 * person is looking at it.
 */
const WAITING_LINES = [
  "Reading what you told me…",
  "Checking for warning signs…",
  "Weighing up what could help…",
  "Making sure it's safe for you…",
  "Putting your answer together…",
];

/** Long enough to read a line, short enough that a slow reply visibly moves on. */
const LINE_MS = 2500;

/**
 * Three dots while the assistant works, with the check it is on beside them, or a rotating line when
 * no check is named. Gone once every step is done or the reply ended, since the answer itself is
 * what matters then.
 */
export function ThinkingSteps({ steps, active }: ThinkingStepsProps) {
  const current = steps.find((step) => !step.done);
  const visible = active && (steps.length === 0 || current !== undefined);
  const rotating = visible && current === undefined;
  const [line, setLine] = useState(0);

  useEffect(() => {
    if (!rotating) return;
    const timer = window.setInterval(
      () => setLine((index) => (index + 1) % WAITING_LINES.length),
      LINE_MS,
    );
    return () => window.clearInterval(timer);
  }, [rotating]);

  if (!visible) return null;

  return (
    <p className={styles.typing}>
      <span className={styles.dots} aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {/* A new key per line restarts the fade-in. */}
      <span key={current ? current.label : line} className={styles.label}>
        {current ? current.label : WAITING_LINES[line]}
      </span>
    </p>
  );
}
