// test/build/publish-ci-backstop.test.ts
//
// The publish workflow's CI backstop, run for real in bash with `gh` stubbed:
// refuses to publish unless a completed push-to-main CI run at GITHUB_SHA
// concluded `success` with `build`, `package`, `browser`, and `comparator`
// jobs actually run (not missing, skipped, or failed).
import { describe, expect, test } from "bun:test";

interface Step { name?: string; run?: string; env?: Record<string, string> }
interface Workflow {
  jobs: {
    verify: { permissions?: Record<string, string>; steps: Step[] };
    publish: { permissions?: Record<string, string>; steps: Step[] };
  };
}

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as Workflow;
const step = workflow.jobs.verify.steps.find((s) => s.name === "The tagged commit must have a full green CI run");

interface JobStub { name: string; conclusion: string }
const runBackstop = (runs: Array<{ id: number; conclusion: string }>, jobsByRun: Record<number, JobStub[]>) => {
  expect(step?.run, "publish.yml must check for a full green push-to-main CI run").toBeDefined();
  const runsPayload = JSON.stringify({ workflow_runs: runs });
  const jobsMap = Object.fromEntries(
    Object.entries(jobsByRun).map(([id, list]) => [id, list.map((j) => JSON.stringify(j)).join("\n")]),
  );
  const ghStub = `
gh() {
  local args="$*"
  if [[ "$args" == *"/actions/workflows/ci.yml/runs"* ]]; then
    printf '%s\\n' "$MOCK_RUNS"
    return 0
  fi
  if [[ "$args" =~ /actions/runs/([0-9]+)/jobs ]]; then
    local id="\${BASH_REMATCH[1]}"
    node -e 'const m = JSON.parse(process.env.MOCK_JOBS); process.stdout.write(m[process.argv[1]] || "");' "$id"
    return 0
  fi
  echo "unexpected gh call: $args" >&2
  return 1
}
`;
  const child = Bun.spawnSync(["bash", "-e", "-o", "pipefail", "-c", `${ghStub}\n${step!.run!}`], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      GITHUB_REPOSITORY: "floor/material",
      GITHUB_SHA: "a".repeat(40),
      GH_TOKEN: "stub",
      MOCK_RUNS: runsPayload,
      MOCK_JOBS: JSON.stringify(jobsMap),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: child.exitCode, out: child.stdout.toString() + child.stderr.toString() };
};

const fullJobs: JobStub[] = [
  { name: "build", conclusion: "success" },
  { name: "package", conclusion: "success" },
  { name: "browser (host-01)", conclusion: "success" },
  { name: "browser (container-01)", conclusion: "success" },
  { name: "comparator (react)", conclusion: "success" },
];

describe("publish.yml CI backstop", () => {
  test("grants verify actions: read and keeps publish minimal", () => {
    expect(workflow.jobs.verify.permissions?.actions).toBe("read");
    expect(workflow.jobs.publish.permissions?.actions).toBeUndefined();
    expect(step?.env?.GH_TOKEN).toBe("${{ github.token }}");
  });

  test("passes when push-to-main CI run succeeded with build, package, browser, and comparator", () => {
    const res = runBackstop([{ id: 101, conclusion: "success" }], { 101: fullJobs });
    expect(res.code).toBe(0);
    expect(res.out).toContain("101");
  });

  test("refuses when no green push-to-main CI run exists for the tagged commit", () => {
    const res = runBackstop([{ id: 101, conclusion: "failure" }], { 101: fullJobs });
    expect(res.code).not.toBe(0);
    expect(res.out).toContain("no green push-to-main CI run");
  });

  for (const [label, match] of [
    ["build", (j: JobStub) => j.name === "build"],
    ["package", (j: JobStub) => j.name === "package"],
    ["browser", (j: JobStub) => j.name.startsWith("browser (")],
    ["comparator", (j: JobStub) => j.name.startsWith("comparator (")],
  ] as const) {
    test(`refuses when ${label} is missing`, () => {
      const res = runBackstop([{ id: 201, conclusion: "success" }], { 201: fullJobs.filter((j) => !match(j)) });
      expect(res.code).not.toBe(0);
      expect(res.out).toContain(`${label}: missing`);
    });

    test(`refuses when ${label} was skipped`, () => {
      const res = runBackstop(
        [{ id: 202, conclusion: "success" }],
        { 202: fullJobs.map((j) => (match(j) ? { ...j, conclusion: "skipped" } : j)) },
      );
      expect(res.code).not.toBe(0);
      expect(res.out).toContain(`${label}: skipped`);
    });

    test(`refuses when ${label} failed`, () => {
      const res = runBackstop(
        [{ id: 203, conclusion: "success" }],
        { 203: fullJobs.map((j) => (match(j) ? { ...j, conclusion: "failure" } : j)) },
      );
      expect(res.code).not.toBe(0);
      expect(res.out).toContain(`${label}: failure`);
    });
  }
});
