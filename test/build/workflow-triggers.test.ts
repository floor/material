import { expect, test } from "bun:test";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): { on?: unknown } } };
const knownSchedules = new Map([
  ["cache.yml", [{ cron: "47 2 * * *" }]], // Keep dependency caches warm.
  ["ci.yml", [{ cron: "17 3 * * *" }]], // Run the overnight browser matrix.
  ["combined-stylesheet-pins.yml", [{ cron: "19 3 * * *" }]], // Check published stylesheet pins.
  ["heap-budgets.yml", [{ cron: "37 3 * * *" }]], // Monitor overnight heap budgets.
  ["m3-spec-change.yml", [{ cron: "17 4 * * *" }]], // Detect upstream M3 DSDB token changes.
  ["publish.yml", [{ cron: "17 2 * * *" }, { cron: "17 14 * * *" }]], // Attempt a verified npm next preview (nightly + optional midday run).
  ["weekly-minor.yml", [{ cron: "23 16 * * 4" }]], // Weekly Thursday minor release cut from next.
  ["outside-first-in-line.yml", [{ cron: "*/10 * * * *" }]], // Pick the next outside PR for the run queue every 10 minutes.
  ["outside-pr-state.yml", [{ cron: "*/10 * * * *" }]], // Reconcile outside PRs, claims and missed events every 10 minutes.
]);

test("workflows use no pull_request_target or new schedules", async () => {
  const violations: string[] = [];
  const workflows = new Bun.Glob("*.y*ml");
  for await (const name of workflows.scan(".github/workflows")) {
    const { on } = YAML.parse(await Bun.file(`.github/workflows/${name}`).text());
    const triggers = typeof on === "string" ? [on]
      : Array.isArray(on) ? on
      : on && typeof on === "object" ? Object.keys(on) : [];
    if (triggers.includes("pull_request_target")) {
      violations.push(`${name}: pull_request_target`);
    }
    if (triggers.includes("schedule")) {
      const schedule = (on as Record<string, unknown>).schedule;
      if (!knownSchedules.has(name) || !Bun.deepEquals(schedule, knownSchedules.get(name))) {
        violations.push(`${name}: new or changed schedule`);
      }
    }
  }
  expect(violations.sort()).toEqual([]);
});

test("the PR policy signal has no permissions and both default-branch jobs trust only that signal's path", async () => {
  const signalPath = ".github/workflows/pr-policy-signal.yml";
  const signal = YAML.parse(await Bun.file(signalPath).text()) as {
    name: string;
    on: Record<string, unknown>;
    permissions: Record<string, string>;
    jobs: { signal: { steps: { run: string }[] } };
  };
  expect(signal.on).toEqual({ pull_request: { types: [
    "opened", "edited", "synchronize", "reopened", "ready_for_review", "labeled", "unlabeled", "closed",
  ] } });
  expect(signal.permissions).toEqual({});
  expect(signal.jobs.signal.steps).toEqual([{ run: 'echo "Recompute PR policy on the default branch"' }]);

  for (const [file, job, workflows] of [
    ["merge-evidence.yml", "verify", ["Merge evidence review signal", signal.name, "CI"]],
    ["backport-label.yml", "backport-label", [signal.name]],
    ["api-surface.yml", "api-surface", [signal.name]],
  ] as const) {
    const source = await Bun.file(`.github/workflows/${file}`).text();
    const workflow = YAML.parse(source) as {
      on: { workflow_run: unknown };
      jobs: Record<string, { if: string; steps: { uses?: string; run?: string; with?: Record<string, string | boolean> }[] }>;
    };
    expect(workflow.on.workflow_run).toEqual({ workflows, types: ["completed"] });
    expect(workflow.jobs[job]?.if).toContain(`github.event.workflow_run.path == '${signalPath}'`);
    if (file === "merge-evidence.yml") {
      expect(workflow.jobs[job]?.if).toContain("github.event.workflow_run.path == '.github/workflows/ci.yml'");
    }
    for (const step of workflow.jobs[job]?.steps ?? []) {
      if (step.uses?.startsWith("actions/checkout@")) {
        expect(step.with).toEqual({ ref: "${{ github.workflow_sha }}", "persist-credentials": false });
      }
      expect(step.uses ?? "").not.toContain("download-artifact");
      expect(step.run ?? "").not.toContain("gh run download");
    }
  }
});

test("a stale backport signal cannot cancel another head's policy run", async () => {
  const { concurrency } = YAML.parse(await Bun.file(".github/workflows/backport-label.yml").text()) as {
    concurrency: { group: string; "cancel-in-progress": boolean };
  };
  expect(concurrency.group).toContain("github.event.workflow_run.head_sha");
  expect(concurrency["cancel-in-progress"]).toBe(false);
});
