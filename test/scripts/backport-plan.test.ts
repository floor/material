import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKPORT_PLAN_PATH, backportCoverage, initializeBackportPlan, parseBackportPlan, rehearseBackportPlan } from "../../scripts/release/backport-plan";
import type { MergeEvidenceRules } from "../../scripts/merge-evidence";
import rulesJson from "../../.github/merge-evidence-rules.json";

const rules = rulesJson as MergeEvidenceRules;
const previousCutoff = "1".repeat(40);
const cutoff = "2".repeat(40);
const afterFreeze = "3".repeat(40);
const base = "4".repeat(40);
const head = "5".repeat(40);
const sourceHead = "6".repeat(40);
const sourceBase = "7".repeat(40);
const sourceMerge = "8".repeat(40);
const patch = { filename: "src/example.ts", status: "modified", patch: "-before\n+after", additions: 1, deletions: 1 };
const plan = `Release: 3.23.16\nNext: ${cutoff}\nDefer #12 to 3.23.17 | needs a scoped follow-up\n`;

function fixture() {
  const source = {
    number: 2353, merged: true, merged_at: "2026-12-28T08:18:10Z", merge_commit_sha: sourceMerge,
    base: { ref: "next", sha: sourceBase, repo: { full_name: rules.repository } },
    head: { sha: sourceHead }, commits: 2, labels: [{ name: "backport" }],
  };
  const secondSourceCommit = { sha: sourceHead, commit: { message: "fix: second\n\nAgent: Gemini Neon 4 · builder" } };
  let releaseCommit = { sha: head, parents: [{ sha: base }], commit: { message: [
    "fix: carry the 3.23.16 patch bundle to stable", "",
    `Apply the reviewed patch delta from #2353 (${sourceHead} against ${sourceBase}) to the 3.23.15 release line. This is local release preparation while the bundle awaits merge into next.`, "", "Agent: GPT Sol 6.2 · builder",
  ].join("\n") } };
  const input: Parameters<typeof rehearseBackportPlan>[0] = {
    rules, repository: rules.repository, liveNext: afterFreeze, version: "3.23.16", previousVersion: "3.23.15",
    pull: { number: 2370, state: "open", draft: false, commits: 1,
      base: { ref: "main", sha: base }, head: { ref: "release/3.23.16", sha: head, repo: { full_name: rules.repository } } },
    api: async () => { throw new Error("the previous cutoff should be used instead of the release date"); },
    git: async args => {
      switch (args.join(" ")) {
        case `show ${base}:${BACKPORT_PLAN_PATH}`:
          return { code: 0, stdout: `Release: 3.23.15\nNext: ${previousCutoff}\nDefer #12 to 3.23.16 | needs attention\n` };
        case `show ${head}:${BACKPORT_PLAN_PATH}`: return { code: 0, stdout: plan };
        case `rev-list --first-parent ${afterFreeze}`: return { code: 0, stdout: `${afterFreeze}\n${cutoff}\n${sourceMerge}\n${previousCutoff}\n` };
        case `merge-base --is-ancestor ${previousCutoff} ${cutoff}`: return { code: 0, stdout: "" };
        case `rev-list --first-parent ${previousCutoff}..${cutoff}`: return { code: 0, stdout: `${cutoff}\n${sourceMerge}\n` };
        default: throw new Error(`unexpected git ${args.join(" ")}`);
      }
    },
    read: async uri => {
      const path = uri.split("?")[0];
      switch (path) {
        case `commits/${cutoff}/pulls`: return Response.json([]);
        case `commits/${sourceMerge}/pulls`: return Response.json([source]);
        case `compare/${base}...${head}`: return Response.json({ total_commits: 1, commits: [releaseCommit] });
        case "pulls/2353": return Response.json(source);
        case "pulls/2353/commits": return Response.json([
          { sha: "9".repeat(40), commit: { message: "fix: first\n\nAgent: GPT Sol 6.2 · builder" } }, secondSourceCommit,
        ]);
        case `commits/${head}`: return Response.json({ sha: head, files: [patch] });
        case `commits/${sourceMerge}`: return Response.json({ sha: sourceMerge, files: [patch] });
        case `commits/${sourceHead}`: return Response.json({ sha: sourceHead, files: [patch] });
        default: throw new Error(`unexpected read ${uri}`);
      }
    },
  };
  return { input, setReleaseMessage: (message: string) => { releaseCommit = { ...releaseCommit, commit: { message } }; } };
}

describe("release backport plan", () => {
  test("initializes the cutoff but never rewrites an existing freeze or deferral", async () => {
    const root = await mkdtemp(join(tmpdir(), "material-backport-plan-"));
    const file = join(root, BACKPORT_PLAN_PATH);
    try {
      expect(await initializeBackportPlan(root, "3.23.16", cutoff)).toBe(true);
      expect(await Bun.file(file).text()).toBe(`Release: 3.23.16\nNext: ${cutoff}\n`);
      await Bun.write(file, plan);
      expect(await initializeBackportPlan(root, "3.23.16", afterFreeze)).toBe(false);
      expect(await Bun.file(file).text()).toBe(plan);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("requires explicit unique deferrals to the next patch", () => {
    expect(parseBackportPlan(plan, "3.23.16").deferred.get(12)).toBe("needs a scoped follow-up");
    expect(() => parseBackportPlan(plan.replace("3.23.17", "3.23.18"), "3.23.16")).toThrow("invalid or duplicate");
    expect(() => parseBackportPlan(`${plan}Defer #12 to 3.23.17 | duplicate\n`, "3.23.16")).toThrow("invalid or duplicate");
    expect(() => parseBackportPlan(plan.replace(cutoff, cutoff.slice(0, 9)), "3.23.16")).toThrow("full next SHA");
  });

  test("refuses omissions and stale or redundant deferrals", () => {
    const parsed = parseBackportPlan(plan, "3.23.16");
    expect(backportCoverage(new Set([10]), new Set(), parsed).failures).toEqual([
      "#10 is due at 222222222222 and has no verified carry or deferral",
      "#12 is deferred but is outside the required backport set",
    ]);
    expect(backportCoverage(new Set([12]), new Set([12]), parsed).failures).toEqual(["#12 is both carried and deferred"]);
  });

  test("recognizes #2353 as a squash, carries forward the previous deferral, and stops at the freeze", async () => {
    const { input } = fixture();
    expect(await rehearseBackportPlan(input)).toEqual({ cutoff, carried: [2353], deferred: [12], failures: [], pending: [] });
  });

  test("a single cherry-pick cannot satisfy a multi-commit backport", async () => {
    const { input, setReleaseMessage } = fixture();
    setReleaseMessage(`fix: carry only the last commit\n\nRelease-Carry: #2353 ${sourceHead}\n\nAgent: GPT Sol 6.2 · builder\n(cherry picked from commit ${sourceHead})`);
    const result = await rehearseBackportPlan(input);
    expect(result.carried).toEqual([]);
    expect(result.failures.join("\n")).toContain("#2353 is due");
  });

  test("incomplete source evidence stays pending", async () => {
    const { input } = fixture();
    const read = input.read;
    input.read = (uri, ...args) => uri.startsWith("pulls/2353/commits?")
      ? Promise.resolve(Response.json([])) : read(uri, ...args);
    const result = await rehearseBackportPlan(input);
    expect(result.failures).toEqual([]);
    expect(result.pending.join("\n")).toContain("carried PR #2353 could not be read completely");
  });
});
