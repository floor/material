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
  ["outside-pr-state.yml", [{ cron: "7,37 * * * *" }]], // Flag overdue outside PRs and recover missed events every 30 minutes.
]);

// Only trusted-base workflows use pull_request_target (backport-label.yml
// checks out main only; merge-evidence.yml checks out only the trusted base
// revision and reads PR metadata via API, never executing PR code).
const allowedPullRequestTarget = new Set(["backport-label.yml", "merge-evidence.yml"]);

test("workflows use no unexpected pull_request_target or new schedules", async () => {
  const violations: string[] = [];
  const workflows = new Bun.Glob("*.y*ml");
  for await (const name of workflows.scan(".github/workflows")) {
    const { on } = YAML.parse(await Bun.file(`.github/workflows/${name}`).text());
    const triggers = typeof on === "string" ? [on]
      : Array.isArray(on) ? on
      : on && typeof on === "object" ? Object.keys(on) : [];
    if (triggers.includes("pull_request_target") && !allowedPullRequestTarget.has(name)) {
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
