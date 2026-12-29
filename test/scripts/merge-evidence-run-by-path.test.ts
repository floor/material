import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expectedCoverageJobs, verifyEvidence, type EvidenceInput, type MergeEvidenceRules } from "../../scripts/merge-evidence";
import { gateOfJob } from "../../scripts/gate-log";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const fixture = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/recorded.json"), "utf8"));

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function withFullCoverage<T extends { body?: string }>(comments: T[], changedFiles: readonly string[]): T[] {
  return comments.map(c => {
    if (!c.body?.includes("Lane: core")) return c;
    let body = c.body.replace("Lane: core", "Lane: fast");
    const next = /^Next: ([0-9a-f]{40})$/m.exec(body)?.[1]!;
    const head = /^Head: ([0-9a-f]{40})$/m.exec(body)?.[1]!;
    const jobs = expectedCoverageJobs(changedFiles, { base: next, branch: "next", head });
    const extraRows = jobs
      .filter(j => !body.includes(`\`${j.command}\``))
      .map(j => `| ${gateOfJob(j)} | \`${j.command}\` | pass | 1 |`);
    if (extraRows.length > 0) {
      body = body.replace(/(Total:\s*)(\d+)(\s*s)/, (_, pre, s, suf) => `${extraRows.join("\n")}\n\n${pre}${Number(s) + extraRows.length}${suf}`);
    }
    return { ...c, body };
  });
}

function makeInput(
  runOverride: Record<string, unknown>,
  extraJobs: Array<{ name: string; conclusion: string | null }> = [],
): EvidenceInput {
  const changedFiles = ["README.md"];
  const run = {
    ...clone(fixture.runs["12345678"]),
    event: "pull_request",
    ...runOverride,
  };
  return {
    rules,
    head: fixture.head,
    pull: clone(fixture.pull),
    branchTip: fixture.branchTip,
    changedFiles,
    commits: clone(fixture.commits),
    comments: withFullCoverage(clone(fixture.comments), changedFiles),
    reviews: clone(fixture.reviews),
    compare: async () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
    run: async () => run,
    runJobs: async () => [...clone(fixture.jobs["12345678"]), ...extraJobs],
  };
}

describe("merge-evidence identifies named Full CI runs by workflow path and event, not display name", () => {
  test("accepts .github/workflows/ci.yml with a dynamic run-name on pull_request, push, and merge_group", async () => {
    for (const event of ["pull_request", "push", "merge_group"] as const) {
      const res = await verifyEvidence(makeInput({
        name: "CI · #2463 · fix(solid): preserve controlled value",
        path: ".github/workflows/ci.yml",
        event,
      }));
      expect(res.ok, `${event}: ${res.gaps.join("; ")}`).toBe(true);
    }
  });

  test("refuses a different workflow path even when its display name is 'CI'", async () => {
    const res = await verifyEvidence(makeInput({
      name: "CI",
      path: ".github/workflows/publish.yml",
      event: "pull_request",
    }));
    expect(res.ok).toBe(false);
    expect(res.refused.join("\n")).toMatch(/not the CI workflow/);
  });

  test("accepts normal workflow_dispatch when nightly-issue is present with conclusion skipped", async () => {
    const res = await verifyEvidence(makeInput(
      {
        name: "CI · release/3.23.18",
        path: ".github/workflows/ci.yml",
        event: "workflow_dispatch",
      },
      [{ name: "nightly-issue", conclusion: "skipped" }],
    ));
    expect(res.ok, res.gaps.join("; ")).toBe(true);
  });

  test("refuses workflow_dispatch when nightly-issue ran (not skipped) or is missing", async () => {
    for (const conclusion of ["success", "failure", "cancelled", null] as const) {
      const nightly = await verifyEvidence(makeInput(
        {
          name: "CI · nightly",
          path: ".github/workflows/ci.yml",
          event: "workflow_dispatch",
        },
        [{ name: "nightly-issue", conclusion }],
      ));
      expect(nightly.ok, `conclusion=${String(conclusion)} should be refused`).toBe(false);
      expect(nightly.refused.join("\n")).toMatch(/nightly-issue/);
    }

    const missing = await verifyEvidence(makeInput({
      name: "CI · dispatch without nightly-issue",
      path: ".github/workflows/ci.yml",
      event: "workflow_dispatch",
    }));
    expect(missing.ok).toBe(false);
    expect(missing.refused.join("\n")).toMatch(/missing the nightly-issue job/);
  });

  test("refuses non-build events", async () => {
    for (const event of ["schedule", "issue_comment", "workflow_run", "pull_request_target"] as const) {
      const res = await verifyEvidence(makeInput({
        name: "CI · nightly",
        path: ".github/workflows/ci.yml",
        event,
      }));
      expect(res.ok, `${event} should be refused`).toBe(false);
      expect(res.refused.join("\n")).toMatch(/event/);
    }
  });

  test("ci.yml keeps the nightly-issue job and its exact nightly dispatch condition", () => {
    const workflow = readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8");
    const match = /\n  nightly-issue:\n    if: ([^\n]+)/.exec(workflow);
    expect(match, "nightly-issue job missing or renamed in .github/workflows/ci.yml").not.toBeNull();
    expect(match![1]!.trim()).toBe(
      "always() && (github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.nightly == true)) && github.repository == 'floor/material'",
    );
  });

  test("refuses a run with missing or empty event", async () => {
    for (const event of [undefined, ""] as const) {
      const res = await verifyEvidence(makeInput({
        name: "CI",
        path: ".github/workflows/ci.yml",
        event,
      }));
      expect(res.ok, `event=${String(event)} should be refused`).toBe(false);
      expect(res.refused.join("\n")).toMatch(/event/);
    }
  });
});
