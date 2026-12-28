import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import {
  assessCandidate,
  buildReadyStatus,
  buildRedExplainedStatus,
  executeStatusCommand,
  FIRST_IN_LINE_STATUS,
  firstInLine,
  latestOwnCiRun,
  NEXT_RUN_LABEL,
  newestStatusByContext,
  QUEUE_SECTION_END,
  QUEUE_SECTION_START,
  readyLabsFromStatuses,
  readyStatusesByLab,
  reconcile,
  redExplainedJobsFromStatuses,
  redJobNames,
  releaseInProgress,
  renderQueueBody,
  type Api,
  type CiJob,
  type Comment,
  type Commit,
  type CommitStatus,
  type FirstInLineCandidate,
  type Pull,
  type Review,
  type Run,
} from "../../scripts/outside-first-in-line";

const SCRIPT = resolve(import.meta.dir, "../../scripts/outside-first-in-line.ts");
const hour = 3_600_000;
const opened = Date.parse("2026-12-28T10:00:00Z");
const at = (hours: number) => new Date(opened + hours * hour).toISOString();
const sha = "a".repeat(40);
const old = "b".repeat(40);
const member = { login: "floor", type: "User" };
const user = { login: "contributor", type: "User" };
const now = opened + 5 * hour;

const pr = (number = 100, changes: Partial<Pull> = {}): Pull => ({
  number,
  user,
  author_association: "CONTRIBUTOR",
  state: "open",
  draft: false,
  commits: 1,
  created_at: at(0),
  labels: [],
  base: { ref: "next", repo: { full_name: "floor/material" } },
  head: { sha, ref: "topic", repo: { id: 123, full_name: "floor/material" } },
  ...changes,
});
const run = (changes: Partial<Run> = {}): Run => ({
  id: 10,
  event: "pull_request",
  path: ".github/workflows/ci.yml",
  display_title: "CI",
  conclusion: "success",
  created_at: at(0),
  head_sha: sha,
  head_repository: { id: 123 },
  head_branch: "topic",
  pull_requests: [{ number: 100 }],
  status: "completed",
  ...changes,
});
const commit = (): Commit => ({ sha, author: user, committer: user, commit: { message: "Contributor change" } });
const comment = (body: string, time = 0.5, actor = member): Comment => ({
  id: Math.round(time * 1000),
  user: actor,
  body,
  created_at: at(time),
});

let nextStatusId = 1;
const status = (
  context: string,
  description: string,
  changes: Partial<CommitStatus> = {},
): CommitStatus => ({
  id: nextStatusId++,
  state: "success",
  context,
  description,
  creator: { login: "floor", type: "User" },
  created_at: at(0.5),
  ...changes,
});
const readyStatus = (lab: string, model: string, changes: Partial<CommitStatus> = {}): CommitStatus =>
  status(`review/${lab}`, `READY · ${model} · reviewer`, changes);
const explainedStatus = (job: string, reason = "known failure; carry will recover", changes: Partial<CommitStatus> = {}): CommitStatus =>
  status(`red-explained/${job}`, reason, changes);
const readyBoth = () => [readyStatus("google", "Gemini Neon 4"), readyStatus("xai", "Grok 4.7")];

const candidate = (changes: Partial<FirstInLineCandidate> = {}): FirstInLineCandidate => ({
  pr: pr(),
  reviews: [],
  comments: [],
  runs: [run()],
  commits: [commit()],
  statuses: [],
  ciJobs: [{ name: "build", conclusion: "success" }],
  ciJobsRunId: 10,
  ...changes,
});

function runCli(args: readonly string[], env: Record<string, string> = {}): { code: number; stdout: string; stderr: string } {
  const child = Bun.spawnSync(["bun", SCRIPT, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, ...env },
  });
  return { code: child.exitCode ?? 1, stdout: child.stdout.toString().trim(), stderr: child.stderr.toString().trim() };
}

describe("outside first in line statuses", () => {
  test("two READY commit statuses from two distinct non-author labs and green own CI make the next run", () => {
    const result = firstInLine([candidate({ statuses: readyBoth() })], { now, openPulls: [pr()] });
    expect(result.heldForRelease).toBe(false);
    expect(result.next?.number).toBe(100);
    expect(result.queue).toHaveLength(1);
    expect(result.assessments[0]?.readyLabs).toEqual(["google", "xai"]);
    expect(result.assessments[0]?.reasons).toEqual([]);
  });

  test("old READY comments are ignored; invalid descriptions and lab/model mismatches do not count", () => {
    const comments = [
      comment(`READY at ${sha}\n\n**Agent:** Gemini Neon 4 · reviewer`),
      comment(`Red explained at ${sha}: build — old comment form\n\n**Agent:** Grok 4.7 · reviewer`),
    ];
    const assessed = assessCandidate(candidate({
      comments,
      statuses: [
        readyStatus("google", "Gemini Neon 4"),
        status("review/anthropic", "READY · Grok 4.7 · reviewer"), // model lab xai != context anthropic
        status("review/mistral", "READY · Grok 4.7 · builder"), // wrong role
        status("review/deepseek", "READY · Mystery Model · reviewer"), // unknown lab/model
        readyStatus("xai", "Grok 4.7", { state: "failure" }),
        status("review/zhipu", "READY · GLM 5.3 · reviewer", { creator: { login: "contributor", type: "User" } }),
      ],
    }), now);
    expect(assessed.eligible).toBe(false);
    expect(assessed.readyLabs).toEqual(["google"]);
    expect(assessed.reasons).toContain("READY from 1/2 distinct non-author labs");
  });

  test("author labs cannot supply READY, and strict author history is required", () => {
    const authorCommit = {
      ...commit(),
      commit: { message: "Contributor fix\n\nAgent: Gemini Neon 4 · builder" },
    };
    const authorReady = assessCandidate(candidate({ statuses: readyBoth(), commits: [authorCommit] }), now);
    expect(authorReady.readyLabs).toEqual(["xai"]);
    expect(authorReady.eligible).toBe(false);

    const truncated = assessCandidate(candidate({ pr: pr(100, { commits: 2 }), statuses: readyBoth(), commits: [] }), now);
    expect(truncated.eligible).toBe(false);
    expect(truncated.reasons.some((reason) => reason.includes("author labs unavailable"))).toBe(true);
  });

  test("every red job of its own CI needs a live red-explained status at the current head", () => {
    const jobs: CiJob[] = [
      { name: "build", conclusion: "failure" },
      { name: "browser (chromium)", conclusion: "cancelled" },
      { name: "lint", conclusion: "success" },
      { name: "package", conclusion: "skipped" },
    ];
    expect(redJobNames(jobs)).toEqual(["browser (chromium)", "build"]);
    const redRun = run({ conclusion: "failure" });
    const noExplain = assessCandidate(candidate({
      runs: [redRun],
      ciJobs: jobs,
      statuses: readyBoth(),
    }), now);
    expect(noExplain.eligible).toBe(false);
    expect(noExplain.missingExplanations).toEqual(["browser (chromium)", "build"]);

    const explainStatuses = [
      ...readyBoth(),
      explainedStatus("build", "runner cache miss; rerun in carry"),
      explainedStatus("browser (chromium)", "cancelled by timeout; covered by rerun"),
    ];
    const fullExplain = assessCandidate(candidate({
      runs: [redRun],
      ciJobs: jobs,
      statuses: explainStatuses,
    }), now);
    expect(fullExplain.eligible).toBe(true);
    expect(fullExplain.redJobs).toEqual(["browser (chromium)", "build"]);
    expect(fullExplain.missingExplanations).toEqual([]);
    expect(redExplainedJobsFromStatuses(explainStatuses)).toEqual(new Map([
      ["build", "runner cache miss; rerun in carry"],
      ["browser (chromium)", "cancelled by timeout; covered by rerun"],
    ]));
  });

  test("newest status of a context counts; a later failure retracts READY or an explanation", () => {
    const retractedReady = assessCandidate(candidate({
      statuses: [
        readyStatus("google", "Gemini Neon 4", { id: 10 }),
        readyStatus("google", "Gemini Neon 4", { id: 11, state: "failure", description: "withdrawn" }),
        readyStatus("xai", "Grok 4.7", { id: 12 }),
      ],
    }), now);
    expect(retractedReady.readyLabs).toEqual(["xai"]);
    expect(retractedReady.eligible).toBe(false);

    const restored = assessCandidate(candidate({
      statuses: [
        readyStatus("google", "Gemini Neon 4", { id: 10 }),
        readyStatus("google", "Gemini Neon 4", { id: 11, state: "failure", description: "withdrawn" }),
        readyStatus("google", "Gemini Neon 4", { id: 13 }),
        readyStatus("xai", "Grok 4.7", { id: 12 }),
      ],
    }), now);
    expect(restored.readyLabs).toEqual(["google", "xai"]);
    expect(restored.eligible).toBe(true);

    const redRun = run({ conclusion: "failure" });
    const retractedRed = assessCandidate(candidate({
      runs: [redRun],
      ciJobs: [{ name: "build", conclusion: "failure" }],
      statuses: [
        ...readyBoth(),
        explainedStatus("build", "old reason", { id: 20 }),
        status("red-explained/build", "failed again", { id: 21, state: "failure" }),
      ],
    }), now);
    expect(retractedRed.missingExplanations).toEqual(["build"]);
    expect(retractedRed.eligible).toBe(false);

    const untrustedIgnored = assessCandidate(candidate({
      runs: [redRun],
      ciJobs: [{ name: "build", conclusion: "failure" }],
      statuses: [
        ...readyBoth(),
        explainedStatus("build", "trusted reason", { id: 20 }),
        status("red-explained/build", "outsider failure", {
          id: 21, state: "failure", creator: { login: "contributor", type: "User" },
        }),
      ],
    }), now);
    expect(untrustedIgnored.eligible).toBe(true);
    expect(newestStatusByContext([
      status("review/google", "READY · Gemini Neon 4 · reviewer", { id: 1, state: "failure" }),
      status("review/google", "READY · Gemini Neon 4 · reviewer", { id: 2, creator: { login: "github-actions[bot]", type: "Bot" } }),
    ]).get("review/google")?.id).toBe(2);
  });

  test("red status description must give a reason and exact job context", () => {
    const redRun = run({ conclusion: "failure" });
    const statuses = [
      ...readyBoth(),
      explainedStatus("build", "   "),
      status("red-explained/other job", "not this job"),
      status("red-explained/build", "failure is informed", { state: "failure" }),
    ];
    const result = assessCandidate(candidate({
      runs: [redRun],
      ciJobs: [{ name: "build", conclusion: "failure" }],
      statuses,
    }), now);
    expect(result.missingExplanations).toEqual(["build"]);
    expect(result.eligible).toBe(false);
  });

  test("latest own CI run wins and an ignored label rerun is skipped", () => {
    const oldRun = run({ id: 9, conclusion: "failure" });
    const ignored = run({ id: 11, conclusion: "success", display_title: "CI ignored label on PR #100 · run 11" });
    const latest = run({ id: 12, conclusion: "failure" });
    expect(latestOwnCiRun(pr(), [oldRun, ignored, latest])?.id).toBe(12);
    const result = assessCandidate(candidate({
      runs: [oldRun, ignored, latest],
      ciJobs: [{ name: "build", conclusion: "failure" }],
      ciJobsRunId: 12,
      statuses: readyBoth(),
    }), now);
    expect(result.eligible).toBe(false);
    expect(result.missingExplanations).toEqual(["build"]);
  });

  test("a running own CI run, draft, missing jobs or waiting state fails closed; a newer READY clears waiting", () => {
    const statuses = readyBoth();
    expect(assessCandidate(candidate({ runs: [run({ conclusion: null, status: "in_progress" })], statuses }), now).eligible).toBe(false);
    expect(assessCandidate(candidate({ pr: pr(100, { draft: true }), statuses }), now).eligible).toBe(false);
    expect(assessCandidate(candidate({ statuses, ciJobs: undefined }), now).reasons).toContain("CI jobs not loaded for run #10");
    const redRun = run({ conclusion: "failure" });
    expect(assessCandidate(candidate({ runs: [redRun], ciJobs: [], statuses }), now).eligible).toBe(false);

    const waitingOnly = assessCandidate(candidate({
      comments: [comment("State: waiting-on-author\nIs this intended?", 1)],
      statuses: [readyStatus("google", "Gemini Neon 4", { created_at: at(0.5) }), readyStatus("xai", "Grok 4.7", { created_at: at(0.6) })],
    }), now);
    expect(waitingOnly.state).toBe("waiting-on-author");
    expect(waitingOnly.eligible).toBe(false);

    const cleared = assessCandidate(candidate({
      comments: [comment("State: waiting-on-author\nIs this intended?", 1)],
      statuses: [readyStatus("google", "Gemini Neon 4", { created_at: at(2) }), readyStatus("xai", "Grok 4.7", { created_at: at(2) })],
    }), now);
    expect(cleared.state).toBe("maintainer-fixing");
    expect(cleared.eligible).toBe(true);
  });

  test("oldest first by created_at then number", () => {
    const make = (number: number, createdAt: string) => candidate({
      pr: pr(number, { created_at: createdAt }),
      runs: [run({ pull_requests: [{ number }] })],
      statuses: readyBoth(),
    });
    const result = firstInLine([
      make(300, at(1)),
      make(101, at(0)),
      make(100, at(0)),
      make(400, at(-1)),
    ], { now, openPulls: [] });
    expect(result.queue.map((item) => item.number)).toEqual([400, 100, 101, 300]);
    expect(result.next?.number).toBe(400);
  });

  test("release in progress holds nomination and ignores fork branch names", () => {
    const release = pr(500, {
      user: member,
      author_association: "OWNER",
      labels: [{ name: "release" }],
      base: { ref: "main", repo: { full_name: "floor/material" } },
      head: { sha: old, ref: "release/3.21.0", repo: { id: 123, full_name: "floor/material" } },
    });
    const promotion = pr(501, {
      user: member,
      author_association: "OWNER",
      base: { ref: "main", repo: { full_name: "floor/material" } },
      head: { sha: old, ref: "next", repo: { id: 123, full_name: "floor/material" } },
    });
    const forkRelease = pr(502, {
      base: { ref: "main", repo: { full_name: "floor/material" } },
      head: { sha: old, ref: "release/fake", repo: { id: 999, full_name: "contributor/material" } },
    });
    expect(releaseInProgress([release, promotion, forkRelease]).map((item) => item.number)).toEqual([500, 501]);
    const result = firstInLine([candidate({ statuses: readyBoth() })], {
      now,
      openPulls: [pr(), release],
    });
    expect(result.next?.number).toBe(100);
    expect(result.heldForRelease).toBe(true);
    expect(result.releaseInProgress).toEqual([{ number: 500, reason: "labelled release" }]);
  });

  test("queue body keeps the existing Outside queue markers and replaces only its own section", () => {
    const result = firstInLine([candidate({ statuses: readyBoth() })], { now, openPulls: [pr()] });
    const before = `Maintainers follow up.\n\n<!-- outside-queue:start -->\n- #100 — outside/ready-to-merge\n<!-- outside-queue:end -->`;
    const once = renderQueueBody(before, result);
    expect(once).toContain("<!-- outside-queue:start -->\n- #100 — outside/ready-to-merge\n<!-- outside-queue:end -->");
    expect(once).toContain(`${QUEUE_SECTION_START}\nNext outside run: #100\nOrder: #100`);
    expect(once).toContain("Hestia's n8n workflow");
    expect(once).toContain(QUEUE_SECTION_END);
    const twice = renderQueueBody(once, result);
    expect(twice).toBe(once);
    expect(twice.match(new RegExp(QUEUE_SECTION_START, "g"))).toHaveLength(1);
  });
});

interface FakeState {
  pulls: Pull[];
  reviews?: Record<number, Review[]>;
  comments?: Record<number, Comment[]>;
  runs?: Record<string, Run[]>;
  commits?: Record<number, Commit[]>;
  jobs?: Record<number, CiJob[]>;
  labels?: { name?: string }[];
  labeled?: { number: number; pull_request?: unknown }[];
  issues?: { number: number; title: string; body: string; user: { login: string }; pull_request?: unknown }[];
  statuses?: Record<string, CommitStatus[]>;
  failCommentsFor?: number;
  failStatusesFor?: string;
}

interface Call { path: string; method: string; data?: unknown }

function fakeApi(state: FakeState): { api: Api; calls: Call[] } {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  let nextStatusId = 5000;
  const api: Api = async (path, method = "GET", data) => {
    calls.push({ path, method, data });
    const [pathname, query = ""] = path.split("?");
    const params = new URLSearchParams(query);
    if (method === "GET") {
      if (pathname === "pulls" && params.get("state") === "open") return json(state.pulls);
      let match = /^pulls\/(\d+)\/reviews$/.exec(pathname);
      if (match) return json(state.reviews?.[Number(match[1])] ?? []);
      match = /^issues\/(\d+)\/comments$/.exec(pathname);
      if (match) {
        const number = Number(match[1]);
        if (state.failCommentsFor === number) return json({ error: "boom" }, 500);
        return json(state.comments?.[number] ?? []);
      }
      if (pathname === "actions/runs") {
        return json({ workflow_runs: state.runs?.[String(params.get("head_sha"))] ?? [] });
      }
      match = /^pulls\/(\d+)\/commits$/.exec(pathname);
      if (match) return json(state.commits?.[Number(match[1])] ?? []);
      match = /^actions\/runs\/(\d+)\/jobs$/.exec(pathname);
      if (match) {
        const jobs = state.jobs?.[Number(match[1])] ?? [];
        return json({ total_count: jobs.length, jobs });
      }
      if (pathname === "labels") return json(state.labels ?? []);
      if (pathname === "issues" && params.get("state") === "open") return json(state.issues ?? []);
      if (pathname === "issues" && params.get("labels") === NEXT_RUN_LABEL) return json(state.labeled ?? []);
      match = /^commits\/([a-f0-9]+)\/statuses$/.exec(pathname);
      if (match) {
        if (state.failStatusesFor === match[1]) return json({ error: "boom" }, 500);
        return json(state.statuses?.[match[1]!] ?? []);
      }
    }
    if (method === "POST" && pathname === "labels") {
      state.labels = [...(state.labels ?? []), data as { name?: string }];
      return json(data, 201);
    }
    let match = /^issues\/(\d+)\/labels$/.exec(pathname);
    if (method === "POST" && match) {
      const number = Number(match[1]);
      state.labeled = [...(state.labeled ?? []), { number, pull_request: {} }];
      return json([], 200);
    }
    match = /^issues\/(\d+)\/labels\/(.+)$/.exec(pathname);
    if (method === "DELETE" && match) {
      const number = Number(match[1]);
      state.labeled = (state.labeled ?? []).filter((issue) => issue.number !== number);
      return json([], 200);
    }
    match = /^statuses\/([a-f0-9]+)$/.exec(pathname);
    if (method === "POST" && match) {
      const payload = data as { context: string; state: string; description?: string };
      const entry: CommitStatus = {
        id: nextStatusId++,
        ...payload,
        creator: { login: "github-actions[bot]", type: "Bot" },
        created_at: at(4),
      };
      state.statuses = {
        ...(state.statuses ?? {}),
        [match[1]!]: [...(state.statuses?.[match[1]!] ?? []), entry],
      };
      return json(entry, 201);
    }
    match = /^issues\/(\d+)$/.exec(pathname);
    if (method === "PATCH" && match) {
      const issue = state.issues?.find((entry) => entry.number === Number(match[1]));
      if (!issue) return json({ error: "missing" }, 404);
      issue.body = (data as { body: string }).body;
      return json(issue);
    }
    return json({ error: `no fake route for ${method} ${path}` }, 404);
  };
  return { api, calls };
}

function queueState(): FakeState {
  const p = pr();
  const issue = { number: 1769, title: "Outside queue", body: "Queue body", user: { login: "floor" } };
  return {
    pulls: [p],
    comments: { 100: [] },
    runs: { [sha]: [run()] },
    commits: { 100: [commit()] },
    jobs: { 10: [{ name: "build", conclusion: "success" }] },
    labels: [{ name: "bug" }],
    labeled: [{ number: 99, pull_request: {} }],
    issues: [issue],
    statuses: { [sha]: readyBoth() },
  };
}

describe("outside first in line writes and status command", () => {
  test("read-only mode reads statuses and selects without any mutating call", async () => {
    const state = queueState();
    const { api, calls } = fakeApi(state);
    const result = await reconcile(api, { now, write: false });
    expect(result.next?.number).toBe(100);
    expect(result.chosen).toBeNull();
    expect(result.wrote).toBe(false);
    expect(calls.every((call) => call.method === "GET")).toBe(true);
    expect(calls.some((call) => call.path.startsWith(`commits/${sha}/statuses`))).toBe(true);
    expect(result.errors).toEqual([]);
  });

  test("write mode labels only the next PR, removes stale labels, sets status and pinned queue order", async () => {
    const state = queueState();
    state.pulls = [pr(), pr(101, {
      created_at: at(2),
      labels: [{ name: NEXT_RUN_LABEL }],
      head: { sha: old, ref: "topic2", repo: { id: 123, full_name: "floor/material" } },
    })];
    state.runs![old] = [run({ head_sha: old, head_branch: "topic2", pull_requests: [{ number: 101 }] })];
    state.commits![101] = [commit()];
    const { api, calls } = fakeApi(state);
    const result = await reconcile(api, { now, write: true });
    expect(result.chosen).toBe(100);
    expect(result.wrote).toBe(true);
    expect(result.queueIssue).toBe(1769);
    expect(state.labeled?.some((issue) => issue.number === 100)).toBe(true);
    expect(state.labeled?.some((issue) => issue.number === 99)).toBe(false);
    expect(state.statuses?.[sha]?.at(-1)).toMatchObject({ context: FIRST_IN_LINE_STATUS, state: "success" });
    expect(state.statuses?.[old]?.at(-1)).toMatchObject({ context: FIRST_IN_LINE_STATUS, state: "pending" });
    expect(state.issues?.[0]?.body).toContain("Next outside run: #100");
    expect(state.issues?.[0]?.body).toContain(QUEUE_SECTION_START);
    const mutatingPaths = calls.filter((call) => call.method !== "GET").map((call) => `${call.method} ${call.path}`);
    expect(mutatingPaths).toContain("POST issues/100/labels");
    expect(mutatingPaths).toContain(`DELETE issues/99/labels/${encodeURIComponent(NEXT_RUN_LABEL)}`);
    expect(mutatingPaths).toContain(`POST statuses/${sha}`);
    expect(mutatingPaths).toContain("PATCH issues/1769");
    expect(mutatingPaths.some((path) => path.startsWith("POST pulls") || path.includes("/merge") || path.includes("/reviews"))).toBe(false);
    // The workflow writes no contributor-facing READY/red comment statuses here, only the queue status.
    expect(mutatingPaths.some((path) => path.includes("review/") || path.includes("red-explained/"))).toBe(false);
  });

  test("release in progress clears the next-run label and holds the queue section", async () => {
    const state = queueState();
    state.pulls = [pr(100, { labels: [{ name: NEXT_RUN_LABEL }] }), pr(500, {
      user: member,
      author_association: "OWNER",
      labels: [{ name: "release" }],
      base: { ref: "main", repo: { full_name: "floor/material" } },
      head: { sha: old, ref: "release/3.21.0", repo: { id: 123, full_name: "floor/material" } },
    })];
    state.labeled = [{ number: 100, pull_request: {} }];
    const { api } = fakeApi(state);
    const result = await reconcile(api, { now, write: true });
    expect(result.heldForRelease).toBe(true);
    expect(result.chosen).toBeNull();
    expect(state.labeled?.some((issue) => issue.number === 100)).toBe(false);
    expect(state.issues?.[0]?.body).toContain("Held for release in progress: #500");
    expect(state.issues?.[0]?.body).toContain("Next outside run: #100");
    expect(state.statuses?.[sha]?.at(-1)).toMatchObject({ context: FIRST_IN_LINE_STATUS, state: "pending" });
  });

  test("a read error writes nothing and fails closed", async () => {
    const state = queueState();
    state.failCommentsFor = 100;
    const { api, calls } = fakeApi(state);
    const result = await reconcile(api, { now, write: true });
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain("PR #100");
    expect(result.wrote).toBe(false);
    expect(result.chosen).toBeNull();
    expect(calls.every((call) => call.method === "GET")).toBe(true);
  });

  test("status builders make exact READY and red-explained payloads and reject bad input", () => {
    expect(buildReadyStatus(sha, "Gemini Neon 4")).toEqual({
      head: sha,
      context: "review/google",
      state: "success",
      description: "READY · Gemini Neon 4 · reviewer",
    });
    expect(buildRedExplainedStatus(sha, "browser (chromium)", "cancelled by timeout")).toEqual({
      head: sha,
      context: "red-explained/browser (chromium)",
      state: "success",
      description: "cancelled by timeout",
    });
    expect(() => buildReadyStatus("abc", "Gemini Neon 4")).toThrow(/40-char/);
    expect(() => buildReadyStatus(sha, "Mystery Model")).toThrow(/known lab/);
    expect(() => buildRedExplainedStatus(sha, "", "reason")).toThrow(/--job/);
    expect(() => buildRedExplainedStatus(sha, "build", "   ")).toThrow(/--reason/);
    expect(() => buildRedExplainedStatus(sha, "build", "x".repeat(141))).toThrow(/140/);
  });

  test("status command defaults to showing the payload and writes only with --write", async () => {
    const state: FakeState = { pulls: [], statuses: {} };
    const { api, calls } = fakeApi(state);
    const shown = await executeStatusCommand([
      "--head", sha, "--model", "Gemini Neon 4",
    ], { api });
    expect(shown).toMatchObject({
      write: false,
      head: sha,
      context: "review/google",
      state: "success",
      description: "READY · Gemini Neon 4 · reviewer",
    });
    expect(calls).toEqual([]);

    const written = await executeStatusCommand([
      "--head", sha, "--job", "build", "--reason", "known failure; carry recovers", "--write",
    ], { api });
    expect(written.write).toBe(true);
    expect(written.context).toBe("red-explained/build");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: `statuses/${sha}`,
      data: {
        state: "success",
        context: "red-explained/build",
        description: "known failure; carry recovers",
      },
    });
    await expect(executeStatusCommand(["--head", sha, "--model", "Gemini Neon 4", "--reason", "no"], { api }))
      .rejects.toThrow(/--reason is only valid/);
  });

  test("status command arguments are strict and write requires a token", async () => {
    const state: FakeState = { pulls: [], statuses: {} };
    const { api } = fakeApi(state);
    await expect(executeStatusCommand(["--head", sha, "--job", "build"], { api })).rejects.toThrow(/--reason/);
    await expect(executeStatusCommand([
      "--head", sha, "--model", "Gemini Neon 4", "--job", "build", "--reason", "both",
    ], { api })).rejects.toThrow(/either --model/);
    await expect(executeStatusCommand([
      "--head", sha, "--model", "Gemini Neon 4", "--write",
    ], { token: "" })).rejects.toThrow(/GITHUB_TOKEN/);

    const cli = runCli(["status", "--head", sha, "--model", "Gemini Neon 4"], { GITHUB_TOKEN: "" });
    expect(cli.code).toBe(0);
    const payload = JSON.parse(cli.stdout);
    expect(payload.write).toBe(false);
    expect(payload.context).toBe("review/google");
    expect(payload.description).toBe("READY · Gemini Neon 4 · reviewer");
  });
});
