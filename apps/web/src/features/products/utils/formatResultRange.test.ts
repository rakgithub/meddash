import { describe, expect, it } from "vitest";
import { formatResultRange } from "./formatResultRange";

describe("formatResultRange", () => {
  it("formats the loaded results with an en dash", () => {
    expect(formatResultRange(10, 12)).toBe("Showing 1–10 of 12 results");
  });

  it("grows as more pages load", () => {
    expect(formatResultRange(12, 12)).toBe("Showing 1–12 of 12 results");
  });

  it("uses the singular and no range for a single result", () => {
    expect(formatResultRange(1, 1)).toBe("Showing 1 of 1 result");
  });

  it("returns an empty string when there are no results", () => {
    expect(formatResultRange(0, 0)).toBe("");
  });
});
