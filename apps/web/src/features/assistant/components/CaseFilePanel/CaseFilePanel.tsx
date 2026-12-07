import { useId } from "react";
import type { CaseFile } from "../../types";
import { DURATION_OPTIONS, FOR_WHOM_OPTIONS } from "../../utils/caseFile";
import styles from "./CaseFilePanel.module.css";

const STEPS = 3;

/** The quick-reply label for a stored value; free-text answers are shown as they are. */
function labelFor(options: { label: string; value: string }[], value: string) {
  return options.find((option) => option.value === value)?.label ?? value;
}

/**
 * What the assistant knows so far, beside the chat: symptoms, how long, who it's for. Read-only; it
 * fills in as the conversation answers each one, so the visitor can see what's still to come.
 */
export function CaseFilePanel({ caseFile }: { caseFile: CaseFile }) {
  const headingId = useId();
  const { symptoms, duration, forWhom } = caseFile;
  const answered = [symptoms.length > 0, duration !== null, forWhom !== null].filter(
    Boolean,
  ).length;

  return (
    <aside className={styles.panel} aria-labelledby={headingId}>
      <div>
        <h2 id={headingId} className={styles.title}>
          Your case file
        </h2>
        <p className={styles.intro}>I fill this in as we talk, so the suggestions fit you.</p>
      </div>

      <div className={styles.progress}>
        <span className={styles.segments} aria-hidden="true">
          {Array.from({ length: STEPS }, (_, i) => (
            <span
              key={i}
              className={i < answered ? `${styles.segment} ${styles.on}` : styles.segment}
            />
          ))}
        </span>
        <span className={styles.count}>
          {answered === STEPS ? "All three answered" : `${answered} of ${STEPS} answered`}
        </span>
      </div>

      <dl className={styles.fields}>
        <div className={styles.field}>
          <dt>Symptoms</dt>
          {symptoms.length > 0 ? (
            <dd className={styles.symptoms}>
              {symptoms.map((symptom) => (
                <span key={symptom} className={styles.symptom}>
                  {symptom}
                </span>
              ))}
            </dd>
          ) : (
            <dd className={styles.empty}>From your first message</dd>
          )}
        </div>
        <div className={styles.field}>
          <dt>How long</dt>
          {duration !== null ? (
            <dd className={styles.value}>{labelFor(DURATION_OPTIONS, duration)}</dd>
          ) : (
            <dd className={styles.empty}>I’ll ask</dd>
          )}
        </div>
        <div className={styles.field}>
          <dt>Who it’s for</dt>
          {forWhom !== null ? (
            <dd className={styles.value}>{labelFor(FOR_WHOM_OPTIONS, forWhom)}</dd>
          ) : (
            <dd className={styles.empty}>I’ll ask</dd>
          )}
        </div>
      </dl>
    </aside>
  );
}
