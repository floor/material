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
const initialPlanCommit = "a".repeat(40);
const advancedPlanCommit = "b".repeat(40);
const previousTag = "refs/tags/v3.23.15";
const releasePlanHistory = `log --first-parent --reverse --full-history --format=%H ${base}..${head} -- ${BACKPORT_PLAN_PATH}`;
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
        case `ls-tree ${base} -- ${BACKPORT_PLAN_PATH}`:
          return { code: 0, stdout: `100644 blob ${base}\t${BACKPORT_PLAN_PATH}\n` };
        case releasePlanHistory:
          return { code: 0, stdout: `${head}\n` };
        case `show ${base}:${BACKPORT_PLAN_PATH}`:
          return { code: 0, stdout: `Release: 3.23.15\nNext: ${previousCutoff}\nDefer #12 to 3.23.16 | needs attention\n` };
        case `show ${head}:${BACKPORT_PLAN_PATH}`: return { code: 0, stdout: plan };
        case `rev-list --first-parent ${afterFreeze}`: return { code: 0, stdout: `${afterFreeze}\n${cutoff}\n${sourceMerge}\n${previousCutoff}\n` };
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
  return { input, source, setReleaseMessage: (message: string) => { releaseCommit = { ...releaseCommit, commit: { message } }; } };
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

  test("refuses a cutoff rewind anywhere in the release branch history", async () => {
    const { input } = fixture();
    const git = input.git;
    input.git = async args => {
      switch (args.join(" ")) {
        case releasePlanHistory: return { code: 0, stdout: `${initialPlanCommit}\n${advancedPlanCommit}\n${head}\n` };
        case `show ${initialPlanCommit}:${BACKPORT_PLAN_PATH}`: return { code: 0, stdout: plan };
        case `show ${advancedPlanCommit}:${BACKPORT_PLAN_PATH}`: return { code: 0, stdout: plan.replace(cutoff, afterFreeze) };
        default: return git(args);
      }
    };
    await expect(rehearseBackportPlan(input)).rejects.toThrow("backport cutoff moved backward");
  });

  test("uses the previously published tag's recorded freeze when the base lacks a plan", async () => {
    const { input } = fixture();
    const git = input.git;
    input.git = async args => {
      switch (args.join(" ")) {
        case `ls-tree ${base} -- ${BACKPORT_PLAN_PATH}`:
        case `show ${base}:${BACKPORT_PLAN_PATH}`: return { code: args[0] === "show" ? 128 : 0, stdout: "" };
        case `ls-tree ${previousTag} -- ${BACKPORT_PLAN_PATH}`:
          return { code: 0, stdout: `100644 blob ${base}\t${BACKPORT_PLAN_PATH}\n` };
        case `show ${previousTag}:${BACKPORT_PLAN_PATH}`: return git(["show", `${base}:${BACKPORT_PLAN_PATH}`]);
        default: return git(args);
      }
    };
    expect(await rehearseBackportPlan(input)).toMatchObject({ carried: [2353], deferred: [12], failures: [] });
  });

  test("fails closed when the previous freeze is unrecorded", async () => {
    const { input } = fixture();
    const git = input.git;
    input.git = async args => {
      switch (args.join(" ")) {
        case `ls-tree ${base} -- ${BACKPORT_PLAN_PATH}`:
        case `ls-tree ${previousTag} -- ${BACKPORT_PLAN_PATH}`: return { code: 0, stdout: "" };
        case `show ${base}:${BACKPORT_PLAN_PATH}`: return { code: 128, stdout: "" };
        default: return git(args);
      }
    };
    await expect(rehearseBackportPlan(input)).rejects.toThrow("could not determine the recorded next freeze for v3.23.15");
  });

  test("a first plan can name the earlier freeze and prove a carry from the previous release", async () => {
    const { input, source, setReleaseMessage } = fixture();
    const git = input.git;
    const read = input.read;
    const tagged = "d".repeat(40);
    const previousBase = "e".repeat(40);
    const previousHead = "f".repeat(40);
    const bootstrap = `Release: 3.23.17\nNext: ${cutoff}\nStart: ${previousCutoff} from #2353 in v3.23.15 | verified prior freeze\n`;
    const previousRelease = {
      number: 2347, merged: true, merged_at: "2026-12-27T20:43:59Z", merge_commit_sha: tagged,
      base: { ref: "main", sha: previousBase, repo: { full_name: rules.repository } },
      head: { ref: "release/3.23.15", sha: previousHead }, commits: 1,
    };
    const laterTag = "0".repeat(40);
    const laterHead = "c".repeat(40);
    const laterRelease = {
      ...previousRelease,
      number: 2370, merge_commit_sha: laterTag,
      base: { ...previousRelease.base, sha: tagged },
      head: { ref: "release/3.23.16", sha: laterHead },
    };
    input.version = "3.23.17";
    input.previousVersion = "3.23.16";
    input.pull.head.ref = "release/3.23.17";
    setReleaseMessage("chore: record release bookkeeping");
    input.git = async args => {
      switch (args.join(" ")) {
        case `ls-tree ${base} -- ${BACKPORT_PLAN_PATH}`:
        case `ls-tree refs/tags/v3.23.16 -- ${BACKPORT_PLAN_PATH}`: return { code: 0, stdout: "" };
        case `show ${head}:${BACKPORT_PLAN_PATH}`: return { code: 0, stdout: bootstrap };
        case `rev-list --parents -n 1 ${previousTag}`:
          return { code: 0, stdout: `${tagged} ${previousBase} ${previousHead}\n` };
        case "rev-list --parents -n 1 refs/tags/v3.23.16":
          return { code: 0, stdout: `${laterTag} ${tagged} ${laterHead}\n` };
        case `merge-base --is-ancestor ${laterTag} ${base}`:
        case `merge-base --is-ancestor ${tagged} ${base}`: return { code: 0, stdout: "" };
        default: return git(args);
      }
    };
    input.read = async (uri, ...args) => {
      switch (uri.split("?")[0]) {
        case `commits/${tagged}/pulls`: return Response.json([previousRelease]);
        case `commits/${laterTag}/pulls`: return Response.json([laterRelease]);
        case `commits/${laterHead}/pulls`: return Response.json([]);
        case `commits/${laterHead}`: return Response.json({ sha: laterHead, files: [{ ...patch, filename: "CHANGELOG.md" }] });
        case `compare/${tagged}...${laterHead}`: return Response.json({ total_commits: 1, commits: [{
          sha: laterHead, parents: [{ sha: tagged }], commit: { message: "docs: record the next patch" },
        }] });
        case `commits/${head}/pulls`: return Response.json([]);
        case `commits/${head}`: return Response.json({ sha: head, files: [{ ...patch, filename: BACKPORT_PLAN_PATH }] });
        case `commits/${previousHead}`: return Response.json({ sha: previousHead, files: [patch] });
        case `compare/${previousBase}...${previousHead}`: return Response.json({ total_commits: 1, commits: [{
          sha: previousHead, parents: [{ sha: previousBase }],
          commit: { message: `fix: carry #2353\n\nRelease-Carry: #2353 ${sourceMerge}\n\nAgent: GPT Sol 6.2 · builder` },
        }] });
        default: return read(uri, ...args);
      }
    };
    input.api = async <T>(path: string) => {
      if (path === `repos/${rules.repository}/pulls/2353`) return source as T;
      if (path === `repos/${rules.repository}/pulls/2370`) return laterRelease as T;
      expect(path).toBe(`repos/${rules.repository}/pulls/2347`);
      return previousRelease as T;
    };
    expect(await rehearseBackportPlan(input)).toEqual({ cutoff, carried: [2353], deferred: [], failures: [], pending: [] });
  });

  test("distinguishes a failed read of the previous plan from an absent path", async () => {
    const { input } = fixture();
    const git = input.git;
    input.git = async args => args.join(" ") === `show ${base}:${BACKPORT_PLAN_PATH}`
      ? { code: 128, stdout: "" } : git(args);
    await expect(rehearseBackportPlan(input)).rejects.toThrow(`could not read ${BACKPORT_PLAN_PATH} at ${base}`);
  });

  for (const merge of [undefined, "c".repeat(40)]) {
    test(`re-reads a merged next PR if the association's merge SHA is ${merge ? "different" : "missing"}`, async () => {
      const { input, source } = fixture();
      const read = input.read;
      input.read = (uri, ...args) => uri.startsWith(`commits/${sourceMerge}/pulls?`)
        ? Promise.resolve(Response.json([{ ...source, merge_commit_sha: merge }])) : read(uri, ...args);
      const refreshed: string[] = [];
      input.api = async <T>(path: string) => {
        refreshed.push(path);
        return source as T;
      };
      expect(await rehearseBackportPlan(input)).toMatchObject({ carried: [2353], failures: [] });
      expect(refreshed).toEqual([`repos/${rules.repository}/pulls/2353`]);
    });
  }

  test("keeps the refreshed exact next PR when a second association refers to another merge", async () => {
    const { input, source } = fixture();
    const read = input.read;
    const unrelated = { ...source, number: 2354, merge_commit_sha: "c".repeat(40) };
    input.read = (uri, ...args) => uri.startsWith(`commits/${sourceMerge}/pulls?`)
      ? Promise.resolve(Response.json([{ ...source, merge_commit_sha: undefined }, unrelated])) : read(uri, ...args);
    input.api = async <T>(path: string) => (path.endsWith("/2353") ? source : unrelated) as T;

    expect(await rehearseBackportPlan(input)).toMatchObject({ carried: [2353], failures: [], pending: [] });
  });

  test("a failed association read stays red even when another pull matches", async () => {
    const { input, source } = fixture();
    const read = input.read;
    const unreadable = { ...source, number: 2354, merge_commit_sha: undefined };
    input.read = (uri, ...args) => uri.startsWith(`commits/${sourceMerge}/pulls?`)
      ? Promise.resolve(Response.json([source, unreadable])) : read(uri, ...args);
    input.api = async () => { throw new Error("502 Bad Gateway"); };

    await expect(rehearseBackportPlan(input)).rejects.toThrow("could not read PR #2354");
  });

  test("refuses an associated merged next PR whose refreshed merge SHA still differs", async () => {
    const { input, source } = fixture();
    const read = input.read;
    const inconsistent = { ...source, merge_commit_sha: "c".repeat(40) };
    input.read = (uri, ...args) => uri.startsWith(`commits/${sourceMerge}/pulls?`)
      ? Promise.resolve(Response.json([inconsistent])) : read(uri, ...args);
    input.api = async <T>() => inconsistent as T;
    await expect(rehearseBackportPlan(input)).rejects.toThrow(`could not verify PR #2353 merged as ${sourceMerge}`);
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
