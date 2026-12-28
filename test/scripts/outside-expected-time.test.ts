import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  computeExpectedTime,
  formatExpectedTime,
  measuredSecondsFromGateLogs,
  MEASURED_LOG_SIGNS_MERGE_ALLOWANCE_SECONDS,
  normalizeCommand,
  packCommandsIntoSlots,
  parseToldTime,
  planCommands,
  readGateLogFiles,
  roundUpToHalfHour,
} from "../../scripts/outside-expected-time";

const SCRIPT = resolve(import.meta.dir, "../../scripts/outside-expected-time.ts");
const NOW = "2026-12-28T18:00:00Z";

const gateLog = (rows: readonly string[], extra = ""): string => [
  "<!-- material-gate-log v1 -->",
  "Gate log v1",
  "Head: " + "a".repeat(40),
  "Next: " + "b".repeat(40),
  "Lane: fast",
  "",
  "| Gate | Command | Result | Seconds |",
  "| --- | --- | --- | ---: |",
  ...rows,
  "",
  extra,
].join("\n");

const row = (command: string, seconds: number, result = "pass", gate = "browser"): string =>
  `| ${gate} | \`${command}\` | ${result} | ${seconds} |`;

function withTempDir<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "outside-expected-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runCli(args: readonly string[]): { code: number; stdout: string; stderr: string } {
  const child = Bun.spawnSync(["bun", SCRIPT, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: child.exitCode ?? 1, stdout: child.stdout.toString().trim(), stderr: child.stderr.toString().trim() };
}

describe("scripts/outside-expected-time.ts", () => {
  test("packs whole commands into slots, takes the longest lane, and adds runs ahead and allowance", () => {
    const result = computeExpectedTime({
      plan: {
        jobs: [
          { check: "build", command: "bun run build" },
          { check: "elements:check:a", command: "bun run elements:check:a" },
          { check: "elements:check:b", command: "bun run elements:check:b" },
        ],
      },
      gateLogs: [
        gateLog([
          row("bun run build", 45, "pass", "build"),
          row("bun run elements:check:a", 100),
          row("bun run elements:check:b", 155),
        ]),
      ],
      freeBrowserSlots: 2,
      runsAheadSeconds: 120,
      allowanceSeconds: 480,
      now: NOW,
    });
    expect(result.hasData).toBe(true);
    expect(result.planSeconds).toBe(300);
    // 155 | 145 in two lanes; the old sum/slots answer of 150 is too early.
    expect(result.planSlotSeconds).toBe(155);
    expect(result.lanes.map((lane) => lane.seconds)).toEqual([155, 145]);
    expect(result.totalSeconds).toBe(755);
    expect(result.exactEta).toBe("2026-12-28T18:12:35.000Z");
    expect(result.eta).toBe("2026-12-28T18:30:00.000Z");
    expect(result.text).toBe("today by about 18:30 UTC");
    expect(result.missingCommands).toEqual([]);
  });

  test("Grok example 1: a command never spans two slots; the longest lane is never less than one command", () => {
    const commands = ["a", "b", "c"].map((command) => ({ command, normalized: command, seconds: 100 }));
    const packed = packCommandsIntoSlots(commands, 2);
    expect(packed.lanes.map((lane) => lane.seconds)).toEqual([200, 100]);
    expect(packed.longestLaneSeconds).toBe(200);
    expect(packed.longestCommandSeconds).toBe(100);

    const result = computeExpectedTime({
      commands: ["bun run a", "bun run b", "bun run c"],
      gateLogs: [gateLog([
        row("bun run a", 100),
        row("bun run b", 100),
        row("bun run c", 100),
      ])],
      freeBrowserSlots: 2,
      allowanceSeconds: 0,
      now: NOW,
    });
    expect(result.planSeconds).toBe(300);
    expect(result.planSlotSeconds).toBe(200);
    expect(result.totalSeconds).toBe(200);
    expect(result.exactEta).toBe("2026-12-28T18:03:20.000Z");
    expect(result.text).toBe("today by about 18:30 UTC");

    // One command stays whole even when four slots are free.
    const single = computeExpectedTime({
      commands: ["bun run build"],
      gateLogs: [gateLog([row("bun run build", 61, "pass", "build")])],
      freeBrowserSlots: 4,
      allowanceSeconds: 0,
      now: NOW,
    });
    expect(single.planSlotSeconds).toBe(61);
    expect(single.lanes.map((lane) => lane.seconds)).toEqual([61, 0, 0, 0]);
    expect(single.exactEta).toBe("2026-12-28T18:01:01.000Z");
  });

  test("uses the last measured pass row and ignores static gate-timings.json and failed rows", () => {
    const logs = [
      gateLog([
        row("bun run build", 999, "pass", "build"),
        row("bun run core:check", 400),
        row("bun run core:check", 1, "fail"),
      ]),
      gateLog([
        row("bun run build", 50, "pass", "build"),
        row("bun run core:check", 250),
      ]),
    ];
    const measured = measuredSecondsFromGateLogs(logs);
    expect(measured.get("bun run build")).toBe(50);
    expect(measured.get("bun run core:check")).toBe(250);
    expect(measured.has("core:check")).toBe(false);

    const result = computeExpectedTime({
      commands: ["bun run build", "bun run core:check"],
      gateLogs: logs,
      freeBrowserSlots: 1,
      allowanceSeconds: 0,
      now: NOW,
    });
    expect(result.planSeconds).toBe(300);
    expect(result.planSlotSeconds).toBe(300);
    expect(result.totalSeconds).toBe(300);
    expect(result.text).toBe("today by about 18:30 UTC");
  });

  test("normalizes comparison-bound commands and env prefixes and counts duplicate commands once", () => {
    const plan = {
      jobs: [
        { command: `MATRIX_BASE_SHA=${"b".repeat(40)} bun run matrix:check` },
        { command: `CHANGELOG_BASE=${"b".repeat(40)} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${"a".repeat(40)} bun run changelog:check` },
        { command: `bun run commit-messages:check ${"b".repeat(40)}` },
        { command: `bun run matrix:check` },
      ],
    };
    expect(planCommands(plan)).toEqual([
      `MATRIX_BASE_SHA=${"b".repeat(40)} bun run matrix:check`,
      `CHANGELOG_BASE=${"b".repeat(40)} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${"a".repeat(40)} bun run changelog:check`,
      `bun run commit-messages:check ${"b".repeat(40)}`,
    ]);
    expect(normalizeCommand(`MATRIX_BASE_SHA=${"b".repeat(40)} bun run matrix:check`)).toBe("bun run matrix:check");
    expect(normalizeCommand(`CHANGELOG_BASE=${"b".repeat(40)} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${"a".repeat(40)} bun run changelog:check`))
      .toBe("bun run changelog:check");
    expect(normalizeCommand("bun run commit-messages:check deadbeef")).toBe("bun run commit-messages:check");
    expect(normalizeCommand("CHANGELOG_BASE=deadbeef CHANGELOG_BASE_REF= CHANGELOG_HEAD=cafebabe bun run changelog:check"))
      .toBe("bun run changelog:check");
    expect(normalizeCommand("bun test --isolate test/build")).toBe("bun test test/build");

    const result = computeExpectedTime({
      plan,
      gateLogs: [
        gateLog([
          row("MATRIX_BASE_SHA=cccccccc bun run matrix:check", 20),
          row("CHANGELOG_BASE=dddddddd CHANGELOG_BASE_REF=next bun run changelog:check", 5, "pass", "static"),
          row("bun run commit-messages:check eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", 3, "pass", "static"),
        ]),
      ],
      freeBrowserSlots: 4,
      allowanceSeconds: 0,
      now: NOW,
    });
    expect(result.hasData).toBe(true);
    expect(result.planSeconds).toBe(28);
    expect(result.planSlotSeconds).toBe(20);
    expect(result.lanes.map((lane) => lane.seconds)).toEqual([20, 5, 3, 0]);
  });

  test("no measured data returns exactly today with no hour", () => {
    const noLogs = computeExpectedTime({
      commands: ["bun run build"],
      gateLogs: [],
      freeBrowserSlots: 1,
      now: NOW,
    });
    expect(noLogs.hasData).toBe(false);
    expect(noLogs.text).toBe("today");
    expect(noLogs.text).not.toMatch(/\d|:/);
    expect(noLogs.eta).toBeNull();
    expect(noLogs.exactEta).toBeNull();
    expect(noLogs.totalSeconds).toBeNull();
    expect(noLogs.missingCommands).toEqual(["bun run build"]);

    const partial = computeExpectedTime({
      commands: ["bun run build", "bun run core:check"],
      gateLogs: [gateLog([row("bun run build", 45, "pass", "build")])],
      freeBrowserSlots: 2,
      now: NOW,
    });
    expect(partial.hasData).toBe(false);
    expect(partial.text).toBe("today");
    expect(partial.text).not.toMatch(/\d|:/);
    expect(partial.missingCommands).toEqual(["bun run core:check"]);

    const failedOnly = computeExpectedTime({
      commands: ["bun run core:check"],
      gateLogs: [gateLog([row("bun run core:check", 400, "fail")])],
      freeBrowserSlots: 1,
      now: NOW,
    });
    expect(failedOnly.text).toBe("today");
    expect(failedOnly.hasData).toBe(false);
  });

  test("empty plan returns today", () => {
    const result = computeExpectedTime({
      plan: { jobs: [] },
      gateLogs: [gateLog([row("bun run build", 45)])],
      freeBrowserSlots: 1,
      now: NOW,
    });
    expect(result.hasData).toBe(false);
    expect(result.text).toBe("today");
    expect(result.reason).toBe("plan has no commands");
  });

  test("Grok example 2: default allowance is the slowest measured merge (1152 s), not the middle", () => {
    expect(MEASURED_LOG_SIGNS_MERGE_ALLOWANCE_SECONDS).toBe(1152);
    const input = {
      commands: ["bun run build"],
      gateLogs: [gateLog([row("bun run build", 60, "pass", "build")])],
      freeBrowserSlots: 1,
      now: NOW,
    };
    const defaulted = computeExpectedTime(input);
    expect(defaulted.allowanceSeconds).toBe(1152);
    expect(defaulted.totalSeconds).toBe(1212);
    expect(defaulted.exactEta).toBe("2026-12-28T18:20:12.000Z");
    expect(defaulted.text).toBe("today by about 18:30 UTC");
    const overridden = computeExpectedTime({ ...input, allowanceSeconds: 30 });
    expect(overridden.allowanceSeconds).toBe(30);
    expect(overridden.totalSeconds).toBe(90);
    expect(overridden.text).toBe("today by about 18:30 UTC");
  });

  test("Grok example 3: rounds UP to the next half hour with zone, says tomorrow past 23:30 UTC", () => {
    expect(roundUpToHalfHour(Date.parse("2026-12-28T18:00:01Z")).toISOString()).toBe("2026-12-28T18:30:00.000Z");
    expect(roundUpToHalfHour(Date.parse("2026-12-28T18:30:00Z")).toISOString()).toBe("2026-12-28T18:30:00.000Z");

    const today = computeExpectedTime({
      commands: ["bun run build"],
      gateLogs: [gateLog([row("bun run build", 61, "pass", "build")])],
      freeBrowserSlots: 2,
      allowanceSeconds: 0,
      now: "2026-12-28T18:00:00Z",
    });
    expect(today.planSlotSeconds).toBe(61);
    expect(today.totalSeconds).toBe(61);
    expect(today.exactEta).toBe("2026-12-28T18:01:01.000Z");
    expect(today.eta).toBe("2026-12-28T18:30:00.000Z");
    expect(today.text).toBe("today by about 18:30 UTC");

    const tomorrow = computeExpectedTime({
      commands: ["bun run build"],
      gateLogs: [gateLog([row("bun run build", 700, "pass", "build")])],
      freeBrowserSlots: 1,
      allowanceSeconds: 0,
      now: "2026-12-28T23:50:00Z",
    });
    expect(tomorrow.exactEta).toBe("2026-12-29T00:01:40.000Z");
    expect(tomorrow.eta).toBe("2026-12-29T00:30:00.000Z");
    expect(tomorrow.text).toBe("tomorrow by about 00:30 UTC");

    // 23:30 is still today; any later result rounds into tomorrow.
    expect(formatExpectedTime(new Date("2026-12-28T23:30:00Z"), new Date("2026-12-28T23:00:00Z")))
      .toBe("today by about 23:30 UTC");
    expect(formatExpectedTime(new Date("2026-12-28T23:31:00Z"), new Date("2026-12-28T23:00:00Z")))
      .toBe("tomorrow by about 00:00 UTC");
    expect(formatExpectedTime(new Date("2026-12-30T04:05:00Z"), new Date(NOW)))
      .toBe("2026-12-30 by about 04:30 UTC");
  });

  test("Grok example 3: a missed previously told time is called out, with a new answer", () => {
    const base = {
      commands: ["bun run build"],
      gateLogs: [gateLog([row("bun run build", 600, "pass", "build")])],
      freeBrowserSlots: 1,
      allowanceSeconds: 0,
    };
    const missed = computeExpectedTime({
      ...base,
      now: "2026-12-28T19:31:00Z",
      toldEta: "today by about 19:30 UTC",
    });
    expect(missed.missed).toBe(true);
    expect(missed.missedTold).toBe("2026-12-28T19:30:00.000Z");
    expect(missed.text).toBe("previous time missed (today by about 19:30 UTC); today by about 20:00 UTC");
    expect(missed.eta).toBe("2026-12-28T20:00:00.000Z");

    const notMissed = computeExpectedTime({
      ...base,
      now: "2026-12-28T19:30:00Z",
      toldEta: "2026-12-28T19:30:00Z",
    });
    expect(notMissed.missed).toBe(false);
    expect(notMissed.missedTold).toBeNull();
    expect(notMissed.text).toBe("today by about 20:00 UTC");

    const noDataMissed = computeExpectedTime({
      commands: ["bun run unknown"],
      gateLogs: [gateLog([])],
      freeBrowserSlots: 1,
      now: "2026-12-28T19:31:00Z",
      toldEta: "today by about 19:30 UTC",
    });
    expect(noDataMissed.missed).toBe(true);
    expect(noDataMissed.text).toBe("previous time missed (today by about 19:30 UTC); today");

    expect(parseToldTime("tomorrow by about 00:30 UTC", new Date("2026-12-28T20:00:00Z")).toISOString())
      .toBe("2026-12-29T00:30:00.000Z");
    expect(() => parseToldTime("not a time", new Date(NOW))).toThrow(/toldEta/);
  });

  test("rejects invalid configuration instead of inventing a time", () => {
    const base = {
      commands: ["bun run build"],
      gateLogs: [gateLog([row("bun run build", 10, "pass", "build")])],
      now: NOW,
    };
    expect(() => computeExpectedTime({ ...base, freeBrowserSlots: 0 })).toThrow(/freeBrowserSlots/);
    expect(() => computeExpectedTime({ ...base, freeBrowserSlots: 1.5 })).toThrow(/freeBrowserSlots/);
    expect(() => computeExpectedTime({ ...base, freeBrowserSlots: 1, runsAheadSeconds: -1 })).toThrow(/runsAheadSeconds/);
    expect(() => computeExpectedTime({ ...base, freeBrowserSlots: 1, allowanceSeconds: Number.NaN })).toThrow(/allowanceSeconds/);
    expect(() => planCommands({ nope: [] })).toThrow(/jobs, commands or picks/);
    expect(() => planCommands({ jobs: [{ check: "no command" }] })).toThrow(/command string/);
  });

  test("planCommands accepts commands, picks and bare arrays", () => {
    expect(planCommands({ commands: ["bun run build", "bun run build"] })).toEqual(["bun run build"]);
    expect(planCommands({ picks: [{ command: "bun run lint" }, { command: "bun run build" }] })).toEqual([
      "bun run lint",
      "bun run build",
    ]);
    expect(planCommands(["bun run lint"])).toEqual(["bun run lint"]);
  });

  test("readGateLogFiles orders directory logs oldest to newest by mtime", () => {
    withTempDir((dir) => {
      const old = join(dir, "old.md");
      const recent = join(dir, "recent.md");
      writeFileSync(old, "old log");
      writeFileSync(recent, "recent log");
      utimesSync(old, new Date("2026-12-28T10:00:00Z"), new Date("2026-12-28T10:00:00Z"));
      utimesSync(recent, new Date("2026-12-28T12:00:00Z"), new Date("2026-12-28T12:00:00Z"));
      expect(readGateLogFiles([dir])).toEqual(["old log", "recent log"]);
    });
  });

  test("CLI reads guard plan JSON and the latest gate-log file and prints the expected time", () => {
    withTempDir((dir) => {
      const planPath = join(dir, "plan.json");
      const logsDir = join(dir, "logs");
      writeFileSync(planPath, JSON.stringify({
        jobs: [
          { check: "build", command: "bun run build" },
          { check: "core:check", command: "bun run core:check" },
        ],
      }));
      const old = join(dir, "old.md");
      const recent = join(dir, "recent.md");
      writeFileSync(old, gateLog([row("bun run build", 500, "pass", "build"), row("bun run core:check", 900)]));
      writeFileSync(recent, gateLog([row("bun run build", 50, "pass", "build"), row("bun run core:check", 150)]));
      utimesSync(old, new Date("2026-12-28T10:00:00Z"), new Date("2026-12-28T10:00:00Z"));
      utimesSync(recent, new Date("2026-12-28T12:00:00Z"), new Date("2026-12-28T12:00:00Z"));
      mkdirSync(logsDir);
      renameSync(old, join(logsDir, "old.md"));
      renameSync(recent, join(logsDir, "recent.md"));

      const result = runCli([
        "--plan", planPath,
        "--gate-logs", logsDir,
        "--free-slots", "2",
        "--runs-ahead-seconds", "60",
        "--allowance-seconds", "120",
        "--now", NOW,
      ]);
      expect(result.code).toBe(0);
      expect(result.stderr).toBe("");
      expect(result.stdout).toBe("today by about 18:30 UTC");

      const json = runCli([
        "--plan", planPath,
        "--gate-logs", logsDir,
        "--free-slots", "2",
        "--runs-ahead-seconds", "60",
        "--allowance-seconds", "120",
        "--now", NOW,
        "--json",
      ]);
      expect(json.code).toBe(0);
      const parsed = JSON.parse(json.stdout);
      expect(parsed.text).toBe("today by about 18:30 UTC");
      expect(parsed.planSeconds).toBe(200);
      expect(parsed.planSlotSeconds).toBe(150);
      expect(parsed.totalSeconds).toBe(330);

      const missed = runCli([
        "--plan", planPath,
        "--gate-logs", logsDir,
        "--free-slots", "2",
        "--allowance-seconds", "0",
        "--now", "2026-12-28T18:10:00Z",
        "--told", "today by about 18:00 UTC",
      ]);
      expect(missed.code).toBe(0);
      expect(missed.stdout).toBe("previous time missed (today by about 18:00 UTC); today by about 18:30 UTC");
    });
  });

  test("CLI without measurement prints today, and bad input exits nonzero", () => {
    withTempDir((dir) => {
      const planPath = join(dir, "plan.json");
      const logPath = join(dir, "log.md");
      writeFileSync(planPath, JSON.stringify({ commands: ["bun run missing:check"] }));
      writeFileSync(logPath, gateLog([row("bun run build", 50, "pass", "build")]));
      const result = runCli([
        "--plan", planPath,
        "--gate-logs", logPath,
        "--free-slots", "1",
        "--now", NOW,
      ]);
      expect(result.code).toBe(0);
      expect(result.stdout).toBe("today");

      const bad = runCli([
        "--plan", planPath,
        "--gate-logs", logPath,
        "--free-slots", "0",
        "--now", NOW,
      ]);
      expect(bad.code).toBe(1);
      expect(bad.stdout).toBe("");
      expect(bad.stderr).toContain("freeBrowserSlots");

      const noLogs = runCli(["--plan", planPath, "--free-slots", "1", "--now", NOW]);
      expect(noLogs.code).toBe(0);
      expect(noLogs.stdout).toBe("today");
    });
  });
});
