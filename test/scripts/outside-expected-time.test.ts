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
  planCommands,
  readGateLogFiles,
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
  test("computes measured plan seconds divided by free slots, plus runs ahead and measured allowance", () => {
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
    expect(result.planSlotSeconds).toBe(150);
    expect(result.totalSeconds).toBe(750);
    expect(result.eta).toBe("2026-12-28T18:13:00.000Z");
    expect(result.text).toBe("today 18:13");
    expect(result.missingCommands).toEqual([]);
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
    expect(result.text).toBe("today 18:05");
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
    expect(result.planSlotSeconds).toBe(7);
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

  test("default allowance is the measured log/sign/merge allowance and can be overridden", () => {
    expect(MEASURED_LOG_SIGNS_MERGE_ALLOWANCE_SECONDS).toBe(480);
    const input = {
      commands: ["bun run build"],
      gateLogs: [gateLog([row("bun run build", 60, "pass", "build")])],
      freeBrowserSlots: 1,
      now: NOW,
    };
    const defaulted = computeExpectedTime(input);
    expect(defaulted.allowanceSeconds).toBe(480);
    expect(defaulted.totalSeconds).toBe(540);
    expect(defaulted.text).toBe("today 18:09");
    const overridden = computeExpectedTime({ ...input, allowanceSeconds: 30 });
    expect(overridden.allowanceSeconds).toBe(30);
    expect(overridden.totalSeconds).toBe(90);
    expect(overridden.text).toBe("today 18:02");
  });

  test("rounds plan/slots division up and formats tomorrow or a dated time", () => {
    const result = computeExpectedTime({
      commands: ["bun run build"],
      gateLogs: [gateLog([row("bun run build", 61, "pass", "build")])],
      freeBrowserSlots: 2,
      allowanceSeconds: 0,
      now: "2026-12-28T23:50:00Z",
    });
    expect(result.planSlotSeconds).toBe(31);
    expect(result.totalSeconds).toBe(31);
    expect(result.eta).toBe("2026-12-28T23:51:00.000Z");
    expect(result.text).toBe("today 23:51");

    const tomorrow = computeExpectedTime({
      commands: ["bun run build"],
      gateLogs: [gateLog([row("bun run build", 700, "pass", "build")])],
      freeBrowserSlots: 1,
      allowanceSeconds: 0,
      now: "2026-12-28T23:50:00Z",
    });
    expect(tomorrow.text).toBe("tomorrow 00:02");
    expect(formatExpectedTime(new Date("2026-12-30T04:05:00Z"), new Date(NOW))).toBe("2026-12-30 04:05");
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
      expect(result.stdout).toBe("today 18:05");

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
      expect(parsed.text).toBe("today 18:05");
      expect(parsed.planSeconds).toBe(200);
      expect(parsed.planSlotSeconds).toBe(100);
      expect(parsed.totalSeconds).toBe(280);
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
