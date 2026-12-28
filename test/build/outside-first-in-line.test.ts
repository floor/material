import { describe, expect, test } from "bun:test";
import {
  assessCandidate,
  FIRST_IN_LINE_STATUS,
  firstInLine,
  latestOwnCiRun,
  NEXT_RUN_LABEL,
  QUEUE_SECTION_END,
  QUEUE_SECTION_START,
  readyLabsAtHead,
  reconcile,
  redJobNames,
  releaseInProgress,
  renderQueueBody,
  type Api,
  type CiJob,
  type Comment,
  type Commit,
  type FirstInLineCandidate,
  type Pull,
  type Review,
  type Run,
} from "../../scripts/outside-first-in-line";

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
const ready = (model: string, head = sha, time = 0.5, actor = member): Comment =>
  comment(`READY at ${head}\n\n**Agent:** ${model} · reviewer`, time, actor);
const explained = (job: string, reason = "known failure; rerun after carry", head = sha, model = "Gemini", time = 0.6): Comment =>
  comment(`Red explained at ${head}: ${job} — ${reason}\n\n**Agent:** ${model} · reviewer`, time);
const candidate = (changes: Partial<FirstInLineCandidate> = {}): FirstInLineCandidate => ({
  pr: pr(),
  reviews: [],
  comments: [],
  runs: [run()],
  commits: [commit()],
  ciJobs: [{ name: "build", conclusion: "success" }],
  ciJobsRunId: 10,
  ...changes,
});

describe("outside first in line", () => {
  test("two READY from two distinct non-author labs and green own CI make the next run", () => {
    const result = firstInLine([candidate({
      comments: [ready("Gemini"), ready("Grok")],
    })], { now, openPulls: [pr()] });
    expect(result.heldForRelease).toBe(false);
    expect(result.next?.number).toBe(100);
    expect(result.queue).toHaveLength(1);
    expect(result.assessments[0]?.readyLabs).toEqual(["google", "xai"]);
    expect(result.assessments[0]?.reasons).toEqual([]);
  });

  test("same lab twice, author lab, wrong head, unsigned or non-team READY do not count", () => {
    const comments = [
      ready("Gemini"),
      ready("Gemini", sha, 0.6),
      ready("Grok", old),
      ready("Grok", sha, 0.7, user),
      comment(`READY at ${sha}`),
      comment(`READY at ${sha}\n\n**Agent:** Grok 4.7 · reviewer`, 0.8, user),
    ];
    expect([...readyLabsAtHead(pr(), comments, new Set())]).toEqual(["google"]);
    const assessed = assessCandidate(candidate({ comments }), now);
    expect(assessed.eligible).toBe(false);
    expect(assessed.reasons).toContain("READY from 1/2 distinct non-author labs");
    expect(assessed.readyLabs).toEqual(["google"]);
  });

  test("author labs cannot supply READY, and strict author history is required", () => {
    const authorCommit = {
      ...commit(),
      commit: { message: "Contributor fix\n\nAgent: Gemini Neon 4 · builder" },
    };
    const comments = [ready("Gemini"), ready("Grok")];
    const authorReady = assessCandidate(candidate({ comments, commits: [authorCommit] }), now);
    expect(authorReady.readyLabs).toEqual(["xai"]);
    expect(authorReady.eligible).toBe(false);

    const truncated = assessCandidate(candidate({ pr: pr(100, { commits: 2 }), comments, commits: [] }), now);
    expect(truncated.eligible).toBe(false);
    expect(truncated.reasons.some((reason) => reason.includes("author labs unavailable"))).toBe(true);
  });

  test("every red job of its own CI needs a Red explained line at the current head", () => {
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
      comments: [ready("Gemini"), ready("Grok")],
    }), now);
    expect(noExplain.eligible).toBe(false);
    expect(noExplain.missingExplanations).toEqual(["browser (chromium)", "build"]);

    const fullExplain = assessCandidate(candidate({
      runs: [redRun],
      ciJobs: jobs,
      comments: [
        ready("Gemini"),
        ready("Grok"),
        explained("build", "runner cache miss; rerun in carry"),
        explained("browser (chromium)", "cancelled by the timeout; covered by rerun", sha, "Grok"),
      ],
    }), now);
    expect(fullExplain.eligible).toBe(true);
    expect(fullExplain.redJobs).toEqual(["browser (chromium)", "build"]);
    expect(fullExplain.missingExplanations).toEqual([]);
  });

  test("red explanations at an old head, wrong delimiter, unsigned or non-team do not explain", () => {
    const redRun = run({ conclusion: "failure" });
    const jobs: CiJob[] = [{ name: "build", conclusion: "failure" }];
    const bad = [
      ready("Gemini"), ready("Grok"),
      explained("build", "old", old),
      comment(`Red explained at ${sha}: build - hyphen not em dash\n\n**Agent:** Gemini · reviewer`),
      comment(`Red explained at ${sha}: build — unsigned`),
      comment(`Red explained at ${sha}: build — outsider\n\n**Agent:** Gemini · reviewer`, 0.8, user),
      comment(`Red explained at ${sha}: other job — not this job\n\n**Agent:** Gemini · reviewer`),
    ];
    const result = assessCandidate(candidate({ runs: [redRun], ciJobs: jobs, comments: bad }), now);
    expect(result.eligible).toBe(false);
    expect(result.missingExplanations).toEqual(["build"]);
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
      comments: [ready("Gemini"), ready("Grok")],
    }), now);
    expect(result.eligible).toBe(false);
    expect(result.missingExplanations).toEqual(["build"]);
  });

  test("a running own CI run, draft, waiting-on-author or missing jobs fails closed", () => {
    const comments = [ready("Gemini"), ready("Grok")];
    expect(assessCandidate(candidate({ runs: [run({ conclusion: null, status: "in_progress" })], comments }), now).eligible).toBe(false);
    expect(assessCandidate(candidate({ pr: pr(100, { draft: true }), comments }), now).eligible).toBe(false);
    expect(assessCandidate(candidate({ comments: [...comments, comment("State: waiting-on-author", 2)] }), now).eligible).toBe(false);
    expect(assessCandidate(candidate({ comments, ciJobs: undefined }), now).reasons).toContain("CI jobs not loaded for run #10");
    const redRun = run({ conclusion: "failure" });
    expect(assessCandidate(candidate({ runs: [redRun], ciJobs: [], comments }), now).eligible).toBe(false);
  });

  test("READY after waiting-on-author clears waiting in the shared outside state", () => {
    const comments = [
      ready("Gemini", sha, 0.5),
      ready("Grok", sha, 0.6),
      comment("State: waiting-on-author\nIs this intended?", 1),
      ready("Gemini", sha, 2),
    ];
    const result = assessCandidate(candidate({ comments }), now);
    expect(result.state).toBe("maintainer-fixing");
    expect(result.eligible).toBe(true);
  });

  test("oldest first by created_at then number", () => {
    const make = (number: number, createdAt: string) => candidate({
      pr: pr(number, { created_at: createdAt }),
      runs: [run({ pull_requests: [{ number }] })],
      comments: [ready("Gemini"), ready("Grok")],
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
    const result = firstInLine([candidate({ comments: [ready("Gemini"), ready("Grok")] })], {
      now,
      openPulls: [pr(), release],
    });
    expect(result.next?.number).toBe(100);
    expect(result.heldForRelease).toBe(true);
    expect(result.releaseInProgress).toEqual([{ number: 500, reason: "labelled release" }]);
  });

  test("queue body keeps the existing Outside queue markers and replaces only its own section", () => {
    const result = firstInLine([candidate({ comments: [ready("Gemini"), ready("Grok")] })], { now, openPulls: [pr()] });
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
  statuses?: Record<string, { context?: string; state?: string; description?: string }[]>;
  failCommentsFor?: number;
}

interface Call { path: string; method: string; data?: unknown }

function fakeApi(state: FakeState): { api: Api; calls: Call[] } {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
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
      if (match) return json(state.statuses?.[match[1]!] ?? []);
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
      state.statuses = {
        ...(state.statuses ?? {}),
        [match[1]!]: [...(state.statuses?.[match[1]!] ?? []), payload],
      };
      return json(payload, 201);
    }
    match = /^issues\/(\d+)$/.exec(pathname);
    if (method === "PATCH" && match) {
      const issue = state.issues?.find((entry) => entry.number === Number(match[1]));
      if (!issue) return json({ error: "missing" }, 404);
      issue.body = (data as { body: string }).body;
      return json(issue);
    }
    if (method === "POST" && pathname === "issues") {
      const payload = data as { title: string; body: string };
      const issue = { number: 900, title: payload.title, body: payload.body, user: { login: "floor" } };
      state.issues = [...(state.issues ?? []), issue];
      return json(issue, 201);
    }
    return json({ error: `no fake route for ${method} ${path}` }, 404);
  };
  return { api, calls };
}

const eligibleComments = (): Comment[] => [ready("Gemini"), ready("Grok")];

function queueState(): FakeState {
  const p = pr();
  const issue = { number: 1769, title: "Outside queue", body: "Queue body", user: { login: "floor" } };
  return {
    pulls: [p],
    comments: { 100: eligibleComments() },
    runs: { [sha]: [run()] },
    commits: { 100: [commit()] },
    jobs: { 10: [{ name: "build", conclusion: "success" }] },
    labels: [{ name: "bug" }],
    labeled: [{ number: 99, pull_request: {} }],
    issues: [issue],
    statuses: {},
  };
}

describe("outside first in line writes", () => {
  test("read-only mode reads and selects without any mutating call", async () => {
    const state = queueState();
    const { api, calls } = fakeApi(state);
    const result = await reconcile(api, { now, write: false });
    expect(result.next?.number).toBe(100);
    expect(result.chosen).toBeNull();
    expect(result.wrote).toBe(false);
    expect(calls.every((call) => call.method === "GET")).toBe(true);
    expect(result.errors).toEqual([]);
  });

  test("write mode labels only the next PR, removes stale labels, sets status and pinned queue order", async () => {
    const state = queueState();
    state.pulls = [pr(), pr(101, { created_at: at(2), labels: [{ name: NEXT_RUN_LABEL }], head: { sha: old, ref: "topic2", repo: { id: 123, full_name: "floor/material" } } })];
    state.comments![101] = eligibleComments();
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
    expect(mutatingPaths).toContain(`POST issues/100/labels`);
    expect(mutatingPaths).toContain(`DELETE issues/99/labels/${encodeURIComponent(NEXT_RUN_LABEL)}`);
    expect(mutatingPaths).toContain(`POST statuses/${sha}`);
    expect(mutatingPaths).toContain("PATCH issues/1769");
    expect(mutatingPaths.some((path) => path.startsWith("POST pulls") || path.includes("/merge") || path.includes("/reviews"))).toBe(false);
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
    state.comments![100] = eligibleComments();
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
});
