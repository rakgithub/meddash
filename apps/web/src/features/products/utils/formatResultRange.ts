/** "Showing 1–20 of 54 results" for the results loaded so far; empty string when there are none. */
export function formatResultRange(shown: number, total: number): string {
  if (total === 0 || shown === 0) return "";
  const noun = total === 1 ? "result" : "results";
  const range = shown === 1 ? "1" : `1–${shown}`;
  return `Showing ${range} of ${total} ${noun}`;
}
