// Parity and fail-closed tests for .github/workflows/merge-evidence.yml:
// 1. Reads the exact downloaded file list and trusted tarball extraction globs
//    from .github/workflows/merge-evidence.yml so the test cannot drift.
// 2. Materializes ONLY that file set in an empty folder outside the repository
//    and asserts expectedCoverageJobs matches the repository identically for
//    button, a stylesheet, carousel, and card — with matrix:check appearing once.
// 3. Verifies fail-closed refusal when manifests or selection context are absent
//    (never silently falling back to a shorter list).
// 4. Verifies how head-only files are handled against the trusted base context.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MissingSelectionContextError, selectionRequiresFullGroups } from "../../scripts/ci-checks";
import type { GuardJob } from "../../scripts/gate-log";
import {
  expectedCoverageJobs,
  verifyEvidence,
  type CompareInfo,
  type EvidenceInput,
  type MergeEvidenceRules,
} from "../../scripts/merge-evidence";
import { materializeMergeEvidenceWorkflow, parseMergeEvidenceWorkflow } from "./workflow-archive";

const REPO_ROOT = resolve(import.meta.dir, "../..");
const RULES = JSON.parse(
  readFileSync(resolve(REPO_ROOT, ".github/merge-evidence-rules.json"), "utf8"),
) as MergeEvidenceRules;
const FIXTURE = JSON.parse(
  readFileSync(resolve(REPO_ROOT, "test/scripts/fixtures/merge-evidence/recorded.json"), "utf8"),
);
const COMPARISON = {
  base: "a".repeat(40),
  branch: "next",
  head: "b".repeat(40),
};

describe("merge-evidence workflow context parity and fail-closed", () => {
  const { workflowText, downloads } = parseMergeEvidenceWorkflow(REPO_ROOT);

  test("workflow downloads only from GITHUB_WORKFLOW_SHA (no actions/checkout) and extracts manifests + src context", () => {
    expect(workflowText).not.toMatch(/actions\/checkout/);
    expect(workflowText).toContain("https://api.github.com/repos/floor/material/tarball/$GITHUB_WORKFLOW_SHA");
    expect(downloads.singleFiles.length).toBeGreaterThanOrEqual(20);
    expect(downloads.tarPatterns).toEqual([
      "*/scripts/ci-checks/*.json",
      "*/src/components/*",
      "*/src/styles/components/*",
      "*/src/elements/*",
    ]);
  });

  test("workflow file set in an empty folder matches repository expectedCoverageJobs for button, stylesheet, carousel, and card with matrix:check once", () => {
    const cases: ReadonlyArray<{ name: string; files: string[] }> = [
      { name: "button", files: ["src/components/button/button.ts"] },
      { name: "stylesheet", files: ["src/styles/components/_button.scss"] },
      { name: "carousel", files: ["src/components/carousel/carousel.ts"] },
      { name: "card", files: ["src/components/card/card.ts"] },
    ];

    const tmp = mkdtempSync(join(tmpdir(), "merge-evidence-wf-parity-"));
    try {
      materializeMergeEvidenceWorkflow(REPO_ROOT, tmp, downloads, true);
      const script = `
        const mod = await import(${JSON.stringify(join(tmp, "scripts/merge-evidence.ts"))});
        const comparison = ${JSON.stringify(COMPARISON)};
        const cases = ${JSON.stringify(cases)};
        const out = {};
        for (const c of cases) {
          out[c.name] = mod.expectedCoverageJobs(c.files, comparison);
        }
        console.log(JSON.stringify(out));
      `;
      const child = Bun.spawnSync(["bun", "-e", script], {
        cwd: tmp,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      const isolated = JSON.parse(child.stdout.toString()) as Record<string, GuardJob[]>;

      for (const c of cases) {
        const repoJobs = expectedCoverageJobs(c.files, COMPARISON);
        expect(isolated[c.name]).toEqual(repoJobs);
        const repoMatrix = repoJobs.filter((job) => job.check === "matrix:check");
        const isolatedMatrix = isolated[c.name]!.filter((job) => job.check === "matrix:check");
        expect(repoMatrix).toHaveLength(1);
        expect(isolatedMatrix).toHaveLength(1);
        expect(repoMatrix[0]!.engines).toEqual(["chromium", "firefox", "webkit"]);
        expect(isolatedMatrix[0]!.engines).toEqual(["chromium", "firefox", "webkit"]);
        // Sanity check that full component coverage is actually loaded (not a degraded short list).
        expect(repoJobs.length).toBeGreaterThan(30);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("fails closed with a clear refusal when manifests or selection context are missing (never returns a shorter list)", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "merge-evidence-wf-failclosed-"));
    try {
      materializeMergeEvidenceWorkflow(REPO_ROOT, tmp, downloads, false);
      const probe = Bun.spawnSync(
        [
          "bun",
          "-e",
          `
            const mod = await import(${JSON.stringify(join(tmp, "scripts/merge-evidence.ts"))});
            mod.expectedCoverageJobs(["src/components/button/button.ts"], ${JSON.stringify(COMPARISON)});
          `,
        ],
        { cwd: tmp, stdout: "pipe", stderr: "pipe" },
      );
      expect(probe.exitCode).not.toBe(0);
      expect(probe.stderr.toString()).toMatch(/selection context|manifests/i);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }

    // Verify each missing piece individually: scripts/ci-checks, one single missing manifest
    // (F5: carousel.json), src/components, src/styles/components, src/elements.
    for (const removedEntry of [
      { path: "scripts/ci-checks", changed: ["src/components/button/button.ts"], pattern: /manifests/i },
      { path: "scripts/ci-checks/carousel.json", changed: ["src/components/carousel/carousel.ts"], pattern: /carousel.*no manifest/i },
      { path: "src/components", changed: ["src/components/button/button.ts"], pattern: /selection context/i },
      { path: "src/styles/components", changed: ["src/components/button/button.ts"], pattern: /selection context/i },
      { path: "src/elements", changed: ["src/components/button/button.ts"], pattern: /selection context/i },
    ]) {
      const partial = mkdtempSync(join(tmpdir(), "merge-evidence-wf-partial-"));
      try {
        materializeMergeEvidenceWorkflow(REPO_ROOT, partial, downloads, true);
        rmSync(join(partial, removedEntry.path), { recursive: true, force: true });

        expect(() =>
          expectedCoverageJobs(removedEntry.changed, COMPARISON, { contextRoot: partial }),
        ).toThrow(MissingSelectionContextError);

        const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
        const input: EvidenceInput = {
          rules: RULES,
          head: FIXTURE.head,
          pull: clone(FIXTURE.pull),
          branchTip: FIXTURE.branch.commit.sha,
          changedFiles: removedEntry.changed,
          commits: clone(FIXTURE.commits),
          comments: [
            { ...clone(FIXTURE.comments[0]), body: clone(FIXTURE.comments[0].body).replace("Lane: core", "Lane: fast") },
            ...clone(FIXTURE.comments.slice(1)),
          ],
          reviews: clone(FIXTURE.reviews),
          contextRoot: partial,
          compare: async (base: string, head: string) =>
            (clone(FIXTURE.compare) as Record<string, CompareInfo>)[`${base}...${head}`] ?? null,
          run: async (id: string) => FIXTURE.runs[id] ?? null,
          runJobs: async (id: string) => FIXTURE.jobs[id] ?? null,
        };
        const result = await verifyEvidence(input);
        expect(result.ok).toBe(false);
        expect(result.pending).toBe(false);
        expect(result.refused.join("\n")).toMatch(removedEntry.pattern);
      } finally {
        rmSync(partial, { recursive: true, force: true });
      }
    }
  });

  test("head-only unknown components, elements, and manifests fail wide to full GROUPS under the trusted base context", () => {
    const tmp = mkdtempSync(join(tmpdir(), "merge-evidence-wf-headonly-"));
    try {
      materializeMergeEvidenceWorkflow(REPO_ROOT, tmp, downloads, true);
      expect(
        selectionRequiresFullGroups({
          files: ["src/components/brand-new-widget/index.ts"],
          requireContext: true,
          root: tmp,
        }).full,
      ).toBe(true);
      expect(
        selectionRequiresFullGroups({
          files: ["src/elements/brand-new-widget.ts"],
          requireContext: true,
          root: tmp,
        }).full,
      ).toBe(true);
      expect(
        selectionRequiresFullGroups({
          files: ["scripts/ci-checks/brand-new-widget.json"],
          requireContext: true,
          root: tmp,
        }).full,
      ).toBe(true);
      // A new file inside an existing component stays fast-tier with that component's full coverage.
      expect(
        selectionRequiresFullGroups({
          files: ["src/components/button/new-helper.ts"],
          requireContext: true,
          root: tmp,
        }).full,
      ).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
