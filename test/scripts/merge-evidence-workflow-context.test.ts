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
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { MissingSelectionContextError, selectionRequiresFullGroups } from "../../scripts/ci-checks";
import type { GuardJob } from "../../scripts/gate-log";
import {
  expectedCoverageJobs,
  verifyEvidence,
  type CompareInfo,
  type EvidenceInput,
  type MergeEvidenceRules,
} from "../../scripts/merge-evidence";

const REPO_ROOT = resolve(import.meta.dir, "../..");
const WORKFLOW_PATH = resolve(REPO_ROOT, ".github/workflows/merge-evidence.yml");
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

interface WorkflowDownloads {
  singleFiles: Array<{ src: string; dest: string }>;
  tarPatterns: string[];
}

function parseWorkflowDownloads(workflowText: string): WorkflowDownloads {
  const singleFiles: Array<{ src: string; dest: string }> = [];
  const curlRe =
    /curl\s+[^\n]*?"https:\/\/raw\.githubusercontent\.com\/floor\/material\/\$GITHUB_WORKFLOW_SHA\/([^"]+)"\s+-o\s+"\$RUNNER_TEMP\/([^"]+)"/g;
  for (const match of workflowText.matchAll(curlRe)) {
    singleFiles.push({ src: match[1]!, dest: match[2]! });
  }
  const tarBlock = /tar\s+-xz\s+--strip-components=1\s+--wildcards\s+-C\s+"\$RUNNER_TEMP"([\s\S]*?)(?:\n\s*-\s+name:|\n\s*$)/m.exec(
    workflowText,
  );
  const tarPatterns = tarBlock
    ? [...tarBlock[1]!.matchAll(/'(\*\/[^']+)'/g)].map((m) => m[1]!)
    : [];
  return { singleFiles, tarPatterns };
}

function materializeWorkflowDir(dir: string, downloads: WorkflowDownloads, includeTarball: boolean): void {
  for (const { src, dest } of downloads.singleFiles) {
    const out = join(dir, dest);
    mkdirSync(dirname(out), { recursive: true });
    cpSync(resolve(REPO_ROOT, src), out);
  }
  if (!includeTarball) return;
  const tarball = join(dir, ".trusted-base.tar.gz");
  try {
    const archive = Bun.spawnSync(
      [
        "tar",
        "-czf",
        tarball,
        "--transform",
        "s,^,floor-material-trusted/,",
        "-C",
        REPO_ROOT,
        "scripts/ci-checks",
        "src",
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    if (archive.exitCode !== 0) {
      throw new Error(`tar create failed: ${archive.stderr.toString()}`);
    }
    const extract = Bun.spawnSync(
      ["tar", "-xzf", tarball, "--strip-components=1", "--wildcards", "-C", dir, ...downloads.tarPatterns],
      { stdout: "pipe", stderr: "pipe" },
    );
    if (extract.exitCode !== 0) {
      throw new Error(`tar extract failed: ${extract.stderr.toString()}`);
    }
  } finally {
    rmSync(tarball, { force: true });
  }
}

describe("merge-evidence workflow context parity and fail-closed", () => {
  const workflowText = readFileSync(WORKFLOW_PATH, "utf8");
  const downloads = parseWorkflowDownloads(workflowText);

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
      materializeWorkflowDir(tmp, downloads, true);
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
        expect(repoJobs.filter((job) => job.check === "matrix:check")).toHaveLength(1);
        expect(isolated[c.name]!.filter((job) => job.check === "matrix:check")).toHaveLength(1);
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
      materializeWorkflowDir(tmp, downloads, false);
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

    // Verify each missing piece individually: scripts/ci-checks, src/components, src/styles/components, src/elements.
    for (const removedSubtree of [
      "scripts/ci-checks",
      "src/components",
      "src/styles/components",
      "src/elements",
    ]) {
      const partial = mkdtempSync(join(tmpdir(), "merge-evidence-wf-partial-"));
      try {
        materializeWorkflowDir(partial, downloads, true);
        rmSync(join(partial, removedSubtree), { recursive: true, force: true });

        expect(() =>
          expectedCoverageJobs(["src/components/button/button.ts"], COMPARISON, { contextRoot: partial }),
        ).toThrow(MissingSelectionContextError);

        const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
        const input: EvidenceInput = {
          rules: RULES,
          head: FIXTURE.head,
          pull: clone(FIXTURE.pull),
          branchTip: FIXTURE.branch.commit.sha,
          changedFiles: ["src/components/button/button.ts"],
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
        expect(result.refused.join("\n")).toMatch(/cannot verify coverage:.*(?:manifests|selection context)/i);
      } finally {
        rmSync(partial, { recursive: true, force: true });
      }
    }
  });

  test("head-only unknown components, elements, and manifests fail wide to full GROUPS under the trusted base context", () => {
    const tmp = mkdtempSync(join(tmpdir(), "merge-evidence-wf-headonly-"));
    try {
      materializeWorkflowDir(tmp, downloads, true);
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
