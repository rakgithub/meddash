export interface ErrorDescription {
  name: string;
  /** A Postgres SQLSTATE (`57014`) or system code (`ECONNREFUSED`). */
  code?: string;
  frames: string[];
}

/**
 * What may be logged about an unexpected error. The message is left out on purpose: Drizzle's
 * holds the query parameters and Postgres's can quote values, so both can contain health data.
 */
export function describeError(err: unknown): ErrorDescription {
  if (!(err instanceof Error)) return { name: `non-error (${typeof err})`, frames: [] };
  const code = codeOf(err) ?? codeOf(err.cause);
  return { name: nameOf(err), ...(code && { code }), frames: framesOf(err) };
}

// Some libraries, Drizzle included, subclass Error without setting `name`.
const nameOf = (err: Error) => (err.name === "Error" ? err.constructor.name : err.name);

/** Only code-shaped values, so free text under `code` can't get through. */
function codeOf(err: unknown): string | undefined {
  if (!(err instanceof Error) || !("code" in err)) return undefined;
  return typeof err.code === "string" && /^[A-Z0-9_]{1,40}$/.test(err.code) ? err.code : undefined;
}

/**
 * `stack` starts with the message, and a message can have lines that look like frames, so the
 * message is cut off as a whole. If it can't be located, no frames are returned.
 */
function framesOf(err: Error): string[] {
  const stack = err.stack ?? "";
  const firstLine = stack.split("\n", 1)[0] ?? "";
  // No message when the stack was captured (ZodError adds its own later).
  const header = /^\w+$/.test(firstLine) ? firstLine : `: ${err.message}`;
  const start = stack.indexOf(`${header}\n    at `);
  if (start === -1) return [];
  return stack
    .slice(start + header.length)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("at "));
}
