import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  expectedCoverageJobs,
  mergeEvidenceStatus,
  outsideNextOpenStatus,
  shouldSkipClosedFailureStatus,
  verifyEvidence,
  type EvidenceInput,
  type MergeEvidenceRules,
} from "../../scripts/merge-evidence";
import { gateOfJob } from "../../scripts/gate-log";
import { labsNamedInFreeformAgent } from "../../scripts/main-ci-proof";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;

const pendingEvidence = {
  ok: false,
  pending: true,
  missing: ["outside PR requires a green pull_request CI run at head aaaaaaaaaaaa"],
  refused: [],
};

const failedEvidence = {
  ok: false,
  pending: false,
  missing: [],
  refused: ["outside PR requires a green pull_request CI run at head aaaaaaaaaaaa"],
};

const passedEvidence = {
  ok: true,
  pending: false,
  missing: [],
  refused: [],
};

const outsidePull = (baseRef: string, state: "open" | "closed" = "open") => ({
  number: 2459,
  state,
  draft: false,
  title: "fix(icon-button): normalize",
  body: "",
  author_association: "FIRST_TIME_CONTRIBUTOR",
  user: { login: "volkan-creator", type: "User" },
  base: { ref: baseRef, sha: "0".repeat(40), repo: { id: 1, full_name: "floor/material" } },
  head: { sha: "a".repeat(40), ref: "fix/normalize", repo: { id: 777, full_name: "volkan-creator/material" } },
});

const teamPull = (baseRef: string, state: "open" | "closed" = "open") => ({
  number: 2465,
  state,
  draft: false,
  title: "fix(ci): update",
  body: "",
  author_association: "OWNER",
  user: { login: "floor", type: "User" },
  base: { ref: baseRef, sha: "0".repeat(40), repo: { id: 1, full_name: "floor/material" } },
  head: { sha: "a".repeat(40), ref: "fix/ci", repo: { id: 1, full_name: "floor/material" } },
});

describe("merge-evidence outside path (Part 4)", () => {
  test("open outside PR into next without a green run gets pending 'Waiting for maintainers'", () => {
    expect(outsideNextOpenStatus(outsidePull("next"), "floor/material")).toBe(true);
    expect(mergeEvidenceStatus(pendingEvidence, { outsideNextOpen: true })).toEqual({
      state: "pending",
      description: "Waiting for maintainers",
    });
  });

  test("open outside PR into next gets success with green pull_request CI and failure when its own code fails", () => {
    expect(mergeEvidenceStatus(passedEvidence, { outsideNextOpen: true })).toEqual({
      state: "success",
      description: "Merge evidence passes at this head",
    });
    const failed = mergeEvidenceStatus(failedEvidence, { outsideNextOpen: true });
    expect(failed.state).toBe("failure");
    expect(failed.description).toContain("outside PR requires a green pull_request CI run");
  });

  test("team PRs and PRs targeting main or release branches keep existing behavior", () => {
    expect(outsideNextOpenStatus(outsidePull("main"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(outsidePull("release/3.23.18"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(outsidePull("next", "closed"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(teamPull("next"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(teamPull("main"), "floor/material")).toBe(false);

    const teamPending = mergeEvidenceStatus(pendingEvidence, { outsideNextOpen: false });
    expect(teamPending.state).toBe("pending");
    expect(teamPending.description).not.toBe("Waiting for maintainers");
  });

  test("merged or closed PR never gets a new red status", () => {
    expect(shouldSkipClosedFailureStatus({ state: "closed" }, { state: "failure" })).toBe(true);
    expect(shouldSkipClosedFailureStatus({ state: "closed" }, { state: "success" })).toBe(false);
    expect(shouldSkipClosedFailureStatus({ state: "closed" }, { state: "pending" })).toBe(false);
    expect(shouldSkipClosedFailureStatus({ state: "open" }, { state: "failure" })).toBe(false);
  });
});

const outsideEvidenceInput = (
  baseRef: string,
  options: { ciConclusion?: "success" | "failure" | null; draft?: boolean; state?: "open" | "closed" } = {},
): EvidenceInput => {
  const head = "a".repeat(40);
  const pull = { ...outsidePull(baseRef, options.state ?? "open"), draft: options.draft ?? false };
  const hasRun = options.ciConclusion !== undefined;
  return {
    rules,
    head,
    pull,
    branchTip: "0".repeat(40),
    commits: [{
      sha: head,
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "volkan-creator" },
      committer: { login: "volkan-creator" },
      commit: { message: "fix(icon-button): normalize" },
    }],
    changedFiles: ["src/components/icon-button/api.ts"],
    comments: [],
    reviews: [],
    headRuns: hasRun
      ? [{
        id: 9001,
        name: "CI",
        path: ".github/workflows/ci.yml",
        event: "pull_request",
        status: options.ciConclusion === null ? "in_progress" : "completed",
        conclusion: options.ciConclusion,
        head_sha: head,
        head_branch: pull.head.ref,
        head_repository: { id: 777 },
        pull_requests: [{ number: pull.number }],
      }]
      : [],
    compare: async () => ({ status: "ahead", behind_by: 0 }),
    run: async () => null,
    runJobs: async () => [
      { name: "changes", status: "completed", conclusion: "success" },
      { name: "ci-ok", status: "completed", conclusion: "success" },
    ],
  };
};

describe("merge-evidence outside free-form Agent line", () => {
  const real2483 = "test(elements): cover switch custom element\n\nAgent: OpenAI coding assistant";
  const real2485 = "test(elements): cover checkbox custom element\n\nAgent: OpenAI coding assistant";

  test("outside commits with real free-form Agent lines (#2483 and #2485) pass with a note and record openai as an author lab", async () => {
    for (const message of [real2483, real2485]) {
      const base = outsideEvidenceInput("next", { ciConclusion: "success" });
      base.commits = [{
        sha: base.head,
        parents: [{ sha: "0".repeat(40) }],
        author: { login: "Murtuza-Chawala" },
        committer: { login: "Murtuza-Chawala" },
        commit: { message },
      }];
      const result = await verifyEvidence(base);
      expect(result.ok).toBe(true);
      expect(result.refused).toEqual([]);
      expect(result.authorLabs).toContain("openai");
      expect(result.notes?.some(note => note.includes("OpenAI coding assistant"))).toBe(true);
    }
  });

  test("outside commit with unknown free-form Agent line passes with a note and leaves authorLabs empty", async () => {
    const base = outsideEvidenceInput("next", { ciConclusion: "success" });
    base.commits = [{
      sha: base.head,
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "Murtuza-Chawala" },
      committer: { login: "Murtuza-Chawala" },
      commit: { message: "test(elements): add coverage\n\nAgent: custom local helper" },
    }];
    const result = await verifyEvidence(base);
    expect(result.ok).toBe(true);
    expect(result.refused).toEqual([]);
    expect(result.authorLabs).toEqual([]);
    expect(result.notes?.some(note => note.includes("custom local helper"))).toBe(true);
  });

  test("team commit with free-form Agent line is still refused", async () => {
    const base = outsideEvidenceInput("next", { ciConclusion: "success" });
    base.commits = [{
      sha: base.head,
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "floor" },
      committer: { login: "floor" },
      commit: { message: real2483 },
    }];
    const result = await verifyEvidence(base);
    expect(result.ok).toBe(false);
    expect(result.refused.some(gap => gap.includes("has no terminal Agent trailer"))).toBe(true);
  });
});

describe("merge-evidence own PR carrying outside free-form Agent line", () => {
  const fixture = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/recorded.json"), "utf8"));
  const real2483 = "test(elements): cover switch custom element\n\nAgent: OpenAI coding assistant";
  const real2375 = "fix(chip): trim gap\n\nAgent: OpenAI GPT (version not exposed) · effort not exposed · contributor";

  const makeOwnCarryInput = (
    carriedCommit: {
      sha: string;
      parents: { sha: string }[];
      author: { login: string };
      committer: { login: string };
      commit: { message: string };
    },
    options: { carriesBody?: string; reviewerModel?: string; proven?: boolean } = {},
  ): EvidenceInput => {
    const teamCommit = JSON.parse(JSON.stringify(fixture.commits[0]));
    const comments = JSON.parse(JSON.stringify(fixture.comments));
    // Ensure all coverage rows are satisfied by using an empty-src changedFiles list (docs-only/script) or matching fixture
    const secondSign = {
      id: 901,
      body: `Approve at ${fixture.head}\n\nReviewed.\n\n**Agent:** ${options.reviewerModel ?? "Claude Opus 5.6"} · reviewer`,
      author_association: "MEMBER",
      user: { login: "floor", type: "User" },
    };
    const outsidePull = {
      number: 2483,
      state: "open",
      user: { login: "Murtuza-Chawala", type: "User" },
      author_association: "CONTRIBUTOR",
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
      head: { ref: "test/switch", sha: carriedCommit.sha, repo: { full_name: "Murtuza-Chawala/material" } },
    };
    const changedFiles = ["src/components/button/button.ts"];
    const baseGateBody = String(comments[0].body).replace("Lane: core", "Lane: fast");
    const jobs = expectedCoverageJobs(changedFiles, { base: fixture.next, branch: "next", head: fixture.head });
    const missingRows = jobs
      .filter(job => !baseGateBody.includes(`\`${job.command}\``))
      .map(job => `| ${gateOfJob(job)} | \`${job.command}\` | pass | 0 |`)
      .join("\n");
    const filledGateBody = missingRows
      ? baseGateBody.replace("\n\nEngines:", `\n${missingRows}\n\nEngines:`)
      : baseGateBody;
    return {
      rules,
      head: fixture.head,
      pull: {
        ...JSON.parse(JSON.stringify(fixture.pull)),
        body: options.carriesBody ?? "Carries #2483",
      },
      branchTip: fixture.baseTip,
      commits: [carriedCommit, teamCommit],
      changedFiles,
      comments: [
        { ...comments[0], body: filledGateBody },
        ...comments.slice(1),
        secondSign,
      ],
      reviews: [],
      compare: async (base, head) => fixture.compare[`${base}...${head}`] ?? { status: "ahead", behind_by: 0 },
      run: async (id) => fixture.runs[id] ?? null,
      runJobs: async (id) => fixture.jobs[id] ?? null,
      readCarriedPull: async (number) => {
        if (options.proven === false) return null;
        if (number === 2483) return { pull: outsidePull, commits: [{ sha: carriedCommit.sha }] };
        return null;
      },
    };
  };

  test("carried and proven free-form Agent commit passes on own PR and excludes the named author lab from approving", async () => {
    const carried = {
      sha: "8".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "Murtuza-Chawala" },
      committer: { login: "Murtuza-Chawala" },
      commit: { message: real2483 },
    };
    const okResult = await verifyEvidence(makeOwnCarryInput(carried, { reviewerModel: "Claude Opus 5.6" }));
    expect(okResult.ok, okResult.gaps.join("\n")).toBe(true);
    expect(okResult.authorLabs).toContain("openai");

    // OpenAI trying to approve the PR must be refused as an author lab.
    const selfSign = await verifyEvidence(makeOwnCarryInput(carried, { reviewerModel: "GPT 5.4" }));
    expect(selfSign.ok).toBe(false);
    expect(selfSign.refused.join("\n")).toMatch(/signature at head from author lab openai/i);
  });

  test("carried and proven unrecognized-trailer commit also excludes its named vendor lab from approving", async () => {
    const carried = {
      sha: "7".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "Murtuza-Chawala" },
      committer: { login: "Murtuza-Chawala" },
      commit: { message: real2375 },
    };
    const selfSign = await verifyEvidence(makeOwnCarryInput(carried, { reviewerModel: "GPT 5.4" }));
    expect(selfSign.ok).toBe(false);
    expect(selfSign.authorLabs).toContain("openai");
    expect(selfSign.refused.join("\n")).toMatch(/signature at head from author lab openai/i);
  });

  test("unproven free-form Agent commit on own PR is refused", async () => {
    const unproven = {
      sha: "6".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "Murtuza-Chawala" },
      committer: { login: "Murtuza-Chawala" },
      commit: { message: real2483 },
    };
    const result = await verifyEvidence(makeOwnCarryInput(unproven, { carriesBody: "Fixes #10", proven: false }));
    expect(result.ok).toBe(false);
    expect(result.refused.join("\n")).toMatch(/666666666666.*Agent trailer/i);
  });

  test("team commit with free-form Agent line on own PR is refused even with Carries #N and matching SHA", async () => {
    const teamFreeform = {
      sha: "5".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: "floor" },
      committer: { login: "floor" },
      commit: { message: real2483 },
    };
    const result = await verifyEvidence(makeOwnCarryInput(teamFreeform, { reviewerModel: "Claude Opus 5.6" }));
    expect(result.ok).toBe(false);
    expect(result.refused.join("\n")).toMatch(/555555555555.*Agent trailer/i);
  });

  test("labsNamedInFreeformAgent recognises ChatGPT, Codex, and known names directly followed by digits without matching ordinary words", () => {
    expect(labsNamedInFreeformAgent("ChatGPT")).toEqual(["openai"]);
    expect(labsNamedInFreeformAgent("Codex CLI")).toEqual(["openai"]);
    expect(labsNamedInFreeformAgent("GPT5")).toEqual(["openai"]);
    expect(labsNamedInFreeformAgent("Grok4")).toEqual(["xai"]);
    expect(labsNamedInFreeformAgent("Claude4")).toEqual(["anthropic"]);
    expect(labsNamedInFreeformAgent("Gemini3")).toEqual(["google"]);
    expect(labsNamedInFreeformAgent("grokking codexing claudette geminis mistrals custom local helper")).toEqual([]);
  });
});
