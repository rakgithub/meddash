import { inspect } from "node:util";
import { DrizzleQueryError } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { describeError } from "./describeError.js";

const withCode = (message: string, code: unknown) => Object.assign(new Error(message), { code });

describe("describeError", () => {
  it("keeps the name, the Postgres code of the cause and the frames of a failed query", () => {
    const cause = withCode("canceling statement due to statement timeout", "57014");
    const described = describeError(new DrizzleQueryError("select $1", ["headache"], cause));

    expect(described.name).toBe("DrizzleQueryError");
    expect(described.code).toBe("57014");
    expect(described.frames[0]).toContain("describeError.test.ts");
  });

  it.each([
    ["one line", "headache"],
    ["several lines", "headache\nand headache at night"],
    ["lines that look like stack frames", "x\n    at headache (headache.ts:1:1)\n    at headache"],
  ])("leaves out query parameters with %s", (_case, param) => {
    const cause = withCode(`invalid input: "${param}"`, "22P02");
    const described = describeError(new DrizzleQueryError("select $1", [param], cause));

    expect(inspect(described, { depth: null })).not.toContain("headache");
    expect(described.frames.length).toBeGreaterThan(0);
  });

  it("returns no frames when the message changed after the stack was captured", () => {
    const err = new Error("x\n    at headache");
    // Vitest's source-map hook builds the stack on first read; plain Node does it on creation.
    expect(err.stack).toContain("headache");
    err.message = "changed";
    expect(describeError(err)).toEqual({ name: "Error", frames: [] });
  });

  it("keeps the frames of errors without a message in their stack, such as ZodError", () => {
    const { error } = z.enum(["a"]).safeParse("headache");
    const described = describeError(error);

    expect(described.name).toBe("ZodError");
    expect(described.frames.length).toBeGreaterThan(0);
    expect(inspect(described)).not.toContain("headache");
  });

  it("prefers the error's own code and ignores codes that are not code-shaped", () => {
    expect(describeError(withCode("refused", "ECONNREFUSED")).code).toBe("ECONNREFUSED");
    expect(describeError(withCode("x", "my headache"))).not.toHaveProperty("code");
    expect(describeError(withCode("x", 42))).not.toHaveProperty("code");
  });

  it("describes a thrown non-error by type only", () => {
    expect(describeError("headache")).toEqual({ name: "non-error (string)", frames: [] });
  });
});
