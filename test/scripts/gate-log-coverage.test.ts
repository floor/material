import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkReleaseGateLogCoverage, type PullFile } from "../../scripts/release/gate-log-coverage";
import { expectedCoverageJobs, type MergeEvidenceRules } from "../../scripts/merge-evidence";
import { gateOfJob } from "../../scripts/gate-log";

const ROOT = join(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(join(ROOT, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
const NEXT = "c".repeat(40);

const scripts = {
  "elements:check": "bunx --bun playwright test browser-checks/elements.pw.ts",
  "elements:check:a": "bunx --bun playwright test browser-checks/elements.pw.ts -g '@a$'",
  "elements:check:b": "bunx --bun playwright test browser-checks/elements.pw.ts -g '@b$'",
};

const files: PullFile[] = [{ filename: "browser-checks/elements.pw.ts", status: "modified" }];
const comparison = { base: BASE, branch: "main", head: HEAD };

const gateLogFor = (commands: readonly string[]): string => {
  const rows = commands.map(command => {
    const check = command.replace(/^bun run /, "");
    const engine = check.startsWith("elements:check") ? "chromium" : null;
    const gate = gateOfJob({ check, engine });
    return `| ${gate} | \`${command}\` | pass | 1 |`;
  });
  return [
    "<!-- material-gate-log v1 -->",
    "Gate log v1",
    `Head: ${HEAD}`,
    `Next: ${BASE}`,
    "Lane: fast",
    "Engines: chromium",
    "",
    "| Gate | Command | Result | Seconds |",
    "| --- | --- | --- | ---: |",
    ...rows,
    "",
    "Size: 1 B packed",
    "Result: pass",
    "Total: 20 s",
    "",
    "**Agent:** DeepSeek V4.1 Flash · implementer",
    "",
  ].join("\n");
};

const basePkg = { version: "1.2.3", scripts };
const headPkg = { version: "1.2.4", scripts };

const expectedCommands = (): string[] => {
  const jobs = expectedCoverageJobs(["browser-checks/elements.pw.ts"], comparison, {
    baseScripts: scripts,
    headScripts: scripts,
  });
  return [...new Set(jobs.map(job => job.command))];
};

describe("release gate-log coverage (merge-evidence rules)", () => {
  test("expects the whole elements:check beside its shards when elements.pw.ts changes", () => {
    const commands = expectedCommands();
    expect(commands).toContain("bun run elements:check");
    expect(commands).toContain("bun run elements:check:a");
    expect(commands).toContain("bun run elements:check:b");
  });

  test("reports the missing whole check when the log has only the shards", () => {
    const withShardsOnly = expectedCommands().filter(command => command !== "bun run elements:check");
    const result = checkReleaseGateLogCoverage({
      pull: { baseRef: "main", baseSha: BASE, headSha: HEAD, labels: ["release"] },
      files,
      basePkg,
      headPkg,
      gateLogBodies: [gateLogFor(withShardsOnly)],
      rules,
    });
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual(["bun run elements:check"]);
    expect(result.gaps).toEqual(["gate log: missing guard-checks pick: bun run elements:check"]);
  });

  test("passes when the log carries the whole check and both shards", () => {
    const result = checkReleaseGateLogCoverage({
      pull: { baseRef: "main", baseSha: BASE, headSha: HEAD, labels: ["release"] },
      files,
      basePkg,
      headPkg,
      gateLogBodies: [gateLogFor(expectedCommands())],
      rules,
    });
    expect(result.gaps).toEqual([]);
    expect(result.missing).toEqual([]);
    expect(result.ok).toBe(true);
  });

  test("ignores a gate log written for another head", () => {
    const body = gateLogFor(expectedCommands()).replace(`Head: ${HEAD}`, `Head: ${NEXT}`);
    const result = checkReleaseGateLogCoverage({
      pull: { baseRef: "main", baseSha: BASE, headSha: HEAD, labels: ["release"] },
      files,
      basePkg,
      headPkg,
      gateLogBodies: [body],
      rules,
    });
    expect(result.ok).toBe(false);
    expect(result.gateLogsAtHead).toBe(0);
    expect(result.gaps).toContain(`no gate log v1 comment at head ${HEAD}`);
  });
});
