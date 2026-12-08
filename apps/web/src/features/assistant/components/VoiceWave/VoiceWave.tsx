import { useEffect, useRef } from "react";
import styles from "./VoiceWave.module.css";

interface VoiceWaveProps {
  /** The live mic; the bars follow its loudness. */
  stream: MediaStream;
}

/**
 * The lowest bins of the spectrum, where speech is loudest, go to the middle bar and higher ones
 * outwards, so talking swells the wave from its centre.
 */
const BAND_OF_BAR = [3, 2, 1, 0, 1, 2, 3];
const BINS_PER_BAND = 3;
/** A silent mic still shows short bars, so the meter reads as "on". */
const MIN_LEVEL = 0.15;

/** The level of one band, 0–1, from the analyser's 0–255 bins. Bin 0 (near-DC hum) is skipped. */
function bandLevel(bins: Uint8Array, band: number): number {
  let sum = 0;
  for (let i = 0; i < BINS_PER_BAND; i++) sum += bins[1 + band * BINS_PER_BAND + i] ?? 0;
  return Math.max(MIN_LEVEL, sum / BINS_PER_BAND / 255);
}

/**
 * Bars that move with the user's voice while recording. Screen readers hear one still image,
 * "Microphone level"; the composer's "Listening…" status tells them what is going on.
 */
export function VoiceWave({ stream }: VoiceWaveProps) {
  const barsRef = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    // 128 bins of ~190 Hz at 48 kHz; the first dozen cover the speaking voice.
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.7;
    context.createMediaStreamSource(stream).connect(analyser);
    const bins = new Uint8Array(analyser.frequencyBinCount);
    let frame = 0;

    // Sixty updates a second go straight to the bars' CSS variable rather than through React state.
    function draw() {
      analyser.getByteFrequencyData(bins);
      barsRef.current.forEach((bar, index) => {
        const band = BAND_OF_BAR[index] ?? 0;
        bar?.style.setProperty("--level", bandLevel(bins, band).toFixed(3));
      });
      frame = requestAnimationFrame(draw);
    }
    draw();

    return () => {
      cancelAnimationFrame(frame);
      void context.close();
    };
  }, [stream]);

  return (
    <span className={styles.wave} role="img" aria-label="Microphone level">
      {BAND_OF_BAR.map((_, index) => (
        <span
          key={index}
          className={styles.bar}
          ref={(bar) => {
            barsRef.current[index] = bar;
          }}
        />
      ))}
    </span>
  );
}
