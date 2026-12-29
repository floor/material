// test/build/backport-label-decided.test.ts
//
// The backport label is decided before a merge. A fix that changes nothing in
// the published package succeeds at once. A package change with no label stays
// pending while the pull request is open, and merge-evidence names that gap.
// A closed pull request never keeps a pending or failed backport-label status.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { evaluateBackportLabel, publishBackportLabel } from "../../scripts/release/backport-label";
import { verifyEvidence, type EvidenceInput, type MergeEvidenceRules } from "../../scripts/merge-evidence";
import type { PrSignalRequest } from "../../scripts/pr-policy-signal";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const fixture = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/recorded.json"), "utf8"));
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const repository = "floor/material";
const headRepo = "alice/material";
const head = "1".repeat(40);
const branch = "fix/shape";
const pull = {
  number: 42, state: "open", title: "fix(button): preserve shape", labels: [] as { name: string }[],
  head: { sha: head, ref: branch, repo: { full_name: headRepo } },
  base: { ref: "next", repo: { full_name: repository } },
  user: { login: "floor" },
  author_association: "MEMBER",
};
const run = {
  event: "pull_request",
  path: ".github/workflows/pr-policy-signal.yml",
  conclusion: "success",
  repository: { full_name: repository },
  head_repository: { full_name: headRepo },
  head_branch: branch,
  head_sha: head,
  pull_requests: [{ number: pull.number }],
};

const PACKAGE_FILE = "src/components/button/button.ts";
const TOOLING_FILE = "scripts/ci-checks.ts";
const NO_PACKAGE = "No package change, no backport needed";
const OUTSIDE = "Maintainers choose the backport label before merging.";
const UNDECIDED = "Merged without a label decision";
const CLOSED_UNMERGED = "Closed without merging";
type LabelOptions = { outside?: boolean; files?: readonly string[] };
const closedRun = { ...run, pull_requests: [] as { number: number }[] };

const evidence = (overrides: Partial<EvidenceInput> = {}): EvidenceInput => ({
  rules,
  head: fixture.head,
  pull: clone(fixture.pull),
  branchTip: fixture.branch.commit.sha,
  changedFiles: clone(fixture.changedFiles),
  commits: clone(fixture.commits),
  comments: clone(fixture.comments),
  reviews: clone(fixture.reviews),
  compare: async (base: string, tip: string) => fixture.compare[`${base}...${tip}`] ?? null,
  run: async (id: string) => (fixture.runs[id] ?? null),
  runJobs: async (id: string) => (fixture.jobs[id] ?? null),
  ...overrides,
});

describe("backport label decided before the merge", () => {
  test("a fix with no package change succeeds at once", () => {
    expect(evaluateBackportLabel("fix(ci): skip browsers", [], { files: [TOOLING_FILE] } as LabelOptions)).toEqual({
      ok: true,
      state: "success",
      isFix: true,
      reason: NO_PACKAGE,
    });
    expect(evaluateBackportLabel("fix(docs): name the field", [], { files: ["README.md"] } as LabelOptions).reason).toBe(NO_PACKAGE);
  });

  test("a package change with no label stays pending while the pull request is open", () => {
    expect(evaluateBackportLabel("fix(button): preserve shape", [], { files: [PACKAGE_FILE] } as LabelOptions)).toMatchObject({
      ok: false,
      state: "pending",
      isFix: true,
    });
  });

  test("outside pull requests keep today's sentence", () => {
    expect(evaluateBackportLabel("fix(button): preserve shape", [], { outside: true, files: [PACKAGE_FILE] } as LabelOptions)).toEqual({
      ok: true,
      state: "success",
      isFix: true,
      reason: OUTSIDE,
    });
  });

  test("merge-evidence names an undecided label as a gap on an open package fix", async () => {
    const result = await verifyEvidence(evidence({
      pull: { ...clone(fixture.pull), title: "fix(button): preserve shape", labels: [] },
      changedFiles: [PACKAGE_FILE],
    }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/backport label/i);
  });

  test("merge-evidence names both labels at once as an undecided gap", async () => {
    const result = await verifyEvidence(evidence({
      pull: {
        ...clone(fixture.pull),
        title: "fix(button): preserve shape",
        labels: [{ name: "backport" }, { name: "no-backport" }],
      },
      changedFiles: [PACKAGE_FILE],
    }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/backport label/i);
  });

  test("merge-evidence does not name that gap when the fix changes no package path", async () => {
    const result = await verifyEvidence(evidence({
      pull: { ...clone(fixture.pull), title: "fix(ci): skip browsers", labels: [] },
      changedFiles: [TOOLING_FILE],
    }));
    expect(result.gaps.join("\n")).not.toMatch(/backport label/i);
  });

  test("an open package fix with no label publishes pending", async () => {
    const writes: { path: string; data: unknown }[] = [];
    const request: PrSignalRequest = async (path, method, data) => {
      if (method === "POST") {
        writes.push({ path, data });
        return new Response(null, { status: 201 });
      }
      if (path.startsWith("pulls?")) return Response.json([pull]);
      if (path === "pulls/42/files" || path.startsWith("pulls/42/files?")) {
        return Response.json([{ filename: PACKAGE_FILE }]);
      }
      return Response.json(pull);
    };
    expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
    expect(writes.pop()).toMatchObject({
      path: `statuses/${head}`,
      data: { context: "backport-label", state: "pending" },
    });
  });

  test("an open fix with no package change publishes success at once", async () => {
    const writes: { path: string; data: unknown }[] = [];
    const tooling = { ...pull, title: "fix(ci): skip browsers" };
    const request: PrSignalRequest = async (path, method, data) => {
      if (method === "POST") {
        writes.push({ path, data });
        return new Response(null, { status: 201 });
      }
      if (path.startsWith("pulls?")) return Response.json([tooling]);
      if (path === "pulls/42/files" || path.startsWith("pulls/42/files?")) {
        return Response.json([{ filename: TOOLING_FILE }]);
      }
      return Response.json(tooling);
    };
    expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
    expect(writes.pop()).toMatchObject({
      path: `statuses/${head}`,
      data: { context: "backport-label", state: "success", description: NO_PACKAGE },
    });
  });

  test("on close, a pending backport-label status is settled from the commit when pull_requests is empty", async () => {
    const closed = { ...pull, state: "closed", merged_at: "2026-12-29T10:00:00Z", labels: [] };
    const writes: { path: string; data: unknown }[] = [];
    const request: PrSignalRequest = async (path, method, data) => {
      if (method === "POST") {
        writes.push({ path, data });
        return new Response(null, { status: 201 });
      }
      if (path === "pulls/42") return Response.json(closed);
      if (path.startsWith("pulls?")) return Response.json([]);
      if (path === `commits/${head}/pulls` || path.startsWith(`commits/${head}/pulls?`)) {
        return Response.json([closed]);
      }
      if (path === `commits/${head}/status` || path.startsWith(`commits/${head}/status?`)) {
        return Response.json({ statuses: [{ context: "backport-label", state: "pending" }] });
      }
      if (path.startsWith(`commits/${head}/statuses`)) {
        return Response.json([{ context: "backport-label", state: "pending" }]);
      }
      return Response.json(closed);
    };
    expect(await publishBackportLabel(request, { workflow_run: closedRun }, repository)).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      path: `statuses/${head}`,
      data: { context: "backport-label", description: UNDECIDED },
    });
    expect((writes[0]!.data as { state: string }).state).not.toBe("pending");
  });

  test("on close without a merge, a pending status is settled as closed without merging", async () => {
    const closed = { ...pull, state: "closed", merged_at: null, labels: [] };
    const writes: { path: string; data: unknown }[] = [];
    const request: PrSignalRequest = async (path, method, data) => {
      if (method === "POST") {
        writes.push({ path, data });
        return new Response(null, { status: 201 });
      }
      if (path === "pulls/42") return Response.json(closed);
      if (path.startsWith("pulls?")) return Response.json([]);
      if (path === `commits/${head}/pulls` || path.startsWith(`commits/${head}/pulls?`)) {
        return Response.json([closed]);
      }
      if (path === `commits/${head}/status` || path.startsWith(`commits/${head}/status?`)) {
        return Response.json({ statuses: [{ context: "backport-label", state: "pending" }] });
      }
      if (path.startsWith(`commits/${head}/statuses`)) {
        return Response.json([{ context: "backport-label", state: "pending" }]);
      }
      return Response.json(closed);
    };
    expect(await publishBackportLabel(request, { workflow_run: closedRun }, repository)).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      path: `statuses/${head}`,
      data: { context: "backport-label", description: CLOSED_UNMERGED },
    });
    expect((writes[0]!.data as { state: string }).state).not.toBe("pending");
  });

  test("on close, an already decided backport-label status is left unchanged", async () => {
    const closed = { ...pull, state: "closed", merged_at: "2026-12-29T10:00:00Z", labels: [{ name: "no-backport" }] };
    const writes: { path: string; data: unknown }[] = [];
    const request: PrSignalRequest = async (path, method, data) => {
      if (method === "POST") {
        writes.push({ path, data });
        return new Response(null, { status: 201 });
      }
      if (path === "pulls/42") return Response.json(closed);
      if (path.startsWith("pulls?")) return Response.json([]);
      if (path === `commits/${head}/pulls` || path.startsWith(`commits/${head}/pulls?`)) {
        return Response.json([closed]);
      }
      if (path === `commits/${head}/status` || path.startsWith(`commits/${head}/status?`)) {
        return Response.json({ statuses: [{ context: "backport-label", state: "success" }] });
      }
      if (path.startsWith(`commits/${head}/statuses`)) {
        return Response.json([{ context: "backport-label", state: "success" }]);
      }
      return Response.json(closed);
    };
    expect(await publishBackportLabel(request, { workflow_run: closedRun }, repository)).toBe(0);
    expect(writes).toEqual([]);
  });

  test("on close, a failed backport-label status from both labels is settled", async () => {
    const closed = {
      ...pull,
      state: "closed",
      merged_at: "2026-12-29T10:00:00Z",
      labels: [{ name: "backport" }, { name: "no-backport" }],
    };
    const writes: { path: string; data: unknown }[] = [];
    const request: PrSignalRequest = async (path, method, data) => {
      if (method === "POST") {
        writes.push({ path, data });
        return new Response(null, { status: 201 });
      }
      if (path === "pulls/42") return Response.json(closed);
      if (path.startsWith("pulls?")) return Response.json([]);
      if (path === `commits/${head}/pulls` || path.startsWith(`commits/${head}/pulls?`)) {
        return Response.json([closed]);
      }
      if (path === `commits/${head}/status` || path.startsWith(`commits/${head}/status?`)) {
        return Response.json({ statuses: [{ context: "backport-label", state: "failure" }] });
      }
      if (path.startsWith(`commits/${head}/statuses`)) {
        return Response.json([{ context: "backport-label", state: "failure" }]);
      }
      return Response.json(closed);
    };
    expect(await publishBackportLabel(request, { workflow_run: closedRun }, repository)).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      path: `statuses/${head}`,
      data: { context: "backport-label", state: "success", description: UNDECIDED },
    });
  });

  test("on close, a pending status is left alone when another open pull request shares the head", async () => {
    const closed = { ...pull, state: "closed", merged_at: "2026-12-29T10:00:00Z", labels: [] };
    const other = { ...pull, number: 44, state: "open", head: { ...pull.head, ref: "fix/other" } };
    const writes: { path: string; data: unknown }[] = [];
    const request: PrSignalRequest = async (path, method, data) => {
      if (method === "POST") {
        writes.push({ path, data });
        return new Response(null, { status: 201 });
      }
      if (path === "pulls/42") return Response.json(closed);
      if (path === "pulls/44") return Response.json(other);
      if (path.startsWith("pulls?")) return Response.json([other]);
      if (path === `commits/${head}/pulls` || path.startsWith(`commits/${head}/pulls?`)) {
        return Response.json([closed, other]);
      }
      if (path === "pulls/44/files" || path.startsWith("pulls/44/files?")) {
        return Response.json([{ filename: PACKAGE_FILE }]);
      }
      if (path === `commits/${head}/status` || path.startsWith(`commits/${head}/status?`)) {
        return Response.json({ statuses: [{ context: "backport-label", state: "pending" }] });
      }
      return Response.json(closed);
    };
    expect(await publishBackportLabel(request, { workflow_run: closedRun }, repository)).toBe(0);
    expect(writes.every((write) => (write.data as { description?: string }).description !== UNDECIDED)).toBe(true);
  });
});
