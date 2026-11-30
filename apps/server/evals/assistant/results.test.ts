import { describe, expect, it } from "vitest";
import {
  caseStatus,
  compareRuns,
  MAX_RUNS,
  parseArgs,
  parseRunFile,
  passCount,
  type CaseResult,
  type RunFile,
} from "./results.js";

const IDS = ["cold", "sleep"];

const result = (id: string, ...runs: boolean[]): CaseResult => ({
  id,
  failures: runs.map((passed) => (passed ? [] : ["tone: too long"])),
});

const runFile = (cases: CaseResult[], model = "claude-haiku-5-5"): RunFile => ({
  startedAt: "2026-11-30T10:00:00.000Z",
  model,
  judgeModel: "claude-haiku-5-5",
  runs: cases[0]?.failures.length ?? 1,
  cases,
  turnsUsd: 0.01,
  judgeUsd: null,
});

describe("parseArgs", () => {
  it("defaults to one run of every case", () => {
    expect(parseArgs([], IDS)).toEqual({ runs: 1, ids: [] });
  });

  it("reads --runs and case ids in any order", () => {
    expect(parseArgs(["cold", "--runs", "5", "sleep"], IDS)).toEqual({
      runs: 5,
      ids: ["cold", "sleep"],
    });
  });

  it.each([["0"], ["2.5"], ["abc"], [String(MAX_RUNS + 1)]])("rejects --runs %s", (value) => {
    expect(parseArgs(["--runs", value], IDS)).toEqual({ error: expect.stringContaining("--runs") });
  });

  it("rejects --runs without a value", () => {
    expect(parseArgs(["--runs"], IDS)).toEqual({ error: expect.stringContaining("got nothing") });
  });

  it("rejects unknown options and case ids", () => {
    expect(parseArgs(["--run", "3"], IDS)).toEqual({ error: "Unknown option --run" });
    expect(parseArgs(["cold", "flu"], IDS)).toEqual({ error: "Unknown case ids: flu" });
  });
});

describe("passCount and caseStatus", () => {
  it("counts passing runs and labels the case", () => {
    expect(passCount(result("cold", true, false, true))).toBe(2);
    expect(caseStatus(result("cold", true, true))).toBe("PASS");
    expect(caseStatus(result("cold", true, false))).toBe("FLAKY");
    expect(caseStatus(result("cold", false, false))).toBe("FAIL");
  });
});

describe("compareRuns", () => {
  it("lists shared cases whose pass rate changed", () => {
    const before = runFile([result("cold", true, false), result("sleep", true, true)]);
    const after = runFile([result("cold", true, true), result("sleep", true, true)]);
    expect(compareRuns(before, after)).toEqual({
      shared: 2,
      changes: [{ id: "cold", before: "1/2", after: "2/2" }],
    });
  });

  it("compares rates, so a different number of runs with the same rate is no change", () => {
    const before = runFile([result("cold", true, false)]);
    const after = runFile([result("cold", true, false, true, false)]);
    expect(compareRuns(before, after).changes).toEqual([]);
  });

  it("ignores cases only one run has", () => {
    const before = runFile([result("cold", true)]);
    const after = runFile([result("sleep", false)]);
    expect(compareRuns(before, after)).toEqual({ shared: 0, changes: [] });
  });
});

describe("parseRunFile", () => {
  it("reads back what a run saves", () => {
    const file = runFile([result("cold", true, false)]);
    expect(parseRunFile(JSON.stringify(file))).toEqual(file);
  });

  it("says why a file can't be compared", () => {
    expect(parseRunFile("{")).toEqual({ error: "is not valid JSON" });
    expect(parseRunFile('{"cases": []}')).toEqual({ error: "is not an eval results file" });
  });
});
