import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  commitAgentTrailer,
  historySyncPublishFailure,
  historySyncRecheckOutcome,
  labOf,
  laneOfChangedFiles,
  main,
  mergeEvidenceStatus,
  prNumberFromEvent,
  recheckHistorySyncAtPublish,
  statusDescription,
  verifyEvidence,
  expectedCoverageJobs,
  TransientEvidenceReadError,
  type EvidenceInput,
  type EvidenceResult,
  type JobSummary,
  type MergeEvidenceRules,
  type RunInfo,
} from "../../scripts/merge-evidence";

import { isOutsideContributor } from "../../scripts/main-ci-proof";
import { APPROVAL_SNAPSHOT_FORMAT, decideLane } from "../../scripts/approval-rules";
import { gateOfJob, renderGateLog, withFullGroups, type RunRecord } from "../../scripts/gate-log";
import {
  attributeHistoryOnlySync,
  parseHistorySyncDeclaration,
  type HistoryOnlySyncInput,
} from "../../scripts/history-sync";
import { replayHistorySyncInGitRepo } from "../../scripts/history-sync-replay";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const fixture = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/recorded.json"), "utf8"));
const syncFixture = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/history-sync.json"), "utf8"));
const sync2175 = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/history-sync-2175.json"), "utf8"));

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const FAST_FILES = ["src/components/button/button.ts"];

const appendCoverageRows = (
  body: string,
  changedFiles: readonly string[],
  options: { branch?: string; fullGroups?: boolean; skipUnitSubsets?: boolean } = {},
): string => {
  const next = /^Next: ([0-9a-f]{40})$/m.exec(body)?.[1];
  const head = /^Head: ([0-9a-f]{40})$/m.exec(body)?.[1];
  if (!next || !head) return body;
  const comparison = { base: next, branch: options.branch ?? "next", head };
  const baseJobs = expectedCoverageJobs(changedFiles, comparison);
  const jobs = options.fullGroups ? withFullGroups(baseJobs, comparison) : baseJobs;
  const missing = [...new Map(
    jobs
      .filter(job => {
        if (options.skipUnitSubsets && job.command.startsWith("bun test ")) return false;
        return !body.includes(`\`${job.command}\``);
      })
      .map(job => [job.command, job]),
  ).values()];
  if (missing.length === 0) return body;
  const existing = new Set((/^Engines: (.*)$/m.exec(body)?.[1] ?? "").split(/\s+/).filter(engine => engine && engine !== "none"));
  for (const job of jobs) {
    for (const engine of job.engines ?? (job.engine ? [job.engine] : [])) existing.add(engine);
  }
  const engines = ["chromium", "firefox", "webkit"].filter(engine => existing.has(engine)).join(" ") || "none";
  const rows = missing.map(job => `| ${gateOfJob(job)} | \`${job.command}\` | pass | 0 |`).join("\n");
  return body
    .replace(/^Engines: .*$/m, `Engines: ${engines}`)
    .replace("\n\nEngines:", `\n${rows}\n\nEngines:`);
};

const appendFullGroupRows = (body: string, branch = "next"): string =>
  appendCoverageRows(body, fixture.changedFiles, { branch, fullGroups: true });

const input = (overrides: Partial<EvidenceInput> & {
  body?: string;
  compareOverride?: Record<string, unknown>;
  runOverride?: Record<string, RunInfo>;
  jobOverride?: Record<string, JobSummary[] | null>;
} = {}): EvidenceInput => {
  const { body, compareOverride, runOverride, jobOverride, ...rest } = overrides;
  const comments = overrides.comments ?? clone(fixture.comments);
  if (body === undefined && overrides.comments === undefined) {
    comments[0].body = appendFullGroupRows(comments[0].body, overrides.pull?.base?.ref ?? fixture.pull.base.ref);
  }
  if (body !== undefined) comments[0].body = body;
  const compareMap = { ...clone(fixture.compare), ...(compareOverride ?? {}) };
  const runs = { ...clone(fixture.runs), ...(runOverride ?? {}) };
  const jobsMap = { ...clone(fixture.jobs), ...(jobOverride ?? {}) };
  return {
    rules,
    head: fixture.head,
    pull: clone(fixture.pull),
    branchTip: fixture.branch.commit.sha,
    changedFiles: clone(fixture.changedFiles),
    commits: clone(fixture.commits),
    comments,
    reviews: clone(fixture.reviews),
    compare: async (base: string, head: string) => compareMap[`${base}...${head}`] ?? null,
    run: async (id: string) => (runs[id] ?? null) as RunInfo | null,
    runJobs: async (id: string) => (jobsMap[id] ?? null) as JobSummary[] | null,
    ...rest,
  };
};

const gateLog = (
  patch: (body: string) => string,
  changedFiles: readonly string[] = FAST_FILES,
): string => {
  const patched = patch(clone(fixture.comments[0].body));
  return /^Lane:\s*fast$/m.test(patched)
    ? appendCoverageRows(patched, changedFiles, { skipUnitSubsets: true })
    : patched;
};

const releaseInput = (
  baseRef: string,
  options: { lane?: "fast" | "core"; changedFiles?: string[]; signatures?: typeof fixture.comments } = {},
): EvidenceInput => {
  const lane = options.lane ?? "core";
  const body = appendFullGroupRows(gateLog(text => text
    .replace("Lane: core", `Lane: ${lane}`)
    .replace("CHANGELOG_BASE_REF=next", `CHANGELOG_BASE_REF=${baseRef}`)), baseRef);
  const gate = { ...clone(fixture.comments[0]), body };
  return input({
    pull: { ...clone(fixture.pull), base: { ref: baseRef, sha: fixture.branch.commit.sha } },
    comments: [gate, ...clone(options.signatures ?? fixture.comments.slice(1))],
    reviews: [],
    changedFiles: clone(options.changedFiles ?? fixture.changedFiles),
  });
};

const PACKAGE_SCRIPTS = (JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
  scripts: Record<string, string>;
}).scripts;

const releasePackage = (version: string, scripts: Record<string, string> = PACKAGE_SCRIPTS) => ({
  name: "@floor/material",
  version,
  scripts,
});

const fullReleaseLog = (options: {
  base: string;
  head: string;
  changedFiles: string[];
  branch?: string;
  lane?: "fast" | "core";
  scripts?: Record<string, string>;
  fullCi?: string;
}): string => {
  const comparison = { base: options.base, branch: options.branch ?? "main", head: options.head };
  const scripts = options.scripts ?? PACKAGE_SCRIPTS;
  const jobs = withFullGroups(
    expectedCoverageJobs(options.changedFiles, comparison, { baseScripts: scripts, headScripts: scripts }),
    comparison,
    scripts,
  );
  const records: RunRecord[] = [...new Set(jobs.map(job => job.command))]
    .map(command => ({ command, exitCode: 0, seconds: 1 }));
  return renderGateLog({
    base: options.base,
    head: options.head,
    lane: options.lane ?? "core",
    jobs,
    records,
    ...(options.fullCi ? { fullCi: options.fullCi } : {}),
    size: "+12 B vs v3.21.0",
    signature: "**Agent:** Gemini Neon 4 · reviewer",
  });
};

describe("merge evidence", () => {
  test("passes core lane with two cross-lab signatures, a named green full CI and head behind base as information only", async () => {
    const result = await verifyEvidence(input());
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.gaps).toEqual([]);
    expect(result.lane).toBe("core");
    expect(result.reviewerLabs.sort()).toEqual(["google", "xai"]);
    expect(result.fullCi).toEqual(["12345678"]);
    expect(result.behindBy).toBe(4);
  });

  test("passes fast lane with one cross-lab signature, including a lead-posted first Agent line", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const comments = clone(fixture.comments);
    comments[0].body = fast;
    const result = await verifyEvidence(input({ comments, reviews: [], body: undefined, changedFiles: FAST_FILES }));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.reviewerLabs).toEqual(["google", "xai"]);
  });

  test.each(["base", "head"] as const)("requires usable package scripts at the %s for direct checks", async side => {
    const changedFiles = ["browser-checks/slider.pw.ts"];
    const readRef = side === "base" ? fixture.pull.base.sha : fixture.head;
    const body = gateLog(text => text.replace("Lane: core", "Lane: fast"), changedFiles);
    for (const unavailable of [null, {}, { scripts: [] }, { scripts: { "slider:check": 42 } }]) {
      const result = await verifyEvidence(input({
        body,
        changedFiles,
        readPackageJson: ref => ref === readRef ? unavailable : { scripts: {} },
      }));
      expect(result.ok, result.gaps.join("\n")).toBe(false);
      expect(result.gaps.join("\n")).toContain(`read ${side} package.json scripts`);
    }
  });

  test("requires a package reader for direct checks but not for source-only coverage", async () => {
    const body = gateLog(text => text.replace("Lane: core", "Lane: fast"), ["browser-checks/slider.pw.ts"]);
    const direct = await verifyEvidence(input({ body, changedFiles: ["browser-checks/slider.pw.ts"] }));
    expect(direct.ok).toBe(false);
    expect(direct.gaps.join("\n")).toContain("read base package.json scripts");

    const sourceBody = gateLog(text => text.replace("Lane: core", "Lane: fast"), ["src/components/slider/slider.ts"]);
    const source = await verifyEvidence(input({ body: sourceBody, changedFiles: ["src/components/slider/slider.ts"] }));
    expect(source.ok, source.gaps.join("\n")).toBe(true);
  });

  test("preserves the valid side when the other direct-check package read throws", async () => {
    const changedFiles = ["browser-checks/tooltip-rtl.pw.ts"];
    const body = gateLog(text => text.replace("Lane: core", "Lane: fast"), changedFiles);
    const result = await verifyEvidence(input({
      body,
      changedFiles,
      readPackageJson: ref => {
        if (ref === fixture.head) throw new TransientEvidenceReadError("package contents unavailable");
        return { scripts: { "tooltip-rtl:check": "bunx playwright test browser-checks/tooltip-rtl.pw.ts" } };
      },
    }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toContain("head package.json could not be read");
    expect(result.gaps.join("\n")).toContain("bun run tooltip-rtl:check");
  });

  test("requires a base direct check when the head reuses its script name for another file", async () => {
    const changedFiles = ["browser-checks/tooltip-rtl.pw.ts"];
    const body = gateLog(text => text.replace("Lane: core", "Lane: fast"), changedFiles);
    const readPackageJson = (ref: string) => ({
      scripts: {
        "tooltip-rtl:check": ref === fixture.head
          ? "bunx playwright test browser-checks/another.pw.ts"
          : "bunx playwright test browser-checks/tooltip-rtl.pw.ts",
      },
    });
    const result = await verifyEvidence(input({ body, changedFiles, readPackageJson }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toContain("bun run tooltip-rtl:check");

    const covered = await verifyEvidence(input({
      body: body
        .replace("| browser | `bun run core:check` | pass | 210 |", "| browser | `bun run tooltip-rtl:check` | pass | 210 |")
        .replace("Engines: chromium webkit", "Engines: chromium firefox webkit"),
      changedFiles,
      readPackageJson,
    }));
    expect(covered.ok, covered.gaps.join("\n")).toBe(true);
  });

  test("a lead-posted signature counts by its first Agent line, not the poster's later line", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const comments = clone(fixture.comments);
    comments[0].body = fast;
    const result = await verifyEvidence(input({ comments: [comments[0], comments[2]], reviews: [], changedFiles: FAST_FILES }));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.reviewerLabs).toEqual(["xai"]);
  });

  test("formal approval requires both the standalone line and the exact review commit", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const comments = clone(fixture.comments);
    comments[0].body = fast;
    const evaluate = (reviews: EvidenceInput["reviews"]) =>
      verifyEvidence(input({ comments: [comments[0]], reviews, changedFiles: FAST_FILES }));
    expect((await evaluate(clone(fixture.reviews))).reviewerLabs).toEqual([]);
    const review = { ...fixture.reviews[0], body: `Approve at ${fixture.head}\n\n**Agent:** Grok 4.7 · reviewer` };
    expect((await evaluate([{ ...review, commit_id: fixture.oldHead }])).reviewerLabs).toEqual([]);
    expect((await evaluate([{ ...review, state: "COMMENTED" }])).reviewerLabs).toEqual([]);
    const result = await evaluate([review]);
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.reviewerLabs).toEqual(["xai"]);
  });

  describe("signature parity with the frozen lane reader", () => {
    const decisions = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/release-signature-parity.json"), "utf8")) as {
      name: string; number: number; head: string; lane: "core" | "fast"; authors: string[];
      expected: string[]; ready: boolean; comments: EvidenceInput["comments"];
    }[];
    for (const decision of decisions) {
      test(`#${decision.number} ${decision.name} agrees with the lane reader`, async () => {
        const result = await verifyEvidence(input({
          head: decision.head,
          pull: { ...fixture.pull, number: decision.number, head: { sha: decision.head } },
          comments: decision.comments,
          reviews: [],
          commits: decision.authors.map((lab, index) => ({
            sha: String(index).padStart(40, "0"), commit: { message: `fix: source change\n\nAgent: ${rules.labs[lab]!.models[0]} · builder` },
          })),
        }));
        expect(result.reviewerLabs).toEqual(decision.expected);
        expect(result.reviewerLabs.length >= rules.lanes[decision.lane].reviewers)
          .toBe(decision.ready);
      });
    }

    const reviewerComment = { ...fixture.comments[1], body: `Approve at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer` };
    test.each([
      [`Approve at ${fixture.head}. More text on the same line`, "reviewer"],
      [`Approve at ${fixture.head}`, "tester"],
      [`Approve at ${fixture.head}`, "Reviewer"],
    ])("requires a standalone approval and literal reviewer role (%s, %s)", async (approval, role) => {
      const result = await verifyEvidence(input({ comments: [{
        ...reviewerComment, body: `${approval}\n\n**Agent:** Gemini Neon 4 · ${role}`,
      }], reviews: [] }));
      expect(result.reviewerLabs).toEqual([]);
    });
    test.each([
      ["HTML comment", (line: string) => `<!--\n${line}\n-->`],
      ["HTML blockquote", (line: string) => `<blockquote>\n${line}\n</blockquote>`],
      ["HTML details", (line: string) => `<details><summary>notes</summary>\n${line}\n</details>`],
      ["HTML script", (line: string) => `<script>\n${line}\n</script>`],
      ["backtick fence", (line: string) => `\`\`\`text\n${line}\n\`\`\``],
      ["tilde fence", (line: string) => `~~~text\n${line}\n~~~`],
      ["blockquote continuation", (line: string) => `> Example of an approval\n${line}`],
      ["markdown quote", (line: string) => `> ${line}`],
      ["HTML preformatted block", (line: string) => `<pre>\n${line}\n</pre>`],
      ["one line of text before it", (line: string) => `Reviewed the diff.\n${line}`],
    ])("stricter: an approval in %s does not count", async (_kind, surround) => {
      const body = `${surround(`Approve at ${fixture.head}`)}\n\n**Agent:** Gemini Neon 4 · reviewer`;
      const result = await verifyEvidence(input({ comments: [{ ...reviewerComment, body }], reviews: [] }));
      expect(result.reviewerLabs).toEqual([]);
    });
    test.each([
      "Claude Gemini 4",
      "Gemini Claude 4",
      "Claude Kimi 2",
      "ClaudeGemini 4",
      "Claude_Gemini 4",
      "ClaudeGPT 4",
      "Claude_Kimi 4",
    ])("stricter: ambiguous or glued reviewer model %s is refused", async model => {
      const body = `Approve at ${fixture.head}\n\n**Agent:** ${model} · reviewer`;
      const result = await verifyEvidence(input({ comments: [{ ...reviewerComment, body }], reviews: [] }));
      expect(result.reviewerLabs).toEqual([]);
      expect(result.refused.join("\n")).toContain("unrecognized Agent lab");
    });
    test.each(["·reviewer", " ·reviewer", "· reviewer"])("lane parity: rejects noncanonical dot spacing %s", async separator => {
      const body = `Approve at ${fixture.head}\n\n**Agent:** Gemini Neon 4${separator}`;
      const result = await verifyEvidence(input({ comments: [{ ...reviewerComment, body }], reviews: [] }));
      expect(result.reviewerLabs).toEqual([]);
    });
    test("lane parity: a correctly formed first Agent line need not be terminal on next", async () => {
      const body = `${reviewerComment.body}\n\nAdditional measurements.`;
      const result = await verifyEvidence(input({ comments: [{ ...reviewerComment, body }], reviews: [] }));
      expect(result.reviewerLabs).toEqual(["google"]);
    });
    test.each([
      ["compact two-line bold reviewer signature", `Approve at ${fixture.head}\n**Agent:** Grok 4.7 · reviewer`],
      ["compact two-line plain reviewer signature", `Approve at ${fixture.head}\nAgent: Grok 4.7 · reviewer`],
      ["compact two-line CRLF with effort", `Approve at ${fixture.head}\r\n**Agent:** Grok 4.7 · high · reviewer\r\n`],
      ["immediate prose after approval then signature as last paragraph", `Approve at ${fixture.head}\nReviewed the diff and gate log.\n\n**Agent:** Grok 4.7 · reviewer`],
      ["signature followed by a later paragraph", `Approve at ${fixture.head}\n\n**Agent:** Grok 4.7 · reviewer\n\nAdditional verification notes.`],
      ["adjacent signature followed by a later paragraph", `Approve at ${fixture.head}\n**Agent:** Grok 4.7 · reviewer\n\nAdditional verification notes.`],
    ])("historical approval parity: accepts %s", async (_label, body) => {
      const result = await verifyEvidence(input({ comments: [{ ...reviewerComment, body }], reviews: [] }));
      expect(result.reviewerLabs).toEqual(["xai"]);
    });
    test.each([
      ["indented adjacent signature", `Approve at ${fixture.head}\n    **Agent:** Grok 4.7 · reviewer`],
      ["non-reviewer adjacent role", `Approve at ${fixture.head}\n**Agent:** Grok 4.7 · tester`],
    ])("historical approval parity: rejects %s", async (_label, body) => {
      const result = await verifyEvidence(input({ comments: [{ ...reviewerComment, body }], reviews: [] }));
      expect(result.reviewerLabs).toEqual([]);
    });
    test("stricter: a collaborator does not count as an owner or member", async () => {
      const result = await verifyEvidence(input({ comments: [{ ...reviewerComment, author_association: "COLLABORATOR" }], reviews: [] }));
      expect(result.reviewerLabs).toEqual([]);
    });
    test("stricter: a later changes verdict revokes an approval from the same lab", async () => {
      const result = await verifyEvidence(input({ comments: [reviewerComment, {
        ...reviewerComment, created_at: "2027-01-01T00:00:00Z",
        body: `Changes requested at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      }], reviews: [] }));
      expect(result.reviewerLabs).toEqual([]);
      expect(result.refused).toContain("changes needed at head from google");
    });
    test("stricter: an approved formal review must also be attached to the exact commit", async () => {
      const result = await verifyEvidence(input({ comments: [], reviews: [{
        ...fixture.reviews[0], body: reviewerComment.body, commit_id: fixture.oldHead,
      }] }));
      expect(result.reviewerLabs).toEqual([]);
    });
    test("stricter: a non-terminal Agent line does not satisfy main's publish signature", async () => {
      const result = await verifyEvidence(input({
        pull: { ...fixture.pull, base: { ...fixture.pull.base, ref: "main" } },
        comments: [{ ...reviewerComment, user: { login: "floor" }, body: `${reviewerComment.body}\n\nThe checks passed.` }],
        reviews: [],
      }));
      expect(result.reviewerLabs).toEqual(["google"]);
      expect(result.gaps.join("\n")).toContain("release sign (main)");
    });
  });

  test("refuses a missing gate log", async () => {
    const result = await verifyEvidence(input({ comments: [] }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/gate log/i);
  });

  test("refuses a gate log at another head", async () => {
    const body = gateLog(text => text.replace(`Head: ${fixture.head}`, `Head: ${fixture.oldHead}`));
    const result = await verifyEvidence(input({ body }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/gate log/i);
  });

  test("refuses duplicate gate log comments at the same head", async () => {
    const comments = clone(fixture.comments);
    comments.push({ ...clone(comments[0]), id: 1099 });
    const result = await verifyEvidence(input({ comments }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/gate log/i);
    expect(result.gaps.join("\n")).toMatch(/one|duplicate|multiple/i);
  });

  test("refuses a red gate log row and Result: fail", async () => {
    const body = gateLog(text => text
      .replace("| tests | `bun test --isolate` | pass | 120 |", "| tests | `bun test --isolate` | fail | 120 |")
      .replace("Result: pass", "Result: fail"));
    const result = await verifyEvidence(input({ body }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/row|fail/i);
    expect(result.gaps.join("\n")).toMatch(/Result/i);
  });

  test("refuses when the head does not contain the gate log's Next", async () => {
    const key = `${fixture.next}...${fixture.head}`;
    const result = await verifyEvidence(input({ compareOverride: { [key]: { status: "behind", ahead_by: 0, behind_by: 2 } } }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/Next/i);
    expect(result.gaps.join("\n")).toMatch(/head/i);
  });

  test("refuses when the gate log's Next is not an ancestor of the base tip", async () => {
    const key = `${fixture.next}...${fixture.branch.commit.sha}`;
    const result = await verifyEvidence(input({ compareOverride: { [key]: { status: "behind", ahead_by: 0, behind_by: 1 } } }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/Next/i);
    expect(result.gaps.join("\n")).toMatch(/ancestor|base/i);
  });

  test("reports the behind count as information only when the head is queued behind the base", async () => {
    const key = `${fixture.branch.commit.sha}...${fixture.head}`;
    const result = await verifyEvidence(input({ compareOverride: { [key]: { status: "behind", ahead_by: 0, behind_by: 9 } } }));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.behindBy).toBe(9);
    expect(result.gaps).toEqual([]);
  });

  test("reads evidence CI runs only from the Full CI line and gate rows, ignoring prose mentions", async () => {
    // Modeled on PR #2013 gate log 7901563817: prose in Selector: mentions an
    // earlier failed/cancelled CI run while the Full CI line and rows name the green run.
    const withProseNote = gateLog(text =>
      text
        .replace(
          "Lane: core",
          "Lane: core\nSelector: full set. Note: earlier CI run 22222222 failed a browser shard before green Full CI 12345678.",
        )
        .replace(
          "| browser | `bun run core:check` | pass | 210 |",
          "| browser | `bun run core:check` | n/a: covered by Full CI 12345678 | 0 |",
        ),
    );
    const result = await verifyEvidence(input({ body: appendFullGroupRows(withProseNote) }));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.fullCi).toEqual(["12345678"]);

    // A red run cited inside a gate row still counts as evidence and is refused.
    const redInRow = gateLog(text =>
      text.replace(
        "| browser | `bun run core:check` | pass | 210 |",
        "| browser | `bun run core:check` | n/a: covered by Full CI 22222222 | 0 |",
      ),
    );
    const refused = await verifyEvidence(input({ body: redInRow }));
    expect(refused.ok).toBe(false);
    expect(refused.fullCi).toEqual(["12345678", "22222222"]);
    expect(refused.gaps.join("\n")).toMatch(/22222222/);

    // Prose 'CI run <id>' outside Full CI: and table rows is not collected.
    const proseOnly = gateLog(text => text.replace("Full CI: 12345678", "Full browser matrix: GitHub CI run 12345678 at this head, all jobs green."));
    const parsedProseOnly = await verifyEvidence(input({ body: proseOnly }));
    expect(parsedProseOnly.fullCi).toEqual([]);
  });

  test("collects any 8+ digit run id in Full CI: lines and gate row Result/Command cells without confusing 40-hex SHAs", async () => {
    // 1. Row Result variants beyond 'Full CI <id>' / 'CI run <id>'
    for (const resultCell of [
      "n/a: covered by 22222222",
      "n/a: Full CI: 22222222",
      "n/a: https://github.com/floor/material/actions/runs/22222222",
    ]) {
      const body = gateLog(text =>
        text.replace(
          "| browser | `bun run core:check` | pass | 210 |",
          `| browser | \`bun run core:check\` | ${resultCell} | 0 |`,
        ),
      );
      const res = await verifyEvidence(input({ body }));
      expect(res.ok, resultCell).toBe(false);
      expect(res.fullCi, resultCell).toEqual(["12345678", "22222222"]);
    }

    // 2. Run id in row Command cell is collected; 40-hex commit SHAs with 8+ decimal digits are ignored.
    const cmdRed = gateLog(text =>
      text.replace(
        "| browser | `bun run core:check` | pass | 210 |",
        "| browser | `CI run 22222222` | pass | 0 |",
      ),
    );
    const cmdRedRes = await verifyEvidence(input({ body: cmdRed }));
    expect(cmdRedRes.ok).toBe(false);
    expect(cmdRedRes.fullCi).toEqual(["12345678", "22222222"]);

    const shaInCmd = gateLog(text =>
      text.replace(
        "| build | `bun run build` | pass | 42 |",
        "| build | `bun run build` | pass | 42 |\n| static | `CHANGELOG_BASE=1234567890abcdef1234567890abcdef12345678 bun run changelog:check` | pass | 1 |",
      ),
    );
    const shaRes = await verifyEvidence(input({ body: appendFullGroupRows(shaInCmd) }));
    expect(shaRes.ok, shaRes.gaps.join("\n")).toBe(true);
    expect(shaRes.fullCi).toEqual(["12345678"]);

    // 3. Full CI: lines with extra wording or trailing text are refused even when the run id is green,
    // while still collecting any 8+ digit run ids on that line.
    for (const fullCiLine of [
      "Full CI: CI run 22222222",
      "Full CI: 22222222 (all green)",
    ]) {
      const body = gateLog(text => text.replace("Full CI: 12345678", fullCiLine));
      const res = await verifyEvidence(input({ body }));
      expect(res.ok, fullCiLine).toBe(false);
      expect(res.fullCi, fullCiLine).toEqual(["22222222"]);
      expect(res.gaps.join("\n"), fullCiLine).toMatch(/malformed Full CI/i);
    }
    for (const fullCiLine of [
      "Full CI: CI run 12345678",
      "Full CI: 12345678 (all green)",
      "Full CI: none",
    ]) {
      const body = gateLog(text => text.replace("Full CI: 12345678", fullCiLine));
      const res = await verifyEvidence(input({ body }));
      expect(res.ok, fullCiLine).toBe(false);
      expect(res.gaps.join("\n"), fullCiLine).toMatch(/malformed Full CI/i);
    }
  });

  test("for a PR into main, runs release-on-merge verifyCrossLabSign so PR #2013 comments 7902324692 and 7902334479 fail while 7902745684 passes", async () => {
    const releaseHead = fixture.head;
    const comment7902324692 = {
      id: 7902324692,
      author_association: "OWNER",
      created_at: "2026-12-21T05:10:00Z",
      updated_at: "2026-12-21T05:10:00Z",
      user: { login: "floor", type: "User" },
      body: `Re-signed floor/material release #2013 (3.21.1) at head ${releaseHead}.\n\nApproved at ${releaseHead}.\n\nAgent: Mistral Large 4 · reviewer\n`,
    };
    const comment7902334479 = {
      id: 7902334479,
      author_association: "OWNER",
      created_at: "2026-12-21T05:11:00Z",
      updated_at: "2026-12-21T05:11:00Z",
      user: { login: "floor", type: "User" },
      body: `**Agent:** Grok 4.7 4.7 · reviewer\n\nApprove at ${releaseHead}\n\nLive head of #2013 is that SHA.\n\n(Posted word for word by the author's lead, for a reviewer without GitHub access.)\n`,
    };
    const comment7902745684 = {
      id: 7902745684,
      author_association: "OWNER",
      created_at: "2026-12-21T05:12:00Z",
      updated_at: "2026-12-21T05:12:00Z",
      user: { login: "floor", type: "User" },
      body: `Approve at ${releaseHead}\n\nLive head of #2013 is that SHA.\n\n(The same approval as comment 7902334479, posted again in the reviewer's own layout by the author's lead.)\n\n**Agent:** Grok 4.7 4.7 · reviewer\n`,
    };
    const gate = clone(fixture.comments[0]);
    gate.body = appendFullGroupRows(gate.body);
    const mainPull = { ...clone(fixture.pull), base: { ...clone(fixture.pull.base), ref: "main" } };

    // Comments 7902324692 and 7902334479 both fail because neither opens with Approve at <head>.
    const refused = await verifyEvidence(input({
      pull: mainPull,
      comments: [gate, comment7902324692, comment7902334479],
      reviews: [],
      expectedJobs: [],
      requireFullGroups: false,
    }));
    expect(refused.ok).toBe(false);
    expect(refused.gaps.join("\n")).toMatch(/release sign \(main\)/i);
    expect(refused.reviewerLabs).toEqual([]);

    // Adding comment 7902745684 (Approve at <head> first, bold **Agent:** last) plus a second canonical reviewer passes verifyCrossLabSign.
    const mistralCanonical = {
      ...comment7902324692,
      id: 7902324693,
      body: `Approve at ${releaseHead}\n\n**Agent:** Mistral Large 4 · reviewer\n`,
    };
    const passed = await verifyEvidence(input({
      pull: mainPull,
      comments: [gate, comment7902324692, comment7902334479, mistralCanonical, comment7902745684],
      reviews: [],
      expectedJobs: [],
      requireFullGroups: false,
      runJobs: () => [
        { name: "static", conclusion: "success" },
        { name: "build", conclusion: "success" },
        { name: "package", conclusion: "success" },
        { name: "browser (host-01)", conclusion: "success" },
        { name: "comparator (material-elements)", conclusion: "success" },
        { name: "ci-ok", conclusion: "success" },
      ],
    }));
    expect(passed.ok, passed.gaps.join("\n")).toBe(true);
    expect(passed.gaps).toEqual([]);

    // PRs targeting next are not gated by release-on-merge's main-only terminal-Agent layout.
    const nextAllowed = await verifyEvidence(input({
      comments: [
        gate,
        mistralCanonical,
        { ...comment7902745684, body: `${comment7902745684.body}\nExtra trailing note.` },
      ],
      reviews: [],
    }));
    expect(nextAllowed.ok, nextAllowed.gaps.join("\n")).toBe(true);
  });

  test("accepts passing full bun test --isolate for unit subsets and refuses missing unit subsets when full bun test --isolate did not pass", async () => {
    // Full `bun test --isolate` covers unit subsets (`bun test --isolate test/build`,
    // `bun test --isolate test/styles`, `bun test --isolate test/styles/fab-styles.test.ts`)
    // without re-running them.
    const changedFiles = ["src/styles/components/_fab.scss", "test/styles/fab-styles.test.ts"];
    const fullBunTestCoversSubsets = gateLog(text =>
      text
        .replace("Lane: core", "Lane: fast")
        .replace("| tests | `bun test --isolate test/build` | pass | 3 |\n", "")
        .replace(
          "| browser | `bun run core:check` | pass | 210 |",
          "| package | `bun run styles-package:check` | pass | 10 |\n| package | `bun run combined-stylesheet-pins:check` | pass | 1 |\n| browser | `bun run forced-colors-edges:check` | n/a: covered by Full CI 12345678 | 0 |\n| browser | `bun run core:check` | pass | 210 |",
        ),
      changedFiles,
    );
    const covered = await verifyEvidence(input({ body: fullBunTestCoversSubsets, changedFiles }));
    expect(covered.ok, covered.gaps.join("\n")).toBe(true);

    // Without full `bun test --isolate`, missing any of the three subset picks is still refused.
    const withoutFullBunTest = fullBunTestCoversSubsets.replace("| tests | `bun test --isolate` | pass | 120 |\n", "");
    const refused = await verifyEvidence(input({ body: withoutFullBunTest, changedFiles }));
    expect(refused.ok).toBe(false);
    const gapText = refused.gaps.join("\n");
    expect(gapText).toContain("bun test --isolate test/build");
    expect(gapText).toContain("bun test --isolate test/styles");
    expect(gapText).toContain("bun test --isolate test/styles/fab-styles.test.ts");
  });

  test("refuses a named full CI run that is red, for another head, not the CI workflow, or without the full job families", async () => {
    const red = gateLog(text => text.replace("Full CI: 12345678", "Full CI: 22222222"));
    const failed = await verifyEvidence(input({ body: red }));
    expect(failed.ok).toBe(false);
    expect(failed.gaps.join("\n")).toMatch(/22222222/);
    expect(mergeEvidenceStatus(failed).state).toBe("failure");

    const old = gateLog(text => text.replace("Full CI: 12345678", "Full CI: 33333333"));
    const wrongHead = await verifyEvidence(input({ body: old }));
    expect(wrongHead.ok).toBe(false);
    expect(wrongHead.gaps.join("\n")).toMatch(/33333333/);
    expect(mergeEvidenceStatus(wrongHead).state).toBe("failure");

    const otherWorkflow = gateLog(text => text.replace("Full CI: 12345678", "Full CI: 44444444"));
    const other = await verifyEvidence(input({ body: otherWorkflow }));
    expect(other.ok).toBe(false);
    expect(other.gaps.join("\n")).toMatch(/44444444.*CI workflow/i);

    const skipped = gateLog(text => text.replace("Full CI: 12345678", "Full CI: 55555555"));
    const skippedResult = await verifyEvidence(input({ body: skipped }));
    expect(skippedResult.ok).toBe(false);
    expect(skippedResult.gaps.join("\n")).toMatch(/55555555.*(browser|comparator|package)/i);

    const noJobs = gateLog(text => text.replace("Full CI: 12345678", "Full CI: 66666666"));
    const unreadable = await verifyEvidence(input({ body: noJobs }));
    expect(unreadable.ok).toBe(false);
    expect(unreadable.gaps.join("\n")).toMatch(/66666666.*jobs/i);
  });

  test("same-lab, unknown-lab, stale-head, truncated-head and changes-needed comments never count as signatures", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const gate = { ...clone(fixture.comments[0]), body: fast };
    const cases = [
      `Approve at ${fixture.head}\n\n**Agent:** DeepSeek V4.1 Flash · reviewer`,
      `Approve at ${fixture.head}\n\n**Agent:** Mystery Model 1 · reviewer`,
      `Approve at ${fixture.oldHead}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      `Approve at ${fixture.head.slice(0, 12)}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      `Changes needed at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer`,
    ];
    for (const body of cases) {
      const comments = [gate, { id: 1100, user: { login: "account-org", type: "User" }, author_association: "MEMBER", created_at: "2026-12-20T13:10:00Z", body }];
      const result = await verifyEvidence(input({ comments, reviews: [], changedFiles: FAST_FILES }));
      expect(result.ok, body).toBe(false);
      expect(result.gaps.join("\n"), body).toMatch(/reviewer|signature|cross-lab/i);
    }
  });

  test("outside contributors' fake signatures never count", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const gate = { ...clone(fixture.comments[0]), body: fast };
    const fakeComment = {
      id: 1101,
      user: { login: "outside-contributor", type: "User" },
      author_association: "NONE",
      created_at: "2026-12-20T13:10:00Z",
      body: `Approve at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer`,
    };
    for (const association of ["NONE", "CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", "FIRST_TIMER", "COLLABORATOR", undefined]) {
      const comments = [gate, { ...fakeComment, author_association: association }];
      const fromComment = await verifyEvidence(input({ comments, reviews: [], changedFiles: FAST_FILES }));
      expect(fromComment.ok, `comment ${association}`).toBe(false);
      expect(fromComment.reviewerLabs, `comment ${association}`).toEqual([]);
      expect(fromComment.gaps.join("\n"), `comment ${association}`).toMatch(/cross-lab signatures/i);
    }

    const fakeReview = {
      id: 2101,
      user: { login: "account-outsider", type: "User" },
      author_association: "CONTRIBUTOR",
      state: "APPROVED",
      commit_id: fixture.head,
      submitted_at: "2026-12-20T13:10:00Z",
      body: "**Agent:** Claude Sonnet 5.5 · reviewer",
    };
    const fromReview = await verifyEvidence(input({ comments: [gate], reviews: [fakeReview], changedFiles: FAST_FILES }));
    expect(fromReview.ok).toBe(false);
    expect(fromReview.reviewerLabs).toEqual([]);
    expect(fromReview.gaps.join("\n")).toMatch(/cross-lab signatures/i);

    for (const association of ["OWNER", "MEMBER"]) {
      const trusted = [gate, { ...fakeComment, author_association: association }];
      const result = await verifyEvidence(input({ comments: trusted, reviews: [], changedFiles: FAST_FILES }));
      expect(result.ok, `trusted ${association}: ${result.gaps.join("; ")}`).toBe(true);
      expect(result.reviewerLabs, `trusted ${association}`).toEqual(["google"]);
    }
  });

  test("refuses a gate log comment posted by an outside author", async () => {
    const comments = clone(fixture.comments);
    comments[0] = { ...comments[0], author_association: "NONE" };
    const result = await verifyEvidence(input({ comments }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/no gate log|gate log/i);
  });

  test("binds each verdict to the exact full head sha on the verdict line itself, not in prose", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const gate = { ...clone(fixture.comments[0]), body: fast };
    const cases = [
      `Approve\n\nThe head ${fixture.head} appears only in this prose.\n\n**Agent:** Gemini Neon 4 · reviewer`,
      `Approve at ${fixture.oldHead}\n\nFull head in prose: ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      `Approve at ${fixture.head.slice(0, 12)}\n\nFull head in prose: ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      `Approve at ${fixture.head}0\n\n**Agent:** Gemini Neon 4 · reviewer`,
    ];
    for (const body of cases) {
      const comment = { id: 1150, user: { login: "account-org" }, author_association: "MEMBER", created_at: "2026-12-20T13:10:00Z", body };
      const result = await verifyEvidence(input({ comments: [gate, comment], reviews: [], changedFiles: FAST_FILES }));
      expect(result.ok, body).toBe(false);
      expect(result.reviewerLabs, body).toEqual([]);
    }
  });

  test("a standing changes-needed verdict at the head from any counted lab fails, even with enough approvals", async () => {
    const changes = {
      id: 2102,
      user: { login: "account-reviewer", type: "User" },
      author_association: "MEMBER",
      state: "CHANGES_REQUESTED",
      commit_id: fixture.head,
      submitted_at: "2026-12-20T13:08:00Z",
      body: "Changes needed\n\n**Agent:** GPT-5 · reviewer",
    };
    const result = await verifyEvidence(input({ reviews: [...clone(fixture.reviews), changes] }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/changes (needed|requested)/i);
  });

  test("a later approval from the same lab supersedes its earlier changes-needed verdict", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const gate = { ...clone(fixture.comments[0]), body: fast };
    const changes = { id: 1151, user: { login: "account-org" }, author_association: "MEMBER", created_at: "2026-12-20T13:10:00Z", body: `Changes needed at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer` };
    const approve = { id: 1152, user: { login: "account-org" }, author_association: "MEMBER", created_at: "2026-12-20T13:11:00Z", body: `Approve at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer` };
    const result = await verifyEvidence(input({ comments: [gate, changes, approve], reviews: [], changedFiles: FAST_FILES }));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.reviewerLabs).toEqual(["google"]);
  });

  test("the lane is the stricter of the changed-files lane and the gate log lane, and reviewers come from rules", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const fastGate = { ...clone(fixture.comments[0]), body: fast };
    const approval = clone(fixture.comments[1]);
    const corePaths = ["src/core/theme/index.ts", "src/styles/main.scss", "scripts/build.ts", ".github/workflows/ci.yml", "package.json"];
    for (const path of corePaths) {
      const result = await verifyEvidence(input({ comments: [fastGate, approval], reviews: [], changedFiles: [path] }));
      expect(result.ok, path).toBe(false);
      expect(result.lane, path).toBe("core");
      expect(result.gaps.join("\n"), path).toMatch(/need 2 distinct lab/i);
    }
    const fastResult = await verifyEvidence(input({ comments: [fastGate, approval], reviews: [], changedFiles: FAST_FILES }));
    expect(fastResult.ok, fastResult.gaps.join("\n")).toBe(true);
    expect(fastResult.lane).toBe("fast");

    const coreGate = clone(fixture.comments[0]);
    const logCore = await verifyEvidence(input({ comments: [coreGate, approval], reviews: [], changedFiles: FAST_FILES }));
    expect(logCore.ok).toBe(false);
    expect(logCore.lane).toBe("core");
    expect(logCore.gaps.join("\n")).toMatch(/need 2 distinct lab/i);
  });

  test("an unavailable comparison stays blocked, never behind zero", async () => {
    const key = `${fixture.branch.commit.sha}...${fixture.head}`;
    const result = await verifyEvidence(input({ compareOverride: { [key]: null } }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/comparison|unavailable|behind/i);
    expect(result.behindBy).toBeNull();
  });

  test("blocks a PR that is closed, is a draft, targets an ungated base, or moved from the checked head", async () => {
    for (const [patch, expected] of [
      [{ state: "closed" }, /open|closed/i],
      [{ draft: true }, /draft/i],
      [{ base: { ref: "feature", sha: fixture.branch.commit.sha } }, /base|gated/i],
      [{ head: { sha: fixture.oldHead } }, /head/i],
    ] as const) {
      const pull = { ...clone(fixture.pull), ...clone(patch) };
      const result = await verifyEvidence(input({ pull }));
      expect(result.ok).toBe(false);
      expect(result.gaps.join("\n")).toMatch(expected);
    }
  });

  test("a draft or ungated base stays pending, and a real refusal still wins", async () => {
    for (const patch of [
      { draft: true },
      { base: { ...fixture.pull.base, ref: "feature" } },
    ]) {
      const result = await verifyEvidence(input({ pull: { ...clone(fixture.pull), ...patch } }));
      expect(mergeEvidenceStatus(result).state, result.gaps.join("; ")).toBe("pending");
      expect(result.ok).toBe(false);
    }
    const capped = await verifyEvidence(input({ pull: { ...clone(fixture.pull), draft: true, commits: 250 } }));
    expect(mergeEvidenceStatus(capped).state).toBe("failure");
  });

  test("retries unavailable CI job reads and stays pending after exhausting the attempts", async () => {
    for (const recovers of [false, true]) {
      let reads = 0;
      const result = await verifyEvidence(input({
        runJobs: async () => {
          reads++;
          if (reads < 3 || !recovers) throw new TransientEvidenceReadError("HTTP 503");
          return clone(fixture.jobs["12345678"]);
        },
      }));
      expect(reads).toBe(3);
      expect(mergeEvidenceStatus(result).state).toBe(recovers ? "success" : "pending");
      if (!recovers) expect(mergeEvidenceStatus(result).description).toMatch(/jobs could not be read/i);
    }
  });

  test("a missing named run fails without retrying", async () => {
    let runReads = 0;
    const run = await verifyEvidence(input({ run: async () => { runReads++; return null; } }));
    expect(runReads).toBe(1);
    expect(mergeEvidenceStatus(run).state).toBe("failure");
  });

  test("a missing gate comparison fails without retrying", async () => {
    const missingNext = "f".repeat(40);
    let comparisons = 0;
    const recordedCompare = input().compare;
    const comparison = await verifyEvidence(input({
      body: gateLog(text => text.replace(/Next: [0-9a-f]{40}/, `Next: ${missingNext}`)),
      compare: async (base, head) => {
        if (base === missingNext) { comparisons++; return null; }
        return recordedCompare(base, head);
      },
    }));
    expect(mergeEvidenceStatus(comparison).state).toBe("failure");
    expect(comparison.refused.join("\n")).toMatch(/comparison with gate log Next.*not found/);
    expect(comparisons).toBe(2);
  });

  test("a named CI run still in progress waits for completion", async () => {
    const result = await verifyEvidence(input({
      runOverride: { "12345678": { ...fixture.runs["12345678"], status: "in_progress", conclusion: null } },
    }));
    expect(mergeEvidenceStatus(result)).toMatchObject({
      state: "pending", description: expect.stringContaining("waiting for completion"),
    });
    expect(result.ok).toBe(false);
  });

  test("release/X.Y.Z is a gated base and verifies its v1 gate log against the release branch", async () => {
    const result = await verifyEvidence(releaseInput("release/3.22.1"));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.lane).toBe("core");
  });

  test("release/X.Y.Z needs two cross-lab signatures even when the gate log says fast", async () => {
    const oneLab = await verifyEvidence(releaseInput("release/3.22.1", {
      lane: "fast",
      changedFiles: FAST_FILES,
      signatures: [clone(fixture.comments[1])],
    }));
    expect(oneLab.ok).toBe(false);
    expect(oneLab.gaps.join("\n")).toMatch(/need 2 distinct lab/i);

    const twoLab = await verifyEvidence(releaseInput("release/3.22.1", { lane: "fast", changedFiles: FAST_FILES }));
    expect(twoLab.ok, twoLab.gaps.join("\n")).toBe(true);
    expect(twoLab.lane).toBe("core");
  });

  test("refuses a release/X.Y.Z gate log verified against next", async () => {
    const gate = clone(fixture.comments[0]);
    const result = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), base: { ref: "release/3.22.1", sha: fixture.branch.commit.sha } },
      comments: [gate, ...clone(fixture.comments.slice(1))],
      reviews: [],
    }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/CHANGELOG_BASE_REF=release\/3\.22\.1/);
  });

  test("release names that are not X.Y.Z stay ungated", async () => {
    for (const baseRef of ["release/3.22", "release/3.22.1-extra", "release/next", "release/3.22.1/extra"]) {
      const result = await verifyEvidence(releaseInput(baseRef));
      expect(result.ok, baseRef).toBe(false);
      expect(result.gaps.join("\n"), baseRef).toMatch(/not a gated base/);
    }
  });

  test("lab matching is the first prefix in the vendored labs table and is case-insensitive", () => {
    expect(labOf("DeepSeek V4.1 Flash", rules)).toBe("deepseek");
    expect(labOf("Claude Sonnet 5.5", rules)).toBe("anthropic");
    expect(labOf("Mystery 1", rules)).toBeNull();
  });

  test("the status description names the first gaps within 140 characters", () => {
    const gaps = ["first missing evidence", "second missing evidence", "x".repeat(200)];
    const text = statusDescription(false, gaps);
    expect(text.length).toBeLessThanOrEqual(140);
    expect(text).toContain("first missing evidence");
    expect(statusDescription(true, []).length).toBeLessThanOrEqual(140);
  });

  test("only a comment on a pull request supplies a number directly", () => {
    expect(prNumberFromEvent("issue_comment", { issue: { number: 42, pull_request: { url: "x" } } })).toBe(42);
    expect(prNumberFromEvent("issue_comment", { issue: { number: 42 } })).toBeNull();
    expect(prNumberFromEvent("pull_request_target", { pull_request: { number: 42 } })).toBeNull();
    expect(prNumberFromEvent("workflow_run", { workflow_run: { display_title: "Merge evidence review 42" } })).toBeNull();
  });

  test("the vendored rules name the vault source commit and keep only the public fields the verifier uses", () => {
    expect(rules.source.repository).toBe("floor/material-vault");
    expect(rules.source.path).toBe("tools/fast-lane-rules.json");
    expect(rules.source.commit).toMatch(/^[0-9a-f]{40}$/);
    for (const key of ["bases", "lanes", "corePaths", "labs", "labMatch", "gateLog"] as const) {
      expect(rules[key], key).toBeDefined();
    }
    expect(rules.corePaths.length).toBeGreaterThan(0);
    expect("reviewers" in rules).toBe(false);
    expect("continents" in rules).toBe(false);
  });

  test("the status workflow runs only from a trusted revision and the review signal holds no permissions", () => {
    const workflow = readFileSync(resolve(root, ".github/workflows/merge-evidence.yml"), "utf8");
    expect(workflow).not.toMatch(/^\s{2}pull_request_target:/m);
    expect(workflow).not.toMatch(/^\s{2}pull_request:/m);
    expect(workflow).toMatch(/^\s{2}issue_comment:/m);
    expect(workflow).toMatch(/workflows: \["Merge evidence review signal", "PR policy signal", "CI"\]/);
    expect(workflow).toMatch(/GITHUB_WORKFLOW_SHA\/scripts\/merge-evidence\.ts/);
    expect(workflow).toMatch(/GITHUB_WORKFLOW_SHA\/scripts\/release-on-merge\.ts/);
    expect(workflow).toMatch(/GITHUB_WORKFLOW_SHA\/scripts\/gate-log\.ts/);
    expect(workflow).toMatch(/GITHUB_WORKFLOW_SHA\/\.github\/merge-evidence-rules\.json/);
    expect(workflow).not.toMatch(/actions\/checkout/);
    const signal = readFileSync(resolve(root, ".github/workflows/merge-evidence-review-signal.yml"), "utf8");
    expect(signal).toMatch(/^\s{2}pull_request_review:/m);
    expect(signal).toMatch(/^permissions: \{\}$/m);
    expect(signal).not.toMatch(/actions\/checkout/);
  });

  // Helper to run main() against a mocked GitHub API server.
  const withMockGitHub = async (
    handler: (req: Request, url: URL, calls: { method: string; path: string; body?: unknown }[]) => Response | Promise<Response>,
    run: (env: NodeJS.ProcessEnv, calls: { method: string; path: string; body?: unknown }[]) => Promise<void>,
  ) => {
    const calls: { method: string; path: string; body?: unknown }[] = [];
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        let body: unknown;
        if (req.method !== "GET" && req.method !== "HEAD") {
          body = await req.json().catch(() => undefined);
        }
        calls.push({ method: req.method, path: url.pathname + url.search, body });
        return await handler(req, url, calls);
      },
    });
    const dir = mkdtempSync(join(tmpdir(), "merge-evidence-test-"));
    const eventPath = join(dir, "event.json");
    writeFileSync(eventPath, JSON.stringify({ issue: { number: fixture.pull.number, pull_request: {} } }));
    try {
      await run({
        ...process.env,
        GITHUB_TOKEN: "test-token",
        GITHUB_REPOSITORY: rules.repository,
        GITHUB_API_URL: `http://127.0.0.1:${server.port}`,
        GITHUB_EVENT_NAME: "issue_comment",
        GITHUB_EVENT_PATH: eventPath,
        MERGE_EVIDENCE_RULES: resolve(root, ".github/merge-evidence-rules.json"),
      }, calls);
    } finally {
      server.stop(true);
      rmSync(dir, { recursive: true, force: true });
    }
  };

  const defaultMockHandler = (overrides: {
    reviewsResponse?: () => Response;
    filesResponse?: () => Response;
    openPullsResponse?: (page: number) => Response;
    headRunsResponse?: () => Response;
    statusResponse?: () => Response;
    pullResponses?: () => Response;
    commitsResponse?: () => Response;
    commitPullsResponse?: (sha: string, page: number) => Response;
    contentsResponse?: (path: string) => Response | null;
    commentsOverride?: { id?: number; user?: { login?: string }; author_association?: string; created_at: string; body: string | null; isMinimized?: boolean }[];
  } = {}) => {
    const fastGate = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const fastComments = overrides.commentsOverride ?? [
      { ...clone(fixture.comments[0]), body: fastGate },
      clone(fixture.comments[1]),
    ];
    return (_req: Request, url: URL): Response => {
      const p = url.pathname;
      if (p === "/graphql") {
        return Response.json({
          data: {
            repository: {
              pullRequest: {
                closingIssuesReferences: { nodes: [] },
                comments: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: fastComments.map(c => ({
                    databaseId: c.id ?? 1,
                    author: c.user ? { login: c.user.login } : null,
                    authorAssociation: c.author_association ?? "MEMBER",
                    createdAt: c.created_at,
                    body: c.body,
                    isMinimized: Boolean(c.isMinimized),
                  })),
                },
              },
            },
          },
        });
      }
      if (p.endsWith(`/pulls/${fixture.pull.number}`)) {
        return overrides.pullResponses ? overrides.pullResponses() : Response.json(fixture.pull);
      }
      if (p.endsWith("/pulls") && url.searchParams.get("state") === "open") {
        const page = Number(url.searchParams.get("page") ?? "1");
        return overrides.openPullsResponse
          ? overrides.openPullsResponse(page)
          : Response.json([{ number: fixture.pull.number, state: "open", head: { sha: fixture.head } }]);
      }
      if (p.endsWith(`/pulls/${fixture.pull.number}/commits`)) {
        return overrides.commitsResponse ? overrides.commitsResponse() : Response.json(fixture.commits);
      }
      if (p.endsWith(`/issues/${fixture.pull.number}/comments`)) return Response.json(fastComments);
      if (p.endsWith(`/pulls/${fixture.pull.number}/reviews`)) {
        return overrides.reviewsResponse ? overrides.reviewsResponse() : Response.json([]);
      }
      if (p.endsWith(`/pulls/${fixture.pull.number}/files`)) {
        return overrides.filesResponse ? overrides.filesResponse() : Response.json([{ filename: FAST_FILES[0] }]);
      }
      const commitPullsMatch = /\/commits\/([0-9a-f]{40})\/pulls$/.exec(p);
      if (commitPullsMatch) {
        const sha = commitPullsMatch[1]!;
        const page = Number(url.searchParams.get("page") ?? "1");
        if (overrides.commitPullsResponse) return overrides.commitPullsResponse(sha, page);
        return Response.json([{ number: fixture.pull.number, state: "open", head: { sha: fixture.head } }]);
      }
      if (p.endsWith("/actions/workflows/ci.yml/runs")) {
        return overrides.headRunsResponse
          ? overrides.headRunsResponse()
          : Response.json({ workflow_runs: [fixture.runs["12345678"]] });
      }
      if (p.includes("/branches/")) return Response.json(fixture.branch);
      if (p.includes("/contents/")) {
        const rel = p.split("/contents/")[1] ?? "";
        if (overrides.contentsResponse) {
          const custom = overrides.contentsResponse(rel);
          if (custom) return custom;
        }
        const diskPath = resolve(root, rel);
        try {
          const content = readFileSync(diskPath);
          return Response.json({ content: content.toString("base64"), encoding: "base64" });
        } catch {
          return Response.json({ message: "Not Found" }, { status: 404 });
        }
      }
      if (p.includes("/compare/")) {
        const range = p.split("/compare/")[1] ?? "";
        const entry = fixture.compare[range];
        return entry ? Response.json(entry) : Response.json({ message: "Not Found" }, { status: 404 });
      }
      if (p.includes("/actions/runs/") && p.endsWith("/jobs")) {
        const id = p.split("/actions/runs/")[1]!.split("/")[0]!;
        return Response.json({ total_count: (fixture.jobs[id] ?? []).length, jobs: fixture.jobs[id] ?? [] });
      }
      if (p.includes("/actions/runs/")) {
        const id = p.split("/actions/runs/")[1]!;
        return Response.json(fixture.runs[id]);
      }
      if (p.includes("/statuses/")) {
        return overrides.statusResponse ? overrides.statusResponse() : Response.json({ state: "success" }, { status: 201 });
      }
      return Response.json({ message: `unhandled ${p}` }, { status: 404 });
    };
  };

  test("1. fails closed on HTTP 503 from paginated endpoints (reviews, files) and supersedes earlier green with pending status", async () => {
    const runCli = async (env: NodeJS.ProcessEnv) => {
      const proc = Bun.spawn(["bun", resolve(root, "scripts/merge-evidence.ts"), "--rules", resolve(root, ".github/merge-evidence-rules.json")], {
        env,
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      return { stdout, stderr, code };
    };

    for (const which of ["reviews", "files"] as const) {
      await withMockGitHub(
        defaultMockHandler(
          which === "reviews"
            ? { reviewsResponse: () => Response.json({ message: "Service Unavailable" }, { status: 503 }) }
            : { filesResponse: () => Response.json({ message: "Service Unavailable" }, { status: 503 }) },
        ),
        async (env, calls) => {
          const res = await runCli(env);
          expect(res.code, which).toBe(0);
          expect(calls.filter(c => c.path.split("?")[0]?.endsWith(`/${which}`))).toHaveLength(3);
          const posts = calls.filter(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
          expect(posts.length, `${which} must post pending status to supersede prior green`).toBe(1);
          expect((posts[0]?.body as { state?: string; description?: string })?.state, which).toBe("pending");
          expect((posts[0]?.body as { description?: string })?.description, which).toMatch(/503/);
        },
      );
    }

    // If writing the pending status itself is refused (e.g. HTTP 403), the CLI must fail loudly and report the 403.
    await withMockGitHub(
      defaultMockHandler({
        reviewsResponse: () => Response.json({ message: "Service Unavailable" }, { status: 503 }),
        statusResponse: () => Response.json({ message: "Forbidden" }, { status: 403 }),
      }),
      async (env, calls) => {
        const res = await runCli(env);
        expect(res.code).toBe(2);
        expect(res.stderr).toMatch(/503/);
        expect(res.stderr).toMatch(/403/);
        expect(calls.some(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`))).toBe(true);
      },
    );
  });

  test("deleted or renamed-from test files are never picked by expectedCoverageJobs or main()", async () => {
    const comparison = { base: "c3d4e5f60718293a4b5c6d7e8f90123456789012", branch: "next", head: fixture.head };
    const jobs = expectedCoverageJobs(
      [
        "test/scripts/reference-resolver/select.test.ts",
        "test/scripts/old-name.test.ts",
        "test/scripts/new-name.test.ts",
      ],
      comparison,
      {
        removedFiles: [
          "test/scripts/reference-resolver/select.test.ts",
          "test/scripts/old-name.test.ts",
        ],
      },
    );
    const commands = jobs.map(j => j.command);
    expect(commands).not.toContain("bun test --isolate test/scripts/reference-resolver/select.test.ts");
    expect(commands).not.toContain("bun test --isolate test/scripts/old-name.test.ts");
    expect(commands).toContain("bun test --isolate test/scripts/new-name.test.ts");

    // End-to-end via main(): a removed test file in pulls/{pr}/files is excluded from required picks.
    await withMockGitHub(
      defaultMockHandler({
        filesResponse: () => Response.json([
          { filename: "src/components/button/button.ts", status: "modified" },
          { filename: "test/scripts/reference-resolver/select.test.ts", status: "removed" },
        ]),
      }),
      async (env, calls) => {
        expect(await main(env)).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect(post?.body).toMatchObject({
          state: "success",
          context: "merge-evidence",
          description: "Merge evidence passes at this head",
        });
      },
    );

    // End-to-end via main(): without full `bun test`, a renamed test file excludes its previous path but STILL requires its new path.
    const renamedFiles = [
      { filename: "src/components/button/button.ts", status: "modified" },
      { filename: "test/scripts/new-name.test.ts", previous_filename: "test/scripts/old-name.test.ts", status: "renamed" },
    ];
    const withoutFullBunTest = gateLog(body => body.replace("Lane: core", "Lane: fast").replace("| tests | `bun test --isolate` | pass | 120 |\n", ""));
    await withMockGitHub(
      defaultMockHandler({
        filesResponse: () => Response.json(renamedFiles),
        commentsOverride: [
          { ...clone(fixture.comments[0]), body: withoutFullBunTest },
          clone(fixture.comments[1]),
          clone(fixture.comments[2]),
        ],
      }),
      async (env, calls) => {
        expect(await main(env)).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect(post?.body).toMatchObject({
          state: "failure",
          context: "merge-evidence",
          description: expect.stringContaining("bun test --isolate test/scripts/new-name.test.ts"),
        });
      },
    );
    const withRenamedRow = gateLog(body =>
      body
        .replace("Lane: core", "Lane: fast")
        .replace(
          "| --- | --- | --- | ---: |",
          "| --- | --- | --- | ---: |\n| tests | `bun test --isolate test/scripts/new-name.test.ts` | pass | 0 |",
        ),
    );
    await withMockGitHub(
      defaultMockHandler({
        filesResponse: () => Response.json(renamedFiles),
        commentsOverride: [
          { ...clone(fixture.comments[0]), body: withRenamedRow },
          clone(fixture.comments[1]),
        ],
      }),
      async (env, calls) => {
        expect(await main(env)).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect(post?.body).toMatchObject({
          state: "success",
          context: "merge-evidence",
          description: "Merge evidence passes at this head",
        });
      },
    );
  });

  test("only transient package reads wait; missing or invalid package evidence fails without retrying", async () => {
    for (const [response, state, attempts] of [
      [() => new Response(null, { status: 503 }), "pending", 3],
      [() => new Response(null, { status: 404 }), "failure", 1],
      [() => Response.json({ encoding: "base64" }), "failure", 1],
      [() => Response.json({ encoding: "base64", content: "e30=!" }), "failure", 1],
      [() => Response.json({ encoding: "base64", content: "ew==" }), "failure", 1],
      [() => Response.json({ encoding: "base64", content: "W10=" }), "failure", 1],
    ] as const) {
      await withMockGitHub(defaultMockHandler({
        filesResponse: () => Response.json([{ filename: "browser-checks/slider.pw.ts" }]),
        contentsResponse: path => path === "package.json" ? response() : null,
      }), async (env, calls) => {
        expect(await main(env)).toBe(0);
        const post = calls.find(call => call.method === "POST" && call.path.includes("/statuses/"));
        expect(post?.body).toMatchObject({ state, description: expect.stringContaining("package.json") });
        expect(calls.filter(call => call.path.includes("/contents/package.json"))).toHaveLength(attempts * 2);
      });
    }
  });

  test("invalid package evidence does not skip required publish job checks", async () => {
    const result = await verifyEvidence(input({
      body: gateLog(text => text.replace("Full CI: 12345678", "Full CI: 55555555")),
      pull: { ...clone(fixture.pull), base: { ...clone(fixture.pull.base), ref: "main" } },
      readPackageJson: ref => {
        if (ref === fixture.head) throw new TransientEvidenceReadError("HTTP 503");
        return null;
      },
    }));
    expect(result.refused.join("\n")).toMatch(/package.json was not found/);
    expect(result.refused.join("\n")).toMatch(/55555555 full job families/);
    expect(mergeEvidenceStatus(result).state).toBe("failure");
  });

  test("permission errors and verifier bugs stay errors, but GitHub rate-limit 403s retry then wait", async () => {
    for (const response of [
      () => new Response(null, { status: 401 }),
      () => Response.json({ message: "Forbidden" }, { status: 403 }),
      () => Response.json({ message: "This account cannot view rate limit settings." }, { status: 403 }),
    ]) {
      await withMockGitHub(defaultMockHandler({ reviewsResponse: response }), async (env, calls) => {
        await expect(main(env)).rejects.toThrow(/401|403/);
        expect(calls.filter(c => c.path.includes("/reviews?"))).toHaveLength(1);
        expect(calls.find(c => c.path.includes("/statuses/"))?.body).toMatchObject({ state: "error" });
      });
    }
    for (const [rateLimit, attempts] of [
      [() => new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1" } }), 3],
      [() => Response.json({ message: "You have exceeded a secondary rate limit." }, { status: 403 }), 1],
    ] as const) {
      await withMockGitHub(defaultMockHandler({ reviewsResponse: rateLimit }), async (env, calls) => {
        expect(await main(env)).toBe(0);
        expect(calls.filter(c => c.path.includes("/reviews?"))).toHaveLength(attempts);
        expect(calls.find(c => c.path.includes("/statuses/"))?.body).toMatchObject({ state: "pending" });
      });
    }
    await expect(verifyEvidence(input({ run: async () => { throw new Error("verifier bug"); } })))
      .rejects.toThrow("verifier bug");
  });

  test("2. derives core lane from generate-themes.ts src/theme imports at base and from previous_filename on renames", async () => {
    // src/theme/vendor/dynamiccolor/material_dynamic_colors.js is imported by scripts/generate-themes.ts -> core lane.
    await withMockGitHub(
      defaultMockHandler({
        filesResponse: () => Response.json([{ filename: "src/theme/vendor/dynamiccolor/material_dynamic_colors.js" }]),
      }),
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes("/statuses/"));
        expect((post?.body as { state?: string; description?: string })?.state).toBe("failure");
        expect((post?.body as { description?: string })?.description).toMatch(/declares Lane: fast but changed files require core/i);
      },
    );

    // Rename out of core (previous_filename in src/core/, filename in src/components/) stays core lane.
    await withMockGitHub(
      defaultMockHandler({
        filesResponse: () => Response.json([{ filename: "src/components/button/moved.ts", previous_filename: "src/core/moved.ts" }]),
      }),
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes("/statuses/"));
        expect((post?.body as { state?: string; description?: string })?.state).toBe("failure");
        expect((post?.body as { description?: string })?.description).toMatch(/declares Lane: fast but changed files require core/i);
      },
    );
  });

  test("3. fails the job on HTTP 403 or 404 when writing the commit status", async () => {
    for (const status of [403, 404]) {
      await withMockGitHub(
        defaultMockHandler({
          statusResponse: () => Response.json({ message: "Forbidden" }, { status }),
        }),
        async (env) => {
          await expect(main(env)).rejects.toThrow(new RegExp(String(status)));
        },
      );
    }
  });

  test("4. queues by GitHub metadata and skips publishing if the head moved before POST", async () => {
    const workflow = readFileSync(resolve(root, ".github/workflows/merge-evidence.yml"), "utf8");
    const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
    const concurrency = (YAML.parse(workflow) as { concurrency: { group: string } }).concurrency;
    expect(concurrency.group).not.toContain("display_title");
    expect(concurrency.group).not.toContain("head_sha");
    expect(concurrency.group).toContain("workflow_run.pull_requests[0].number");
    expect(concurrency.group).toContain("workflow_run.head_repository.id");
    expect(concurrency.group).toContain("workflow_run.head_branch");

    // Re-read PR head right before publishing: if head moved, skip status publish.
    let pullGets = 0;
    await withMockGitHub(
      defaultMockHandler({
        pullResponses: () => {
          pullGets++;
          if (pullGets === 1) return Response.json(fixture.pull);
          return Response.json({ ...clone(fixture.pull), head: { sha: fixture.oldHead } });
        },
      }),
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        expect(pullGets).toBe(2);
        expect(calls.some(c => c.method === "POST" && c.path.includes("/statuses/"))).toBe(false);
      },
    );
  });

  test("P1. ignores minimized gate log comments read via GraphQL so one active log beside a minimized log passes", async () => {
    const fastGate = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const minimizedOld = { ...clone(fixture.comments[0]), id: 7887299656, body: fastGate, isMinimized: true };
    const activeNew = { ...clone(fixture.comments[0]), id: 7887349843, body: fastGate, isMinimized: false };
    const approval = clone(fixture.comments[1]);

    // Unit level: minimized duplicate at the same head is ignored.
    const unit = await verifyEvidence(input({ comments: [minimizedOld, activeNew, approval], reviews: [], changedFiles: FAST_FILES }));
    expect(unit.ok, unit.gaps.join("\n")).toBe(true);

    // End-to-end via main() + GraphQL comments: passes and posts success.
    await withMockGitHub(
      defaultMockHandler({ commentsOverride: [minimizedOld, activeNew, approval] }),
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes("/statuses/"));
        expect((post?.body as { state?: string })?.state).toBe("success");
      },
    );
  });

  test("P3. numbered findings (1. ...) with Agent line and full head sha count as standing changes-needed until superseded", async () => {
    const fastGate = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const gate = { ...clone(fixture.comments[0]), body: fastGate };
    const findings = {
      id: 7871586748,
      user: { login: "account-org", type: "User" },
      author_association: "MEMBER",
      created_at: "2026-12-20T13:10:00Z",
      body: `**Agent:** Grok 4.7 · reviewer\n\n#1967\n1. At ${fixture.head} the suite still expects the deleted relay and old cron.\n\n_Posted verbatim for the reviewer._\n\n**Agent:** Claude Opus 5.5 · orchestrator`,
    };
    const otherApproval = clone(fixture.comments[1]); // google

    // Standing numbered findings from xai fail even though google approved (fast lane needs 1).
    const blocked = await verifyEvidence(input({ comments: [gate, otherApproval, findings], reviews: [], changedFiles: FAST_FILES }));
    expect(blocked.ok).toBe(false);
    expect(blocked.gaps.join("\n")).toMatch(/changes needed at head from xai/i);

    // Later approve from xai at the same head supersedes the numbered findings.
    const laterApprove = {
      id: 7871586999,
      user: { login: "account-org", type: "User" },
      author_association: "MEMBER",
      created_at: "2026-12-20T13:15:00Z",
      body: `Approve at ${fixture.head}\n\n**Agent:** Grok 4.7 · reviewer`,
    };
    const cleared = await verifyEvidence(input({ comments: [gate, otherApproval, findings, laterApprove], reviews: [], changedFiles: FAST_FILES }));
    expect(cleared.ok, cleared.gaps.join("\n")).toBe(true);
    expect(cleared.reviewerLabs).toEqual(["google", "xai"]);
  });

  test("F1. gate own files are in vendored corePaths (vault c71f15d) and hardcoded as core even if stripped from rules", () => {
    const gateFiles = [
      "scripts/merge-evidence.ts",
      ".github/merge-evidence-rules.json",
      "scripts/main-ci-proof.ts",
      "scripts/pr-policy-signal.ts",
      "scripts/release/backport-label.ts",
    ];
    expect(rules.source.commit).toBe("c71f15ded62029ced08647f1d166ec9b830c9bff");
    for (const file of gateFiles) {
      expect(rules.corePaths, file).toContain(file);
    }
    const strippedRules: MergeEvidenceRules = {
      ...clone(rules),
      corePaths: rules.corePaths.filter(p => !gateFiles.includes(p)),
    };
    for (const file of gateFiles) {
      expect(laneOfChangedFiles([file], strippedRules), `${file} must remain core even without rules entry`).toBe("core");
    }
  });

  test("F2. the PR policy signal includes edited so retargeting base from next to main refreshes the status", () => {
    const workflow = readFileSync(resolve(root, ".github/workflows/pr-policy-signal.yml"), "utf8");
    const block = /pull_request:\s*\n\s*types:\s*\[([^\]]+)\]/.exec(workflow);
    expect(block).not.toBeNull();
    const types = block![1]!.split(",").map(s => s.trim());
    expect(types).toContain("edited");
  });

  describe("a release PR into main", () => {
    const releasePull = (patch: Record<string, unknown> = {}) => ({
      ...clone(fixture.pull),
      base: { ...clone(fixture.pull.base), ref: "main" },
      head: { ...clone(fixture.pull.head), ref: "release/3.22.0", repo: { full_name: rules.repository, fork: false } },
      commits: 380,
      ...patch,
    });
    const ownCommits = () => clone(fixture.commits);
    const notInNext = (patch: Record<string, unknown> = {}) => {
      const commits = ownCommits();
      return { [`next...${fixture.head}`]: { status: "ahead", total_commits: commits.length, commits, ...patch } };
    };
    // Every lab has commits in next; GitHub lists only the first 250 of the 380.
    const listed = () => Array.from({ length: 250 }, (_, i) => ({
      ...clone(fixture.commits[0]),
      sha: i.toString(16).padStart(40, "0"),
      commit: { message: `feat: change ${i}\n\nAgent: ${["Grok 4.7", "Gemini Neon 4", "Claude Opus 5.5"][i % 3]} · implementer` },
    }));
    const commitGaps = (gaps: string[]) => gaps.filter(gap => /commits? /.test(gap));

    test("is judged by its commits that are not in next, beyond GitHub's 250-commit list", async () => {
      const result = await verifyEvidence(input({ pull: releasePull(), commits: listed(), compareOverride: notInNext() }));
      expect(commitGaps(result.gaps)).toEqual([]);
      const own = await verifyEvidence(input());
      expect(result.authorLabs).toEqual(own.authorLabs);
      expect(result.reviewerLabs).toEqual(own.reviewerLabs);
    });

    test("keeps the full list when GitHub lists it completely", async () => {
      const commits = listed().slice(0, 249);
      const result = await verifyEvidence(input({ pull: releasePull({ commits: 249 }), commits, compareOverride: notInNext() }));
      expect(result.authorLabs.sort()).toEqual(["anthropic", "google", "xai"]);
      expect(result.gaps.join("\n")).not.toMatch(/API cap|not in next/);
    });

    test("still refuses a commit without a known author among them", async () => {
      const commits = ownCommits();
      commits[0].commit.message = "fix: something\n\nAgent: Nobody 1.0 · implementer";
      const result = await verifyEvidence(input({
        pull: releasePull(), commits: listed(), compareOverride: notInNext({ commits, total_commits: commits.length }),
      }));
      expect(result.gaps.join("\n")).toMatch(/unrecognized Agent trailer "Nobody 1\.0"/);
    });

    test.each([
      ["no answer", { [`next...${fixture.head}`]: null }],
      ["no total", notInNext({ total_commits: undefined })],
      ["no list", notInNext({ commits: undefined })],
      ["a shortened list", notInNext({ total_commits: 251 })],
      ["a list at the cap", notInNext({ total_commits: 250, commits: listed() })],
    ])("fails closed when the comparison with next gives %s", async (_name, compareOverride) => {
      const result = await verifyEvidence(input({ pull: releasePull(), commits: listed(), compareOverride }));
      expect(result.ok).toBe(false);
      expect(result.gaps.join("\n")).toMatch(/release commits not in next cannot be verified/);
    });

    test.each([
      ["a base other than main", { base: { ...clone(fixture.pull.base), ref: "next" } }],
      ["another branch name", { head: { ...clone(fixture.pull.head), ref: "release/3.22.0-extra", repo: { full_name: rules.repository, fork: false } } }],
      ["a fork's release branch", { head: { ...clone(fixture.pull.head), ref: "release/3.22.0", repo: { full_name: "someone/material", fork: true } } }],
    ])("keeps the full list and its cap for %s", async (_name, patch) => {
      const result = await verifyEvidence(input({ pull: releasePull(patch), commits: listed(), compareOverride: notInNext() }));
      expect(result.gaps.join("\n")).toMatch(/PR commits reached GitHub API cap \(380 >= 250\)/);
    });
  });

  describe("release source author labs", () => {
    const sourceBase = "f6badfa6a5185c946a7fd16e1fd4b1a12a47815b";
    const sourceHead = "817ff03c0b015988b0d24fd8524546101959edf9";
    const sourceMerge = "e1d3d9641f994908b77ba59db4dd0f852db25ef6";
    const shipped = (signers: string[]) => {
      const head = fixture.head;
      const base = fixture.branch.commit.sha;
      const changedFiles = ["src/core/config/component.ts"];
      return input({
        pull: {
          ...fixture.pull, number: 2370, commits: 1,
          base: { ref: "main", sha: base },
          head: { ref: "release/3.23.16", sha: head, repo: { full_name: rules.repository } },
        },
        changedFiles,
        commits: [{ sha: head, parents: [{ sha: base }], commit: { message: [
          "fix: carry the 3.23.16 patch bundle to stable", "",
          `Apply the reviewed patch delta from #2353 (${sourceHead} against ${sourceBase}) to the 3.23.15 release line. This is local release preparation while the bundle awaits merge into next.`, "",
          "Agent: GPT Sol 6.2 · orchestrator", "Co-authored-by: Codex <noreply@openai.com>",
        ].join("\n") } }],
        comments: [
          { ...fixture.comments[0], body: fullReleaseLog({ base, head, changedFiles, fullCi: "12345678" })
            .replace("Gemini Neon 4 · reviewer", "GPT Sol 6.2 · orchestrator") },
          ...signers.map((model, index) => ({
            ...fixture.comments[1], id: 100 + index, user: { login: "floor" },
            body: `Approve at ${head}\n\n**Agent:** ${model} · reviewer`,
          })),
        ],
        reviews: [],
        compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
        readPackageJson: ref => releasePackage(ref === base ? "3.23.15" : "3.23.16"),
        runJobs: () => [...fixture.jobs["12345678"], { name: "ci-ok", conclusion: "success" }],
        readReleaseFiles: () => [{ filename: "src/core/config/component.ts", status: "modified", additions: 1, deletions: 1, patch: "-before\n+after" }],
        readReleasePull: number => number === 2353 ? {
          pull: { number, merged: true, merge_commit_sha: sourceMerge, commits: 2,
            base: { sha: sourceBase, repo: { full_name: rules.repository } }, head: { sha: sourceHead } },
          commits: [
            { sha: "9".repeat(40), parents: [{ sha: sourceBase }, { sha: "8".repeat(40) }],
              commit: { message: "merge: reviewed resolution\n\nAgent: DeepSeek V4.1 Flash · builder" } },
            { sha: sourceHead, commit: { message: "fix: two\n\nAgent: Gemini Neon 4 · reviewer" } },
          ],
        } : null,
      });
    };

    test("refuses an approval from a lab only present in the carried PR", async () => {
      const result = await verifyEvidence(shipped(["Gemini Neon 4", "Grok 4.7"]));
      expect(result.refused).toContain("signature at head from author lab google");
      expect(result.reviewerLabs).toEqual(["xai"]);
    });

    test("accepts the 3.23.16 Grok and GLM approvals", async () => {
      const result = await verifyEvidence(shipped(["Grok 4.7", "GLM 5"]));
      expect([...result.authorLabs].sort()).toEqual(["deepseek", "google", "openai"]);
      expect(result.reviewerLabs).toEqual(["xai", "zhipu"]);
      expect(result.ok, result.gaps.join("\n")).toBe(true);
    });

    test.each(["ordinary", "cherry-pick", "structured"])("finds carried labs through an %s source", async kind => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      const commit = evidence.commits[0]!;
      if (kind === "ordinary") {
        const read = evidence.readReleasePull!;
        evidence.readReleasePull = async number => {
          const source = (await read(number))!;
          return { ...source, pull: { ...source.pull, head: { sha: commit.sha } },
            commits: [source.commits[0]!, { ...source.commits[1]!, sha: commit.sha }] };
        };
      }
      const provenance = kind === "cherry-pick" ? `\n(cherry picked from commit ${sourceMerge})` : "";
      const declaration = kind === "structured" ? `Release-Carry: #2353 ${sourceMerge}\n\n` : "";
      commit.commit.message = `fix: carry a fix\n\n${declaration}Agent: GPT Sol 6.2 · builder${provenance}`;
      evidence.readReleaseAssociations = async () => [(await evidence.readReleasePull!(2353))!.pull];
      const result = await verifyEvidence(evidence);
      expect(result.ok, result.gaps.join("\n")).toBe(true);
      expect([...result.authorLabs].sort()).toEqual(["deepseek", "google", "openai"]);
    });

    test("refuses a replay that does not match the declared source patch", async () => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      const files = evidence.readReleaseFiles!;
      evidence.readReleaseFiles = async sha => sha === sourceMerge
        ? [{ filename: "src/core/config/component.ts", status: "modified", additions: 1, deletions: 1, patch: "-before\n+different" }]
        : files(sha);
      const result = await verifyEvidence(evidence);
      expect(result.refused.join("\n")).toContain("replay of carried PR #2353 differs from its source changes");
    });

    test("matches patch context while allowing hunk offsets to differ", async () => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      evidence.readReleaseFiles = sha => [{
        filename: "src/core/config/component.ts", status: "modified", additions: 1, deletions: 1,
        patch: `@@ -${sha === sourceMerge ? 41 : 5},3 +${sha === sourceMerge ? 41 : 5},3 @@\n before context\n-before\n+after\n after context`,
      }];
      const valid = await verifyEvidence(evidence);
      expect(valid.ok, valid.gaps.join("\n")).toBe(true);
      const read = evidence.readReleaseFiles;
      evidence.readReleaseFiles = async sha => (await read(sha))!.map(file => ({
        ...file, patch: sha === sourceMerge ? file.patch!.replace("before context", "different context") : file.patch,
      }));
      const result = await verifyEvidence(evidence);
      expect(result.refused.join("\n")).toContain("replay of carried PR #2353 differs from its source changes");
    });

    test("requires a trustworthy release commit count", async () => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      delete evidence.pull.commits;
      const result = await verifyEvidence(evidence);
      expect(result.pending, result.gaps.join("\n")).toBe(true);
      expect(result.missing.join("\n")).toContain("release source history could not be read completely");
    });

    test("does not accept duplicate SHAs in injected release history at the API cap", async () => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      evidence.pull.commits = 300;
      evidence.readReleaseHistory = () => Array.from({ length: 300 }, () => evidence.commits[0]!);
      const own = evidence.commits;
      evidence.compare = (base, head) => base === "next" && head === evidence.head
        ? { status: "ahead", total_commits: own.length, commits: own }
        : { status: "ahead", ahead_by: 1, behind_by: 0 };
      const result = await verifyEvidence(evidence);
      expect(result.pending, result.gaps.join("\n")).toBe(true);
      expect(result.missing.join("\n")).toContain("release source history could not be read completely");
    });

    test.each(["invalid-sha", "missing-head", "invalid-message"])("does not accept a short release history with %s", async kind => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      const commit = evidence.commits[0]!;
      if (kind === "invalid-sha") commit.sha = "deadbeef";
      if (kind === "missing-head") commit.sha = "a".repeat(40);
      if (kind === "invalid-message") commit.commit.message = null as unknown as string;
      const result = await verifyEvidence(evidence);
      expect(result.missing.join("\n")).toContain("release source history could not be read completely");
    });

    test("rejects contradictory legacy carry and cherry-pick declarations", async () => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      evidence.commits[0]!.commit.message += `\n(cherry picked from commit ${"a".repeat(40)})`;
      const result = await verifyEvidence(evidence);
      expect(result.refused.join("\n")).toContain("contradictory cherry-pick source");
    });

    test("records a note for an unproven empty file list instead of refusing", async () => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      evidence.commits[0]!.commit.message = "chore: update release artifacts\n\nAgent: GPT Sol 6.2 · builder";
      evidence.readReleaseAssociations = () => [];
      evidence.readReleaseFiles = () => [];
      const result = await verifyEvidence(evidence);
      expect(result.ok, result.gaps.join("\n")).toBe(true);
      expect(result.missing.join("\n")).not.toContain("unreadable file list");
      expect((result.notes ?? []).join("\n")).toContain("empty file list without a proven source PR");
    });

    test("does not infer a merge from a malformed merged_at value", async () => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      const read = evidence.readReleasePull!;
      evidence.readReleasePull = async number => {
        const source = (await read(number))!;
        return { ...source, pull: { ...source.pull, merged: undefined, merged_at: "not a timestamp" } };
      };
      const result = await verifyEvidence(evidence);
      expect(result.refused.join("\n")).toContain("carried PR #2353 is not a merged PR");
    });

    test("keeps an unreadable release file list pending", async () => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      evidence.commits[0]!.commit.message = "chore: update release artifacts\n\nAgent: GPT Sol 6.2 · builder";
      evidence.readReleaseAssociations = () => [];
      evidence.readReleaseFiles = () => null;
      const result = await verifyEvidence(evidence);
      expect(result.pending, result.gaps.join("\n")).toBe(true);
      expect(result.missing.join("\n")).toContain("unreadable file list");
    });

    test("records a note for untracked code even when the body names a carried PR", async () => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      evidence.pull.body = "Carries #2353";
      evidence.commits[0]!.commit.message = "fix: unattributed replay\n\nAgent: GPT Sol 6.2 · builder";
      evidence.readReleaseAssociations = () => [];
      const result = await verifyEvidence(evidence);
      expect(result.refused.join("\n")).not.toContain("without a verified source PR");
      expect((result.notes ?? []).join("\n")).toContain("without a proven source PR; judged by its own Agent line");
      expect([...result.authorLabs].sort()).toEqual(["openai"]);
    });

    test("keeps a release pending if the carried commit list is shortened", async () => {
      const evidence = shipped(["Grok 4.7", "GLM 5"]);
      const read = evidence.readReleasePull!;
      evidence.readReleasePull = async number => {
        const source = (await read(number))!;
        return { ...source, commits: source.commits.slice(1) };
      };
      const result = await verifyEvidence(evidence);
      expect(result.pending, result.gaps.join("\n")).toBe(true);
      expect(result.missing.join("\n")).toContain("carried PR #2353 could not be read completely");
    });

    test("keeps a release pending when its declared carried PR cannot be read", async () => {
      const result = await verifyEvidence({ ...shipped(["Grok 4.7", "GLM 5"]), readReleasePull: () => null });
      expect(result.pending, result.gaps.join("\n")).toBe(true);
      expect(result.missing.join("\n")).toContain("carried PR #2353");
    });
  });

  test("F3. fails closed with a gap at the GitHub REST API caps (250 commits, 3000 files)", async () => {
    const baseCommit = clone(fixture.commits[0]);
    const commitsAtCap = Array.from({ length: 250 }, (_, i) => ({
      ...baseCommit,
      sha: `${i.toString(16).padStart(40, "0")}`,
    }));
    const commitCapResult = await verifyEvidence(input({ commits: commitsAtCap }));
    expect(commitCapResult.ok).toBe(false);
    expect(commitCapResult.gaps.join("\n")).toMatch(/250/);

    const filesAtCap = Array.from({ length: 3000 }, (_, i) => `src/components/button/f-${i}.ts`);
    const fileCapResult = await verifyEvidence(input({ changedFiles: filesAtCap }));
    expect(fileCapResult.ok).toBe(false);
    expect(fileCapResult.gaps.join("\n")).toMatch(/3000/);
  });

  test("F4. exits 0 once a pending or failure status is written; exits non-zero only when the verifier cannot do its work", async () => {
    await withMockGitHub(
      defaultMockHandler({ commentsOverride: [] }),
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string; description?: string })?.state).toBe("pending");
        expect((post?.body as { description?: string })?.description).toMatch(/waiting for: gate log v1/i);
      },
    );

    await withMockGitHub(
      defaultMockHandler({
        pullResponses: () => Response.json({ ...clone(fixture.pull), draft: true }),
      }),
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string; description?: string })?.state).toBe("pending");
        expect((post?.body as { description?: string })?.description).toMatch(/draft/i);
      },
    );
  });

  test("F6. reads Agent from the final trailer paragraph and requires it on merge commits too", async () => {
    const signed = "fix: use the expected layout\n\nAgent: Claude Opus 5.5 · builder";
    for (const suffix of [
      "\nCo-authored-by: Claude <noreply@anthropic.com>",
      "\n\n(cherry picked from commit " + "1".repeat(40) + ")",
    ]) {
      expect(commitAgentTrailer(signed + suffix)).toBe("Claude Opus 5.5");
    }
    expect(commitAgentTrailer(signed + "\n\nAnother paragraph")).toBeNull();
    expect(commitAgentTrailer("fix: title\n\nProse before the trailer-looking line.\nAgent: Claude Opus 5.5 · builder")).toBeNull();
    const duplicate = signed + "\nAgent: Gemini Neon 4 · builder";
    expect(commitAgentTrailer(duplicate)).toBeNull();
    const duplicateResult = await verifyEvidence(input({
      commits: [{ sha: fixture.head, commit: { message: duplicate } }],
    }));
    expect(duplicateResult.gaps.join("\n")).toMatch(/has no terminal Agent trailer/i);
    const baseCommit = clone(fixture.commits[0]);
    const noTrailer = { sha: "a".repeat(40), parents: [{ sha: "b".repeat(40) }], commit: { message: "feat: missing trailer" } };
    const unknownModel = { sha: "c".repeat(40), parents: [{ sha: "d".repeat(40) }], commit: { message: "feat: unknown\n\nAgent: Mystery 1 · builder" } };
    const bodyAgentOnly = {
      sha: "f".repeat(40),
      parents: [{ sha: "b".repeat(40) }],
      commit: { message: "feat: quote\n\nAgent: DeepSeek V4.1 Flash · implementer\n\nTrailing body line after quoted Agent." },
    };
    const mergeCommit = { sha: "e".repeat(40), parents: [{ sha: "1".repeat(40) }, { sha: "2".repeat(40) }], commit: { message: "Merge branch 'next'" } };

    const missingResult = await verifyEvidence(input({ commits: [baseCommit, noTrailer] }));
    expect(missingResult.ok).toBe(false);
    expect(missingResult.gaps.join("\n")).toMatch(/aaaaaaaaaaaa.*Agent trailer/i);

    const unknownResult = await verifyEvidence(input({ commits: [baseCommit, unknownModel] }));
    expect(unknownResult.ok).toBe(false);
    expect(unknownResult.gaps.join("\n")).toMatch(/cccccccccccc.*Agent trailer/i);

    const bodyOnlyResult = await verifyEvidence(input({ commits: [bodyAgentOnly] }));
    expect(bodyOnlyResult.ok).toBe(false);
    expect(bodyOnlyResult.authorLabs).toEqual([]);
    expect(bodyOnlyResult.gaps.join("\n")).toMatch(/ffffffffffff.*Agent trailer/i);

    const mergeResult = await verifyEvidence(input({ commits: [baseCommit, mergeCommit] }));
    expect(mergeResult.ok).toBe(false);
    expect(mergeResult.gaps.join("\n")).toMatch(/eeeeeeeeeeee.*Agent trailer/i);
  });

  test("F6b. accepts a verified release-bot commit only on release branches and refuses a spoofed trailer", async () => {
    const human = clone(fixture.commits[2]);
    const botMessage = "chore(release): forward-merge v3.21.1 from main into next\n\nAgent: GitHub Actions · release-forward-merge";
    const makeBot = (overrides: Record<string, unknown> = {}) => ({
      sha: "7".repeat(40),
      parents: [{ sha: "b".repeat(40) }],
      author: { login: "github-actions[bot]", type: "Bot" },
      committer: { login: "github-actions[bot]", type: "Bot" },
      commit: {
        message: botMessage,
        committer: { date: "2026-12-21T04:00:00Z" },
        verification: { verified: true, reason: "valid", signature: "-----BEGIN PGP SIGNATURE-----\nrelease-bot\n-----END PGP SIGNATURE-----" },
      },
      ...overrides,
    });
    const withBranch = (ref: string, commits: unknown[], rest: Partial<EvidenceInput> = {}) => input({
      pull: { ...clone(fixture.pull), head: { ...clone(fixture.pull.head), ref } },
      commits: commits as EvidenceInput["commits"],
      ...rest,
    });

    for (const branch of ["release/3.21.1", "forward-merge/v3.21.1"]) {
      const result = await verifyEvidence(withBranch(branch, [clone(human), makeBot()]));
      expect(result.ok, `${branch}: ${result.gaps.join("\n")}`).toBe(true);
      expect(result.authorLabs).toEqual(["deepseek"]);
    }

    // Until the tree check exists, accepting the verified bot identity must not
    // count as a cross-lab signature: the bot PR still needs its reviewers.
    const botWithoutSignatures = await verifyEvidence(withBranch("forward-merge/v3.21.1", [clone(human), makeBot()], {
      comments: [clone(fixture.comments[0])],
      reviews: [],
    }));
    expect(botWithoutSignatures.ok).toBe(false);
    expect(botWithoutSignatures.reviewerLabs).toEqual([]);
    expect(botWithoutSignatures.gaps.join("\n")).toMatch(/cross-lab signatures at head/i);

    const bot = makeBot();
    const spoofs: [string, string, Record<string, unknown>][] = [
      ["wrong author", "forward-merge/v3.21.1", makeBot({ author: { login: "floor", type: "User" } })],
      ["unsigned", "forward-merge/v3.21.1", makeBot({ commit: { ...bot.commit, verification: { verified: false, reason: "unsigned", signature: null } } })],
      ["missing signature", "forward-merge/v3.21.1", makeBot({ commit: { ...bot.commit, verification: { verified: true, reason: "valid", signature: null } } })],
      ["non-release branch", "fix/spoof", bot],
    ];
    for (const [label, branch, spoof] of spoofs) {
      const result = await verifyEvidence(withBranch(branch, [clone(human), spoof]));
      expect(result.ok, label).toBe(false);
      expect(result.gaps.join("\n"), label).toMatch(/unrecognized Agent trailer/i);
    }
  });

  test("F7. builds open-PR head inventory from paginated pulls?state=open, refuses shared head, and fails closed on 503", async () => {
    // Paginated open PRs inventory: page 1 has current PR, page 2 has another open PR with the same head.
    await withMockGitHub(
      defaultMockHandler({
        openPullsResponse: (page) => {
          if (page === 1) {
            return Response.json(
              [{ number: fixture.pull.number, state: "open", head: { sha: fixture.head } }],
              { headers: { link: '<http://127.0.0.1/repos/floor/material/pulls?state=open&per_page=100&page=2>; rel="next"' } },
            );
          }
          return Response.json([{ number: 9999, state: "open", head: { sha: fixture.head } }]);
        },
      }),
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        expect(calls.some(c => c.path.includes("/pulls?state=open"))).toBe(true);
        expect(calls.some(c => c.path.includes(`/commits/${fixture.head}/pulls`))).toBe(false);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string; description?: string })?.state).toBe("failure");
        expect((post?.body as { description?: string })?.description).toMatch(/9999|open PR/i);
      },
    );

    // Fail closed if open PRs pagination returns 503 on page 2.
    const runCli = async (env: NodeJS.ProcessEnv) => {
      const proc = Bun.spawn(["bun", resolve(root, "scripts/merge-evidence.ts"), "--rules", resolve(root, ".github/merge-evidence-rules.json")], {
        env,
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
      return { stderr, code };
    };
    await withMockGitHub(
      defaultMockHandler({
        openPullsResponse: (page) => {
          if (page === 1) {
            return Response.json(
              [{ number: fixture.pull.number, state: "open", head: { sha: fixture.head } }],
              { headers: { link: '<http://127.0.0.1/repos/floor/material/pulls?state=open&per_page=100&page=2>; rel="next"' } },
            );
          }
          return Response.json({ message: "Service Unavailable" }, { status: 503 });
        },
      }),
      async (env, calls) => {
        const res = await runCli(env);
        expect(res.code).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect(post?.body).toMatchObject({ state: "pending", description: expect.stringContaining("503") });
      },
    );
  });

  test("an internal PR fixing a claimed issue with an open outside PR fails unless its body carries that PR", async () => {
    const workflow = readFileSync(resolve(root, ".github/workflows/merge-evidence.yml"), "utf8");
    expect(workflow).toContain("scripts/outside-claims.ts");
    const outsideHead = "9".repeat(40);
    const outsidePull = {
      number: 500,
      state: "open",
      head: { sha: outsideHead },
      body: "Closes #7",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { repo: { full_name: rules.repository } },
    };
    const outsideCommit = {
      sha: outsideHead,
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message: "fix: outside work" },
    };
    const ownOpen = { number: fixture.pull.number, state: "open", head: { sha: fixture.head } };
    const fastComments = [
      { ...clone(fixture.comments[0]), body: gateLog(body => body.replace("Lane: core", "Lane: fast")) },
      clone(fixture.comments[1]),
      clone(fixture.comments[2]),
    ];
    const statusFor = async (
      body: string,
      claimed = true,
      outsideLabels: { name: string }[] = [],
      includeOutsideHead = false,
    ) => {
      let post: { state?: string; description?: string } | undefined;
      await withMockGitHub(
        (req, url) => {
          if (url.pathname.endsWith("/pulls/500")) return Response.json(outsidePull);
          if (url.pathname.endsWith("/pulls/500/commits")) return Response.json([{ sha: outsideHead }]);
          const issue = /\/issues\/(\d+)$/.exec(url.pathname);
          if (issue) {
            return Response.json({
              number: Number(issue[1]),
              state: "open",
              labels: claimed ? [{ name: "outside/claimed" }] : [],
            });
          }
          return defaultMockHandler({
            pullResponses: () => Response.json({ ...clone(fixture.pull), body }),
            commitsResponse: () => Response.json(includeOutsideHead ? [outsideCommit, ...clone(fixture.commits)] : clone(fixture.commits)),
            commentsOverride: fastComments,
            openPullsResponse: () => Response.json([ownOpen, { ...outsidePull, labels: outsideLabels }]),
          })(req, url);
        },
        async (env, calls) => {
          expect(await main(env)).toBe(0);
          post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`))?.body as typeof post;
        },
      );
      return post;
    };
    const failed = await statusFor("Fixes #7");
    expect(failed?.state).toBe("failure");
    expect(failed?.description).toContain("#500");
    expect(failed?.description).toContain("merge their branch into ours");
    expect(failed?.description).toContain("Carries #500");
    expect(failed?.description).not.toContain("\n");
    // Carries #500 without #500's HEAD in our branch still fails.
    expect((await statusFor("Fixes #7\n\nCarries #500", true, [], false))?.state).toBe("failure");
    // Carries #500 WITH #500's HEAD merged into our branch passes (with 2 cross-lab signs).
    expect((await statusFor("Fixes #7\n\nCarries #500", true, [], true))?.state).toBe("success");
    expect((await statusFor("Fixes #7\n\nCarries #501", true, [], true))?.state).toBe("failure");
    // Late label: missing outside/claimed still blocks when the outside PR is not waiting on its author.
    expect((await statusFor("Fixes #7", false))?.state).toBe("failure");
    // Missing outside/claimed frees the issue when the outside PR carries outside/waiting-on-author.
    expect((await statusFor("Fixes #7", false, [{ name: "outside/waiting-on-author" }]))?.state).toBe("success");
  });

  test("readClaimedIssues treats 404 and 410 as unclaimed, and retries other failures into pending", async () => {
    const waitingOutside = {
      number: 500,
      state: "open",
      head: { sha: "9".repeat(40) },
      body: "Fixes #7",
      labels: [{ name: "outside/waiting-on-author" }],
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { repo: { full_name: rules.repository } },
    };
    const ownOpen = { number: fixture.pull.number, state: "open", head: { sha: fixture.head } };
    const runWithIssueResponder = async (issueResponder: (attempt: number) => Response) => {
      let attempts = 0;
      let post: { state?: string; description?: string } | undefined;
      let exitCode = -1;
      await withMockGitHub(
        (req, url) => {
          if (/\/issues\/7$/.test(url.pathname)) {
            attempts++;
            return issueResponder(attempts);
          }
          return defaultMockHandler({
            pullResponses: () => Response.json({ ...clone(fixture.pull), body: "Fixes #7" }),
            openPullsResponse: () => Response.json([ownOpen, waitingOutside]),
          })(req, url);
        },
        async (env, calls) => {
          exitCode = await main(env);
          post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`))?.body as typeof post;
        },
      );
      return { attempts, exitCode, post };
    };

    const notFound = await runWithIssueResponder(() => new Response("not found", { status: 404 }));
    expect(notFound.exitCode).toBe(0);
    expect(notFound.attempts).toBe(1);
    expect(notFound.post?.state).toBe("success");

    const gone = await runWithIssueResponder(() => new Response("gone", { status: 410 }));
    expect(gone.exitCode).toBe(0);
    expect(gone.attempts).toBe(1);
    expect(gone.post?.state).toBe("success");

    const forbidden = await runWithIssueResponder(() => new Response("forbidden", { status: 403 }));
    expect(forbidden.exitCode).toBe(0);
    expect(forbidden.attempts).toBe(3);
    expect(forbidden.post?.state).toBe("pending");

    const serverError = await runWithIssueResponder(() => new Response("boom", { status: 502 }));
    expect(serverError.exitCode).toBe(0);
    expect(serverError.attempts).toBe(3);
    expect(serverError.post?.state).toBe("pending");

    const recovered = await runWithIssueResponder(attempt =>
      attempt === 1
        ? new Response("forbidden", { status: 403 })
        : Response.json({ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }),
    );
    expect(recovered.exitCode).toBe(0);
    expect(recovered.attempts).toBe(2);
    expect(recovered.post?.state).toBe("failure");
  });

  test("release promotions pass despite an open outside claim", async () => {
    const outsidePull = {
      number: 500,
      state: "open",
      head: { sha: "9".repeat(40) },
      body: "Fixes #7",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { repo: { full_name: rules.repository } },
    };
    const releasePull = {
      ...clone(fixture.pull),
      body: "Fixes #7",
      base: { ...clone(fixture.pull.base), ref: "main" },
      head: { ...clone(fixture.pull.head), ref: "release/3.24.0" },
      commits: 1,
    };
    const baseline = await verifyEvidence(input({ pull: releasePull }));
    const claimed = await verifyEvidence(input({
      pull: releasePull,
      claimedIssues: new Set([7]),
      openPulls: [outsidePull],
    }));
    expect(claimed.gaps).toEqual(baseline.gaps);
    expect(claimed.gaps.join("\n")).not.toContain("#500");
  });

  test("outside claims cap outside PRs at five, check all our fixes up to fifty and exempt release promotions", async () => {
    const outsidePullBase = {
      number: 500,
      state: "open",
      head: { sha: "9".repeat(40) },
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { repo: { full_name: rules.repository } },
    };
    const ownOpen = { number: fixture.pull.number, state: "open", head: { sha: fixture.head } };
    const statusFor = async (
      pullPatch: Record<string, unknown>,
      outsidePull: Record<string, unknown>,
      issues: Record<number, string[]> = {},
    ) => {
      let post: { state?: string; description?: string } | undefined;
      const issueReads: number[] = [];
      await withMockGitHub(
        (req, url) => {
          const issue = /\/issues\/(\d+)$/.exec(url.pathname);
          if (issue) {
            const number = Number(issue[1]);
            issueReads.push(number);
            return Response.json({ number, state: "open", labels: (issues[number] ?? []).map(name => ({ name })) });
          }
          return defaultMockHandler({
            pullResponses: () => Response.json({ ...clone(fixture.pull), ...pullPatch }),
            openPullsResponse: () => Response.json([ownOpen, outsidePull]),
          })(req, url);
        },
        async (env, calls) => {
          expect(await main(env)).toBe(0);
          post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`))?.body as typeof post;
        },
      );
      return { post, issueReads };
    };

    const sixLinks = "Fixes #7, #8, #9, #10, #11, #12";
    expect((await statusFor({ body: "Fixes #7" }, { ...outsidePullBase, body: sixLinks }, { 7: [] })).post?.state).toBe("success");

    const nine = Array.from({ length: 9 }, (_, index) => `#${index + 1}`).join(", ");
    const nineResult = await statusFor(
      { body: `Fixes ${nine}` },
      { ...outsidePullBase, body: "Fixes #7" },
      { 7: ["outside/claimed"] },
    );
    expect(nineResult.post?.state).toBe("failure");
    expect(nineResult.post?.description).toContain("#500");

    const stale = await statusFor(
      { body: "Fixes #7" },
      { ...outsidePullBase, body: "Fixes #8" },
      { 7: ["outside/claimed"] },
    );
    expect(stale.post?.state).toBe("success");

    const tooMany = await statusFor(
      { body: `Fixes ${Array.from({ length: 51 }, (_, index) => `#${index + 1}`).join(", ")}` },
      { ...outsidePullBase, body: "Fixes #7" },
      { 7: ["outside/claimed"] },
    );
    expect(tooMany.post?.state).toBe("failure");
    expect(tooMany.post?.description).toContain("more than 50 issues");
    expect(tooMany.issueReads).toEqual([]);

    const fifty = await statusFor(
      { body: `Fixes ${Array.from({ length: 50 }, (_, index) => `#${index + 1}`).join(", ")}` },
      { ...outsidePullBase, body: "Fixes #7" },
      { 7: ["outside/claimed"] },
    );
    expect(fifty.post?.state).toBe("failure");
    expect(fifty.issueReads).toHaveLength(50);

    const releasePull = {
      ...clone(fixture.pull),
      body: "Fixes #7",
      base: { ...clone(fixture.pull.base), ref: "main" },
      head: { ...clone(fixture.pull.head), ref: "release/3.24.0" },
      commits: 1,
    };
    const baseline = await verifyEvidence(input({ pull: releasePull }));
    const claimed = await verifyEvidence(input({
      pull: releasePull,
      claimedIssues: new Set([7]),
      openPulls: [{ ...outsidePullBase, body: "Fixes #7" }],
    }));
    expect(claimed.gaps).toEqual(baseline.gaps);
    expect(claimed.gaps.join("\n")).not.toContain("#500");
  });

  test("every PR is reviewed by exactly one of the merge-evidence and three-lab policies", async () => {
    const { outsideState } = await import("../../scripts/outside-pr-state");
    for (const author_association of ["OWNER", "MEMBER", "COLLABORATOR", "CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", "NONE"]) {
      for (const fork of [false, true]) {
        for (const login of ["floor", "outside-contributor"]) {
          const base = { ...fixture.pull.base, repo: { full_name: rules.repository } };
          const head = { sha: fixture.head, ref: "topic", repo: { id: 100, fork, full_name: fork ? "contributor/material" : rules.repository } };
          const pull = { ...fixture.pull, author_association, base, head, user: { login, type: "User" },
            created_at: "2026-12-20T00:00:00Z", commits: 1, labels: [] };
          const threeLab = outsideState(pull, [], [], [], [], Date.parse(pull.created_at)) !== null;
          const mergeEvidence = !isOutsideContributor(pull);
          expect([threeLab, mergeEvidence].filter(Boolean).length, `${author_association} fork=${fork} ${login}`).toBe(1);
        }
      }
    }
  });

  test("F8. outside PRs require pull_request-event CI for this PR, the shared team-trailer rule, and leave approvals to three-lab-review", async () => {
    const outsidePull = {
      ...clone(fixture.pull),
      author_association: "FIRST_TIME_CONTRIBUTOR",
      user: { login: "alice-contributor", type: "User" },
      head: { sha: fixture.head, ref: "fix/typo", repo: { id: 777, full_name: "alice-contributor/material", fork: true } },
    };
    const outsideCommit = {
      sha: "1".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message: "fix(button): fix typo in aria label" },
    };
    const mixedAuthorCommitterNoTrailer = {
      sha: "2".repeat(40),
      parents: [{ sha: "1".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "floor" },
      commit: { message: "fix(button): cherry-picked by maintainer without trailer" },
    };
    const outsideBodyAgentLine = {
      sha: "3".repeat(40),
      parents: [{ sha: "1".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message: "fix(button): typo\n\nAgent: Mystery 1 · helper\n\nTrailing line" },
    };
    const ourFollowupWithTrailer = {
      sha: fixture.head,
      parents: [{ sha: "1".repeat(40) }],
      author: { login: "floor" },
      committer: { login: "floor" },
      commit: { message: "chore: regenerate pins\n\nAgent: Gemini Neon 4 · reviewer" },
    };
    const ourFollowupNoTrailer = {
      sha: fixture.head,
      parents: [{ sha: "1".repeat(40) }],
      author: { login: "floor" },
      committer: { login: "floor" },
      commit: { message: "chore: regenerate pins without trailer" },
    };
    const matchingForkCiRun = {
      ...clone(fixture.runs["12345678"]),
      event: "pull_request",
      head_branch: "fix/typo",
      head_repository: { id: 777 },
      pull_requests: [],
    };
    const wrongEventCiRun = { ...matchingForkCiRun, event: "push" };
    const wrongRepoCiRun = { ...matchingForkCiRun, head_repository: { id: 999 } };
    const wrongBranchCiRun = { ...matchingForkCiRun, head_branch: "other-branch" };

    // (1) Non-pull_request event or wrong head repo/ref must not satisfy outside PR CI.
    for (const [label, badRun] of [
      ["push event", wrongEventCiRun],
      ["wrong repo", wrongRepoCiRun],
      ["wrong branch", wrongBranchCiRun],
    ] as const) {
      const badCi = await verifyEvidence(input({
        pull: outsidePull,
        changedFiles: FAST_FILES,
        commits: [outsideCommit],
        comments: [],
        reviews: [],
        headRuns: [badRun],
      }));
      expect(badCi.ok, label).toBe(false);
      expect(badCi.gaps.join("\n"), label).toMatch(/CI/i);
    }

    // (2) Mixed author/committer (maintainer committed) without Agent trailer -> fails.
    const mixedCommitter = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [outsideCommit, mixedAuthorCommitterNoTrailer],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
    }));
    expect(mixedCommitter.ok).toBe(false);
    expect(mixedCommitter.gaps.join("\n")).toMatch(/222222222222.*Agent trailer/i);

    // (2) Outside commit carrying a non-terminal Agent: line -> lab unknown, never refused.
    const strayAgent = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [outsideCommit, outsideBodyAgentLine],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: {
        "12345678": [
          ...fixture.jobs["12345678"],
          { name: "changes", conclusion: "success" },
          { name: "ci-ok", conclusion: "success" },
        ],
      },
    }));
    expect(strayAgent.ok, strayAgent.gaps.join("\n")).toBe(true);
    expect(strayAgent.authorLabs).toEqual([]);
    expect((strayAgent.notes ?? []).join("\n")).toContain("not a valid terminal trailer");

    // (2) Maintainer follow-up without Agent trailer -> fails.
    const missingOurTrailer = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [outsideCommit, ourFollowupNoTrailer],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
    }));
    expect(missingOurTrailer.ok).toBe(false);
    expect(missingOurTrailer.gaps.join("\n")).toMatch(/Agent trailer/i);

    const ciVerdict = [
      { name: "changes", conclusion: "success" },
      { name: "ci-ok", conclusion: "success" },
    ];
    const unlinked = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [{ ...outsideCommit, author: null, committer: null }],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": [...fixture.jobs["12345678"], ...ciVerdict] },
    }));
    expect(unlinked.ok, unlinked.gaps.join("\n")).toBe(true);

    const docsSkipJobs = [
      ...ciVerdict,
      { name: "static", conclusion: "success" },
      { name: "browser", conclusion: "skipped" },
      { name: "comparators", conclusion: "skipped" },
    ];
    const docsCi = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: ["docs/usage.md"],
      commits: [outsideCommit],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": docsSkipJobs },
    }));
    expect(docsCi.ok, docsCi.gaps.join("\n")).toBe(true);

    const sameRepositoryPull = {
      ...outsidePull,
      head: { ...outsidePull.head, repo: { id: 100, full_name: rules.repository, fork: false } },
    };
    const skippedCiRun = { ...matchingForkCiRun, id: 55555555, head_repository: { id: 100 } };
    const skippedCi = await verifyEvidence(input({
      pull: sameRepositoryPull,
      changedFiles: FAST_FILES,
      commits: [outsideCommit],
      comments: [],
      reviews: [],
      headRuns: [skippedCiRun],
      jobOverride: { "55555555": [
        { name: "changes", conclusion: "skipped" },
        { name: "ci-ok", conclusion: "success" },
      ] },
    }));
    expect(skippedCi.ok).toBe(false);
    expect(skippedCi.gaps.join("\n")).toMatch(/55555555.*changes.*skipped/i);

    // (4) Missing author_association fails closed (treated as untrusted/outside, never as maintainer).
    const missingAssocPull = clone(fixture.pull);
    delete missingAssocPull.author_association;
    const missingAssoc = await verifyEvidence(input({
      pull: missingAssocPull,
      changedFiles: FAST_FILES,
      headRuns: [],
    }));
    expect(missingAssoc.ok).toBe(false);
    expect(missingAssoc.gaps.join("\n")).toMatch(/outside PR.*CI/i);

    // (3) Outside PR with green pull_request CI for this PR (even with zero approvals; three-lab-review governs approvals) -> passes.
    const mixedPass = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [outsideCommit, ourFollowupWithTrailer],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": [...fixture.jobs["12345678"], ...ciVerdict] },
    }));
    expect(mixedPass.ok, mixedPass.gaps.join("\n")).toBe(true);
    expect(mixedPass.authorLabs).toEqual(["google"]);
    expect(mixedPass.reviewerLabs).toEqual([]);

    // CONTRIBUTING.md states merge-evidence does not count approvals on outside PRs and three-lab-review governs them.
    const contributing = readFileSync(resolve(root, "CONTRIBUTING.md"), "utf8");
    expect(contributing).toMatch(/merge-evidence.*does not count approvals/i);
    expect(contributing).toMatch(/three-lab-review/);
  });

  test("F8b. #2375: unrecognized outside Agent trailers count as lab unknown (neutral note, never refused, needs 2 distinct labs when carried) while team commits stay strict", async () => {
    const outsidePull = {
      ...clone(fixture.pull),
      number: 2375,
      author_association: "FIRST_TIME_CONTRIBUTOR",
      user: { login: "alice-contributor", type: "User" },
      base: { ...clone(fixture.pull.base), repo: { full_name: rules.repository } },
      head: { sha: fixture.head, ref: "fix/typo", repo: { id: 777, full_name: "alice-contributor/material", fork: true } },
    };
    const matchingForkCiRun = {
      ...clone(fixture.runs["12345678"]),
      event: "pull_request",
      head_branch: "fix/typo",
      head_repository: { id: 777 },
      pull_requests: [],
    };
    const ciVerdict = [
      { name: "changes", conclusion: "success" },
      { name: "ci-ok", conclusion: "success" },
    ];
    const makeOutsideCommit = (message: string, sha = fixture.head) => ({
      sha,
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message },
    });

    // 1. Exact #2375 line on an outside PR: never refused, neutral note, lab unknown.
    const commit2375 = makeOutsideCommit(
      "fix(chip): trim gap\n\nAgent: OpenAI GPT (version not exposed) · effort not exposed · contributor",
      "7".repeat(40),
    );
    const pr2375 = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [makeOutsideCommit("fix(chip): trim gap\n\nAgent: OpenAI GPT (version not exposed) · effort not exposed · contributor")],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": [...fixture.jobs["12345678"], ...ciVerdict] },
    }));
    expect(pr2375.ok, pr2375.gaps.join("\n")).toBe(true);
    expect(pr2375.authorLabs).toEqual(["openai"]);
    expect((pr2375.notes ?? []).join("\n")).toContain("lab unknown");

    // 2. Unknown outside model name on an outside PR: never refused, neutral note, lab unknown.
    const unknownOutside = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [makeOutsideCommit("fix(chip): trim gap\n\nAgent: Acme Local Model 1 · contributor")],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": [...fixture.jobs["12345678"], ...ciVerdict] },
    }));
    expect(unknownOutside.ok, unknownOutside.gaps.join("\n")).toBe(true);
    expect(unknownOutside.authorLabs).toEqual([]);
    expect((unknownOutside.notes ?? []).join("\n")).toContain("Acme Local Model 1");

    // 2b. Non-terminal Agent line (even with a known model) on an outside commit: lab unknown, never refused.
    const malformedMessage = "fix(chip): trim gap\n\nAgent: Gemini Neon 4 · contributor\n\nTrailing line";
    const malformedOutside = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [makeOutsideCommit(malformedMessage)],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": [...fixture.jobs["12345678"], ...ciVerdict] },
    }));
    expect(malformedOutside.ok, malformedOutside.gaps.join("\n")).toBe(true);
    expect(malformedOutside.authorLabs).toEqual(["google"]);
    expect((malformedOutside.notes ?? []).join("\n")).toContain("not a valid terminal trailer");

    // 3. Carried outside commit with #2375 line on our fast-lane PR:
    //    one approval = still waiting; two approvals from same lab = still waiting; two distinct labs = satisfied.
    const teamCommit = clone(fixture.commits[0]);
    const fastGate = clone(fixture.comments[0]);
    fastGate.body = fastGate.body.replace("Lane: core", "Lane: fast");
    const geminiSign1 = { ...clone(fixture.comments[1]), id: 5001, body: `Approve at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer` };
    const geminiSign2 = { ...clone(fixture.comments[1]), id: 5002, created_at: "2026-12-20T13:10:00Z", body: `Approve at ${fixture.head}\n\n**Agent:** Gemini Pro 3 · reviewer` };
    const grokSign = { ...clone(fixture.comments[2]), id: 5003, body: `Approve at ${fixture.head}\n\n**Agent:** Grok 4.7 · reviewer` };
    const carriedInput = (comments: typeof fixture.comments) => input({
      pull: { ...clone(fixture.pull), body: "Carries #2375" },
      changedFiles: ["docs/note.md"],
      commits: [commit2375, teamCommit],
      comments,
      reviews: [],
      readCarriedPull: async (number: number) => number === 2375
        ? { pull: { ...outsidePull, state: "closed" }, commits: [{ sha: commit2375.sha }] }
        : null,
    });
    const oneApproval = await verifyEvidence(carriedInput([fastGate, geminiSign1]));
    expect(oneApproval.ok).toBe(false);
    expect(oneApproval.pending).toBe(true);
    expect(oneApproval.refused).toEqual([]);

    const twoSameLab = await verifyEvidence(carriedInput([fastGate, geminiSign1, geminiSign2]));
    expect(twoSameLab.ok).toBe(false);
    expect(twoSameLab.pending).toBe(true);
    expect(twoSameLab.refused).toEqual([]);

    const twoDistinctLabs = await verifyEvidence(carriedInput([fastGate, geminiSign1, grokSign]));
    expect(twoDistinctLabs.ok, twoDistinctLabs.gaps.join("\n")).toBe(true);
    expect((twoDistinctLabs.notes ?? []).join("\n")).toContain("lab unknown");

    // 3b. Carried outside commit with a non-terminal Agent line is also lab unknown and needs two distinct labs.
    const claudeSign = { ...clone(fixture.comments[2]), id: 5004, body: `Approve at ${fixture.head}\n\n**Agent:** Claude Opus 5.5 · reviewer` };
    const malformedCarriedCommit = makeOutsideCommit(malformedMessage, "6".repeat(40));
    const malformedCarried = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #2375" },
      changedFiles: ["docs/note.md"],
      commits: [malformedCarriedCommit, teamCommit],
      comments: [fastGate, grokSign, claudeSign],
      reviews: [],
      readCarriedPull: async (number: number) => number === 2375
        ? { pull: { ...outsidePull, state: "closed" }, commits: [{ sha: malformedCarriedCommit.sha }] }
        : null,
    }));
    expect(malformedCarried.ok, malformedCarried.gaps.join("\n")).toBe(true);
    expect((malformedCarried.notes ?? []).join("\n")).toContain("not a valid terminal trailer");

    // 3c. Carried outside commit with a valid known Agent line keeps the two-lab floor
    //     and the named lab stays excluded from approving.
    const knownCarriedCommit = makeOutsideCommit("fix(chip): trim gap\n\nAgent: Gemini Neon 4 · contributor", "5".repeat(40));
    const knownCarriedInput = (comments: typeof fixture.comments) => input({
      pull: { ...clone(fixture.pull), body: "Carries #2375" },
      changedFiles: ["docs/note.md"],
      commits: [knownCarriedCommit, teamCommit],
      comments,
      reviews: [],
      readCarriedPull: async (number: number) => number === 2375
        ? { pull: { ...outsidePull, state: "closed" }, commits: [{ sha: knownCarriedCommit.sha }] }
        : null,
    });
    const knownCarriedOneLab = await verifyEvidence(knownCarriedInput([fastGate, grokSign]));
    expect(knownCarriedOneLab.ok).toBe(false);
    expect(knownCarriedOneLab.pending).toBe(true);
    expect(knownCarriedOneLab.refused).toEqual([]);
    expect(knownCarriedOneLab.authorLabs).toEqual(["google", "deepseek"]);
    expect(knownCarriedOneLab.missing.join("\n")).toContain("need 2 distinct lab(s)");

    const knownCarriedNamedLab = await verifyEvidence(knownCarriedInput([fastGate, geminiSign1, grokSign]));
    expect(knownCarriedNamedLab.ok).toBe(false);
    expect(knownCarriedNamedLab.pending).toBe(false);
    expect(knownCarriedNamedLab.authorLabs).toEqual(["google", "deepseek"]);
    expect(knownCarriedNamedLab.reviewerLabs).toEqual(["xai"]);
    expect(knownCarriedNamedLab.refused.join("\n")).toContain("signature at head from author lab google");
    expect(knownCarriedNamedLab.missing.join("\n")).toContain("need 2 distinct lab(s)");

    const knownCarriedTwoOtherLabs = await verifyEvidence(knownCarriedInput([fastGate, grokSign, claudeSign]));
    expect(knownCarriedTwoOtherLabs.ok, knownCarriedTwoOtherLabs.gaps.join("\n")).toBe(true);

    // 3d. A cherry-pick of a carried outside commit (recorded #2376 style) keeps the two-lab floor.
    const cherryPickedCommit = {
      sha: "4".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "floor" },
      committer: { login: "floor" },
      commit: {
        message: "fix(chip): trim gap\n\n(cherry picked from commit 1a1fb5c1ec544f8c637701a71eb023f600908f13)\n\nAgent: Gemini Neon 4 · builder",
      },
    };
    const cherryInput = (comments: typeof fixture.comments) => input({
      pull: { ...clone(fixture.pull), body: "Carries #2375" },
      changedFiles: ["docs/note.md"],
      commits: [cherryPickedCommit, teamCommit],
      comments,
      reviews: [],
      readCarriedPull: async (number: number) => number === 2375
        ? { pull: { ...outsidePull, state: "closed" }, commits: [{ sha: "1a1fb5c1ec544f8c637701a71eb023f600908f13" }] }
        : null,
    });
    const cherryOneLab = await verifyEvidence(cherryInput([fastGate, grokSign]));
    expect(cherryOneLab.ok).toBe(false);
    expect(cherryOneLab.pending).toBe(true);
    expect(cherryOneLab.refused).toEqual([]);
    expect(cherryOneLab.authorLabs).toEqual(["google", "deepseek"]);
    expect(cherryOneLab.missing.join("\n")).toContain("need 2 distinct lab(s)");
    const cherryTwoLabs = await verifyEvidence(cherryInput([fastGate, grokSign, claudeSign]));
    expect(cherryTwoLabs.ok, cherryTwoLabs.gaps.join("\n")).toBe(true);

    // 4. One of OUR commits with an unknown name = refused.
    const unknownInternal = await verifyEvidence(input({
      commits: [{
        sha: fixture.head,
        parents: [{ sha: "0".repeat(40) }],
        author: { login: "floor" },
        committer: { login: "floor" },
        commit: { message: "fix(chip): trim gap\n\nAgent: Acme Local Model 1 · builder" },
      }],
    }));
    expect(unknownInternal.ok).toBe(false);
    expect(unknownInternal.refused.join("\n")).toMatch(/unrecognized Agent trailer/i);

    // 5. One of OUR commits inside an outside PR with an unknown name = refused.
    const unknownTeamOnOutside = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [{
        sha: fixture.head,
        parents: [{ sha: "0".repeat(40) }],
        author: { login: "floor" },
        committer: { login: "floor" },
        commit: { message: "chore: fixup\n\nAgent: Acme Local Model 1 · builder" },
      }],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": [...fixture.jobs["12345678"], ...ciVerdict] },
    }));
    expect(unknownTeamOnOutside.ok).toBe(false);
    expect(unknownTeamOnOutside.refused.join("\n")).toMatch(/unrecognized Agent trailer/i);

    // A team commit with a non-terminal Agent line stays strictly refused.
    const malformedTeamOnOutside = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [{
        sha: fixture.head,
        parents: [{ sha: "0".repeat(40) }],
        author: { login: "floor" },
        committer: { login: "floor" },
        commit: { message: "chore: fixup\n\nAgent: Gemini Neon 4 · builder\n\nTrailing line" },
      }],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": [...fixture.jobs["12345678"], ...ciVerdict] },
    }));
    expect(malformedTeamOnOutside.ok).toBe(false);
    expect(malformedTeamOnOutside.refused.join("\n")).toMatch(/no terminal Agent trailer/i);

    // 6. Missing GitHub logins + our git author/committer name = refused; missing logins + contributor name = neutral note.
    const missingLoginsTeamName = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [{
        sha: fixture.head,
        parents: [{ sha: "0".repeat(40) }],
        author: null,
        committer: null,
        commit: {
          message: "chore: unlinked fixup\n\nAgent: Acme Local Model 1 · builder",
          author: { name: "floor" },
          committer: { name: "floor" },
        },
      }],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": [...fixture.jobs["12345678"], ...ciVerdict] },
    }));
    expect(missingLoginsTeamName.ok).toBe(false);
    expect(missingLoginsTeamName.refused.join("\n")).toMatch(/unrecognized Agent trailer/i);

    const missingLoginsContributorName = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [{
        sha: fixture.head,
        parents: [{ sha: "0".repeat(40) }],
        author: null,
        committer: null,
        commit: {
          message: "fix(chip): trim gap\n\nAgent: Acme Local Model 1 · contributor",
          author: { name: "Alice Contributor" },
          committer: { name: "Alice Contributor" },
        },
      }],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": [...fixture.jobs["12345678"], ...ciVerdict] },
    }));
    expect(missingLoginsContributorName.ok, missingLoginsContributorName.gaps.join("\n")).toBe(true);
    expect((missingLoginsContributorName.notes ?? []).join("\n")).toContain("lab unknown");

    // 7. Missing GitHub logins + "floor team server" git name = refused (both on outside PR and inside Carries #2375).
    const teamServerCommit = {
      sha: "8".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: null,
      committer: null,
      commit: {
        message: "chore: server fixup\n\nAgent: Acme Local Model 1 · builder",
        author: { name: "floor team server" },
        committer: { name: "floor team server" },
      },
    };
    const teamServerOnOutside = await verifyEvidence(input({
      pull: outsidePull,
      changedFiles: FAST_FILES,
      commits: [{ ...teamServerCommit, sha: fixture.head }],
      comments: [],
      reviews: [],
      headRuns: [matchingForkCiRun],
      jobOverride: { "12345678": [...fixture.jobs["12345678"], ...ciVerdict] },
    }));
    expect(teamServerOnOutside.ok).toBe(false);
    expect(teamServerOnOutside.refused.join("\n")).toMatch(/unrecognized Agent trailer/i);

    const teamServerCarried = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #2375" },
      changedFiles: ["docs/note.md"],
      commits: [teamServerCommit, teamCommit],
      comments: [fastGate, geminiSign1, grokSign],
      reviews: [],
      readCarriedPull: async (number: number) => number === 2375
        ? { pull: { ...outsidePull, state: "closed" }, commits: [{ sha: teamServerCommit.sha }] }
        : null,
    }));
    expect(teamServerCarried.ok).toBe(false);
    expect(teamServerCarried.refused.join("\n")).toMatch(/unrecognized Agent trailer/i);
  });

  test("F9a. accepts a trailerless outside commit only with Carries #N, exact SHA in #N, non-team author, and two cross-lab signs even in fast lane", async () => {
    const teamCommit = clone(fixture.commits[0]);
    const outsideCommit = {
      sha: "7".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message: "fix(button): fix typo in aria label" },
    };
    const outsidePull = {
      number: 500,
      state: "closed",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "fix-typo", sha: outsideCommit.sha, repo: { full_name: "alice-contributor/material" } },
    };
    const fastComments = clone(fixture.comments).map((comment: { body: string }, index: number) =>
      index === 0 ? { ...comment, body: comment.body.replace("Lane: core", "Lane: fast") } : comment,
    );

    // Fast lane with only 1 cross-lab sign is pending (needs 2 when carrying an outside commit).
    const oneSign = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments.slice(0, 2),
      reviews: [],
      readCarriedPull: async (number: number) => number === 500 ? { pull: outsidePull, commits: [{ sha: outsideCommit.sha }] } : null,
    }));
    expect(oneSign.ok).toBe(false);
    expect(oneSign.pending).toBe(true);
    expect(oneSign.refused).toEqual([]);
    expect(oneSign.missing.join("\n")).toMatch(/cross-lab signatures at head \(fast lane\): need 2 distinct lab\(s\), have 1/);

    // With 2 distinct cross-lab signs in fast lane, it passes.
    const twoSigns = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async (number: number) => number === 500 ? { pull: outsidePull, commits: [{ sha: outsideCommit.sha }] } : null,
    }));
    expect(twoSigns.ok, twoSigns.gaps.join("\n")).toBe(true);
    expect(twoSigns.gaps).toEqual([]);

    // End-to-end through main(): paginates pulls/500/commits and posts success with 2 cross-lab signs.
    await withMockGitHub(
      (req, url) => {
        if (url.pathname.endsWith("/pulls/500")) return Response.json(outsidePull);
        if (url.pathname.endsWith("/pulls/500/commits")) {
          const page = Number(url.searchParams.get("page") ?? "1");
          if (page === 1) {
            return Response.json(
              [{ sha: "6".repeat(40) }],
              { headers: { link: `<http://127.0.0.1/repos/floor/material/pulls/500/commits?per_page=100&page=2>; rel="next"` } },
            );
          }
          return Response.json([{ sha: outsideCommit.sha }]);
        }
        return defaultMockHandler({
          pullResponses: () => Response.json({ ...clone(fixture.pull), body: "Carries #500" }),
          commitsResponse: () => Response.json([outsideCommit, teamCommit]),
          commentsOverride: fastComments,
          filesResponse: () => Response.json([{ filename: "docs/note.md" }]),
          reviewsResponse: () => Response.json([]),
        })(req, url);
      },
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        expect(calls.some(c => c.path.includes("/pulls/500/commits"))).toBe(true);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string; description?: string })?.state).toBe("success");
      },
    );
  });

  test("F9b. refuses a trailerless commit on wrong Carries #N, SHA not in #N, non-outside #N, missing Carries, or amended commit with a new SHA", async () => {
    const teamCommit = clone(fixture.commits[0]);
    const outsideCommit = {
      sha: "8".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message: "fix(button): direct trailerless commit" },
    };
    const amendedCommit = {
      ...outsideCommit,
      sha: "9".repeat(40),
    };
    const outsidePull = {
      number: 500,
      state: "closed",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "fix", sha: outsideCommit.sha, repo: { full_name: "alice-contributor/material" } },
    };
    const teamPull = {
      ...outsidePull,
      number: 501,
      user: { login: "floor", type: "User" },
      author_association: "MEMBER",
    };
    const secondSign = {
      id: 901,
      body: `Reviewed at ${fixture.head}. Ready.\n\n**Agent:** Claude Opus 5.6 · reviewer`,
      author_association: "MEMBER",
      user: { login: "floor", type: "User" },
    };
    const readCarriedPull = async (number: number) => {
      if (number === 500) return { pull: outsidePull, commits: [{ sha: outsideCommit.sha }] };
      if (number === 501) return { pull: teamPull, commits: [{ sha: outsideCommit.sha }] };
      if (number === 502) return { pull: { ...outsidePull, number: 502 }, commits: [{ sha: "5".repeat(40) }] };
      return null;
    };

    const cases: [string, string, typeof outsideCommit][] = [
      ["missing Carries #N", "Fixes #7", outsideCommit],
      ["wrong number (not found)", "Carries #999", outsideCommit],
      ["non-outside PR", "Carries #501", outsideCommit],
      ["SHA not in #N", "Carries #502", outsideCommit],
      ["amended commit with new SHA", "Carries #500", amendedCommit],
    ];
    for (const [label, body, commit] of cases) {
      const result = await verifyEvidence(input({
        pull: { ...clone(fixture.pull), body },
        commits: [commit, teamCommit],
        comments: [...clone(fixture.comments), secondSign],
        readCarriedPull,
      }));
      expect(result.ok, label).toBe(false);
      expect(result.pending, label).toBe(false);
      expect(result.refused.join("\n"), label).toMatch(new RegExp(`${commit.sha.slice(0, 12)}.*Agent trailer`, "i"));
    }
  });

  test("F9c. never accepts a team-authored or team-committed trailerless commit even with Carries #N and matching SHA", async () => {
    const teamCommit = clone(fixture.commits[0]);
    const outsidePull = {
      number: 500,
      state: "closed",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "fix", sha: "9".repeat(40), repo: { full_name: "alice-contributor/material" } },
    };
    const cases = [
      {
        label: "team committer",
        commit: {
          sha: "9".repeat(40),
          parents: [{ sha: "0".repeat(40) }],
          author: { login: "alice-contributor" },
          committer: { login: "floor" },
          commit: { message: "fix(button): cherry-picked without trailer" },
        },
        prefix: "999999999999",
      },
      {
        label: "team author",
        commit: {
          sha: "a".repeat(40),
          parents: [{ sha: "0".repeat(40) }],
          author: { login: "floor" },
          committer: { login: "alice-contributor" },
          commit: { message: "fix(button): team author without trailer" },
        },
        prefix: "aaaaaaaaaaaa",
      },
    ];
    for (const { label, commit, prefix } of cases) {
      let called = false;
      const result = await verifyEvidence(input({
        pull: { ...clone(fixture.pull), body: "Carries #500" },
        commits: [commit, teamCommit],
        readCarriedPull: async () => {
          called = true;
          return { pull: outsidePull, commits: [{ sha: commit.sha }] };
        },
      }));
      expect(result.ok, label).toBe(false);
      expect(called, `${label} should not even consult carried PR #500`).toBe(false);
      expect(result.gaps.join("\n"), label).toMatch(new RegExp(`${prefix}.*Agent trailer`, "i"));
    }
  });

  test("F9d. fails closed with pending status when the carried PR commit list cannot be read", async () => {
    const teamCommit = clone(fixture.commits[0]);
    const outsideCommit = {
      sha: "7".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message: "fix(button): outside commit" },
    };
    const outsidePull = {
      number: 500,
      state: "closed",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "fix", sha: outsideCommit.sha, repo: { full_name: "alice-contributor/material" } },
    };
    let attempts = 0;
    await withMockGitHub(
      (req, url) => {
        if (url.pathname.endsWith("/pulls/500")) return Response.json(outsidePull);
        if (url.pathname.endsWith("/pulls/500/commits")) {
          attempts++;
          return Response.json({ message: "Service Unavailable" }, { status: 503 });
        }
        return defaultMockHandler({
          pullResponses: () => Response.json({ ...clone(fixture.pull), body: "Carries #500" }),
          commitsResponse: () => Response.json([outsideCommit, teamCommit]),
        })(req, url);
      },
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        expect(attempts).toBe(3);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string; description?: string })?.state).toBe("pending");
        expect((post?.body as { description?: string })?.description).toMatch(/503/);
      },
    );
  });

  test("F9d1. treats a carried PR answer with a mismatched PR number as unreadable (waiting) and never qualifies it", async () => {
    const teamCommit = clone(fixture.commits[0]);
    const outsideCommit = {
      sha: "7".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message: "fix(button): carried commit with mismatched PR number" },
    };
    const wrongNumberPull = {
      number: 999,
      state: "closed",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "fix", sha: outsideCommit.sha, repo: { full_name: "alice-contributor/material" } },
    };
    const fastComments = clone(fixture.comments).map((comment: { body: string }, index: number) =>
      index === 0 ? { ...comment, body: comment.body.replace("Lane: core", "Lane: fast") } : comment,
    );

    const direct = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async (number: number) =>
        number === 500 ? { pull: wrongNumberPull, commits: [{ sha: outsideCommit.sha }] } : null,
    }));
    expect(direct.ok).toBe(false);
    expect(direct.pending).toBe(true);
    expect(direct.refused).toEqual([]);
    expect(direct.missing.join("\n")).toMatch(/carried PR #500 \(pulls\/500\).*#999/i);

    const lane = decideLane({
      format: APPROVAL_SNAPSHOT_FORMAT,
      rulesRevision: rules.source.commit,
      head: fixture.head,
      comments: fastComments.slice(1),
      reviews: [],
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      commits: [outsideCommit, teamCommit],
      carriedNumbers: [500],
      carriedPulls: { "500": { pull: wrongNumberPull, commits: [{ sha: outsideCommit.sha }] } },
      hasCarriedPullReader: true,
    }, rules);
    expect(lane.ok).toBe(false);
    expect(lane.pending).toBe(true);
    expect(lane.outcome).toBe("waiting");
    expect(lane.refused).toEqual([]);
    expect(lane.missing.join("\n")).toMatch(/carried PR #500.*#999/i);

    let fetchedCommits = false;
    await withMockGitHub(
      (req, url) => {
        if (url.pathname.endsWith("/pulls/500")) return Response.json(wrongNumberPull);
        if (url.pathname.endsWith("/pulls/500/commits")) {
          fetchedCommits = true;
          return Response.json([{ sha: outsideCommit.sha }]);
        }
        return defaultMockHandler({
          pullResponses: () => Response.json({ ...clone(fixture.pull), body: "Carries #500" }),
          commitsResponse: () => Response.json([outsideCommit, teamCommit]),
          commentsOverride: fastComments,
          filesResponse: () => Response.json([{ filename: "docs/note.md" }]),
          reviewsResponse: () => Response.json([]),
        })(req, url);
      },
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        expect(fetchedCommits).toBe(false);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string })?.state).toBe("pending");
      },
    );
  });

  test("F9d2. treats absent carried base repository as unreadable (waiting) and refuses an explicit wrong repository", async () => {
    const teamCommit = clone(fixture.commits[0]);
    const outsideCommit = {
      sha: "7".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message: "fix(button): carried commit base repo check" },
    };
    const absentRepoPull = {
      number: 500,
      state: "closed",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: undefined as { full_name?: string } | undefined },
      head: { ref: "fix", sha: outsideCommit.sha, repo: { full_name: "alice-contributor/material" } },
    };
    const wrongRepoPull = {
      ...absentRepoPull,
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: "other/material" } },
    };
    const fastComments = clone(fixture.comments).map((comment: { body: string }, index: number) =>
      index === 0 ? { ...comment, body: comment.body.replace("Lane: core", "Lane: fast") } : comment,
    );

    const missingRepo = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async (number: number) =>
        number === 500 ? { pull: absentRepoPull, commits: [{ sha: outsideCommit.sha }] } : null,
    }));
    expect(missingRepo.ok).toBe(false);
    expect(missingRepo.pending).toBe(true);
    expect(missingRepo.refused).toEqual([]);
    expect(missingRepo.missing.join("\n")).toMatch(/carried PR #500 \(pulls\/500\).*base repository/i);

    const laneMissingRepo = decideLane({
      format: APPROVAL_SNAPSHOT_FORMAT,
      rulesRevision: rules.source.commit,
      head: fixture.head,
      comments: fastComments.slice(1),
      reviews: [],
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      commits: [outsideCommit, teamCommit],
      carriedNumbers: [500],
      carriedPulls: { "500": { pull: absentRepoPull, commits: [{ sha: outsideCommit.sha }] } },
      hasCarriedPullReader: true,
    }, rules);
    expect(laneMissingRepo.ok).toBe(false);
    expect(laneMissingRepo.pending).toBe(true);
    expect(laneMissingRepo.outcome).toBe("waiting");
    expect(laneMissingRepo.refused).toEqual([]);

    const wrongRepo = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async (number: number) =>
        number === 500 ? { pull: wrongRepoPull, commits: [{ sha: outsideCommit.sha }] } : null,
    }));
    expect(wrongRepo.ok).toBe(false);
    expect(wrongRepo.pending).toBe(false);
    expect(wrongRepo.refused.join("\n")).toMatch(/Agent trailer/i);

    let fetchedCommitsOnAbsent = false;
    await withMockGitHub(
      (req, url) => {
        if (url.pathname.endsWith("/pulls/500")) return Response.json(absentRepoPull);
        if (url.pathname.endsWith("/pulls/500/commits")) {
          fetchedCommitsOnAbsent = true;
          return Response.json([{ sha: outsideCommit.sha }]);
        }
        return defaultMockHandler({
          pullResponses: () => Response.json({ ...clone(fixture.pull), body: "Carries #500" }),
          commitsResponse: () => Response.json([outsideCommit, teamCommit]),
          commentsOverride: fastComments,
          filesResponse: () => Response.json([{ filename: "docs/note.md" }]),
          reviewsResponse: () => Response.json([]),
        })(req, url);
      },
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        expect(fetchedCommitsOnAbsent).toBe(false);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string })?.state).toBe("pending");
      },
    );

    let fetchedCommitsOnWrong = false;
    await withMockGitHub(
      (req, url) => {
        if (url.pathname.endsWith("/pulls/500")) return Response.json(wrongRepoPull);
        if (url.pathname.endsWith("/pulls/500/commits")) {
          fetchedCommitsOnWrong = true;
          return Response.json([{ sha: outsideCommit.sha }]);
        }
        return defaultMockHandler({
          pullResponses: () => Response.json({ ...clone(fixture.pull), body: "Carries #500" }),
          commitsResponse: () => Response.json([outsideCommit, teamCommit]),
          commentsOverride: fastComments,
          filesResponse: () => Response.json([{ filename: "docs/note.md" }]),
          reviewsResponse: () => Response.json([]),
        })(req, url);
      },
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        expect(fetchedCommitsOnWrong).toBe(false);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string })?.state).toBe("failure");
      },
    );
  });

  test("F9d3. waits with path in reason on missing reader, truncated commit list, or transient 503 (never throws), while complete list without SHA refuses", async () => {
    const teamCommit = clone(fixture.commits[0]);
    const outsideCommit = {
      sha: "7".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message: "fix(button): carried commit with unreadable evidence" },
    };
    const outsidePull = {
      number: 500,
      state: "closed",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "fix", sha: outsideCommit.sha, repo: { full_name: "alice-contributor/material" } },
    };
    const fastComments = clone(fixture.comments).map((comment: { body: string }, index: number) =>
      index === 0 ? { ...comment, body: comment.body.replace("Lane: core", "Lane: fast") } : comment,
    );

    // 1. Missing reader -> waits with pulls/500 in reason.
    const noReader = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
    }));
    expect(noReader.ok).toBe(false);
    expect(noReader.pending).toBe(true);
    expect(noReader.refused).toEqual([]);
    expect(noReader.missing.join("\n")).toContain("pulls/500");

    // 2. Transient 503 from readCarriedPull -> verifyEvidence returns pending (never throws) with path in reason.
    const transient = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async () => {
        throw new TransientEvidenceReadError("carried PR #500 (pulls/500/commits) page 1 returned 503");
      },
    }));
    expect(transient.ok).toBe(false);
    expect(transient.pending).toBe(true);
    expect(transient.refused).toEqual([]);
    expect(transient.missing.join("\n")).toContain("pulls/500/commits");
    expect(transient.missing.join("\n")).toContain("503");

    // 3. Truncated commit list (below pull.commits or at PR_COMMITS_CAP) -> waits with pulls/500/commits in reason.
    const shortList = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async () => ({
        pull: { ...outsidePull, commits: 5 },
        commits: [{ sha: "1".repeat(40) }],
      }),
    }));
    expect(shortList.ok).toBe(false);
    expect(shortList.pending).toBe(true);
    expect(shortList.refused).toEqual([]);
    expect(shortList.missing.join("\n")).toContain("pulls/500/commits");

    const cappedCommits = Array.from({ length: 250 }, (_, i) => ({
      sha: i.toString(16).padStart(40, "0"),
    }));
    const cappedList = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async () => ({
        pull: outsidePull,
        commits: cappedCommits,
      }),
    }));
    expect(cappedList.ok).toBe(false);
    expect(cappedList.pending).toBe(true);
    expect(cappedList.refused).toEqual([]);
    expect(cappedList.missing.join("\n")).toContain("pulls/500/commits");

    // Incomplete lists that do contain the exact SHA must still wait, never pass.
    const shortListWithSha = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async () => ({
        pull: { ...outsidePull, commits: 5 },
        commits: [{ sha: outsideCommit.sha }],
      }),
    }));
    expect(shortListWithSha.ok).toBe(false);
    expect(shortListWithSha.pending).toBe(true);
    expect(shortListWithSha.refused).toEqual([]);
    expect(shortListWithSha.missing.join("\n")).toContain("pulls/500/commits");

    const cappedListWithSha = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async () => ({
        pull: outsidePull,
        commits: [{ sha: outsideCommit.sha }, ...cappedCommits.slice(0, 249)],
      }),
    }));
    expect(cappedListWithSha.ok).toBe(false);
    expect(cappedListWithSha.pending).toBe(true);
    expect(cappedListWithSha.refused).toEqual([]);
    expect(cappedListWithSha.missing.join("\n")).toContain("pulls/500/commits");

    // One unreadable Carries #N still waits even when another carried PR names the exact SHA.
    const mixedCarries = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500, #501" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async (number: number) => {
        if (number === 500) {
          throw new TransientEvidenceReadError("carried PR #500 (pulls/500/commits) page 1 returned 503");
        }
        return {
          pull: { ...outsidePull, number: 501 },
          commits: [{ sha: outsideCommit.sha }],
        };
      },
    }));
    expect(mixedCarries.ok).toBe(false);
    expect(mixedCarries.pending).toBe(true);
    expect(mixedCarries.refused).toEqual([]);
    expect(mixedCarries.missing.join("\n")).toContain("pulls/500/commits");
    expect(mixedCarries.missing.join("\n")).toContain("503");

    // 4. Complete list without SHA proves absence and refuses.
    const completeWithoutSha = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [outsideCommit, teamCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: async () => ({
        pull: { ...outsidePull, commits: 2 },
        commits: [{ sha: "1".repeat(40) }, { sha: "2".repeat(40) }],
      }),
    }));
    expect(completeWithoutSha.ok).toBe(false);
    expect(completeWithoutSha.pending).toBe(false);
    expect(completeWithoutSha.refused.join("\n")).toMatch(/Agent trailer/i);

    // 4b. decideLane agrees: missing reader, read error, and truncated list wait with path; complete list refuses.
    const baseLane = {
      format: APPROVAL_SNAPSHOT_FORMAT as typeof APPROVAL_SNAPSHOT_FORMAT,
      rulesRevision: rules.source.commit,
      head: fixture.head,
      comments: fastComments.slice(1),
      reviews: [],
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      commits: [outsideCommit, teamCommit],
      carriedNumbers: [500],
    };
    const laneNoReader = decideLane({ ...baseLane, hasCarriedPullReader: false }, rules);
    expect(laneNoReader.outcome).toBe("waiting");
    expect(laneNoReader.refused).toEqual([]);
    expect(laneNoReader.missing.join("\n")).toContain("pulls/500");

    const laneTransient = decideLane({
      ...baseLane,
      hasCarriedPullReader: true,
      carriedPulls: {},
      carriedPullErrors: { "500": "503 Service Unavailable" },
    }, rules);
    expect(laneTransient.outcome).toBe("waiting");
    expect(laneTransient.refused).toEqual([]);
    expect(laneTransient.missing.join("\n")).toContain("pulls/500");
    expect(laneTransient.missing.join("\n")).toContain("503");

    const laneTruncated = decideLane({
      ...baseLane,
      hasCarriedPullReader: true,
      carriedPulls: { "500": { pull: { ...outsidePull, commits: 5 }, commits: [{ sha: "1".repeat(40) }] } },
    }, rules);
    expect(laneTruncated.outcome).toBe("waiting");
    expect(laneTruncated.refused).toEqual([]);
    expect(laneTruncated.missing.join("\n")).toContain("pulls/500/commits");

    const laneCompleteMiss = decideLane({
      ...baseLane,
      hasCarriedPullReader: true,
      carriedPulls: { "500": { pull: { ...outsidePull, commits: 1 }, commits: [{ sha: "1".repeat(40) }] } },
    }, rules);
    expect(laneCompleteMiss.outcome).toBe("refused");
    expect(laneCompleteMiss.refused.join("\n")).toMatch(/Agent trailer/i);

    // 5. End-to-end main() on 503 posts pending with pulls/500/commits and 503 in description.
    await withMockGitHub(
      (req, url) => {
        if (url.pathname.endsWith("/pulls/500")) return Response.json(outsidePull);
        if (url.pathname.endsWith("/pulls/500/commits")) {
          return Response.json({ message: "Service Unavailable" }, { status: 503 });
        }
        return defaultMockHandler({
          pullResponses: () => Response.json({ ...clone(fixture.pull), body: "Carries #500" }),
          commitsResponse: () => Response.json([outsideCommit, teamCommit]),
          commentsOverride: fastComments,
          filesResponse: () => Response.json([{ filename: "docs/note.md" }]),
          reviewsResponse: () => Response.json([]),
        })(req, url);
      },
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string })?.state).toBe("pending");
        expect((post?.body as { description?: string })?.description).toContain("pulls/500/commits");
        expect((post?.body as { description?: string })?.description).toContain("503");
      },
    );
  });

  test("F9d4. carrying a known team-authored commit by SHA from an outside PR keeps the two-lab floor and waits on unreadable carry evidence", async () => {
    const teamPinCommit = {
      sha: "7".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "floor" },
      committer: { login: "floor" },
      commit: { message: "chore(pins): refresh carried pin\n\nAgent: DeepSeek V4.1 Flash · builder" },
    };
    const outsidePull = {
      number: 500,
      state: "closed",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "fix", sha: teamPinCommit.sha, repo: { full_name: "alice-contributor/material" } },
      commits: 1,
    };
    const fastComments = clone(fixture.comments).map((comment: { body: string }, index: number) =>
      index === 0 ? { ...comment, body: comment.body.replace("Lane: core", "Lane: fast") } : comment,
    );
    const readCarried = async (number: number) =>
      number === 500 ? { pull: outsidePull, commits: [{ sha: teamPinCommit.sha }] } : null;

    // 1. One non-author approval on fast lane MUST wait (two-lab floor applies to carried team-authored pin).
    const oneSign = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [teamPinCommit],
      comments: fastComments.slice(0, 2),
      reviews: [],
      readCarriedPull: readCarried,
    }));
    expect(oneSign.ok).toBe(false);
    expect(oneSign.pending).toBe(true);
    expect(oneSign.refused).toEqual([]);
    expect(oneSign.authorLabs).toEqual(["deepseek"]);
    expect(oneSign.missing.join("\n")).toMatch(/cross-lab signatures at head \(fast lane\): need 2 distinct lab\(s\), have 1/);

    // 2. Two distinct non-author approvals on fast lane pass.
    const twoSigns = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [teamPinCommit],
      comments: fastComments,
      reviews: [],
      readCarriedPull: readCarried,
    }));
    expect(twoSigns.ok, twoSigns.gaps.join("\n")).toBe(true);
    expect(twoSigns.reviewerLabs).toEqual(["google", "xai"]);

    // 3. decideLane agrees: one approval waits for 2 distinct labs; two pass.
    const laneBase = {
      format: APPROVAL_SNAPSHOT_FORMAT as typeof APPROVAL_SNAPSHOT_FORMAT,
      rulesRevision: rules.source.commit,
      head: fixture.head,
      reviews: [],
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      commits: [teamPinCommit],
      carriedNumbers: [500],
      carriedPulls: { "500": { pull: outsidePull, commits: [{ sha: teamPinCommit.sha }] } },
      hasCarriedPullReader: true,
    };
    const laneOne = decideLane({ ...laneBase, comments: fastComments.slice(1, 2) }, rules);
    expect(laneOne.outcome).toBe("waiting");
    expect(laneOne.refused).toEqual([]);
    expect(laneOne.missing.join("\n")).toContain("need 2 distinct lab(s)");
    const laneTwo = decideLane({ ...laneBase, comments: fastComments.slice(1) }, rules);
    expect(laneTwo.outcome).toBe("pass");

    // 4. Unreadable carry evidence (missing reader, transient 503, truncated list) waits even with 1 approval.
    const noReader = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [teamPinCommit],
      comments: fastComments.slice(0, 2),
      reviews: [],
    }));
    expect(noReader.ok).toBe(false);
    expect(noReader.pending).toBe(true);
    expect(noReader.refused).toEqual([]);
    expect(noReader.missing.join("\n")).toContain("pulls/500");

    const transient = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [teamPinCommit],
      comments: fastComments.slice(0, 2),
      reviews: [],
      readCarriedPull: async () => {
        throw new TransientEvidenceReadError("carried PR #500 (pulls/500/commits) page 1 returned 503");
      },
    }));
    expect(transient.ok).toBe(false);
    expect(transient.pending).toBe(true);
    expect(transient.refused).toEqual([]);
    expect(transient.missing.join("\n")).toContain("pulls/500/commits");

    const truncated = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [teamPinCommit],
      comments: fastComments.slice(0, 2),
      reviews: [],
      readCarriedPull: async () => ({
        pull: { ...outsidePull, commits: 5 },
        commits: [{ sha: "1".repeat(40) }],
      }),
    }));
    expect(truncated.ok).toBe(false);
    expect(truncated.pending).toBe(true);
    expect(truncated.refused).toEqual([]);
    expect(truncated.missing.join("\n")).toContain("pulls/500/commits");

    // 5. Team-authored commit with unknown trailer is still barred from carried outside exceptions and refuses.
    const badTeamCarried = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [{ ...teamPinCommit, commit: { message: "chore(pins): bad\n\nAgent: Unknown Model · builder" } }],
      comments: fastComments,
      reviews: [],
      readCarriedPull: readCarried,
    }));
    expect(badTeamCarried.ok).toBe(false);
    expect(badTeamCarried.pending).toBe(false);
    expect(badTeamCarried.refused.join("\n")).toMatch(/unrecognized Agent trailer/i);
  });

  test("F9e. loads closingIssuesReferences only for open outside PRs and fails closed on GraphQL errors", async () => {
    const openOutside = {
      number: 500,
      state: "open",
      body: "",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "fix-sidebar", sha: "8".repeat(40), repo: { full_name: "alice-contributor/material" } },
    };
    const openInternal = {
      number: 501,
      state: "open",
      body: "",
      user: { login: "floor", type: "User" },
      author_association: "MEMBER",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "chore/internal", sha: "9".repeat(40), repo: { full_name: rules.repository } },
    };
    const queriedNumbers: number[] = [];

    // 1. Sidebar-only link on open outside PR #500 blocks our PR fixing #7; internal PR #501 is never queried.
    await withMockGitHub(
      (req, url, calls) => {
        if (url.pathname === "/graphql") {
          const body = calls.at(-1)?.body as { query?: string; variables?: { number?: number } } | undefined;
          if (body?.query?.includes("closingIssuesReferences")) {
            queriedNumbers.push(Number(body.variables?.number));
            return Response.json({
              data: {
                repository: {
                  pullRequest: {
                    closingIssuesReferences: {
                      nodes: [{ number: 7, repository: { nameWithOwner: rules.repository } }],
                    },
                  },
                },
              },
            });
          }
        }
        if (url.pathname.endsWith("/issues/7")) {
          return Response.json({ number: 7, state: "open", labels: [{ name: "outside/claimed" }] });
        }
        return defaultMockHandler({
          pullResponses: () => Response.json({ ...clone(fixture.pull), body: "Fixes #7" }),
          openPullsResponse: () => Response.json([clone(fixture.pull), openOutside, openInternal]),
        })(req, url);
      },
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        expect(queriedNumbers).toEqual([500]);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string; description?: string })?.state).toBe("failure");
        expect((post?.body as { description?: string })?.description).toContain("#500");
        expect((post?.body as { description?: string })?.description).toContain("comment or push to check again");
      },
    );

    // 2. A pull request number in our title like (#2353) is ignored when GET issues/2353 reports pull_request.
    await withMockGitHub(
      (req, url) => {
        if (url.pathname.endsWith("/issues/2353")) {
          return Response.json({ number: 2353, state: "closed", pull_request: {} });
        }
        return defaultMockHandler({
          pullResponses: () => Response.json({ ...clone(fixture.pull), title: "fix(chip): cherry-pick guard (#2353)", body: "" }),
          openPullsResponse: () => Response.json([clone(fixture.pull), { ...openOutside, body: "Fixes #2353" }]),
        })(req, url);
      },
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string })?.state).toBe("success");
      },
    );

    // 3. GraphQL failure reading closingIssuesReferences fails closed with pending, never silently empty.
    let attempts = 0;
    await withMockGitHub(
      (req, url, calls) => {
        if (url.pathname === "/graphql") {
          const body = calls.at(-1)?.body as { query?: string } | undefined;
          if (body?.query?.includes("closingIssuesReferences")) {
            attempts++;
            return Response.json({ message: "Service Unavailable" }, { status: 503 });
          }
        }
        if (url.pathname.endsWith("/issues/7")) {
          return Response.json({ number: 7, state: "open", labels: [{ name: "outside/claimed" }] });
        }
        return defaultMockHandler({
          pullResponses: () => Response.json({ ...clone(fixture.pull), body: "Fixes #7" }),
          openPullsResponse: () => Response.json([clone(fixture.pull), openOutside]),
        })(req, url);
      },
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        expect(attempts).toBe(3);
        const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
        expect((post?.body as { state?: string; description?: string })?.state).toBe("pending");
        expect((post?.body as { description?: string })?.description).toMatch(/503/);
      },
    );
  });

  test("F10. reconciles the remaining PR on merge-evidence when a sibling sharing its SHA closes or moves away", async () => {
    const siblingClosedPull = {
      ...clone(fixture.pull),
      number: 9999,
      state: "closed",
      head: { sha: fixture.head, ref: "fix/sibling", repo: { full_name: rules.repository } },
      base: { ...clone(fixture.pull.base), repo: { full_name: rules.repository } },
    };
    const remainingOpenPull = {
      ...clone(fixture.pull),
      head: { sha: fixture.head, ref: "fix/main-pr", repo: { full_name: rules.repository } },
      base: { ...clone(fixture.pull.base), repo: { full_name: rules.repository } },
    };
    const dir = mkdtempSync(join(tmpdir(), "merge-evidence-depart-"));
    const closeEventPath = join(dir, "close-event.json");
    writeFileSync(closeEventPath, JSON.stringify({
      workflow_run: {
        event: "pull_request",
        path: ".github/workflows/pr-policy-signal.yml",
        conclusion: "success",
        repository: { full_name: rules.repository },
        head_repository: { id: 1, full_name: rules.repository },
        head_branch: "fix/sibling",
        head_sha: fixture.head,
        pull_requests: [{ number: 9999 }],
      },
    }));
    try {
      await withMockGitHub(
        (req, url) => {
          if (url.pathname.endsWith("/pulls/9999")) return Response.json(siblingClosedPull);
          if (url.pathname.endsWith(`/pulls/${fixture.pull.number}`)) return Response.json(remainingOpenPull);
          if (url.pathname.endsWith("/pulls") && url.searchParams.get("state") === "open") {
            return Response.json([remainingOpenPull]);
          }
          return defaultMockHandler()(req, url);
        },
        async (env, calls) => {
          const code = await main({ ...env, GITHUB_EVENT_NAME: "workflow_run", GITHUB_EVENT_PATH: closeEventPath });
          expect(code).toBe(0);
          const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
          expect((post?.body as { state?: string })?.state).toBe("success");
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("F11. wakes merge-evidence when outside-PR CI completes and publishes success on the fork head", async () => {
    const outsidePull = {
      ...clone(fixture.pull),
      author_association: "FIRST_TIME_CONTRIBUTOR",
      user: { login: "alice-contributor", type: "User" },
      base: { ...clone(fixture.pull.base), repo: { full_name: rules.repository } },
      head: { sha: fixture.head, ref: "fix/typo", repo: { id: 777, full_name: "alice-contributor/material", fork: true } },
    };
    const outsideCommit = {
      sha: fixture.head,
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "alice-contributor" },
      committer: { login: "alice-contributor" },
      commit: { message: "fix(button): fix typo in aria label" },
    };
    const matchingForkCiRun = {
      ...clone(fixture.runs["12345678"]),
      event: "pull_request",
      path: ".github/workflows/ci.yml",
      head_branch: "fix/typo",
      head_repository: { id: 777, full_name: "alice-contributor/material" },
      pull_requests: [],
    };
    const ciJobs = [
      ...fixture.jobs["12345678"],
      { name: "changes", conclusion: "success" },
      { name: "ci-ok", conclusion: "success" },
    ];
    const dir = mkdtempSync(join(tmpdir(), "merge-evidence-ci-wake-"));
    const ciEventPath = join(dir, "ci-event.json");
    writeFileSync(ciEventPath, JSON.stringify({
      workflow_run: {
        event: "pull_request",
        path: ".github/workflows/ci.yml",
        conclusion: "success",
        repository: { full_name: rules.repository },
        head_repository: { full_name: "alice-contributor/material" },
        head_branch: "fix/typo",
        head_sha: fixture.head,
        pull_requests: [],
      },
    }));
    try {
      await withMockGitHub(
        (req, url) => {
          if (url.pathname.endsWith(`/pulls/${outsidePull.number}`)) return Response.json(outsidePull);
          if (url.pathname.endsWith("/pulls") && url.searchParams.get("state") === "open") return Response.json([outsidePull]);
          if (url.pathname.endsWith(`/pulls/${outsidePull.number}/commits`)) return Response.json([outsideCommit]);
          if (url.pathname.endsWith("/actions/workflows/ci.yml/runs")) return Response.json({ workflow_runs: [matchingForkCiRun] });
          if (url.pathname.includes("/actions/runs/12345678/jobs")) return Response.json({ total_count: ciJobs.length, jobs: ciJobs });
          return defaultMockHandler()(req, url);
        },
        async (env, calls) => {
          const code = await main({ ...env, GITHUB_EVENT_NAME: "workflow_run", GITHUB_EVENT_PATH: ciEventPath });
          expect(code).toBe(0);
          const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
          expect((post?.body as { state?: string })?.state).toBe("success");
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("F12. documents fork signal/comment concurrency split and skips stale publish when pull.updated_at advances", async () => {
    const workflow = readFileSync(resolve(root, ".github/workflows/merge-evidence.yml"), "utf8");
    expect(workflow).toMatch(/issue_comment/i);
    expect(workflow).toMatch(/updated_at/i);

    let pullGets = 0;
    await withMockGitHub(
      defaultMockHandler({
        pullResponses: () => {
          pullGets++;
          return Response.json({
            ...clone(fixture.pull),
            updated_at: pullGets === 1 ? "2026-12-20T22:00:00Z" : "2026-12-20T22:00:05Z",
          });
        },
      }),
      async (env, calls) => {
        const code = await main(env);
        expect(code).toBe(0);
        expect(pullGets).toBe(2);
        expect(calls.some(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`))).toBe(false);
      },
    );
  });

  test("F13. release-bot PRs from this repo on RELEASE_BOT_BRANCH are internal (never outside): #2018 at 054f86048 before signs fails; release/3.22.0 needs signs without 'author lab unknown'; fork PR with same branch name stays outside", async () => {
    const head2018 = "054f86048ff6309fbda8c9dcf4f092f56200f66f";
    const next2018 = "8ee4554415c240babd54e1cbe169b77a0b8a17dc";
    const main2018 = "d4b82d2ef9ef6b39ba6eeee9b052638f420fd20b";
    const greenPrCiRun = {
      id: 50769405699,
      name: "CI",
      path: ".github/workflows/ci.yml",
      event: "pull_request",
      head_sha: head2018,
      head_branch: "forward-merge/v3.21.1",
      head_repository: { id: 1, full_name: rules.repository },
      pull_requests: [{ number: 2018 }],
      status: "completed",
      conclusion: "success",
    };
    const ciJobs = [
      { name: "changes", conclusion: "success" },
      { name: "build", conclusion: "success" },
      { name: "package", conclusion: "success" },
      { name: "browser (host-01)", conclusion: "success" },
      { name: "comparator (material-elements)", conclusion: "success" },
      { name: "ci-ok", conclusion: "success" },
    ];
    const gateLogFor = (head: string, next: string) =>
      gateLog(body =>
        body
          .replaceAll(fixture.head, head)
          .replaceAll("c3d4e5f60718293a4b5c6d7e8f90123456789012", next)
          .replaceAll("Full CI: 12345678", "Full CI: 50769405699"),
      );

    // 1. #2018 at 054f86048 before its signs: github-actions[bot] with author_association=CONTRIBUTOR
    //    and a green pull_request CI run + human gate log, NO reviewer signatures -> must FAIL!
    const ev2018Unsigned = await verifyEvidence({
      rules,
      head: head2018,
      pull: {
        number: 2018,
        state: "open",
        draft: false,
        author_association: "CONTRIBUTOR",
        user: { login: "github-actions[bot]", type: "Bot" },
        base: { ref: "next", sha: next2018 },
        head: { ref: "forward-merge/v3.21.1", sha: head2018, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: next2018,
      changedFiles: ["package.json", "CHANGELOG.md", "src/styles/fab.scss"],
      commits: [
        {
          sha: "7981e5ab0660e5648fb2d0589118b4b0b3ec984f",
          parents: [{ sha: "fa5b0812358fa37c8e65cd16836456e4820bb505" }],
          author: { login: "floor" },
          commit: {
            message: "chore(release): new head for a complete 3.21.1 gate log\n\nAgent: DeepSeek V4.1 Flash · implementer",
            verification: { verified: false, reason: "unsigned", signature: null },
          },
        },
        {
          sha: head2018,
          parents: [{ sha: next2018 }, { sha: main2018 }],
          author: { login: "floor" },
          commit: {
            message: "chore(release): forward-merge v3.21.1 from main into next\n\nAgent: DeepSeek V4.1 Flash · implementer",
            verification: { verified: false, reason: "unsigned", signature: null },
          },
        },
      ],
      comments: [
        {
          id: 1,
          author_association: "OWNER",
          user: { login: "floor" },
          body: gateLogFor(head2018, next2018),
          created_at: "2026-12-21T09:20:00Z",
        },
      ],
      reviews: [],
      headRuns: [greenPrCiRun],
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => greenPrCiRun,
      runJobs: () => ciJobs,
    });
    expect(ev2018Unsigned.ok).toBe(false);
    expect(ev2018Unsigned.gaps.join("\n")).toMatch(/cross-lab signatures at head/i);

    // 2. Release-bot release/3.22.0 PR into main with only a verified bot commit:
    //    must require signatures and must NOT raise 'author lab unknown'.
    const head3220 = "abcdef0123456789abcdef0123456789abcdef01";
    const mainTip = "1111111111111111111111111111111111111111";
    const releaseCiRun = { ...greenPrCiRun, head_sha: head3220, head_branch: "release/3.22.0", pull_requests: [{ number: 2099 }] };
    const releaseInput: EvidenceInput = {
      rules,
      head: head3220,
      pull: {
        number: 2099,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "CONTRIBUTOR",
        user: { login: "github-actions[bot]", type: "Bot" },
        base: { ref: "main", sha: mainTip },
        head: { ref: "release/3.22.0", sha: head3220, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: mainTip,
      changedFiles: ["package.json", "CHANGELOG.md"],
      commits: [
        {
          sha: head3220,
          parents: [{ sha: mainTip }],
          author: { login: "github-actions[bot]", type: "Bot" },
          committer: { login: "web-flow", type: "User" },
          commit: {
            message: "release: bump material to 3.22.0\n\nAgent: GitHub Actions · release-prepare",
            verification: { verified: true, reason: "valid", signature: "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----" },
          },
        },
      ],
      comments: [
        {
          id: 2,
          author_association: "OWNER",
          user: { login: "floor" },
          body: gateLogFor(head3220, mainTip),
          created_at: "2026-12-21T09:20:00Z",
        },
      ],
      reviews: [],
      readReleaseAssociations: () => [],
      readReleaseFiles: () => [{ filename: "CHANGELOG.md" }],
      headRuns: [releaseCiRun],
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => releaseCiRun,
      runJobs: () => ciJobs,
      expectedJobs: [],
      requireFullGroups: false,
    };
    const evReleaseUnsigned = await verifyEvidence(releaseInput);
    expect(evReleaseUnsigned.ok).toBe(false);
    expect(evReleaseUnsigned.gaps.join("\n")).toMatch(/cross-lab signatures at head/i);
    expect(evReleaseUnsigned.gaps.join("\n")).not.toMatch(/author lab unknown/i);
    expect(evReleaseUnsigned.gaps.join("\n")).not.toMatch(/gate log signature lab/i);

    const evReleaseSigned = await verifyEvidence({
      ...releaseInput,
      comments: [
        ...releaseInput.comments,
        {
          id: 3,
          author_association: "OWNER",
          user: { login: "floor" },
          body: `Approve at ${head3220}\n\n**Agent:** Grok 4.7 · reviewer`,
          created_at: "2026-12-21T09:21:00Z",
        },
        {
          id: 4,
          author_association: "OWNER",
          user: { login: "floor" },
          body: `Approve at ${head3220}\n\n**Agent:** Mistral Large 3 · reviewer`,
          created_at: "2026-12-21T09:22:00Z",
        },
      ],
    });
    expect(evReleaseSigned.ok, evReleaseSigned.gaps.join("\n")).toBe(true);

    // 2b. Human-signed commit spoofing bot author email (committer=floor) is REFUSED by shared isVerifiedReleaseBotCommit
    const evSpoofedCommitter = await verifyEvidence({
      ...releaseInput,
      commits: [
        {
          ...releaseInput.commits[0]!,
          committer: { login: "floor", type: "User" },
        },
      ],
    });
    expect(evSpoofedCommitter.ok).toBe(false);
    expect(evSpoofedCommitter.gaps.join("\n")).toMatch(/unrecognized Agent trailer/i);

    // 3. Fork PR with the same branch name stays outside (passes with green pull_request CI run, no internal gate log).
    const forkCiRun = {
      ...greenPrCiRun,
      head_repository: { id: 2, full_name: "contributor/material" },
      pull_requests: [{ number: 2100 }],
    };
    const evFork = await verifyEvidence({
      rules,
      head: head2018,
      pull: {
        number: 2100,
        state: "open",
        draft: false,
        author_association: "CONTRIBUTOR",
        user: { login: "github-actions[bot]", type: "Bot" },
        base: { ref: "next", sha: next2018 },
        head: { ref: "forward-merge/v3.21.1", sha: head2018, repo: { id: 2, full_name: "contributor/material" } },
      },
      branchTip: next2018,
      changedFiles: ["README.md"],
      commits: [
        {
          sha: head2018,
          parents: [{ sha: next2018 }],
          author: { login: "contributor" },
          commit: { message: "docs: fork tweak" },
        },
      ],
      comments: [],
      reviews: [],
      headRuns: [forkCiRun],
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => forkCiRun,
      runJobs: () => ciJobs,
    });
    expect(evFork.ok, evFork.gaps.join("\n")).toBe(true);
  });

  test("F14. real PR #2008 comment 7898169028 at a10530dbc (46 rows) goes red on short gate log coverage", async () => {
    const head3210 = "a10530dbc9546524594c68879570a84a04fa9bce";
    const next3210 = "3295ce3d48b4b8a8d5dad8f1f2bd93239f719d8a";
    const realComment7898169028 = readFileSync(
      resolve(root, "test/scripts/fixtures/merge-evidence/comment-7898169028.md"),
      "utf8",
    );
    const fullCiRun = {
      id: 50702944259,
      name: "CI",
      path: ".github/workflows/ci.yml",
      event: "pull_request",
      head_sha: head3210,
      head_branch: "release/3.21.0",
      status: "completed",
      conclusion: "success",
    };
    const ciJobs = [
      { name: "static", conclusion: "success" },
      { name: "build", conclusion: "success" },
      { name: "package", conclusion: "success" },
      { name: "browser (host-01)", conclusion: "success" },
      { name: "comparator (material-elements)", conclusion: "success" },
      { name: "ci-ok", conclusion: "success" },
    ];
    // Real scoped patch CI run into main: comparators are skipped because full=false; ci-ok accepts the skip.
    const scopedPatchCiJobs = [
      { name: "static", conclusion: "success" },
      { name: "build", conclusion: "success" },
      { name: "package", conclusion: "success" },
      { name: "browser (host-01)", conclusion: "success" },
      { name: "comparator (material-elements)", conclusion: "skipped" },
      { name: "ci-ok", conclusion: "success" },
    ];
    const ev = await verifyEvidence({
      rules,
      head: head3210,
      pull: {
        number: 2008,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: next3210 },
        head: { ref: "release/3.21.0", sha: head3210, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: next3210,
      changedFiles: ["package.json", "CHANGELOG.md", "README.md"],
      commits: [
        {
          sha: head3210,
          parents: [{ sha: next3210 }],
          author: { login: "floor" },
          commit: { message: "release: 3.21.0\n\nAgent: Gemini Neon 4 · reviewer" },
        },
      ],
      comments: [
        {
          id: 7898169028,
          author_association: "OWNER",
          user: { login: "floor" },
          body: realComment7898169028,
          created_at: "2026-12-21T00:40:00Z",
        },
        {
          id: 1,
          author_association: "OWNER",
          user: { login: "floor" },
          body: `Approve at ${head3210}\n\n**Agent:** Grok 4.7 · reviewer`,
          created_at: "2026-12-21T00:45:00Z",
        },
        {
          id: 2,
          author_association: "OWNER",
          user: { login: "floor" },
          body: `Approve at ${head3210}\n\n**Agent:** Mistral Large 4 · reviewer`,
          created_at: "2026-12-21T00:46:00Z",
        },
      ],
      reviews: [],
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => fullCiRun,
      runJobs: () => ciJobs,
    });
    expect(ev.ok).toBe(false);
    expect(ev.gaps.join("\n")).toMatch(/missing guard-checks pick/i);
    // Comment 7898169028 only had the 34-check core set, missing the 39 full-group browser checks (e.g. timepicker-dial-targets:check)
    expect(ev.gaps.join("\n")).toMatch(/timepicker-dial-targets:check/);
  });

  test("F15. main release PRs use release-scope.ts: patch and minor require full groups, docs passes with static rows only, unreadable version fails closed to full groups", async () => {
    const baseMain = "b03d023a90000000000000000000000000000000";
    const patchHead = "73b15bbe70000000000000000000000000000000";
    const docsHead = "c1d2e3f400000000000000000000000000000000";
    const ciRunFor = (sha: string, branch: string) => ({
      id: 50725000000,
      name: "CI",
      path: ".github/workflows/ci.yml",
      event: "pull_request",
      head_sha: sha,
      head_branch: branch,
      status: "completed",
      conclusion: "success",
    });
    const ciJobs = [
      { name: "static", conclusion: "success" },
      { name: "build", conclusion: "success" },
      { name: "package", conclusion: "success" },
      { name: "browser (host-01)", conclusion: "success" },
      { name: "comparator (material-elements)", conclusion: "success" },
      { name: "ci-ok", conclusion: "success" },
    ];
    // Real scoped patch CI run into main: comparators are skipped because full=false; ci-ok accepts the skip.
    const scopedPatchCiJobs = [
      { name: "static", conclusion: "success" },
      { name: "build", conclusion: "success" },
      { name: "package", conclusion: "success" },
      { name: "browser (host-01)", conclusion: "success" },
      { name: "comparator (material-elements)", conclusion: "skipped" },
      { name: "ci-ok", conclusion: "success" },
    ];
    const signsFor = (sha: string) => [
      {
        id: 101,
        author_association: "OWNER",
        user: { login: "floor" },
        body: `Approve at ${sha}\n\n**Agent:** Grok 4.7 · reviewer`,
        created_at: "2026-12-21T03:00:00Z",
      },
      {
        id: 102,
        author_association: "OWNER",
        user: { login: "floor" },
        body: `Approve at ${sha}\n\n**Agent:** Mistral Large 4 · reviewer`,
        created_at: "2026-12-21T03:01:00Z",
      },
    ];

    // 1. Patch release (3.21.0 -> 3.21.1) touching src/styles/components/_fab.scss:
    // a short log without full GROUPS -> REFUSED; the full GROUPS log -> PASS
    const patchLog = [
      "<!-- material-gate-log v1 -->",
      "Gate log v1",
      "",
      `Head: ${patchHead}`,
      `Next: ${baseMain}`,
      "Lane: core",
      "Full CI: 50725000000",
      "",
      "| Gate | Command | Result | Time (s) |",
      "| --- | --- | --- | ---: |",
      "| build | `bun run build` | pass | 4 |",
      "| static | `bun run lint` | pass | 2 |",
      "| static | `bun run ts:check` | pass | 2 |",
      "| static | `bun run test:naming` | pass | 1 |",
      "| static | `bun run test:types` | pass | 3 |",
      "| package | `bun run tooling:check` | pass | 1 |",
      "| package | `bun run size:check` | pass | 2 |",
      "| static | `bun run ids:check` | pass | 1 |",
      "| static | `bun run public-names:check` | pass | 1 |",
      "| static | `bun run prefix:check` | pass | 1 |",
      `| static | \`CHANGELOG_BASE=${baseMain} CHANGELOG_BASE_REF=main CHANGELOG_HEAD=${patchHead} bun run changelog:check\` | pass | 1 |`,
      "| tests | `bun test --isolate test/build` | pass | 5 |",
      "| tests | `bun test --isolate test/styles` | pass | 4 |",
      "| package | `bun run styles-package:check` | pass | 2 |",
      "| package | `bun run combined-stylesheet-pins:check` | pass | 2 |",
      "| browser | `bun run forced-colors-edges:check` | n/a: covered by Full CI 50725000000 | 0 |",
      "",
      "Engines: chromium",
      "Size: +12 B vs v3.21.0",
      "Result: pass",
      "Total: 32 s",
      "",
      "**Agent:** Gemini Neon 4 · reviewer",
    ].join("\n");

    const reviewedReleaseCommit = (sha: string) => {
      const source = {
        number: 2012, merged: true, merge_commit_sha: sha, commits: 1,
        base: { sha: baseMain, repo: { full_name: rules.repository } }, head: { sha },
      };
      return {
        readReleaseAssociations: () => [source],
        readReleasePull: () => ({ pull: source, commits: [{ sha, commit: { message: "fix: reviewed\n\nAgent: Gemini Neon 4 · reviewer" } }] }),
      };
    };
    const patchEv = await verifyEvidence({
      rules,
      head: patchHead,
      ...reviewedReleaseCommit(patchHead),
      pull: {
        number: 2013,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: baseMain },
        head: { ref: "release/3.21.1", sha: patchHead, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: baseMain,
      changedFiles: ["package.json", "CHANGELOG.md", "src/styles/components/_fab.scss"],
      commits: [{
        sha: patchHead,
        parents: [{ sha: baseMain }],
        author: { login: "floor" },
        commit: { message: "chore(release): 3.21.1\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 100, author_association: "OWNER", user: { login: "floor" }, body: patchLog, created_at: "2026-12-21T02:55:00Z" },
        ...signsFor(patchHead),
      ],
      reviews: [],
      readPackageJson: (ref) => ref === baseMain
        ? releasePackage("3.21.0")
        : releasePackage("3.21.1"),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => ciRunFor(patchHead, "release/3.21.1"),
      runJobs: () => scopedPatchCiJobs,
    });
    expect(patchEv.ok).toBe(false);
    expect(patchEv.gaps.join("\n")).toMatch(/timepicker-dial-targets:check/);

    const fullPatchLog = fullReleaseLog({
      base: baseMain,
      head: patchHead,
      changedFiles: ["package.json", "CHANGELOG.md", "src/styles/components/_fab.scss"],
      lane: "core",
      fullCi: "50725000000",
    });
    const fullPatchEv = await verifyEvidence({
      rules,
      head: patchHead,
      ...reviewedReleaseCommit(patchHead),
      pull: {
        number: 2013,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: baseMain },
        head: { ref: "release/3.21.1", sha: patchHead, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: baseMain,
      changedFiles: ["package.json", "CHANGELOG.md", "src/styles/components/_fab.scss"],
      commits: [{
        sha: patchHead,
        parents: [{ sha: baseMain }],
        author: { login: "floor" },
        commit: { message: "chore(release): 3.21.1\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 100, author_association: "OWNER", user: { login: "floor" }, body: fullPatchLog, created_at: "2026-12-21T02:55:00Z" },
        ...signsFor(patchHead),
      ],
      reviews: [],
      readPackageJson: (ref) => ref === baseMain
        ? releasePackage("3.21.0")
        : releasePackage("3.21.1"),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => ciRunFor(patchHead, "release/3.21.1"),
      runJobs: () => scopedPatchCiJobs,
    });
    expect(fullPatchEv.ok, fullPatchEv.gaps.join("\n")).toBe(true);

    // headScripts is passed to gate-log: a check absent from the head scripts
    // is not required, while the same log checked against a full head script
    // map fails for the absent row.
    const omittedCheck = "timepicker-dial-targets:check";
    const headScriptsWithoutCheck = { ...PACKAGE_SCRIPTS };
    delete headScriptsWithoutCheck[omittedCheck];
    const patchLogWithoutCheck = fullReleaseLog({
      base: baseMain,
      head: patchHead,
      changedFiles: ["package.json", "CHANGELOG.md", "src/styles/components/_fab.scss"],
      lane: "core",
      fullCi: "50725000000",
      scripts: headScriptsWithoutCheck,
    });
    const patchEvidenceWithScripts = (scripts: Record<string, string>) => verifyEvidence({
      rules,
      head: patchHead,
      ...reviewedReleaseCommit(patchHead),
      pull: {
        number: 2013,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: baseMain },
        head: { ref: "release/3.21.1", sha: patchHead, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: baseMain,
      changedFiles: ["package.json", "CHANGELOG.md", "src/styles/components/_fab.scss"],
      commits: [{
        sha: patchHead,
        parents: [{ sha: baseMain }],
        author: { login: "floor" },
        commit: { message: "chore(release): 3.21.1\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 100, author_association: "OWNER", user: { login: "floor" }, body: patchLogWithoutCheck, created_at: "2026-12-21T02:55:00Z" },
        ...signsFor(patchHead),
      ],
      reviews: [],
      readPackageJson: (ref) => ref === baseMain
        ? releasePackage("3.21.0", scripts)
        : releasePackage("3.21.1", scripts),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => ciRunFor(patchHead, "release/3.21.1"),
      runJobs: () => scopedPatchCiJobs,
    });
    const withoutScript = await patchEvidenceWithScripts(headScriptsWithoutCheck);
    expect(withoutScript.ok, withoutScript.gaps.join("\n")).toBe(true);
    const withScript = await patchEvidenceWithScripts(PACKAGE_SCRIPTS);
    expect(withScript.ok).toBe(false);
    expect(withScript.gaps.join("\n")).toContain(omittedCheck);

    // 2. Docs-only patch release (3.21.1 -> 3.21.2): ONLY static rows -> PASS
    const docsLog = [
      "<!-- material-gate-log v1 -->",
      "Gate log v1",
      "",
      `Head: ${docsHead}`,
      `Next: ${baseMain}`,
      "Lane: core",
      "",
      "| Gate | Command | Result | Time (s) |",
      "| --- | --- | --- | ---: |",
      "| static | `bun run lint` | pass | 2 |",
      "| static | `bun run ts:check` | pass | 2 |",
      "| static | `bun run test:naming` | pass | 1 |",
      "| static | `bun run test:types` | pass | 3 |",
      "| static | `bun run ids:check` | pass | 1 |",
      "| static | `bun run public-names:check` | pass | 1 |",
      "| static | `bun run prefix:check` | pass | 1 |",
      `| static | \`CHANGELOG_BASE=${baseMain} CHANGELOG_BASE_REF=main CHANGELOG_HEAD=${docsHead} bun run changelog:check\` | pass | 1 |`,
      "",
      "Engines: none",
      "Size: 0 B (docs only)",
      "Result: pass",
      "Total: 12 s",
      "",
      "**Agent:** Gemini Neon 4 · reviewer",
    ].join("\n");

    const docsEv = await verifyEvidence({
      rules,
      head: docsHead,
      ...reviewedReleaseCommit(docsHead),
      pull: {
        number: 2040,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: baseMain },
        head: { ref: "release/3.21.2", sha: docsHead, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: baseMain,
      changedFiles: ["package.json", "CHANGELOG.md", "docs/guide.md"],
      commits: [{
        sha: docsHead,
        parents: [{ sha: baseMain }],
        author: { login: "floor" },
        commit: { message: "chore(release): 3.21.2\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 200, author_association: "OWNER", user: { login: "floor" }, body: docsLog, created_at: "2026-12-21T03:10:00Z" },
        ...signsFor(docsHead),
      ],
      reviews: [],
      readPackageJson: (ref) => ref === baseMain
        ? releasePackage("3.21.1")
        : releasePackage("3.21.2"),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => null,
      runJobs: () => null,
    });
    expect(docsEv.ok, docsEv.gaps.join("\n")).toBe(true);

    // 3. Unreadable package.json / version fails closed to minor (requires full groups)
    const unreadableEv = await verifyEvidence({
      rules,
      head: patchHead,
      ...reviewedReleaseCommit(patchHead),
      pull: {
        number: 2013,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: baseMain },
        head: { ref: "release/3.21.1", sha: patchHead, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: baseMain,
      changedFiles: ["package.json", "CHANGELOG.md", "src/styles/components/_fab.scss"],
      commits: [{
        sha: patchHead,
        parents: [{ sha: baseMain }],
        author: { login: "floor" },
        commit: { message: "chore(release): 3.21.1\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 100, author_association: "OWNER", user: { login: "floor" }, body: patchLog, created_at: "2026-12-21T02:55:00Z" },
        ...signsFor(patchHead),
      ],
      reviews: [],
      readPackageJson: () => null,
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => ciRunFor(patchHead, "release/3.21.1"),
      runJobs: () => ciJobs,
    });
    expect(unreadableEv.ok).toBe(false);
    expect(unreadableEv.gaps.join("\n")).toMatch(/timepicker-dial-targets:check/);

    // 4. Real 3.21.0 minor short log (comment 7898169028) stays red with 3.20.2 -> 3.21.0
    const realComment7898169028 = readFileSync(
      resolve(root, "test/scripts/fixtures/merge-evidence/comment-7898169028.md"),
      "utf8",
    );
    const head3210 = "a10530dbc9546524594c68879570a84a04fa9bce";
    const next3210 = "3295ce3d48b4b8a8d5dad8f1f2bd93239f719d8a";
    const minorEv = await verifyEvidence({
      rules,
      head: head3210,
      ...reviewedReleaseCommit(head3210),
      pull: {
        number: 2008,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: next3210 },
        head: { ref: "release/3.21.0", sha: head3210, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: next3210,
      changedFiles: ["package.json", "CHANGELOG.md", "README.md"],
      commits: [{
        sha: head3210,
        parents: [{ sha: next3210 }],
        author: { login: "floor" },
        commit: { message: "release: 3.21.0\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 7898169028, author_association: "OWNER", user: { login: "floor" }, body: realComment7898169028, created_at: "2026-12-21T00:40:00Z" },
        ...signsFor(head3210),
      ],
      reviews: [],
      readPackageJson: (ref) => ref === next3210
        ? releasePackage("3.20.2")
        : releasePackage("3.21.0"),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => ciRunFor(head3210, "release/3.21.0"),
      runJobs: () => ciJobs,
    });
    expect(minorEv.ok).toBe(false);
    expect(minorEv.gaps.join("\n")).toMatch(/timepicker-dial-targets:check/);

    const fullMinorLog = fullReleaseLog({
      base: next3210,
      head: head3210,
      changedFiles: ["package.json", "CHANGELOG.md", "README.md"],
      lane: "core",
      fullCi: "50725000000",
    });
    const fullMinorEv = await verifyEvidence({
      rules,
      head: head3210,
      ...reviewedReleaseCommit(head3210),
      pull: {
        number: 2008,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: next3210 },
        head: { ref: "release/3.21.0", sha: head3210, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: next3210,
      changedFiles: ["package.json", "CHANGELOG.md", "README.md"],
      commits: [{
        sha: head3210,
        parents: [{ sha: next3210 }],
        author: { login: "floor" },
        commit: { message: "release: 3.21.0\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 7898169028, author_association: "OWNER", user: { login: "floor" }, body: fullMinorLog, created_at: "2026-12-21T00:40:00Z" },
        ...signsFor(head3210),
      ],
      reviews: [],
      readPackageJson: (ref) => ref === next3210
        ? releasePackage("3.20.2")
        : releasePackage("3.21.0"),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => ciRunFor(head3210, "release/3.21.0"),
      runJobs: () => ciJobs,
    });
    expect(fullMinorEv.ok, fullMinorEv.gaps.join("\n")).toBe(true);

    // 5. Patch on src/components/button/button.ts (no style rows, no browser rows in expectedCoverageJobs):
    //    - without Full CI: <id> -> RED ('release PR into main names no green Full CI run at this head')
    //    - with green Full CI: <id> at exact head -> PASS
    //    - with Full CI: <id> at another head -> RED
    const buttonHead = "d4e5f60718293a4b5c6d7e8f9012345678901234";
    const buttonChangedFiles = ["package.json", "CHANGELOG.md", "src/components/button/button.ts"];
    const buttonLogWithoutFullCi = fullReleaseLog({
      base: baseMain,
      head: buttonHead,
      changedFiles: buttonChangedFiles,
      lane: "core",
    });
    const buttonLogWithFullCi = fullReleaseLog({
      base: baseMain,
      head: buttonHead,
      changedFiles: buttonChangedFiles,
      lane: "core",
      fullCi: "50725000000",
    });

    const runButtonPatch = (logBody: string, ciRun: ReturnType<typeof ciRunFor> | null) =>
      verifyEvidence({
        rules,
        head: buttonHead,
        ...reviewedReleaseCommit(buttonHead),
        pull: {
          number: 2041,
          commits: 1,
        state: "open",
          draft: false,
          author_association: "OWNER",
          user: { login: "floor" },
          base: { ref: "main", sha: baseMain },
          head: { ref: "release/3.21.2", sha: buttonHead, repo: { id: 1, full_name: rules.repository } },
        },
        branchTip: baseMain,
        changedFiles: ["package.json", "CHANGELOG.md", "src/components/button/button.ts"],
        commits: [{
          sha: buttonHead,
          parents: [{ sha: baseMain }],
          author: { login: "floor" },
          commit: { message: "chore(release): 3.21.2\n\nAgent: Gemini Neon 4 · reviewer" },
        }],
        comments: [
          { id: 300, author_association: "OWNER", user: { login: "floor" }, body: logBody, created_at: "2026-12-21T03:20:00Z" },
          ...signsFor(buttonHead),
        ],
        reviews: [],
        readPackageJson: (ref) => ref === baseMain
          ? releasePackage("3.21.1")
          : releasePackage("3.21.2"),
        compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
        run: () => ciRun,
        runJobs: () => scopedPatchCiJobs,
      });

    const buttonNoCi = await runButtonPatch(buttonLogWithoutFullCi, null);
    expect(buttonNoCi.ok).toBe(false);
    expect(buttonNoCi.gaps).toContain("release PR into main names no green Full CI run at this head");

    const buttonGreenCi = await runButtonPatch(buttonLogWithFullCi, ciRunFor(buttonHead, "release/3.21.2"));
    expect(buttonGreenCi.ok, buttonGreenCi.gaps.join("\n")).toBe(true);

    const buttonOtherHeadCi = await runButtonPatch(buttonLogWithFullCi, ciRunFor("f".repeat(40), "release/3.21.2"));
    expect(buttonOtherHeadCi.ok).toBe(false);
    expect(buttonOtherHeadCi.gaps).toContain("release PR into main names no green Full CI run at this head");

    // 6. Patch with red browser job or missing ci-ok -> RED; minor with skipped comparators -> RED
    const redBrowserPatch = await verifyEvidence({
      rules,
      head: buttonHead,
      ...reviewedReleaseCommit(buttonHead),
      pull: {
        number: 2041,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: baseMain },
        head: { ref: "release/3.21.2", sha: buttonHead, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: baseMain,
      changedFiles: ["package.json", "CHANGELOG.md", "src/components/button/button.ts"],
      commits: [{
        sha: buttonHead,
        parents: [{ sha: baseMain }],
        author: { login: "floor" },
        commit: { message: "chore(release): 3.21.2\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 300, author_association: "OWNER", user: { login: "floor" }, body: buttonLogWithFullCi, created_at: "2026-12-21T03:20:00Z" },
        ...signsFor(buttonHead),
      ],
      reviews: [],
      readPackageJson: (ref) => ref === baseMain
        ? releasePackage("3.21.1")
        : releasePackage("3.21.2"),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => ciRunFor(buttonHead, "release/3.21.2"),
      runJobs: () => [
        { name: "static", conclusion: "success" },
        { name: "build", conclusion: "success" },
        { name: "package", conclusion: "success" },
        { name: "browser (host-01)", conclusion: "failure" },
        { name: "comparator (material-elements)", conclusion: "skipped" },
        { name: "ci-ok", conclusion: "success" },
      ],
    });
    expect(redBrowserPatch.ok).toBe(false);
    expect(redBrowserPatch.gaps.join("\n")).toMatch(/browser: failure/);

    const missingCiOkPatch = await verifyEvidence({
      rules,
      head: buttonHead,
      ...reviewedReleaseCommit(buttonHead),
      pull: {
        number: 2041,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: baseMain },
        head: { ref: "release/3.21.2", sha: buttonHead, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: baseMain,
      changedFiles: ["package.json", "CHANGELOG.md", "src/components/button/button.ts"],
      commits: [{
        sha: buttonHead,
        parents: [{ sha: baseMain }],
        author: { login: "floor" },
        commit: { message: "chore(release): 3.21.2\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 300, author_association: "OWNER", user: { login: "floor" }, body: buttonLogWithFullCi, created_at: "2026-12-21T03:20:00Z" },
        ...signsFor(buttonHead),
      ],
      reviews: [],
      readPackageJson: (ref) => ref === baseMain
        ? releasePackage("3.21.1")
        : releasePackage("3.21.2"),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => ciRunFor(buttonHead, "release/3.21.2"),
      runJobs: () => scopedPatchCiJobs.filter(j => j.name !== "ci-ok"),
    });
    expect(missingCiOkPatch.ok).toBe(false);
    expect(missingCiOkPatch.gaps.join("\n")).toMatch(/ci-ok: missing/);

    const skippedCompMinor = await verifyEvidence({
      rules,
      head: buttonHead,
      ...reviewedReleaseCommit(buttonHead),
      pull: {
        number: 2042,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: baseMain },
        head: { ref: "release/3.22.0", sha: buttonHead, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: baseMain,
      changedFiles: ["package.json", "CHANGELOG.md"],
      commits: [{
        sha: buttonHead,
        parents: [{ sha: baseMain }],
        author: { login: "floor" },
        commit: { message: "chore(release): 3.22.0\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 300, author_association: "OWNER", user: { login: "floor" }, body: buttonLogWithFullCi, created_at: "2026-12-21T03:20:00Z" },
        ...signsFor(buttonHead),
      ],
      reviews: [],
      requireFullGroups: false,
      readPackageJson: (ref) => ref === baseMain
        ? releasePackage("3.21.1")
        : releasePackage("3.22.0"),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => ciRunFor(buttonHead, "release/3.22.0"),
      runJobs: () => scopedPatchCiJobs,
    });
    expect(skippedCompMinor.ok).toBe(false);
    expect(skippedCompMinor.gaps.join("\n")).toMatch(/comparator: skipped/);

    // 7. Docs-only log naming a docs CI run (static + ci-ok success, rest skipped) -> PASS
    const docsLogWithCi = docsLog.replace("Lane: core\n", "Lane: core\nFull CI: 50725000000\n");
    const docsWithCiEv = await verifyEvidence({
      rules,
      head: docsHead,
      ...reviewedReleaseCommit(docsHead),
      pull: {
        number: 2040,
        commits: 1,
        state: "open",
        draft: false,
        author_association: "OWNER",
        user: { login: "floor" },
        base: { ref: "main", sha: baseMain },
        head: { ref: "release/3.21.2", sha: docsHead, repo: { id: 1, full_name: rules.repository } },
      },
      branchTip: baseMain,
      changedFiles: ["package.json", "CHANGELOG.md", "docs/guide.md"],
      commits: [{
        sha: docsHead,
        parents: [{ sha: baseMain }],
        author: { login: "floor" },
        commit: { message: "chore(release): 3.21.2\n\nAgent: Gemini Neon 4 · reviewer" },
      }],
      comments: [
        { id: 201, author_association: "OWNER", user: { login: "floor" }, body: docsLogWithCi, created_at: "2026-12-21T03:11:00Z" },
        ...signsFor(docsHead),
      ],
      reviews: [],
      readPackageJson: (ref) => ref === baseMain
        ? releasePackage("3.21.1")
        : releasePackage("3.21.2"),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => ciRunFor(docsHead, "release/3.21.2"),
      runJobs: () => [
        { name: "static", conclusion: "success" },
        { name: "build", conclusion: "skipped" },
        { name: "package", conclusion: "skipped" },
        { name: "browser (host-01)", conclusion: "skipped" },
        { name: "comparator (material-elements)", conclusion: "skipped" },
        { name: "ci-ok", conclusion: "success" },
      ],
    });
    expect(docsWithCiEv.ok, docsWithCiEv.gaps.join("\n")).toBe(true);
  });

  test("F16. #2225 train into next: shared files select whole; the 119-row log fails and full GROUPS passes", async () => {
    const files = readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/pr-2225-files.txt"), "utf8").trim().split("\n");
    const log119 = readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/pr-2225-gate-log.md"), "utf8");
    const head = "f4a7e3c5ca05cd4fbcdba291c8c4278b87180eda";
    const next = "931e694cba154f664fd74bf9a585e43d4c010449";
    const pull = {
      number: 2225,
      state: "open",
      draft: false,
      author_association: "OWNER",
      user: { login: "floor" },
      base: { ref: "next", sha: next },
      head: { ref: "train/3a", sha: head, repo: { id: 1, full_name: rules.repository } },
      commits: 1,
      changed_files: files.length,
      body: "",
    };
    const commits = [{
      sha: head,
      parents: [{ sha: next }],
      author: { login: "floor" },
      commit: { message: "chore(train): 3a\n\nAgent: Gemini Neon 4 · implementer" },
    }];
    const signs = [
      {
        id: 101,
        author_association: "OWNER",
        user: { login: "floor" },
        body: `Approve at ${head}\n\n**Agent:** Grok 4.7 · reviewer`,
        created_at: "2026-12-26T02:00:00Z",
      },
      {
        id: 102,
        author_association: "OWNER",
        user: { login: "floor" },
        body: `Approve at ${head}\n\n**Agent:** Mistral Large 4 · reviewer`,
        created_at: "2026-12-26T02:01:00Z",
      },
    ];
    const evidence = (body: string): EvidenceInput => ({
      rules,
      head,
      pull,
      branchTip: next,
      changedFiles: files,
      commits,
      comments: [
        { id: 100, author_association: "OWNER", user: { login: "floor" }, body, created_at: "2026-12-26T01:50:00Z" },
        ...signs,
      ],
      reviews: [],
      readPackageJson: () => releasePackage("3.24.0"),
      compare: async () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: async () => null,
      runJobs: async () => null,
    });
    const short = await verifyEvidence(evidence(log119));
    expect(short.ok).toBe(false);
    expect(short.gaps.join("\n")).toMatch(/missing guard-checks pick/i);
    expect(short.gaps.join("\n")).toMatch(/timepicker-dial-targets:check/);

    const fullLog = fullReleaseLog({ base: next, head, changedFiles: files, branch: "next", lane: "core" });
    const full = await verifyEvidence(evidence(fullLog));
    expect(full.ok, full.gaps.join("\n")).toBe(true);
  });

  describe("pending status for missing evidence vs failure for real refusals", () => {
    test("(a) a PR with no gate log and no signs gets pending, not failure, naming what it waits for", async () => {
      const coreResult = await verifyEvidence(input({ comments: [], reviews: [] }));
      expect(coreResult.ok).toBe(false);
      expect(coreResult.pending).toBe(true);
      expect(coreResult.refused).toEqual([]);
      expect(coreResult.missing.length).toBeGreaterThan(0);

      await withMockGitHub(
        defaultMockHandler({
          commentsOverride: [],
          filesResponse: () => Response.json([{ filename: fixture.changedFiles[0] }]),
        }),
        async (env, calls) => {
          expect(await main(env)).toBe(0);
          const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
          expect(post?.body).toMatchObject({
            state: "pending",
            context: "merge-evidence",
            description: "waiting for: gate log v1 at this head, 2 cross-lab signs",
          });
        },
      );

      await withMockGitHub(
        defaultMockHandler({ commentsOverride: [] }),
        async (env, calls) => {
          expect(await main(env)).toBe(0);
          const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
          expect(post?.body).toMatchObject({
            state: "pending",
            context: "merge-evidence",
            description: "waiting for: gate log v1 at this head, 1 cross-lab sign",
          });
        },
      );
    });

    test("(a2) a PR with a valid gate log but fewer signs than required, or a main PR waiting for Full CI, gets pending", async () => {
      const oneSignCore = await verifyEvidence(input({
        comments: [
          { ...clone(fixture.comments[0]), body: appendFullGroupRows(fixture.comments[0].body) },
          clone(fixture.comments[1]),
        ],
        reviews: [],
      }));
      expect(oneSignCore.ok).toBe(false);
      expect(oneSignCore.pending).toBe(true);
      expect(oneSignCore.refused).toEqual([]);
      expect(oneSignCore.missing.length).toBe(1);

      const mainLogNoCi = gateLog(text => text.replace("Full CI: 12345678\n", ""));
      const mainPull = { ...clone(fixture.pull), base: { ...clone(fixture.pull.base), ref: "main" } };
      const mainWaitingCi = await verifyEvidence(input({
        pull: mainPull,
        comments: [
          { ...clone(fixture.comments[0]), body: mainLogNoCi },
          {
            id: 7902745684,
            author_association: "OWNER",
            created_at: "2026-12-21T05:12:00Z",
            user: { login: "floor", type: "User" },
            body: `Approve at ${fixture.head}\n\n**Agent:** Grok 4.7 · reviewer`,
          },
          {
            id: 7902745685,
            author_association: "OWNER",
            created_at: "2026-12-21T05:13:00Z",
            user: { login: "floor", type: "User" },
            body: `Approve at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer`,
          },
        ],
        reviews: [],
        expectedJobs: [],
        requireFullGroups: false,
      }));
      expect(mainWaitingCi.ok).toBe(false);
      expect(mainWaitingCi.pending).toBe(true);
      expect(mainWaitingCi.refused).toEqual([]);
      expect(mainWaitingCi.missing.join("\n")).toMatch(/Full CI/i);
    });

    test("(b) stale signs and logs wait while an author-lab sign or invalid current log gets failure", async () => {
      const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
      const gate = { ...clone(fixture.comments[0]), body: fast };
      const wrongHeadSign = {
        id: 1200,
        user: { login: "account-org", type: "User" },
        author_association: "MEMBER",
        created_at: "2026-12-20T13:10:00Z",
        body: `Approve at ${fixture.oldHead}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      };
      const wrongHeadResult = await verifyEvidence(input({
        comments: [gate, wrongHeadSign],
        reviews: [],
        changedFiles: FAST_FILES,
      }));
      expect(wrongHeadResult.ok).toBe(false);
      expect(wrongHeadResult.pending).toBe(true);
      expect(wrongHeadResult.missing.join("\n")).toMatch(/older head|wrong head/i);

      await withMockGitHub(
        defaultMockHandler({ commentsOverride: [gate, wrongHeadSign] }),
        async (env, calls) => {
          expect(await main(env)).toBe(0);
          const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
          expect((post?.body as { state?: string })?.state).toBe("pending");
        },
      );

      const authorLabSign = {
        id: 1201,
        user: { login: "account-org", type: "User" },
        author_association: "MEMBER",
        created_at: "2026-12-20T13:11:00Z",
        body: `Approve at ${fixture.head}\n\n**Agent:** DeepSeek V4.1 Flash · reviewer`,
      };
      const authorLabResult = await verifyEvidence(input({
        comments: [gate, authorLabSign],
        reviews: [],
        changedFiles: FAST_FILES,
      }));
      expect(authorLabResult.ok).toBe(false);
      expect(authorLabResult.pending).toBe(false);
      expect(authorLabResult.refused.join("\n")).toMatch(/author lab/i);

      const olderHeadGate = gateLog(text => text.replace(`Head: ${fixture.head}`, `Head: ${fixture.oldHead}`));
      const waiting = await verifyEvidence(input({ body: olderHeadGate }));
      expect(waiting.ok).toBe(false);
      expect(mergeEvidenceStatus(waiting)).toMatchObject({
        state: "pending", description: expect.stringContaining("gate log v1 at this head"),
      });
      for (const body of [
        gateLog(text => text.replace("Result: pass", "Result: fail")),
        gateLog(text => text.replace(/^Lane:.*$/m, "")),
      ]) {
        const failed = await verifyEvidence(input({ body }));
        expect(mergeEvidenceStatus(failed).state).toBe("failure");
      }
    });

    test("(c) a mix of missing evidence and a real refusal gets failure (red wins)", async () => {
      const wrongHeadSign = {
        id: 1202,
        user: { login: "account-org", type: "User" },
        author_association: "MEMBER",
        created_at: "2026-12-20T13:10:00Z",
        body: `Approve at ${fixture.oldHead}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      };
      // Missing gate log and a known change request are still a refusal.
      const changes = { ...wrongHeadSign, body: `Changes needed at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer` };
      const mixed = await verifyEvidence(input({ comments: [changes], reviews: [] }));
      expect(mixed.ok).toBe(false);
      expect(mixed.pending).toBe(false);
      expect(mixed.missing.length).toBeGreaterThan(0);
      expect(mixed.refused.join("\n")).toMatch(/changes needed/i);

      const draftMissing = await verifyEvidence(input({
        pull: { ...clone(fixture.pull), draft: true },
        comments: [],
        reviews: [],
      }));
      expect(draftMissing.ok).toBe(false);
      expect(draftMissing.pending).toBe(true);
      expect(draftMissing.missing).toContain("PR is a draft");
      expect(draftMissing.refused).toEqual([]);
    });

    test("(d) complete evidence still gets success, including when a later sign at head supersedes an earlier sign at oldHead", async () => {
      const complete = await verifyEvidence(input());
      expect(complete.ok, complete.gaps.join("\n")).toBe(true);
      expect(complete.pending).toBe(false);
      expect(complete.missing).toEqual([]);
      expect(complete.refused).toEqual([]);

      await withMockGitHub(
        defaultMockHandler(),
        async (env, calls) => {
          expect(await main(env)).toBe(0);
          const post = calls.find(c => c.method === "POST" && c.path.includes(`/statuses/${fixture.head}`));
          expect(post?.body).toMatchObject({
            state: "success",
            context: "merge-evidence",
            description: "Merge evidence passes at this head",
          });
        },
      );

      const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
      const gate = { ...clone(fixture.comments[0]), body: fast };
      const oldSign = {
        id: 1203,
        user: { login: "account-org", type: "User" },
        author_association: "MEMBER",
        created_at: "2026-12-20T13:01:00Z",
        body: `Approve at ${fixture.oldHead}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      };
      const newSign = {
        id: 1204,
        user: { login: "account-org", type: "User" },
        author_association: "MEMBER",
        created_at: "2026-12-20T13:05:00Z",
        body: `Approve at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      };
      const superseded = await verifyEvidence(input({
        comments: [gate, oldSign, newSign],
        reviews: [],
        changedFiles: FAST_FILES,
      }));
      expect(superseded.ok, superseded.gaps.join("\n")).toBe(true);
      expect(superseded.pending).toBe(false);
      expect(superseded.refused).toEqual([]);
      expect(superseded.missing).toEqual([]);
    });
  });
});

describe("history-only sync exemption (item 7)", () => {
  const syncInput = (overrides: Partial<HistoryOnlySyncInput> = {}): HistoryOnlySyncInput => ({
    base: syncFixture.base,
    head: syncFixture.head,
    pullBaseRef: "next",
    sameRepo: true,
    body: syncFixture.body,
    replay: {
      ok: true,
      head: syncFixture.head,
      parents: [syncFixture.base, syncFixture.secondParent],
      headTree: syncFixture.headTree,
      firstParentTree: syncFixture.firstParentTree,
      secondParentTree: syncFixture.secondParentTree,
      secondParentDistinctHistory: 1,
      treeEqualsFirstParent: true,
    },
    releaseProof: {
      declaredBranch: syncFixture.releaseBranch,
      branchTip: syncFixture.branchTip,
      sameRepo: true,
      secondParentIsAncestor: true,
    },
    integrationApprovals: ["google", "xai"],
    ...overrides,
  });

  test("a valid standalone history-only sync has no content authors and passes on two distinct lab signs", () => {
    const result = attributeHistoryOnlySync(syncInput());
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.historyOnly).toBe(true);
    expect(result.excludedLabs).toEqual([]);
    expect(result.reviewerLabs).toEqual(["google", "xai"]);
    expect(result.declaration).toEqual({ secondParent: syncFixture.secondParent, releaseBranch: syncFixture.releaseBranch });
    expect(attributeHistoryOnlySync(syncInput({ integrationApprovals: ["google"] })).ok).toBe(false);
  });

  test("a second parent with zero distinct history outside the first parent fails closed", () => {
    const zero = attributeHistoryOnlySync(syncInput({
      replay: { ...syncInput().replay, secondParentDistinctHistory: 0 },
    }));
    expect(zero.ok).toBe(false);
    expect(zero.historyOnly).toBe(false);
    expect(zero.gaps.join("\n")).toMatch(/contributes 0 distinct commit|positive distinct history/);

    const noCount = clone(syncInput().replay);
    delete noCount.secondParentDistinctHistory;
    const missing = attributeHistoryOnlySync(syncInput({ replay: noCount }));
    expect(missing.ok).toBe(false);
    expect(missing.historyOnly).toBe(false);
    expect(missing.gaps.join("\n")).toMatch(/distinct history.*could not be read|failing closed/i);

    const invalid = attributeHistoryOnlySync(syncInput({
      replay: { ...syncInput().replay, secondParentDistinctHistory: Number.NaN },
    }));
    expect(invalid.ok).toBe(false);
    expect(invalid.historyOnly).toBe(false);
    expect(invalid.gaps.join("\n")).toMatch(/distinct history.*could not be read|failing closed/i);
  });

  test("an unrelated second parent fails: the actual parent must equal the declared full SHA and be an ancestor of the named release branch", () => {
    const wrongActual = attributeHistoryOnlySync(syncInput({
      replay: { ...syncInput().replay, parents: [syncFixture.base, syncFixture.unrelatedParent] },
    }));
    expect(wrongActual.ok).toBe(false);
    expect(wrongActual.historyOnly).toBe(false);
    expect(wrongActual.gaps.join("\n")).toMatch(/actual second parent 888888888888 does not equal the declared full SHA/);

    const notAncestor = attributeHistoryOnlySync(syncInput({
      replay: { ...syncInput().replay, parents: [syncFixture.base, syncFixture.unrelatedParent] },
      body: `- History sync: second parent \`${syncFixture.unrelatedParent}\` on \`release/3.22.1\`.`,
      releaseProof: { declaredBranch: syncFixture.releaseBranch, branchTip: syncFixture.branchTip, sameRepo: true, secondParentIsAncestor: false },
    }));
    expect(notAncestor.ok).toBe(false);
    expect(notAncestor.gaps.join("\n")).toMatch(/is not an ancestor of release\/3\.22\.1/);
  });

  test("a tree change fails: the head tree must equal its first parent's tree exactly", () => {
    const changed = attributeHistoryOnlySync(syncInput({
      replay: {
        ...syncInput().replay,
        headTree: syncFixture.secondParentTree,
        treeEqualsFirstParent: false,
      },
    }));
    expect(changed.ok).toBe(false);
    expect(changed.historyOnly).toBe(false);
    expect(changed.gaps.join("\n")).toMatch(/does not equal first-parent tree/);
  });

  test("a moved live target tip fails: the first parent must equal the live next tip at verification", () => {
    const moved = attributeHistoryOnlySync(syncInput({ base: syncFixture.movedTip }));
    expect(moved.ok).toBe(false);
    expect(moved.historyOnly).toBe(false);
    expect(moved.gaps.join("\n")).toMatch(/first parent 111111111111 does not equal the live next tip 777777777777/);
  });

  test("the declaration must give a full 40-character SHA and a release/X.Y.Z branch", () => {
    expect(parseHistorySyncDeclaration("- History sync: second parent `3333333` on `release/3.22.1`.").ok).toBe(false);
    expect(parseHistorySyncDeclaration("- History sync: second parent `" + "3".repeat(40) + "`.").ok).toBe(false);
    expect(parseHistorySyncDeclaration("- History sync: nothing here.").ok).toBe(false);
    expect(parseHistorySyncDeclaration(syncFixture.body).ok).toBe(true);
    const sha = "3".repeat(40);
    expect(parseHistorySyncDeclaration(`- History sync: second parent \`${sha}\` on \`release/3.22.1-rc.1\`.`).ok).toBe(false);
    expect(parseHistorySyncDeclaration(`- History sync: second parent \`${sha}\` on \`release/3.22.1\` and \`release/3.23.0\`.`).ok).toBe(false);
    const noDeclaration = attributeHistoryOnlySync(syncInput({ body: "Merge release backports." }));
    expect(noDeclaration.ok).toBe(false);
    expect(noDeclaration.historyOnly).toBe(false);
    expect(noDeclaration.gaps.join("\n")).toMatch(/no history sync declaration/);
  });

  test.each([
    ["a branch suffix", sync2175.body.replace(sync2175.releaseBranch, `${sync2175.releaseBranch}/other`)],
    ["a branch prefix", sync2175.body.replace(sync2175.releaseBranch, `other/${sync2175.releaseBranch}`)],
    ["an extra SHA prefix", sync2175.body.replace(sync2175.secondParent, `abcdef1 or ${sync2175.secondParent}`)],
    ["a SHA suffix", sync2175.body.replace(sync2175.secondParent, `${sync2175.secondParent}-other`)],
    ["a repeated declaration", `${sync2175.body}\n${sync2175.body}`],
    ["extra text before the declaration", `quote: ${sync2175.body}`],
    ["extra text after the declaration", `${sync2175.body} More text.`],
  ])("rejects a history sync declaration with %s", (_example, body) => {
    expect(parseHistorySyncDeclaration(body).ok).toBe(false);
  });

  test("#2175 positive: a standalone history sync with 15 commits on GitHub passes on the head commit's two actual parents", () => {
    expect(sync2175.commits.length).toBe(15);
    expect([...new Set([sync2175.head, ...sync2175.commits])].length).toBeGreaterThan(1);
    const result = attributeHistoryOnlySync({
      base: sync2175.base,
      head: sync2175.head,
      pullBaseRef: "next",
      sameRepo: true,
      body: sync2175.body,
      replay: {
        ok: true,
        head: sync2175.head,
        parents: [sync2175.base, sync2175.secondParent],
        headTree: sync2175.headTree,
        firstParentTree: sync2175.firstParentTree,
        secondParentTree: sync2175.secondParentTree,
        secondParentDistinctHistory: 1,
        treeEqualsFirstParent: sync2175.headTree === sync2175.firstParentTree,
      },
      releaseProof: {
        declaredBranch: sync2175.releaseBranch,
        branchTip: sync2175.branchTip,
        sameRepo: true,
        secondParentIsAncestor: true,
      },
      integrationApprovals: ["google", "xai"],
    });
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.historyOnly).toBe(true);
    expect(result.excludedLabs).toEqual([]);
    expect(result.reviewerLabs).toEqual(["google", "xai"]);
  });

  test("the read-only replay helper reads a true history-only merge and reports a content-changing merge", async () => {
    const dir = mkdtempSync(join(tmpdir(), "history-sync-replay-test-"));
    try {
      const env = {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
      };
      const gitIn = (args: string[]) => {
        const proc = Bun.spawnSync(["git", "-C", dir, ...args], { env, stdout: "pipe", stderr: "pipe" });
        if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${proc.stderr.toString()}`);
        return proc.stdout.toString().trim();
      };
      gitIn(["init", "-q", "-b", "main"]);
      writeFileSync(join(dir, "base.txt"), "base\n");
      gitIn(["add", "."]);
      gitIn(["commit", "-q", "-m", "chore: base\n\nAgent: DeepSeek V4.1 Flash · implementer"]);
      const base = gitIn(["rev-parse", "HEAD"]);
      gitIn(["checkout", "-q", "-b", "side"]);
      writeFileSync(join(dir, "side.txt"), "side\n");
      gitIn(["add", "."]);
      gitIn(["commit", "-q", "-m", "feat: side\n\nAgent: Mistral Large 4 · reviewer"]);
      const side = gitIn(["rev-parse", "HEAD"]);
      gitIn(["checkout", "-q", "main"]);
      gitIn(["merge", "-q", "-s", "ours", "--no-ff", "side", "-m", "chore: history sync\n\nAgent: DeepSeek V4.1 Flash · implementer"]);
      const oursHead = gitIn(["rev-parse", "HEAD"]);
      const ours = await replayHistorySyncInGitRepo({ source: dir, head: oursHead, fetchRefs: ["refs/heads/main", "refs/heads/side"] });
      expect(ours.ok, ours.reason).toBe(true);
      expect(ours.parents).toEqual([base, side]);
      expect(ours.treeEqualsFirstParent).toBe(true);
      expect(ours.headTree).toBe(ours.firstParentTree);
      expect(ours.secondParentDistinctHistory).toBe(1);

      gitIn(["checkout", "-q", "-b", "regular", base]);
      gitIn(["merge", "-q", "--no-ff", "side", "-m", "chore: regular merge\n\nAgent: DeepSeek V4.1 Flash · implementer"]);
      const regularHead = gitIn(["rev-parse", "HEAD"]);
      const regular = await replayHistorySyncInGitRepo({ source: dir, head: regularHead, fetchRefs: ["refs/heads/regular", "refs/heads/side"] });
      expect(regular.ok, regular.reason).toBe(true);
      expect(regular.treeEqualsFirstParent).toBe(false);
      expect(regular.secondParentDistinctHistory).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the isolated replay counts distinct history from the second parent outside the first parent (zero for a common ancestor)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "history-sync-distinct-test-"));
    try {
      const env = {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
      };
      const gitIn = (args: string[], input?: string) =>
        execFileSync("git", ["-C", dir, ...args], { env, input, encoding: "utf8" }).trim();
      gitIn(["init", "--bare", "--template=", "-q"]);
      const tree = (text: string) => {
        const blob = gitIn(["hash-object", "-w", "--stdin"], text);
        return gitIn(["mktree"], `100644 blob ${blob}\tfixture.txt\n`);
      };
      const commit = (name: string, treeSha: string, ...parents: string[]) =>
        gitIn(["commit-tree", treeSha, ...parents.flatMap(parent => ["-p", parent]), "-m", `${name}\n\nAgent: Gemini Neon 4 · reviewer`]);
      const common = commit("common", tree("original"));
      const baseTree = tree("next");
      const releaseTree = tree("release");
      const base = commit("base", baseTree, common);
      const release = commit("released", releaseTree, common);
      const releaseTip = commit("release advanced", releaseTree, release);
      const good = commit("history only", baseTree, base, release);
      const already = commit("redundant", baseTree, base, common);

      const goodReplay = await replayHistorySyncInGitRepo({ source: dir, head: good });
      expect(goodReplay.ok, goodReplay.reason).toBe(true);
      expect(goodReplay.parents).toEqual([base, release]);
      expect(goodReplay.secondParentDistinctHistory).toBe(1);

      const alreadyReplay = await replayHistorySyncInGitRepo({ source: dir, head: already });
      expect(alreadyReplay.ok, alreadyReplay.reason).toBe(true);
      expect(alreadyReplay.parents).toEqual([base, common]);
      expect(alreadyReplay.secondParentDistinctHistory).toBe(0);

      const releaseProof = {
        declaredBranch: "release/3.22.1",
        branchTip: releaseTip,
        sameRepo: true,
        secondParentIsAncestor: true,
      };
      const decide = (head: string, replay: typeof goodReplay, secondParent: string) => attributeHistoryOnlySync({
        base,
        head,
        pullBaseRef: "next",
        sameRepo: true,
        body: `- History sync: second parent \`${secondParent}\` on \`release/3.22.1\`.`,
        replay,
        releaseProof,
        integrationApprovals: ["google", "xai"],
      });
      const goodDecision = decide(good, goodReplay, release);
      expect(goodDecision.ok, goodDecision.gaps.join("\n")).toBe(true);
      expect(goodDecision.historyOnly).toBe(true);
      const alreadyDecision = decide(already, alreadyReplay, common);
      expect(alreadyDecision.ok).toBe(false);
      expect(alreadyDecision.historyOnly).toBe(false);
      expect(alreadyDecision.gaps.join("\n")).toMatch(/contributes 0 distinct commit|positive distinct history/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("verifyEvidence applies the exemption only to a valid standalone sync and rechecks the live tip", async () => {
    const base = syncFixture.base;
    const head = syncFixture.head;
    const rows = [
      ["build", "bun run build"],
      ["static", "bun run lint"],
      ["static", "bun run ts:check"],
      ["static", "bun run test:naming"],
      ["static", "bun run test:types"],
      ["package", "bun run tooling:check"],
      ["package", "bun run size:check"],
      ["static", "bun run ids:check"],
      ["static", "bun run public-names:check"],
      ["static", "bun run prefix:check"],
      ["static", `CHANGELOG_BASE=${base} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${head} bun run changelog:check`],
      ["tests", "bun test --isolate test/build"],
    ];
    const gate = {
      id: 701, user: { login: "floor" }, author_association: "OWNER", created_at: "2026-12-23T16:00:00Z",
      body: [
        "<!-- material-gate-log v1 -->",
        "Gate log v1",
        `Head: ${head}`,
        `Next: ${base}`,
        "Lane: core",
        "",
        "| Gate | Command | Result | Seconds |",
        "| --- | --- | --- | ---: |",
        ...rows.map(([g, c]) => `| ${g} | \`${c}\` | pass | 1 |`),
        "",
        "Engines: none",
        "Size: 1,000 B packed (fixture)",
        "Result: pass",
        "Total: 12 s",
        "",
        "**Agent:** DeepSeek V4.1 Flash · implementer",
      ].join("\n"),
    };
    const signs = [
      { id: 702, user: { login: "floor" }, author_association: "OWNER", created_at: "2026-12-23T16:01:00Z", body: `Approve at ${head}\n\n**Agent:** Gemini Neon 4 · reviewer` },
      { id: 703, user: { login: "floor" }, author_association: "OWNER", created_at: "2026-12-23T16:02:00Z", body: `Approve at ${head}\n\n**Agent:** Grok 4.7 · reviewer` },
    ];
    const historyInput = (overrides: Partial<EvidenceInput> = {}): EvidenceInput => ({
      rules,
      head,
      pull: {
        number: 2195, state: "open", draft: false, author_association: "MEMBER",
        base: { ref: "next", sha: base },
        head: { sha: head, ref: "fix/history-sync", repo: { full_name: "floor/material" } },
        user: { login: "floor", type: "User" }, commits: 1, changed_files: 0, body: syncFixture.body,
      },
      branchTip: base,
      changedFiles: [],
      commits: [{ sha: head, parents: [{ sha: base }, { sha: syncFixture.secondParent }], commit: { message: "chore: history sync\n\nAgent: DeepSeek V4.1 Flash · implementer" } }],
      comments: [gate, ...signs],
      reviews: [],
      historySync: {
        replay: {
          ok: true, head, parents: [base, syncFixture.secondParent],
          headTree: syncFixture.headTree, firstParentTree: syncFixture.firstParentTree,
          secondParentTree: syncFixture.secondParentTree, secondParentDistinctHistory: 1, treeEqualsFirstParent: true,
        },
        releaseProof: {
          declaredBranch: syncFixture.releaseBranch, branchTip: syncFixture.branchTip,
          sameRepo: true, secondParentIsAncestor: true,
        },
      },
      compare: async () => ({ status: "identical", ahead_by: 0, behind_by: 0 }),
      run: async () => null,
      runJobs: async () => null,
      ...overrides,
    });

    const passed = await verifyEvidence(historyInput());
    expect(passed.ok, passed.gaps.join("\n")).toBe(true);
    expect(passed.lane).toBe("core");
    expect(passed.authorLabs).toEqual([]);
    expect(passed.reviewerLabs).toEqual(["google", "xai"]);
    expect(passed.historySync?.historyOnly).toBe(true);

    const moved = await verifyEvidence(historyInput({ branchTip: syncFixture.movedTip }));
    expect(moved.ok).toBe(false);
    expect(moved.gaps.join("\n")).toMatch(/first parent 111111111111 does not equal the live next tip 777777777777/);

    const unrelated = await verifyEvidence(historyInput({
      historySync: {
        ...historyInput().historySync!,
        releaseProof: {
          declaredBranch: syncFixture.releaseBranch, branchTip: syncFixture.branchTip,
          sameRepo: true, secondParentIsAncestor: false,
        },
      },
    }));
    expect(unrelated.ok).toBe(false);
    expect(unrelated.gaps.join("\n")).toMatch(/is not an ancestor of release\/3\.22\.1/);

    const treeChanged = await verifyEvidence(historyInput({
      historySync: {
        ...historyInput().historySync!,
        replay: { ...historyInput().historySync!.replay, treeEqualsFirstParent: false },
      },
    }));
    expect(treeChanged.ok).toBe(false);
    expect(treeChanged.gaps.join("\n")).toMatch(/does not equal first-parent tree/);

    const oneSign = await verifyEvidence(historyInput({ comments: [gate, signs[0]!] }));
    expect(oneSign.ok).toBe(false);
    expect(oneSign.gaps.join("\n")).toMatch(/need 2 distinct lab\(s\)|needs 2 distinct eligible lab approvals/);

    // Like #2175, the GitHub commits list carries the side history with the sync merge commit.
    const sideCommits = Array.from({ length: 14 }, (_, index) => ({
      sha: (index + 1).toString(16).padStart(40, "a"),
      parents: [{ sha: base }],
      commit: { message: "fix: side history\n\nAgent: Gemini Neon 4 · reviewer" },
    }));
    const manyCommits = await verifyEvidence(historyInput({
      commits: [...sideCommits, historyInput().commits[0]!],
    }));
    expect(manyCommits.ok, manyCommits.gaps.join("\n")).toBe(true);
    expect(manyCommits.historySync?.historyOnly).toBe(true);

    // Positive same-repo identity: a null head.repo must not count as the same repo.
    const nullRepo = await verifyEvidence(historyInput({
      pull: { ...historyInput().pull, head: { ...historyInput().pull.head, repo: null } },
    }));
    expect(nullRepo.ok).toBe(false);
    expect(nullRepo.historySync?.historyOnly).toBe(false);
    expect(nullRepo.gaps.join("\n")).toMatch(/head must be in the same repository/);

    // A second parent that contributes zero distinct history (a common ancestor of next
    // and release) must not pass verifyEvidence, must not clear content authors, and must fail.
    const redundant = await verifyEvidence(historyInput({
      historySync: {
        ...historyInput().historySync!,
        replay: { ...historyInput().historySync!.replay, secondParentDistinctHistory: 0 },
      },
      commits: [
        {
          sha: "a".repeat(40),
          parents: [{ sha: base }],
          commit: { message: "fix: side history\n\nAgent: Gemini Neon 4 · reviewer" },
        },
        historyInput().commits[0]!,
      ],
    }));
    expect(redundant.ok).toBe(false);
    expect(redundant.pending).toBe(false);
    expect(redundant.historySync?.historyOnly).toBe(false);
    expect(redundant.authorLabs).toEqual(["google", "deepseek"]);
    expect(redundant.refused.join("\n")).toMatch(/history-only sync: .*(contributes 0 distinct commit|positive distinct history)/);

    const noCountReplay = clone(historyInput().historySync!.replay);
    delete noCountReplay.secondParentDistinctHistory;
    const unreadableCount = await verifyEvidence(historyInput({
      historySync: { ...historyInput().historySync!, replay: noCountReplay },
    }));
    expect(unreadableCount.ok).toBe(false);
    expect(unreadableCount.historySync?.historyOnly).toBe(false);
    expect(unreadableCount.refused.join("\n")).toMatch(/history-only sync: .*distinct history.*could not be read|failing closed/i);

    // In sync mode the gate base must equal the live first parent, not an older ancestor.
    const older = "9".repeat(40);
    const olderGate = {
      ...gate,
      id: 704,
      body: gate.body
        .replace(`Next: ${base}`, `Next: ${older}`)
        .replace(`CHANGELOG_BASE=${base}`, `CHANGELOG_BASE=${older}`),
    };
    const olderBase = await verifyEvidence(historyInput({ comments: [olderGate, ...signs] }));
    expect(olderBase.ok).toBe(false);
    expect(olderBase.gaps.join("\n")).toMatch(/gate base 999999999999 does not equal the live next tip/);
  });

  test("the final ref recheck returns a failure reason for a failing status when the tip moved or ancestry is lost", async () => {
    const baseTip = syncFixture.base;
    const declaration = { secondParent: syncFixture.secondParent, releaseBranch: syncFixture.releaseBranch };
    const response = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const readJson = async <T>(res: Response, _label: string): Promise<T> => await res.json() as T;
    const validRequest = async (path: string) => {
      if (path.startsWith("branches/")) return response({ commit: { sha: baseTip } });
      if (path.startsWith("git/ref/heads/")) return response({ ref: `refs/heads/${syncFixture.releaseBranch}`, object: { sha: syncFixture.branchTip } });
      if (path.startsWith("compare/")) return response({ status: "ahead", ahead_by: 2, behind_by: 0 });
      return new Response("{}", { status: 404 });
    };
    expect(await recheckHistorySyncAtPublish({ baseRef: "next", baseTip, declaration, request: validRequest, readJson })).toEqual({ ok: true });

    const movedRequest = async (path: string) => path.startsWith("branches/")
      ? response({ commit: { sha: syncFixture.movedTip } })
      : validRequest(path);
    const moved = await recheckHistorySyncAtPublish({ baseRef: "next", baseTip, declaration, request: movedRequest, readJson });
    expect(moved.ok).toBe(false);
    expect(moved.ok === false && moved.reason).toMatch(/live target tip moved/);

    const lostAncestryRequest = async (path: string) => path.startsWith("compare/")
      ? response({ status: "diverged", ahead_by: 0, behind_by: 1 })
      : validRequest(path);
    const lost = await recheckHistorySyncAtPublish({ baseRef: "next", baseTip, declaration, request: lostAncestryRequest, readJson });
    expect(lost.ok).toBe(false);
    expect(lost.ok === false && lost.reason).toMatch(/no longer an ancestor/);
  });

  test("the publish recheck requires positive distinct history from the declared second parent outside next and fails closed when it is inconclusive", async () => {
    const { base: baseTip, secondParent, releaseBranch, branchTip } = syncFixture;
    const declaration = { secondParent, releaseBranch };
    const response = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const readJson = async <T>(res: Response, _label: string): Promise<T> => await res.json() as T;
    const requestFor = (distinct: unknown, releaseCompare: unknown = { status: "ahead", ahead_by: 2, behind_by: 0 }) =>
      async (path: string) => {
        if (path.startsWith("branches/")) return response({ commit: { sha: baseTip } });
        if (path.startsWith("git/ref/heads/")) return response({ ref: `refs/heads/${releaseBranch}`, object: { sha: branchTip } });
        if (path === `compare/${secondParent}...${branchTip}`) return response(releaseCompare);
        if (path === `compare/${baseTip}...${secondParent}`) return response(distinct);
        return new Response("{}", { status: 404 });
      };

    expect(await recheckHistorySyncAtPublish({
      baseRef: "next", baseTip, declaration,
      request: requestFor({ status: "diverged", ahead_by: 1, behind_by: 2 }), readJson,
    })).toEqual({ ok: true });

    const zero = await recheckHistorySyncAtPublish({
      baseRef: "next", baseTip, declaration,
      request: requestFor({ status: "behind", ahead_by: 0, behind_by: 2 }), readJson,
    });
    expect(zero.ok).toBe(false);
    expect(zero.ok === false && zero.reason).toMatch(/distinct history|contributes no distinct/i);

    for (const inconclusive of [
      { status: "diverged" },
      { status: "diverged", ahead_by: "1" },
      { status: "diverged", ahead_by: -1 },
      { status: "unknown", ahead_by: 1 },
      { status: "behind", ahead_by: 1, behind_by: 1 },
      { status: "identical", ahead_by: 1, behind_by: 0 },
      { ahead_by: 1 },
      {},
    ]) {
      const result = await recheckHistorySyncAtPublish({
        baseRef: "next", baseTip, declaration, request: requestFor(inconclusive), readJson,
      });
      expect(result.ok).toBe(false);
      expect(result.ok === false && result.reason).toMatch(/distinct history|could not|inconclusive/i);
    }

    // #2175's ancestor-of-release rule still applies even when the second parent has distinct history.
    const lostAncestryRequest = requestFor({ status: "diverged", ahead_by: 1, behind_by: 2 }, { status: "diverged", ahead_by: 0, behind_by: 1 });
    const lost = await recheckHistorySyncAtPublish({
      baseRef: "next", baseTip, declaration, request: lostAncestryRequest, readJson,
    });
    expect(lost.ok).toBe(false);
    expect(lost.ok === false && lost.reason).toMatch(/no longer an ancestor/);
  });

  test.each([
    ["release ref", `git/ref/heads/${syncFixture.releaseBranch}`, { object: { sha: syncFixture.branchTip } }],
    ["behind count", `compare/${syncFixture.secondParent}...${syncFixture.branchTip}`, { status: "ahead", ahead_by: 2 }],
  ] as const)("the publish recheck requires the %s", async (_field, target, missing) => {
    const { base: baseTip, secondParent, releaseBranch, branchTip } = syncFixture;
    const declaration = { secondParent, releaseBranch };
    const request = async (path: string) => {
      if (path === target) return Response.json(missing);
      if (path === "branches/next") return Response.json({ commit: { sha: baseTip } });
      if (path === `git/ref/heads/${releaseBranch}`) return Response.json({ ref: `refs/heads/${releaseBranch}`, object: { sha: branchTip } });
      return Response.json({ status: "ahead", ahead_by: 2, behind_by: 0 });
    };
    const readJson = async <T>(res: Response): Promise<T> => await res.json() as T;
    expect(await recheckHistorySyncAtPublish({ baseRef: "next", baseTip, declaration, request, readJson }))
      .toMatchObject({ ok: false });
  });

  test("the publish recheck returns a failing decision on a transport or JSON read error", async () => {
    const { base: baseTip, secondParent, releaseBranch } = syncFixture;
    const declaration = { secondParent, releaseBranch };
    const readJson = async <T>(res: Response): Promise<T> => await res.json() as T;
    for (const request of [
      async (): Promise<Response> => { throw new Error("network unavailable"); },
      async () => new Response("not JSON"),
    ]) {
      const result = await recheckHistorySyncAtPublish({ baseRef: "next", baseTip, declaration, request, readJson });
      expect(result).toMatchObject({ ok: false });
      expect(result.ok === false && result.reason).toMatch(/read/);
    }
  });

  test("the publish recheck requires a declaration", async () => {
    const baseTip = syncFixture.base;
    const request = async () => Response.json({ commit: { sha: baseTip } });
    const readJson = async <T>(res: Response): Promise<T> => await res.json() as T;
    expect(await recheckHistorySyncAtPublish({ baseRef: "next", baseTip, request, readJson })).toMatchObject({ ok: false });
  });

  test("a failed pre-publish history-sync re-read fails a pending sync and names the reason", () => {
    const pendingHistorySync: EvidenceResult = {
      ok: false,
      pending: true,
      gaps: ["no gate log v1 comment on the PR"],
      missing: ["no gate log v1 comment on the PR"],
      refused: [],
      lane: "core",
      reviewerLabs: [],
      authorLabs: ["deepseek"],
      fullCi: [],
      behindBy: 0,
      historySync: {
        historyOnly: true,
        baseTip: "b".repeat(40),
        declaration: { secondParent: "c".repeat(40), releaseBranch: "release/3.23.1" },
      },
    };
    const reason = "history sync recheck could not read evidence: live pull request head could not be read";
    const failed = historySyncPublishFailure(pendingHistorySync, reason);
    expect(failed.ok).toBe(false);
    expect(failed.pending).toBe(false);
    expect(failed.gaps).toContain(reason);
    expect(failed.refused).toContain(reason);
    const status = mergeEvidenceStatus(failed);
    expect(status.state).toBe("failure");
    expect(status.description).toContain("could not read evidence");
  });

  test("a failed live-tip or ancestry recheck puts its reason in the history-sync failure description", () => {
    const passedHistorySync: EvidenceResult = {
      ok: true,
      pending: false,
      gaps: [],
      missing: [],
      refused: [],
      lane: "core",
      reviewerLabs: ["google", "xai"],
      authorLabs: [],
      fullCi: [],
      behindBy: 0,
      historySync: {
        historyOnly: true,
        baseTip: "b".repeat(40),
        declaration: { secondParent: "c".repeat(40), releaseBranch: "release/3.23.1" },
      },
    };
    const reason = "live target tip moved from bbbbbbbbbbbb to dddddddddddd";
    const failed = historySyncRecheckOutcome(passedHistorySync, { ok: false, reason });
    expect(failed.ok).toBe(false);
    expect(failed.pending).toBe(false);
    expect(failed.gaps).toContain(reason);
    expect(failed.refused).toContain(reason);
    const status = mergeEvidenceStatus(failed);
    expect(status.state).toBe("failure");
    expect(status.description).toContain("live target tip moved");
    expect(status.description).not.toContain("Merge evidence missing");
    expect(historySyncRecheckOutcome(passedHistorySync, { ok: true })).toBe(passedHistorySync);
  });

  test("the workflow trusted list names both history-sync helpers", () => {
    const workflow = readFileSync(resolve(root, ".github/workflows/merge-evidence.yml"), "utf8");
    expect(workflow).toMatch(/GITHUB_WORKFLOW_SHA\/scripts\/history-sync\.ts/);
    expect(workflow).toMatch(/GITHUB_WORKFLOW_SHA\/scripts\/history-sync-replay\.ts/);
  });
});


describe("outside real commits and merge commits", () => {
  const fastGate = () => {
    const gate = clone(fixture.comments[0]);
    gate.body = gate.body.replace("Lane: core", "Lane: fast");
    return gate;
  };
  const sign = (id: number, model: string) => {
    const base = clone(fixture.comments[2]);
    base.id = id;
    base.body = `Approve at ${fixture.head}\n\n**Agent:** ${model} · reviewer`;
    return base;
  };
  const outsidePull = (commit: { sha: string; author?: { login?: string } | null }, number = 500) => ({
    number,
    state: "closed",
    user: { login: commit.author?.login ?? "alice-contributor", type: "User" },
    author_association: "FIRST_TIME_CONTRIBUTOR",
    base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
    head: { ref: "fix", sha: commit.sha, repo: { full_name: "alice-contributor/material" } },
  });
  const mergeOf = (contributorSha: string, message = "Merge branch 'carry' into fix/carry\n\nAgent: DeepSeek V4.1 Flash · builder") => ({
    sha: fixture.head,
    parents: [{ sha: "0".repeat(40) }, { sha: contributorSha }],
    author: { login: "floor", type: "User" },
    committer: { login: "floor", type: "User" },
    commit: { message },
  });
  const carried = async (
    commit: { sha: string; parents: { sha: string }[]; author?: { login?: string; type?: string } | null; committer?: { login?: string; type?: string } | null; commit: { message: string; author?: { name?: string } | null; committer?: { name?: string } | null } },
    comments: unknown[],
    body = "Carries #500",
    number = 500,
  ) => verifyEvidence(input({
    pull: { ...clone(fixture.pull), body },
    changedFiles: ["docs/note.md"],
    commits: [clone(fixture.commits[0]), commit, mergeOf(commit.sha)],
    comments: [fastGate(), ...comments] as typeof fixture.comments,
    reviews: [],
    readCarriedPull: async (requested: number) => requested === number
      ? { pull: outsidePull(commit, number), commits: [{ sha: commit.sha }] }
      : null,
  }));

  test("F14. our merge commit needs a terminal Agent line even when it hides an extra change", async () => {
    const files = [...fixture.changedFiles, "src/components/button/extra-change.ts"];
    const comments = clone(fixture.comments);
    comments[0].body = appendCoverageRows(comments[0].body, files, { branch: fixture.pull.base.ref, fullGroups: true });
    const hiddenMerge = {
      sha: fixture.head,
      parents: [{ sha: "1".repeat(40) }, { sha: "2".repeat(40) }],
      author: { login: "floor", type: "User" },
      committer: { login: "floor", type: "User" },
      commit: { message: "Merge branch 'carry' into fix/button" },
    };
    const result = await verifyEvidence(input({
      commits: [clone(fixture.commits[0]), hiddenMerge],
      changedFiles: files,
      comments,
    }));
    expect(result.ok).toBe(false);
    expect(result.refused.join("\n")).toMatch(/a1b2c3d4e5f6.*(?:Agent trailer|unrecognized Agent trailer)/i);

    const signedMerge = { ...hiddenMerge, commit: { message: "Merge branch 'carry' into fix/button\n\nAgent: DeepSeek V4.1 Flash · operator" } };
    const allowed = await verifyEvidence(input({
      commits: [clone(fixture.commits[0]), signedMerge],
      changedFiles: files,
      comments,
    }));
    expect(allowed.authorLabs).toContain("deepseek");
  });

  test("F15. one of our commits dressed with an outside author name cannot use Carries #N", async () => {
    const dressed = {
      sha: "7".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: null,
      committer: null,
      commit: {
        message: "fix(button): hidden change with an outside name",
        author: { name: "Alice Contributor" },
        committer: { name: "Alice Contributor" },
      },
    };
    const result = await carried(dressed as never, [sign(901, "Gemini Neon 4"), sign(902, "Grok 4.7")]);
    expect(result.ok).toBe(false);
    expect(result.pending).toBe(false);
    expect(result.refused.join("\n")).toMatch(/777777777777.*Agent trailer/i);
  });

  test("F16. a recognised lab in the contributor's line may not sign, and two other labs are still required on fast", async () => {
    const cases = [
      {
        name: "#2378 OpenAI GPT line",
        commit: {
          sha: "8979d174540e9dea7ddf1e4722074e499a2018dc",
          parents: [{ sha: "0".repeat(40) }],
          author: { login: "Murtuza-Chawala", type: "User" },
          committer: { login: "Murtuza-Chawala", type: "User" },
          commit: { message: "fix(divider): preserve the line when inset attributes change\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: OpenAI GPT (version not exposed) · effort not exposed · contributor" },
        },
        blocked: "openai",
        signers: ["OpenAI GPT (version not exposed)", "Grok 4.7"],
        otherSigners: ["Claude Opus 5.5", "Grok 4.7"],
      },
      {
        name: "#2399 Codex GPT line",
        commit: {
          sha: "6587334cbefb40595774965d717f72828e895f5f",
          parents: [{ sha: "0".repeat(40) }],
          author: { login: "33GRIM33", type: "User" },
          committer: { login: "33GRIM33", type: "User" },
          commit: { message: "fix(elements): preserve button focus when updating the icon\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: Codex GPT-6 · unspecified · contributor" },
        },
        blocked: "openai",
        signers: ["GPT-6", "Grok 4.7"],
        otherSigners: ["Claude Opus 5.5", "Grok 4.7"],
      },
      {
        name: "#2416 Co-authored-by Claude line",
        commit: {
          sha: "4cf601f919dbf7f24a35fe38511a57eff6676bfb",
          parents: [{ sha: "0".repeat(40) }],
          author: { login: "imanhaikal", type: "User" },
          committer: { login: "imanhaikal", type: "User" },
          commit: { message: "fix(button): remove aria-label when it is cleared\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" },
        },
        blocked: "anthropic",
        signers: ["Claude Opus 5.6", "Grok 4.7"],
        otherSigners: ["Gemini Neon 4", "Grok 4.7"],
      },
    ];
    for (const entry of cases) {
      const blocked = await carried(
        entry.commit as never,
        entry.signers.map((model, index) => sign(910 + index, model)),
      );
      expect(blocked.ok, `${entry.name} blocked signer`).toBe(false);
      expect(blocked.authorLabs, `${entry.name} authorLabs`).toContain(entry.blocked);
      expect(blocked.missing.join("\n") + blocked.refused.join("\n"), `${entry.name} needs other labs`).toMatch(/need 2 distinct lab|author lab|Agent trailer/i);
      const allowed = await carried(
        entry.commit as never,
        entry.otherSigners.map((model, index) => sign(920 + index, model)),
      );
      expect(allowed.ok, `${entry.name}: ${allowed.gaps.join("; ")}`).toBe(true);
      expect(allowed.authorLabs, `${entry.name} allowed authorLabs`).toContain(entry.blocked);
    }
  });

  test("F17. real contributor commits are accepted by exact carried SHA and outside author, excluding recognised labs", async () => {
    const cases = [
      {
        pr: 2416,
        sha: "4cf601f919dbf7f24a35fe38511a57eff6676bfb",
        login: "imanhaikal",
        message: "fix(button): remove aria-label when it is cleared\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>",
        blocked: "anthropic",
        otherSigners: ["Gemini Neon 4", "Grok 4.7"],
      },
      {
        pr: 2401,
        sha: "5be2e27d1b7462f0770d038447ea0051d6849cd3",
        login: "lechu776",
        message: "fix: contributor change",
        blocked: null,
        otherSigners: ["Gemini Neon 4", "Grok 4.7"],
      },
      {
        pr: 2406,
        sha: "f8173644bb405fa898bb7cb47370eede87225e09",
        login: "Beehtrix",
        message: "fix: contributor change\n\nSigned-off-by: Beehtrix",
        blocked: null,
        otherSigners: ["Gemini Neon 4", "Grok 4.7"],
      },
      {
        pr: 2378,
        sha: "8979d174540e9dea7ddf1e4722074e499a2018dc",
        login: "Murtuza-Chawala",
        message: "fix(divider): preserve the line when inset attributes change\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: OpenAI GPT (version not exposed) · effort not exposed · contributor",
        blocked: "openai",
        otherSigners: ["Claude Opus 5.5", "Grok 4.7"],
      },
      {
        pr: 2380,
        sha: "f77c86f921fa89383e43280722e098098416f7f7",
        login: "Murtuza-Chawala",
        message: "fix: contributor change\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: OpenAI GPT (version not exposed) · effort not exposed · contributor",
        blocked: "openai",
        otherSigners: ["Claude Opus 5.5", "Grok 4.7"],
      },
      {
        pr: 2399,
        sha: "6587334cbefb40595774965d717f72828e895f5f",
        login: "33GRIM33",
        message: "fix(elements): preserve button focus when updating the icon\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: Codex GPT-6 · unspecified · contributor",
        blocked: "openai",
        otherSigners: ["Claude Opus 5.5", "Grok 4.7"],
      },
      {
        pr: 2400,
        sha: "b515f6c59c6cfb19d3088d232781ce65e3d385aa",
        login: "33GRIM33",
        message: "fix: contributor change\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: Codex GPT-6 · unspecified · contributor",
        blocked: "openai",
        otherSigners: ["Claude Opus 5.5", "Grok 4.7"],
      },
      {
        pr: 2403,
        sha: "c45adc39f1a9966070ab80b1a8461796d8334841",
        login: "diosmentiras",
        message: "fix: contributor change\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: Codex GPT-6 · unspecified · outside contributor",
        blocked: "openai",
        otherSigners: ["Claude Opus 5.5", "Grok 4.7"],
      },
      {
        pr: 2386,
        sha: "c523b3b9cbb39ccd4758643b0bc4825f77bbe60a",
        login: "raaje108",
        message: "fix: contributor change\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: GPT-6 · effort not exposed · contributor",
        blocked: "openai",
        otherSigners: ["Claude Opus 5.5", "Grok 4.7"],
      },
    ] as const;
    for (const entry of cases) {
      const commit = {
        sha: entry.sha,
        parents: [{ sha: "0".repeat(40) }],
        author: { login: entry.login, type: "User" },
        committer: { login: entry.login, type: "User" },
        commit: { message: entry.message },
      };
      const result = await carried(
        commit,
        entry.otherSigners.map((model, index) => sign(930 + index, model)),
        `Carries #${entry.pr}`,
        entry.pr,
      );
      expect(result.ok, `#${entry.pr}: ${result.gaps.join("; ")}`).toBe(true);
      if (entry.blocked) {
        expect(result.authorLabs, `#${entry.pr} excludes ${entry.blocked}`).toContain(entry.blocked);
      }
    }
  });

  test("F18. an internal fast PR with a signed commit and an unsigned two-parent merge commit is refused with two eligible signs", async () => {
    const unsignedMerge = {
      sha: fixture.head,
      parents: [{ sha: "1".repeat(40) }, { sha: "2".repeat(40) }],
      author: { login: "floor", type: "User" },
      committer: { login: "floor", type: "User" },
      commit: { message: "Merge branch 'next' into feature" },
    };
    const result = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "" },
      changedFiles: ["docs/note.md"],
      commits: [clone(fixture.commits[0]), unsignedMerge],
      comments: [fastGate(), sign(950, "Gemini Neon 4"), sign(951, "Grok 4.7")] as typeof fixture.comments,
      reviews: [],
    }));
    expect(result.ok).toBe(false);
    expect(result.pending).toBe(false);
    expect(result.refused.join("\n")).toMatch(/a1b2c3d4e5f6.*(?:Agent trailer|unrecognized Agent trailer)/i);
  });

  test("F19. a carry with a verified outside source needs two labs even when all signed commits are ours", async () => {
    const ownCommit = {
      sha: "7".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "floor", type: "User" },
      committer: { login: "floor", type: "User" },
      commit: { message: "fix: our own signed change\n\nAgent: DeepSeek V4.1 Flash · builder" },
    };
    const sourcePull = {
      number: 500,
      state: "closed",
      user: { login: "alice-contributor", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "fix", sha: ownCommit.sha, repo: { full_name: "alice-contributor/material" } },
    };
    const run = (comments: unknown[]) => verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #500" },
      changedFiles: ["docs/note.md"],
      commits: [clone(fixture.commits[0]), ownCommit, mergeOf(ownCommit.sha)],
      comments: [fastGate(), ...comments] as typeof fixture.comments,
      reviews: [],
      readCarriedPull: async (number: number) => number === 500
        ? { pull: sourcePull, commits: [{ sha: ownCommit.sha }] }
        : null,
    }));
    const oneLab = await run([sign(960, "Grok 4.7")]);
    expect(oneLab.ok).toBe(false);
    expect(oneLab.missing.join("\n")).toMatch(/need 2 distinct lab/);
    const twoLabs = await run([sign(961, "Grok 4.7"), sign(962, "Claude Opus 5.5")]);
    expect(twoLabs.ok, twoLabs.gaps.join("; ")).toBe(true);
  });

  test("F20. #2425 copies of our commits refused at the outside head while a carry of only the two real commits passes", async () => {
    const copy = {
      sha: "7d8f6100f92a993e584d1352cbaf804c0eb4f4bf",
      parents: [{ sha: "2e56c3893f3693fb54240a33ec23f7a7d8be0cb7" }, { sha: "aedc4f3d55fa78ca33a826eca1106a56907009bf" }],
      author: { login: "jay23606", type: "User" },
      committer: { login: "jay23606", type: "User" },
      commit: {
        message: "chore(train): merge bottom sheet motion fix (#2292, caa442c00)\n\nAgent: DeepSeek V4.1 Flash · operator",
        author: { name: "floor" },
        committer: { name: "floor" },
      },
    };
    const outsideHead = await verifyEvidence(input({
      pull: {
        ...clone(fixture.pull),
        number: 2425,
        user: { login: "jay23606", type: "User" },
        author_association: "CONTRIBUTOR",
        head: { ref: "pr-ai/2422-18f57efb0d8a3a9b", sha: fixture.head, repo: { full_name: "jay23606/material" } },
        body: "",
      },
      changedFiles: ["docs/note.md"],
      commits: [copy],
      comments: [fastGate(), sign(970, "Gemini Neon 4"), sign(971, "Grok 4.7")] as typeof fixture.comments,
      reviews: [],
    }));
    expect(outsideHead.ok).toBe(false);
    expect(outsideHead.refused.join("\n")).toMatch(/copies a team commit with an outside GitHub login/i);
    expect(outsideHead.authorLabs).toEqual([]);

    const real1 = {
      sha: "0cce7cc88f331628b60bf6f70b6360d204c3ebab",
      parents: [{ sha: "83ba1b2bf5c35f6cb2e54d73a47f0bf3a04dd4bb" }],
      author: { login: "pr-ai", type: "User" },
      committer: { login: "pr-ai", type: "User" },
      commit: {
        message: "fix(top-app-bar): unknown or empty type normalizes to small",
        author: { name: "PR-AI" },
        committer: { name: "PR-AI" },
      },
    };
    const real2 = {
      sha: "141bf4ae1dda9540d60d538bee394b1100a7036b",
      parents: [{ sha: real1.sha }],
      author: { login: "jay23606", type: "User" },
      committer: { login: "jay23606", type: "User" },
      commit: {
        message: "Address review feedback",
        author: { name: "jay23606" },
        committer: { name: "jay23606" },
      },
    };
    const sourcePull = {
      number: 2425,
      state: "closed",
      user: { login: "jay23606", type: "User" },
      author_association: "CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "pr-ai/2422-18f57efb0d8a3a9b", sha: "ae4eb9fd2ae120caddfc00bf26b0c075245bb39d", repo: { full_name: "jay23606/material" } },
      commits: 571,
    };
    const fullList = [
      { sha: real1.sha },
      { sha: real2.sha },
      ...Array.from({ length: 569 }, (_, i) => ({ sha: (i + 1).toString(16).padStart(40, "0") })),
    ];
    const carriedResult = await verifyEvidence(input({
      pull: { ...clone(fixture.pull), body: "Carries #2425" },
      changedFiles: ["docs/note.md"],
      commits: [real1, real2, mergeOf(real2.sha)],
      comments: [fastGate(), sign(980, "Claude Opus 5.5"), sign(981, "Grok 4.7")] as typeof fixture.comments,
      reviews: [],
      readCarriedPull: async (number: number) => number === 2425
        ? { pull: sourcePull, commits: fullList }
        : null,
    }));
    expect(carriedResult.ok, carriedResult.gaps.join("; ")).toBe(true);
  });
});
