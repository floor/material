import { afterAll, describe, expect, test } from "bun:test";
import { outsideState, reconcile } from "../../scripts/outside-pr-state";
import { landedMarker, landedMessage, waitingReminderMarker, waitingReminderMessage } from "../../scripts/outside-thanks";

const savedOutsideComments = process.env.OUTSIDE_COMMENTS;
process.env.OUTSIDE_COMMENTS = "on";
afterAll(() => {
  if (savedOutsideComments === undefined) delete process.env.OUTSIDE_COMMENTS;
  else process.env.OUTSIDE_COMMENTS = savedOutsideComments;
});

const hour = 3_600_000;
const opened = Date.parse("2026-12-15T00:00:00Z");
const at = (hours: number) => new Date(opened + hours * hour).toISOString();
const sha = "a".repeat(40);
const old = "b".repeat(40);
const member = { login: "floor", type: "User" };
const user = { login: "contributor", type: "User" };
const pr = {
  number: 42, user, author_association: "CONTRIBUTOR", state: "open", draft: false,
  created_at: at(0), commits: 1, labels: [{ name: "unrelated" }],
  base: { repo: { full_name: "floor/material" } },
  head: { sha, ref: "topic", repo: { id: 123, full_name: "contributor/material" } },
};
const run = {
  id: 1, event: "pull_request", path: ".github/workflows/ci.yml", display_title: "CI", conclusion: "success",
  created_at: at(0), head_sha: sha, head_repository: pr.head.repo, head_branch: "topic", pull_requests: [],
};
const signal = { ...run, path: ".github/workflows/outside-pr-state-pr.yml", display_title: "Outside PR 42" };
const commit = { sha, author: user, committer: user, commit: { message: "Contributor change" } };
const comment = (body: string, time = 0.5) => ({ body, created_at: at(time), user: member });
const sign = (model: string) => comment(`Approve at ${sha}\n\n**Agent:** ${model} · high · reviewer`);
const approvals = ["Gemini", "GPT", "DeepSeek"].map(sign);
const review = { ...comment(""), state: "CHANGES_REQUESTED", submitted_at: at(0.5), commit_id: sha };
const wait = comment("State: waiting-on-author\nIs this the intended design?");
const now = opened + 3 * hour;
const ready = "ready-to-merge";

describe("outside PR decisions at the current head", () => {
  test("a bot PR from our repository or a missing login is not outside, while forks and deleted forks are", () => {
    const sameRepoBot = {
      ...pr,
      user: { login: "github-actions[bot]", type: "Bot" },
      author_association: "CONTRIBUTOR",
      head: { ...pr.head, repo: { id: 1, full_name: "floor/material" } },
    };
    expect(outsideState(sameRepoBot, [], [], [], [], now)).toBeNull();
    for (const user of [{ login: "", type: "User" }, { type: "User", login: undefined as unknown as string }, null as unknown as typeof pr.user]) {
      expect(outsideState({ ...pr, user }, [], [], [], [], now)).toBeNull();
    }
    expect(outsideState({ ...pr, head: { ...pr.head, repo: null } }, [], [], [], [], now)).toEqual({ state: "needs-review" });
    expect(outsideState({ ...pr, head: { ...pr.head, repo: null }, user: { login: "github-actions[bot]", type: "Bot" } }, [], [], [], [], now)).toBeNull();
    expect(outsideState({ ...pr, head: { ...pr.head, repo: { id: 1, full_name: "contributor/material" } } }, [], [], [], [], now)).toEqual({ state: "needs-review" });
  });

  test("a fork needs review, members have no state", () => {
    expect(outsideState(pr, [], [], [], [commit], now)).toEqual({ state: "needs-review" });
    for (const author_association of ["OWNER", "MEMBER", "COLLABORATOR"]) {
      expect(outsideState({ ...pr, author_association }, [], [], [], [], now)).toBeNull();
    }
  });

  test("the maintainer owns mechanical review findings and author waits require an explicit first line", () => {
    expect(outsideState(pr, [review], [], [], [], now)?.state).toBe("maintainer-fixing");
    expect(outsideState(pr, [{ ...review, body: wait.body }], [], [], [], now)?.state).toBe("waiting-on-author");
    expect(outsideState(pr, [], [comment("Reviewed at " + sha)], [], [], now)?.state).toBe("maintainer-fixing");
    for (const note of [{ ...wait, user }, comment("Hi\n" + wait.body), comment("State: waiting-on-author && echo")]) {
      expect(outsideState(pr, [], [note], [], [], now)?.state).toBe("needs-review");
    }
    expect(outsideState(pr, [], [wait, comment("State: needs-review", 1)], [], [], now)?.state).toBe("needs-review");
  });

  test("a push clears stale requests and does not expose an overdue flag", () => {
    const waiting = [wait, comment(wait.body, 2)];
    expect(outsideState(pr, [], waiting, [], [], opened + 20 * hour)).toEqual({ state: "waiting-on-author" });
    expect(outsideState(pr, [review], waiting, [{ ...signal, created_at: at(2.5) }], [], now))
      .toEqual({ state: "maintainer-fixing" });
  });

  test("an approval at the current head stays valid after a later signal at the same head", () => {
    const later = { ...signal, id: 9, created_at: at(2.5) };
    expect(outsideState(pr, [], approvals, [run, later], [commit], now)?.state).toBe(ready);
    expect(outsideState(pr, [], [...approvals, comment("Changes requested at " + sha, 1)], [run, later], [commit], now)?.state)
      .not.toBe(ready);
    expect(outsideState(pr, [], [...approvals, comment("State: waiting-on-author", 0.4)], [run, later], [commit], now)?.state)
      .toBe(ready);
  });

  test("the last non-empty signature counts with blank lines and API line endings", () => {
    // Preserve the review shapes of comments 7742369959, 7741763871 and
    // 7742384839, with the head and the review prose replaced for this fixture.
    const pair = [sign("Claude"), sign("DeepSeek")];
    const state = (body: string) => outsideState(pr, [], [...pair, comment(body)], [run], [commit], now)?.state;
    for (const tail of [
      "\n\n**Agent:** GPT Astra 6.3 · high · architect\n",
      "\n \n**Agent:** GPT Astra 6.3 · high · architect\n\n",
      "\n\n**Agent:** Gemini Neon 4 · medium · reviewer",
    ]) {
      const body = "Approve at " + sha + "\n\nChecked the change." + tail;
      expect(state(body)).toBe(ready);
      expect(state(body.replaceAll("\n", "\r\n") + " \r\n")).toBe(ready);
      expect(state(body + "\nAdditional text\n")).not.toBe(ready);
    }
  });

  test("three independent floor comments, current CI and complete author evidence are all required", () => {
    const first = approvals.slice(0, 2);
    const state = (notes = approvals, builds = [run], commits = [commit]) =>
      outsideState(pr, [], notes, builds, commits, now)?.state;
    expect(state()).toBe(ready);
    expect(state(first)).not.toBe(ready);
    for (const third of [sign("Codex"), sign("Claude Gemini"), { ...sign("DeepSeek"), user },
      { ...sign("DeepSeek"), user: { ...member, login: "drjonze" } },
      comment(sign("DeepSeek").body.replace(sha, old)), comment(sign("DeepSeek").body + "\nmore"),
      comment("State: ready-to-merge")]) expect(state([...first, third])).not.toBe(ready);
    expect(state(approvals, [])).not.toBe(ready);
    for (const build of [{ ...run, head_sha: old }, { ...run, head_repository: { id: 456, full_name: "other/material" } },
      { ...run, conclusion: "failure" }, { ...run, path: "other.yml" }]) expect(state(approvals, [build])).not.toBe(ready);
    expect(state(approvals, [run, { ...run, id: 2, conclusion: "failure" }])).not.toBe(ready);
    const ignored = { ...run, id: 2, display_title: "CI ignored label on PR #42 · run 2", conclusion: "skipped" };
    expect(state(approvals, [run, ignored])).toBe(ready);
    expect(state(approvals, [run, { ...ignored, conclusion: "failure" }])).not.toBe(ready);
    expect(state(approvals, [run], [])).not.toBe(ready);
    expect(state(approvals, [run], [{ ...commit, author: member }])).not.toBe(ready);
    expect(outsideState({ ...pr, draft: true }, [], approvals, [run], [commit], now)?.state).not.toBe(ready);
    expect(state([...approvals, comment("Changes requested at " + sha, 1)])).not.toBe(ready);
    const author = { ...commit, sha: old, commit: { message: "Fix\n\nAgent: Codex · high · builder" } };
    expect(outsideState({ ...pr, commits: 2 }, [], approvals, [run], [author, commit], now)?.state).not.toBe(ready);
    expect(outsideState({ ...pr, commits: 2 }, [], [...approvals, sign("Claude")], [run], [author, commit], now)?.state).toBe(ready);
  });

  test("outside unknown Agent trailer counts as lab unknown without lowering three-lab-review, while team commits stay strict", () => {
    const unknownCommit = { ...commit, commit: { message: "fix\n\nAgent: Acme Local Model 1 · contributor" } };
    expect(outsideState(pr, [], approvals.slice(0, 1), [run], [unknownCommit], now)?.state).not.toBe(ready);
    expect(outsideState(pr, [], [sign("Gemini"), sign("Gemini")], [run], [unknownCommit], now)?.state).not.toBe(ready);
    expect(outsideState(pr, [], approvals.slice(0, 2), [run], [unknownCommit], now)?.state).not.toBe(ready);
    expect(outsideState(pr, [], approvals, [run], [unknownCommit], now)?.state).toBe(ready);

    // Team commit with unknown trailer still blocks ready-to-merge.
    const teamUnknown = { ...commit, author: member, committer: member, commit: { message: "fix\n\nAgent: Acme Local Model 1 · builder" } };
    expect(outsideState(pr, [], approvals, [run], [teamUnknown], now)?.state).not.toBe(ready);

    // Missing GitHub logins + our git name blocks ready-to-merge; missing logins + contributor name stays lab unknown.
    const missingLoginsTeamName = {
      ...commit,
      author: null,
      committer: null,
      commit: { message: "fix\n\nAgent: Acme Local Model 1 · builder", author: { name: "floor" }, committer: { name: "floor" } },
    };
    expect(outsideState(pr, [], approvals, [run], [missingLoginsTeamName], now)?.state).not.toBe(ready);

    const missingLoginsContributorName = {
      ...commit,
      author: null,
      committer: null,
      commit: { message: "fix\n\nAgent: Acme Local Model 1 · contributor", author: { name: "Alice Contributor" }, committer: { name: "Alice Contributor" } },
    };
    expect(outsideState(pr, [], approvals, [run], [missingLoginsContributorName], now)?.state).toBe(ready);

    const missingLoginsTeamServer = {
      ...commit,
      author: null,
      committer: null,
      commit: { message: "fix\n\nAgent: Acme Local Model 1 · builder", author: { name: "floor team server" }, committer: { name: "floor team server" } },
    };
    expect(outsideState(pr, [], approvals, [run], [missingLoginsTeamServer], now)?.state).not.toBe(ready);
  });
});

const queue = {
  number: 91, title: "Outside queue", author: member,
  body: "intro\n<!-- outside-queue:start -->\nNo open outside pull requests.\n<!-- outside-queue:end -->\nfooter",
};

type TestPull = Omit<typeof pr, "base"> & {
  base: { ref?: string; repo: { full_name: string } };
  body?: string | null;
  title?: string | null;
  merged?: boolean;
  merged_at?: string | null;
  merge_commit_sha?: string | null;
};

function graphqlLogin(user: { login?: string; type?: string } | undefined) {
  const login = user?.login ?? "";
  return user?.type === "Bot" ? login.replace(/\[bot\]$/, "") : login;
}

function sweepPullNode(pull: TestPull) {
  const overflow = { pageInfo: { hasNextPage: true, endCursor: "more" }, nodes: [] as unknown[], totalCount: pull.commits ?? 1 };
  const user = pull.user ?? { login: "", type: "User" };
  return {
    number: pull.number,
    createdAt: pull.created_at,
    updatedAt: pull.created_at,
    title: pull.title ?? "",
    body: pull.body ?? "",
    isDraft: pull.draft,
    state: pull.state === "open" ? "OPEN" : pull.merged ? "MERGED" : "CLOSED",
    merged: Boolean(pull.merged),
    mergedAt: pull.merged_at ?? null,
    author: { login: graphqlLogin(user), __typename: user.type === "Bot" ? "Bot" : "User" },
    authorAssociation: pull.author_association,
    baseRefName: pull.base?.ref,
    baseRepository: { nameWithOwner: pull.base?.repo?.full_name ?? "floor/material" },
    headRefName: pull.head?.ref,
    headRefOid: pull.head?.sha,
    changedFiles: typeof (pull as { changed_files?: number }).changed_files === "number"
      ? (pull as { changed_files?: number }).changed_files
      : 1,
    headRepository: pull.head?.repo
      ? { databaseId: pull.head.repo.id, fullDatabaseId: String(pull.head.repo.id), nameWithOwner: pull.head.repo.full_name }
      : null,
    labels: { pageInfo: { hasNextPage: false }, nodes: pull.labels ?? [] },
    comments: overflow,
    reviews: overflow,
    commits: overflow,
    lastCommit: {
      nodes: [{
        commit: {
          oid: pull.head?.sha,
          checkSuites: { pageInfo: { hasNextPage: true } },
          status: { contexts: [] },
        },
      }],
    },
    closingIssuesReferences: overflow,
    mergeable: "UNKNOWN",
    mergeCommit: pull.merge_commit_sha ? { oid: pull.merge_commit_sha } : null,
    potentialMergeCommit: null,
  };
}

function sweepGraphqlResponse(query: string, variables: { states?: string[] } | undefined, pulls: TestPull[]) {
  if (!query.includes("pullRequests")) return null;
  const closedQuery = (variables?.states ?? []).some(state => state === "CLOSED" || state === "MERGED");
  const nodes = pulls
    .filter(pull => closedQuery ? pull.state === "closed" : pull.state !== "closed")
    .map(sweepPullNode);
  return Response.json({
    data: { repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } },
  });
}

function fixture(pulls: TestPull[] = [pr], comments = [] as typeof approvals, reviews = [] as typeof review[], fresh = false) {
  const writes: unknown[] = [];
  const queued = { ...queue, body: queue.body.replace("No open outside pull requests.", "- #5 — outside/needs-review") };
  let pinned = !fresh;
  const labels: { name: string }[] = [];
  const api = async (path: string, method = "GET", data?: unknown) => {
    if (path === "graphql") {
      const body = data as { query: string; variables?: { states?: string[] } };
      const { query } = body;
      const sweep = sweepGraphqlResponse(query, body.variables, pulls);
      if (sweep) return sweep;
      if (query.includes("closingIssuesReferences")) {
        return Response.json({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } });
      }
      if (query.startsWith("mutation")) { writes.push("pin"); pinned = true; }
      return Response.json({ data: { repository: { pinnedIssues: { nodes: pinned ? [{ issue: queued }] : [] } } } });
    }
    if (method !== "GET") {
      writes.push([method, path, data]);
      if (path === "labels") labels.push(data as { name: string });
      if (path === "issues") return Response.json({ ...queued, node_id: "issue" });
      const commentsMatch = /^issues\/(\d+)\/comments$/.exec(path.split("?")[0]);
      if (commentsMatch?.[1] === "42" && method === "POST") {
        comments.push({ body: (data as { body: string }).body, created_at: at(0.5), user: { login: "github-actions[bot]", type: "Bot" } });
      }
      return Response.json({});
    }
    const route = path.split("?")[0];
    if (route === "pulls") {
      return Response.json(path.includes("state=closed") ? pulls.filter(pull => pull.state === "closed") : pulls);
    }
    if (route === "labels") return Response.json(labels);
    if (route === "issues") return Response.json([]);
    const pullMatch = /^pulls\/(\d+)$/.exec(route);
    if (pullMatch) {
      const found = pulls.find(pull => pull.number === Number(pullMatch[1]));
      if (!found) return new Response(null, { status: 404 });
      return Response.json(found);
    }
    const commitsMatch = /^pulls\/(\d+)\/commits$/.exec(route);
    if (commitsMatch) {
      const found = pulls.find(pull => pull.number === Number(commitsMatch[1]));
      return Response.json(found ? [{ ...commit, sha: found.head.sha }] : []);
    }
    const reviewsMatch = /^pulls\/(\d+)\/reviews$/.exec(route);
    if (reviewsMatch) return Response.json(Number(reviewsMatch[1]) === 42 ? reviews : []);
    if (route === "issues/42/comments") return Response.json(comments);
    if (/^issues\/\d+\/comments$/.test(route)) return Response.json([]);
    if (route === "actions/runs") return Response.json({ workflow_runs: [run, signal] });
    if (route.endsWith("/statuses")) return Response.json([]);
    throw new Error(path);
  };
  return { api, writes };
}

describe("outside PR delivery", () => {
  test("PR and review signals use a number only, reject unrelated forks and preserve other labels", async () => {
    const { api, writes } = fixture([{ ...pr, labels: [...pr.labels, { name: "outside/waiting-on-author" }] }], [], [review]);
    await reconcile(api, "workflow_run", { workflow_run: { ...signal, head_branch: "wrong" } }, now);
    expect(writes).toContainEqual(["POST", "issues/42/labels", { labels: ["outside/maintainer-fixing"] }]);
    await expect(reconcile(api, "workflow_run", { workflow_run: { ...signal, display_title: "Outside PR 42;echo" } }, now)).rejects.toThrow();
    await reconcile(api, "workflow_run", { workflow_run: { ...signal, event: "pull_request_review" } }, now);
    expect(writes).toContainEqual(["POST", "issues/42/labels", { labels: ["outside/maintainer-fixing"] }]);
    expect(writes).toContainEqual(["DELETE", "issues/42/labels/outside%2Fwaiting-on-author", undefined]);
    expect(JSON.stringify(writes)).not.toContain("unrelated");
    expect(JSON.stringify(writes)).toContain("- #5");
  });

  test("opening adds one relay row and a member gets immediate success without a label", async () => {
    const outside = fixture();
    await reconcile(outside.api, "workflow_run", { workflow_run: signal }, now);
    expect(JSON.stringify(outside.writes)).toContain("- #42 — outside/needs-review");
    const internal = fixture([{ ...pr, author_association: "MEMBER" }]);
    await reconcile(internal.api, "workflow_run", { workflow_run: signal }, now);
    expect(internal.writes).toEqual([["POST", "statuses/" + sha,
      expect.objectContaining({ state: "success", context: "three-lab-review" })]]);
  });

  test("CI, checks with empty fork associations and comments converge on the same head", async () => {
    for (const [event, data] of Object.entries({
      workflow_run: { workflow_run: run }, issue_comment: { issue: { number: 42, pull_request: {} } },
      check_run: { check_run: { head_sha: sha } }, check_suite: { check_suite: { head_sha: sha } },
    })) {
      const { api, writes } = fixture([pr], approvals);
      await reconcile(api, event, data, now);
      expect(writes).toContainEqual(["POST", "statuses/" + sha, expect.objectContaining({ state: "success" })]);
      expect(writes).toContainEqual(["POST", "issues/42/labels", { labels: ["outside/ready-to-merge"] }]);
    }
  });

  test("an open member PR sharing the outside head cannot grant it success", async () => {
    const { api, writes } = fixture([pr, { ...pr, number: 43, author_association: "OWNER" }]);
    await reconcile(api, "workflow_run", { workflow_run: run }, now);
    expect(writes.filter(w => Array.isArray(w) && w[1] === "statuses/" + sha)).toEqual([
      ["POST", "statuses/" + sha, expect.objectContaining({ state: "pending" })],
    ]);
  });

  test("a later page can revoke approval and a stale check cannot advance a newer head", async () => {
    const { api, writes } = fixture();
    await reconcile(api, "check_suite", { check_suite: { head_sha: old } }, now);
    expect(writes).toContainEqual(["POST", "issues/42/labels", { labels: ["outside/needs-review"] }]);
    await reconcile(async (path, method, data) => {
      if (!path.startsWith("issues/42/comments?")) return api(path, method, data);
      if (path.endsWith("page=1")) return Response.json(approvals, { headers: { link: '<url>; rel="next"' } });
      return Response.json([comment("Changes requested at " + sha, 1)]);
    }, "workflow_run", { workflow_run: run }, now);
    expect(writes).toContainEqual(["POST", "statuses/" + sha, expect.objectContaining({ state: "pending" })]);
  });

  test("a scheduled sweep creates and pins once, greets once, removes closed entries and never provisions or applies outside/overdue", async () => {
    const { api, writes } = fixture([pr], [wait], [], true);
    await reconcile(api, "schedule", {}, opened + 20 * hour);
    await reconcile(api, "schedule", {}, opened + 20 * hour);
    expect(writes.filter(w => w === "pin")).toHaveLength(1);
    expect(writes.filter(w => Array.isArray(w) && w[1] === "issues")).toHaveLength(1);
    expect(writes.filter(w => Array.isArray(w) && w[1] === "labels")).toHaveLength(5);
    expect(writes).toContainEqual(["POST", "labels", { name: "outside/claimed", color: "5319E7" }]);
    expect(writes).toContainEqual(["POST", "issues/42/labels", { labels: ["outside/waiting-on-author"] }]);
    expect(JSON.stringify(writes)).not.toContain("outside/overdue");
    const patch = JSON.stringify(writes.filter(w => Array.isArray(w) && w[0] === "PATCH"));
    expect(patch).toContain("- #42 — outside/waiting-on-author");
    expect(patch).not.toContain("- #5");
    expect(patch).toContain("footer");
    expect(writes.filter(w => Array.isArray(w) && w[1] === "issues/42/comments")).toHaveLength(1);
  });

  test("without OUTSIDE_COMMENTS exactly on the sweep writes no comment, while labels, statuses and the queue issue still write", async () => {
    const saved = process.env.OUTSIDE_COMMENTS;
    try {
      for (const value of [undefined, "", "ON", "true", "on "]) {
        if (value === undefined) delete process.env.OUTSIDE_COMMENTS;
        else process.env.OUTSIDE_COMMENTS = value;
        const { api, writes } = fixture([{ ...pr, body: "Fixes #7", base: { ...pr.base, ref: "main" } }], [wait], [], true);
        const wrapped = async (path: string, method = "GET", data?: unknown) => {
          if (method === "GET" && path === "issues") return Response.json([{ number: 7, state: "open", labels: [] }]);
          if (method === "GET" && path === "issues/7") return Response.json({ number: 7, state: "open", labels: [] });
          if (method === "GET" && path === "issues/7/comments") return Response.json([]);
          return api(path, method, data);
        };
        await reconcile(wrapped, "schedule", {}, opened + 20 * hour);
        expect(writes.filter(w => Array.isArray(w) && /^issues\/\d+\/comments(?:\?|$)/.test(String(w[1])))).toEqual([]);
        expect(writes).toContainEqual(["PATCH", "pulls/42", { base: "next" }]);
        expect(writes.filter(w => Array.isArray(w) && w[1] === "issues/42/labels")).toEqual([
          ["POST", "issues/42/labels", { labels: ["outside/waiting-on-author"] }],
        ]);
        expect(writes.filter(w => Array.isArray(w) && w[1] === "issues/7/labels")).toEqual([
          ["POST", "issues/7/labels", { labels: ["outside/claimed"] }],
        ]);
        expect(writes.some(w => Array.isArray(w) && w[0] === "PATCH" && w[1] === "issues/91")).toBe(true);
        expect(writes.some(w => Array.isArray(w) && w[0] === "POST" && w[1] === `statuses/${sha}`)).toBe(true);
      }
    } finally {
      if (saved === undefined) delete process.env.OUTSIDE_COMMENTS;
      else process.env.OUTSIDE_COMMENTS = saved;
    }
  });

  test("a waiting pull request gets one friendly reminder on day 10, not before, and stays open at day 14", async () => {
    const { api, writes } = fixture([{ ...pr, body: "" }], [wait], [], true);
    const day = 24 * hour;
    await reconcile(api, "schedule", {}, opened + 9 * day);
    expect(writes.filter(w => Array.isArray(w) && w[1] === "issues/42/comments" &&
      String((w[2] as { body?: string })?.body).includes(waitingReminderMarker(42)))).toEqual([]);
    await reconcile(api, "schedule", {}, opened + 10 * day + hour);
    const reminder = writes.filter(w => Array.isArray(w) && w[1] === "issues/42/comments" &&
      String((w[2] as { body?: string })?.body).includes(waitingReminderMarker(42)));
    expect(reminder).toEqual([["POST", "issues/42/comments", {
      body: `${waitingReminderMarker(42)}\n\n${waitingReminderMessage("contributor")}`,
    }]]);
    await reconcile(api, "schedule", {}, opened + 11 * day);
    expect(writes.filter(w => Array.isArray(w) && w[1] === "issues/42/comments" &&
      String((w[2] as { body?: string })?.body).includes(waitingReminderMarker(42)))).toHaveLength(1);
    const late = fixture([{ ...pr, body: "" }], [wait], [], true);
    await reconcile(late.api, "schedule", {}, opened + 14 * day + hour);
    expect(late.writes.filter(w => Array.isArray(w) && w[1] === "issues/42/comments" &&
      String((w[2] as { body?: string })?.body).includes(waitingReminderMarker(42)))).toEqual([]);
  });

  test("a merged outside pull request gets one thank-you comment, also when the job runs twice", async () => {
    const closed = {
      ...pr, state: "closed", merged: true, merged_at: at(15), merge_commit_sha: "a".repeat(40),
      base: { ref: "next", repo: { full_name: "floor/material" } },
    };
    const comments: Record<string, unknown>[] = [];
    const writes: unknown[] = [];
    const labels = ["needs-review", "maintainer-fixing", "waiting-on-author", "ready-to-merge", "claimed"]
      .map(suffix => ({ name: "outside/" + suffix }));
    const api = async (path: string, method = "GET", data?: unknown) => {
      if (path === "graphql") {
        return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: queue }] } } } });
      }
      if (method !== "GET") {
        writes.push([method, path.split("?")[0], data]);
        if (path.startsWith("issues/42/comments")) {
          comments.push({ user: { login: "github-actions[bot]", type: "Bot" }, body: (data as { body: string }).body, created_at: at(16) });
        }
        return Response.json({});
      }
      const route = path.split("?")[0];
      if (route === "pulls") return Response.json([]);
      if (route === "pulls/42") return Response.json(closed);
      if (route === "labels") return Response.json(labels);
      if (route === "issues") return Response.json([]);
      if (route === "issues/42/comments") return Response.json(comments);
      if (route === "git/ref/heads/next") return Response.json({ object: { sha: "f".repeat(40) } });
      if (route.startsWith("compare/")) return Response.json({ status: "ahead" });
      if (route.endsWith("/statuses")) return Response.json([]);
      throw new Error(path);
    };
    await reconcile(api, "workflow_run", { workflow_run: signal }, opened + 16 * hour);
    await reconcile(api, "workflow_run", { workflow_run: signal }, opened + 16 * hour);
    expect(writes.filter(w => Array.isArray(w) && w[1] === "issues/42/comments")).toEqual([
      ["POST", "issues/42/comments", {
        body: `${landedMarker(42)}\n\n${landedMessage("contributor", "next")}`,
      }],
    ]);
  });

  test("a merge button is not landing when the merge is not reachable from next: neither direct nor carried is thanked", async () => {
    const makes = (pull: Record<string, unknown>, carried?: Record<string, unknown>) => {
      const writes: unknown[] = [];
      const api = async (path: string, method = "GET", data?: unknown) => {
        if (path === "graphql") {
          return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: queue }] } } } });
        }
        if (method !== "GET") {
          writes.push([method, path.split("?")[0], data]);
          return Response.json({});
        }
        const route = path.split("?")[0];
        if (route === "pulls") return Response.json([]);
        if (route === "pulls/42") return Response.json(pull);
        if (route === "pulls/500" && carried) return Response.json(carried);
        if (route === "labels") return Response.json([]);
        if (route === "issues") return Response.json([]);
        if (route === "issues/42/comments" || route === "issues/500/comments") return Response.json([]);
        if (route === "git/ref/heads/next") return Response.json({ object: { sha: "f".repeat(40) } });
        if (route.startsWith("compare/")) return Response.json({ status: "diverged" });
        if (route.endsWith("/statuses")) return Response.json([]);
        throw new Error(path);
      };
      return { api, writes };
    };
    const mergedOutside = {
      ...pr, state: "closed", merged: true, merged_at: at(15), merge_commit_sha: "a".repeat(40),
      base: { ref: "next", repo: { full_name: "floor/material" } },
    };
    const direct = makes(mergedOutside);
    await reconcile(direct.api, "workflow_run", { workflow_run: signal }, opened + 16 * hour);
    expect(direct.writes.filter(w => Array.isArray(w) && String(w[1]).endsWith("/comments"))).toEqual([]);

    const carrier = {
      ...pr, user: member, author_association: "MEMBER", state: "closed", merged: true, merged_at: at(15),
      merge_commit_sha: "b".repeat(40), base: { ref: "next", repo: { full_name: "floor/material" } }, body: "Carries #500",
    };
    const carried = {
      ...mergedOutside, number: 500, user: { login: "alice-contributor", type: "User" },
      author_association: "CONTRIBUTOR", merge_commit_sha: "c".repeat(40),
    };
    const throughOurs = makes(carrier, carried);
    await reconcile(throughOurs.api, "workflow_run", { workflow_run: signal }, opened + 16 * hour);
    expect(throughOurs.writes).toEqual([]);
  });

  test("a merged pull request of ours carrying an outside pull request thanks it on that pull request", async () => {
    const internal = {
      ...pr, user: member, author_association: "MEMBER", state: "closed", merged: true, merged_at: at(15),
      merge_commit_sha: "b".repeat(40),
      base: { ref: "next", repo: { full_name: "floor/material" } }, body: "Carries #500",
    };
    const carried = {
      ...pr, number: 500, state: "closed", merged: true, merged_at: at(15),
      merge_commit_sha: "c".repeat(40),
      user: { login: "alice-contributor", type: "User" }, author_association: "CONTRIBUTOR",
      base: { ref: "next", repo: { full_name: "floor/material" } }, head: { ...pr.head, ref: "other" },
    };
    const writes: unknown[] = [];
    const comments: Record<string, unknown>[] = [];
    const api = async (path: string, method = "GET", data?: unknown) => {
      if (path === "graphql") {
        return Response.json({ data: { repository: { pinnedIssues: { nodes: [] } } } });
      }
      if (method !== "GET") {
        writes.push([method, path.split("?")[0], data]);
        if (path.startsWith("issues/500/comments")) {
          comments.push({ user: { login: "github-actions[bot]", type: "Bot" }, body: (data as { body: string }).body, created_at: at(16) });
        }
        return Response.json({});
      }
      const route = path.split("?")[0];
      if (route === "pulls") return Response.json([]);
      if (route === "pulls/42") return Response.json(internal);
      if (route === "pulls/42/commits") return Response.json([{
        sha: "1".repeat(40),
        author: { login: "floor" },
        commit: { author: { email: "alice@example.com" } },
      }]);
      if (route === "pulls/500") return Response.json(carried);
      if (route === "pulls/500/commits") return Response.json([{
        sha: "2".repeat(40),
        author: { login: "alice-contributor" },
        commit: { author: { email: "alice@example.com" } },
      }]);
      if (route === "issues/500/comments") return Response.json(comments);
      if (route === "git/ref/heads/next") return Response.json({ object: { sha: "f".repeat(40) } });
      if (route.startsWith("compare/")) return Response.json({ status: "ahead" });
      throw new Error(path);
    };
    await reconcile(api, "workflow_run", { workflow_run: signal }, opened + 16 * hour);
    expect(writes).toContainEqual(["POST", "issues/500/comments", {
      body: `${landedMarker(500)}\n\n${landedMessage("alice-contributor", "next")}`,
    }]);
  });

  test("an open outside PR labels every linked open issue it claims, ignoring examples, closed issues and PRs", async () => {
    const body = [
      "Fixes #7, #8",
      "Resolves floor/material#9",
      "Closes: https://github.com/floor/material/issues/10",
      "Closes #11",
      "Refs #96",
      "<!-- Refs #99 -->",
      "`Fixes #98`",
      "```md",
      "Fixes #97",
      "```",
    ].join("\n");
    const { api, writes } = fixture([{ ...pr, body }]);
    const issues: Record<number, unknown> = {
      7: { number: 7, state: "open", labels: [] },
      8: { number: 8, state: "open", labels: [{ name: "outside/claimed" }] },
      9: { number: 9, state: "open", labels: [{ name: "unrelated" }] },
      10: { number: 10, state: "closed", labels: [] },
      11: { number: 11, state: "open", pull_request: {}, labels: [] },
    };
    const requested: number[] = [];
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET") {
        if (route === "issues") return Response.json([]);
        const match = /^issues\/(\d+)$/.exec(route);
        if (match) {
          const number = Number(match[1]);
          requested.push(number);
          return issues[number] ? Response.json(issues[number]) : new Response(null, { status: 404 });
        }
      }
      return api(path, method, data);
    };
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now);
    expect(writes).toContainEqual(["POST", "issues/7/labels", { labels: ["outside/claimed"] }]);
    expect(writes).toContainEqual(["POST", "issues/9/labels", { labels: ["outside/claimed"] }]);
    for (const number of [8, 10, 11]) {
      expect(writes).not.toContainEqual(["POST", `issues/${number}/labels`, { labels: ["outside/claimed"] }]);
    }
    for (const number of [96, 97, 98, 99]) expect(requested).not.toContain(number);
  });

  test("more than five linked issues claims none, reads no issues and logs one line", async () => {
    const { api, writes } = fixture([{ ...pr, body: "Fixes #1, #2, #3, #4, #5, #6" }]);
    const requested: number[] = [];
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET") {
        const match = /^issues\/(\d+)$/.exec(path.split("?")[0]);
        if (match) requested.push(Number(match[1]));
      }
      return api(path, method, data);
    };
    const logs: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
    try {
      await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now);
    } finally {
      console.log = original;
    }
    expect(requested).toEqual([]);
    expect(writes.filter(w => Array.isArray(w) && w[0] === "POST" && /^issues\/\d+\/labels$/.test(w[1]) &&
      JSON.stringify(w[2]).includes("outside/claimed"))).toEqual([]);
    expect(logs.filter(line => line.includes("PR #42") && line.includes("more than 5") && line.includes("claims none")))
      .toHaveLength(1);
  });

  test("a waiting claim is active while the waiting time is under 14 days or waits on us", async () => {
    const waiting = comment("State: waiting-on-author", 19 * 24);
    const { api, writes } = fixture([{ ...pr, body: "Fixes #7" }], [waiting]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && route === "issues") return Response.json([]);
      if (method === "GET" && route === "issues/7") return Response.json({ number: 7, state: "open", labels: [] });
      return api(path, method, data);
    };
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, opened + 20 * 24 * hour);
    expect(writes).toContainEqual(["POST", "issues/7/labels", { labels: ["outside/claimed"] }]);
  });

  test("a waiting claim ends after 14 days without author activity and removes the label", async () => {
    const waiting = comment("State: waiting-on-author", 0.5);
    const { api, writes } = fixture([{ ...pr, body: "Fixes #7" }], [waiting]);
    const labeled = [{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }];
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) return Response.json(labeled);
      return api(path, method, data);
    };
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, opened + 15 * 24 * hour);
    expect(writes).toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
  });

  test("only accumulated waiting-on-author periods count toward expiry", async () => {
    const day = 24;
    for (const [name, notes, expected] of [
      ["expired after 16 accumulated waiting days", [
        comment("State: waiting-on-author", 1 * day),
        comment("State: maintainer-fixing", 11 * day),
        comment("State: waiting-on-author", 13 * day),
      ], "DELETE"],
      ["active with 8 waiting days and 10 on us", [
        comment("State: waiting-on-author", 1 * day),
        comment("State: maintainer-fixing", 6 * day),
        comment("State: waiting-on-author", 16 * day),
      ], "POST"],
    ] as const) {
      const { api, writes } = fixture([{ ...pr, body: "Fixes #7" }], [...notes]);
      const labeled = [{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }];
      const wrapped = async (path: string, method = "GET", data?: unknown) => {
        const route = path.split("?")[0];
        if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) return Response.json(labeled);
        if (method === "GET" && route === "issues/7") return Response.json({ number: 7, state: "open", labels: [] });
        if (method === "GET" && route === "issues") return Response.json([]);
        return api(path, method, data);
      };
      await reconcile(wrapped, "workflow_run", { workflow_run: signal }, opened + 19 * 24 * hour);
      if (expected === "DELETE") {
        expect(writes, name).toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
      } else {
        expect(writes, name).not.toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
      }
    }
  });

  test("the 14-day expiry frees the issue", async () => {
    const { checkOutsideClaims } = await import("../../scripts/outside-claims");
    const day = 24;
    const waiting = comment("State: waiting-on-author", 1 * day);
    const { api, writes } = fixture([{ ...pr, body: "Fixes #7" }], [waiting]);
    const issueLabels = new Map<number, Set<string>>([[7, new Set(["outside/claimed"])]]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) {
        return Response.json([...issueLabels.entries()].map(([number, labels]) => ({
          number,
          state: "open",
          labels: [...labels].map(name => ({ name })),
        })));
      }
      const deleted = method === "DELETE" ? /^issues\/(\d+)\/labels\/(.+)$/.exec(path) : null;
      if (deleted) issueLabels.get(Number(deleted[1]))?.delete(decodeURIComponent(deleted[2]!));
      return api(path, method, data);
    };
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, opened + 16 * day * hour);
    expect(writes).toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
    const claimedAfter = new Set(
      [...issueLabels.entries()].filter(([, labels]) => labels.has("outside/claimed")).map(([number]) => number),
    );
    expect([...claimedAfter]).toEqual([]);
    const ours = {
      number: 99,
      state: "open",
      body: "Fixes #7",
      user: { login: "floor", type: "User" },
      author_association: "MEMBER",
      base: { repo: { full_name: "floor/material" } },
    };
    const waitingPull = {
      ...pr,
      body: "Fixes #7",
      labels: [{ name: "outside/waiting-on-author" }],
      base: { repo: { full_name: "floor/material" } },
    };
    expect(checkOutsideClaims(ours, [ours, waitingPull], claimedAfter).conflict).toBeNull();
  });

  test("a future committer date does not keep a waiting claim alive", async () => {
    const waiting = comment("State: waiting-on-author", 0.5);
    const futureCommit = {
      ...commit,
      commit: { message: "future", committer: { date: at(40 * 24) }, author: { date: at(40 * 24) } },
    };
    const { api, writes } = fixture([{ ...pr, body: "Fixes #7" }], [waiting]);
    const labeled = [{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }];
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && route === "pulls/42/commits") return Response.json([futureCommit]);
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) return Response.json(labeled);
      return api(path, method, data);
    };
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, opened + 20 * 24 * hour);
    expect(writes).toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
  });

  test("a commit authored by our team does not reset the waiting author's claim clock", async () => {
    const waiting = comment("State: waiting-on-author", 0.5);
    const teamCommit = {
      sha: old,
      author: { login: "floor" },
      committer: { login: "floor" },
      commit: { message: "chore: rebase\n\nAgent: Gemini Neon 4 · reviewer", committer: { date: at(15 * 24) }, author: { date: at(15 * 24) } },
    };
    const { api, writes } = fixture([{ ...pr, body: "Fixes #7" }], [waiting]);
    const labeled = [{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }];
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && route === "pulls/42/commits") return Response.json([teamCommit]);
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) return Response.json(labeled);
      return api(path, method, data);
    };
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, opened + 20 * 24 * hour);
    expect(writes).toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
  });

  test("a team commit with missing GitHub logins does not reset the waiting author's claim clock", async () => {
    const waiting = comment("State: waiting-on-author", 0.5);
    const unlinkedTeamCommit = {
      sha: old,
      author: null,
      committer: null,
      commit: {
        message: "chore: rebase\n\nAgent: Gemini Neon 4 · reviewer",
        author: { name: "floor team server", date: at(15 * 24) },
        committer: { name: "floor", date: at(15 * 24) },
      },
    };
    const { api, writes } = fixture([{ ...pr, body: "Fixes #7" }], [waiting]);
    const labeled = [{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }];
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && route === "pulls/42/commits") return Response.json([unlinkedTeamCommit]);
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) return Response.json(labeled);
      return api(path, method, data);
    };
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, opened + 20 * 24 * hour);
    expect(writes).toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
  });

  test("a waiting author push restarts the claim clock", async () => {
    const waiting = comment("State: waiting-on-author", 0.5);
    const pushed = { ...commit, commit: { message: "update", committer: { date: at(15 * 24) }, author: { date: at(15 * 24) } } };
    const { api, writes } = fixture([{ ...pr, body: "Fixes #7" }], [waiting]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && route === "pulls/42/commits") return Response.json([pushed]);
      if (method === "GET" && route === "issues") return Response.json([]);
      if (method === "GET" && route === "issues/7") return Response.json({ number: 7, state: "open", labels: [] });
      return api(path, method, data);
    };
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, opened + 20 * 24 * hour);
    expect(writes).toContainEqual(["POST", "issues/7/labels", { labels: ["outside/claimed"] }]);
  });

  test("a waiting author comment restarts the claim clock", async () => {
    const waiting = comment("State: waiting-on-author", 0.5);
    const authorComment = { body: "Working on it", created_at: at(15 * 24), user };
    const { api, writes } = fixture([{ ...pr, body: "Fixes #7" }], [waiting, authorComment]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && route === "issues") return Response.json([]);
      if (method === "GET" && route === "issues/7") return Response.json({ number: 7, state: "open", labels: [] });
      return api(path, method, data);
    };
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, opened + 20 * 24 * hour);
    expect(writes).toContainEqual(["POST", "issues/7/labels", { labels: ["outside/claimed"] }]);
  });

  test("sweep re-checks our open PRs and sets merge-evidence to failure on a new conflict, while exempting release-bot forward merges and ignoring PR numbers in titles", async () => {
    const internalHead = "d".repeat(40);
    const forwardHead = "e".repeat(40);
    const titlePrHead = "f".repeat(40);
    const internalPr = {
      ...pr,
      number: 99,
      user: { login: "floor", type: "User" },
      author_association: "MEMBER",
      body: "Fixes #7",
      base: { ref: "next", repo: { full_name: "floor/material" } },
      head: { sha: internalHead, ref: "fix/ours", repo: { id: 1, full_name: "floor/material" } },
    };
    const forwardMergePr = {
      ...internalPr,
      number: 100,
      user: { login: "github-actions[bot]", type: "Bot" },
      head: { sha: forwardHead, ref: "forward-merge/v3.23.16", repo: { id: 1, full_name: "floor/material" } },
    };
    const titlePrRef = {
      ...internalPr,
      number: 101,
      title: "fix(chip): cherry-pick guard (#2353)",
      body: "",
      head: { sha: titlePrHead, ref: "fix/cherry", repo: { id: 1, full_name: "floor/material" } },
    };
    const outsidePr = { ...pr, body: "Fixes #7\nCloses #2353" };
    const { api, writes } = fixture([outsidePr, internalPr, forwardMergePr, titlePrRef]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && path.startsWith("issues?")) return Response.json([{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }]);
      if (method === "GET" && route === "issues/7") return Response.json({ number: 7, state: "open", labels: [{ name: "outside/claimed" }] });
      if (method === "GET" && route === "issues/2353") return Response.json({ number: 2353, state: "closed", pull_request: {} });
      return api(path, method, data);
    };
    await reconcile(wrapped, "schedule", {}, now);
    const failPost = writes.find(
      ([method, path, payload]) =>
        method === "POST"
        && path === `statuses/${internalHead}`
        && (payload as { context?: string })?.context === "merge-evidence",
    );
    expect(failPost).toBeDefined();
    expect((failPost![2] as { state: string; context: string; description: string }).state).toBe("failure");
    expect((failPost![2] as { state: string; context: string; description: string }).context).toBe("merge-evidence");
    expect((failPost![2] as { state: string; context: string; description: string }).description).toContain("comment or push to check again");
    expect(
      writes.some(
        ([method, path, payload]) =>
          method === "POST"
          && (path === `statuses/${forwardHead}` || path === `statuses/${titlePrHead}`)
          && (payload as { context?: string })?.context === "merge-evidence",
      ),
    ).toBe(false);
  });

  test("event path also fails our open PR immediately when an outside PR newly reserves an issue", async () => {
    const internalHead = "d".repeat(40);
    const internalPr = {
      ...pr,
      number: 99,
      user: { login: "floor", type: "User" },
      author_association: "MEMBER",
      body: "Fixes #7",
      base: { ref: "next", repo: { full_name: "floor/material" } },
      head: { sha: internalHead, ref: "fix/ours", repo: { id: 1, full_name: "floor/material" } },
    };
    const outsidePr = { ...pr, body: "Fixes #7" };
    const { api, writes } = fixture([outsidePr, internalPr]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && path.startsWith("issues?")) return Response.json([]);
      if (method === "GET" && route === "issues/7") return Response.json({ number: 7, state: "open", labels: [] });
      return api(path, method, data);
    };
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now);
    expect(writes).toContainEqual(["POST", "issues/7/labels", { labels: ["outside/claimed"] }]);
    const failPost = writes.find(
      ([method, path, payload]) =>
        method === "POST"
        && path === `statuses/${internalHead}`
        && (payload as { context?: string })?.context === "merge-evidence",
    );
    expect(failPost).toBeDefined();
    expect((failPost![2] as { state: string }).state).toBe("failure");
  });

  test("one failed addClaim does not stop remaining claims or skip checking our open PRs", async () => {
    const internalHead = "d".repeat(40);
    const internalPr = {
      ...pr,
      number: 99,
      user: { login: "floor", type: "User" },
      author_association: "MEMBER",
      body: "Fixes #7",
      base: { ref: "next", repo: { full_name: "floor/material" } },
      head: { sha: internalHead, ref: "fix/ours", repo: { id: 1, full_name: "floor/material" } },
    };
    const outsidePr = { ...pr, body: "Fixes #7, #8" };
    const { api, writes } = fixture([outsidePr, internalPr]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && path.startsWith("issues?")) return Response.json([]);
      if (method === "GET" && route === "issues/7") return Response.json({ number: 7, state: "open", labels: [] });
      if (method === "GET" && route === "issues/8") return Response.json({ number: 8, state: "open", labels: [] });
      if (method === "POST" && route === "issues/8/labels") {
        const error = new Error("POST issues/8/labels returned 500") as Error & { status?: number };
        error.status = 500;
        throw error;
      }
      return api(path, method, data);
    };
    await expect(reconcile(wrapped, "workflow_run", { workflow_run: signal }, now)).rejects.toThrow(/issues\/8\/labels|#8/);
    expect(writes).toContainEqual(["POST", "issues/7/labels", { labels: ["outside/claimed"] }]);
    const failPost = writes.find(
      ([method, path, payload]) =>
        method === "POST"
        && path === `statuses/${internalHead}`
        && (payload as { context?: string })?.context === "merge-evidence",
    );
    expect(failPost).toBeDefined();
    expect((failPost![2] as { state: string }).state).toBe("failure");
  });

  test("event path still writes red merge-evidence on retry even after outside/claimed was already added", async () => {
    const internalHead = "d".repeat(40);
    const internalPr = {
      ...pr,
      number: 99,
      user: { login: "floor", type: "User" },
      author_association: "MEMBER",
      body: "Fixes #7",
      base: { ref: "next", repo: { full_name: "floor/material" } },
      head: { sha: internalHead, ref: "fix/ours", repo: { id: 1, full_name: "floor/material" } },
    };
    const outsidePr = { ...pr, body: "Fixes #7" };
    let claimed = false;
    let failStatusOnce = true;
    const { api, writes } = fixture([outsidePr, internalPr]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) {
        return Response.json(claimed ? [{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }] : []);
      }
      if (method === "GET" && path.startsWith("issues?")) return Response.json([]);
      if (method === "GET" && route === "issues/7") {
        return Response.json({ number: 7, state: "open", labels: claimed ? [{ name: "outside/claimed" }] : [] });
      }
      if (method === "POST" && route === "issues/7/labels") {
        claimed = true;
        return api(path, method, data);
      }
      if (
        method === "POST"
        && route === `statuses/${internalHead}`
        && (data as { context?: string })?.context === "merge-evidence"
        && failStatusOnce
      ) {
        failStatusOnce = false;
        const error = new Error(`POST statuses/${internalHead} returned 500`) as Error & { status?: number };
        error.status = 500;
        throw error;
      }
      return api(path, method, data);
    };
    // First event: adds outside/claimed, fails writing merge-evidence status.
    await expect(reconcile(wrapped, "workflow_run", { workflow_run: signal }, now)).rejects.toThrow(/statuses\/d{40}|500/);
    expect(claimed).toBe(true);
    expect(writes.some(
      ([method, path, payload]) =>
        method === "POST"
        && path === `statuses/${internalHead}`
        && (payload as { context?: string })?.context === "merge-evidence",
    )).toBe(false);
    // Same event again: outside/claimed is already present, yet merge-evidence failure is still written.
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now);
    const failPost = writes.find(
      ([method, path, payload]) =>
        method === "POST"
        && path === `statuses/${internalHead}`
        && (payload as { context?: string })?.context === "merge-evidence",
    );
    expect(failPost).toBeDefined();
    expect((failPost![2] as { state: string }).state).toBe("failure");
  });

  test("sweep does not re-fail merge-evidence once a conflict clears, so a later merge-evidence run can turn it green", async () => {
    const internalHead = "d".repeat(40);
    const internalPr = {
      ...pr,
      number: 99,
      user: { login: "floor", type: "User" },
      author_association: "MEMBER",
      body: "Fixes #7",
      base: { ref: "next", repo: { full_name: "floor/material" } },
      head: { sha: internalHead, ref: "fix/ours", repo: { id: 1, full_name: "floor/material" } },
    };
    const { api, writes } = fixture([internalPr]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET" && path.startsWith("issues?")) return Response.json([]);
      if (method === "GET" && path.startsWith(`commits/${internalHead}/statuses`)) {
        return Response.json([{ context: "merge-evidence", state: "success", description: "merge-evidence: ok" }]);
      }
      return api(path, method, data);
    };
    await reconcile(wrapped, "schedule", {}, now);
    expect(
      writes.some(
        ([method, path, payload]) =>
          method === "POST"
          && path === `statuses/${internalHead}`
          && (payload as { context?: string })?.context === "merge-evidence",
      ),
    ).toBe(false);
  });

  test("with OUTSIDE_COMMENTS off a closed outside pull request keeps the claimed issue's label", async () => {
    const saved = process.env.OUTSIDE_COMMENTS;
    delete process.env.OUTSIDE_COMMENTS;
    try {
      const closed = { ...pr, state: "closed", merged: false, body: "Fixes #7", labels: [] };
      const labeled = [{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }];
      const comments = [{
        id: 900,
        body: "This one is taken: alice is working on it in #42.\n\n<!-- outside-claim: 42 -->",
        created_at: at(0),
        user: { login: "github-actions[bot]", type: "Bot" },
      }];
      const labels = ["needs-review", "maintainer-fixing", "waiting-on-author", "ready-to-merge", "claimed"]
        .map(suffix => ({ name: "outside/" + suffix }));
      const writes: unknown[] = [];
      const api = async (path: string, method = "GET", data?: unknown) => {
        if (path === "graphql") {
          const body = data as { query?: string; variables?: { states?: string[] } } | undefined;
          const sweep = sweepGraphqlResponse(body?.query ?? "", body?.variables, [closed]);
          if (sweep) return sweep;
          if (body?.query?.includes("closingIssuesReferences")) {
            return Response.json({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } });
          }
          return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: queue }] } } } });
        }
        if (method !== "GET") {
          writes.push([method, path, data]);
          return Response.json({});
        }
        const route = path.split("?")[0];
        if (route === "pulls") return Response.json(path.includes("state=closed") ? [closed] : []);
        if (route === "pulls/42") return Response.json(closed);
        if (route === "labels") return Response.json(labels);
        if (route === "issues") return Response.json(path.includes("labels=") ? labeled : []);
        if (route === "issues/7") return Response.json({ number: 7, state: "open", labels: labeled[0]!.labels });
        if (route === "issues/7/comments") return Response.json(comments);
        if (route.endsWith("/statuses")) return Response.json([]);
        throw new Error(path);
      };
      await reconcile(api, "workflow_run", { workflow_run: signal }, now);
      expect(writes).not.toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
      expect(writes.filter(w => Array.isArray(w) && /comments/.test(String(w[1])))).toEqual([]);
    } finally {
      if (saved === undefined) delete process.env.OUTSIDE_COMMENTS;
      else process.env.OUTSIDE_COMMENTS = saved;
    }
  });

  test("a scheduled sweep keeps claims backed by open outside PRs and removes stale labels", async () => {
    const { api, writes } = fixture([{ ...pr, body: "Closes #7" }]);
    const labeled = [
      { number: 7, state: "open", labels: [{ name: "outside/claimed" }] },
      { number: 8, state: "open", labels: [{ name: "outside/claimed" }] },
    ];
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) return Response.json(labeled);
      return api(path, method, data);
    };
    await reconcile(wrapped, "schedule", {}, now);
    expect(writes).toContainEqual(["DELETE", "issues/8/labels/outside%2Fclaimed", undefined]);
    expect(writes).not.toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
    expect(writes).not.toContainEqual(["POST", "issues/7/labels", { labels: ["outside/claimed"] }]);
  });

  for (const [name, openOther, removed] of [
    ["removes claims when the pull request closes without landing", undefined, [7, 8]],
    ["keeps a claim while another open outside PR links the same issue", { ...pr, number: 43, body: "Closes #7" }, [8]],
  ] as const) {
    test(name, async () => {
      const closed = { ...pr, state: "closed", merged: false, body: "Fixes #7\nCloses #8", labels: [] };
      const openPulls = openOther
        ? [{ ...openOther, head: { ...openOther.head, sha: old, ref: "other" } }]
        : [];
      const labeled = [7, 8].map(number => ({ number, state: "open", labels: [{ name: "outside/claimed" }] }));
      const writes: unknown[] = [];
      const labels = ["needs-review", "maintainer-fixing", "waiting-on-author", "ready-to-merge", "claimed"]
        .map(suffix => ({ name: "outside/" + suffix }));
      const api = async (path: string, method = "GET", data?: unknown) => {
        if (path === "graphql") {
          const body = data as { query?: string; variables?: { states?: string[] } } | undefined;
          const sweep = sweepGraphqlResponse(body?.query ?? "", body?.variables, [closed, ...openPulls]);
          if (sweep) return sweep;
          if (body?.query?.includes("closingIssuesReferences")) {
            return Response.json({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } });
          }
          return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: queue }] } } } });
        }
        if (method !== "GET") {
          writes.push([method, path, data]);
          return Response.json({});
        }
        const route = path.split("?")[0];
        if (route === "pulls") return Response.json(path.includes("state=closed") ? [closed] : openPulls);
        if (route === "pulls/42") return Response.json(closed);
        if (route === "pulls/43") return Response.json(openPulls[0] ?? closed);
        if (route === "pulls/43/commits") return Response.json([{ ...commit, sha: openPulls[0]?.head.sha ?? old }]);
        if (route === "pulls/43/reviews") return Response.json([]);
        if (route === "issues/43/comments") return Response.json([]);
        if (route === "labels") return Response.json(labels);
        if (route === "issues") return Response.json(path.includes("labels=") ? labeled : []);
        if (/^issues\/\d+\/comments$/.test(route)) return Response.json([]);
        if (route === "actions/runs") return Response.json({ workflow_runs: [run, signal] });
        if (route.endsWith("/statuses")) return Response.json([]);
        throw new Error(path);
      };
      await reconcile(api, "workflow_run", { workflow_run: signal }, now);
      for (const number of removed) {
        expect(writes).toContainEqual(["DELETE", `issues/${number}/labels/outside%2Fclaimed`, undefined]);
      }
      const removedNumbers: number[] = [...removed];
      for (const number of [7, 8].filter(number => !removedNumbers.includes(number))) {
        expect(writes).not.toContainEqual(["DELETE", `issues/${number}/labels/outside%2Fclaimed`, undefined]);
      }
    });
  }

  test.each(["read error", "write error", "open carry", "merged carry", "abandoned"] as const)("reconciles a claim after %s", async (scenario) => {
    const claimedPr = { ...pr, number: 42, body: "Fixes #7", user: { login: "alice", type: "User" } };
    const secondPr = {
      ...pr,
      number: 43,
      body: "Fixes #7",
      user: { login: "bob", type: "User" },
      head: { sha: "e".repeat(40), ref: "fix-two", repo: { id: 3, full_name: "bob/material" } },
    };
    const issueComments: Array<{ id: number; body: string; created_at: string; user: { login: string; type: string } }> = [];
    let openPulls: TestPull[] = [claimedPr];
    let pr42State: TestPull = claimedPr;
    let issueLabels: Array<{ name: string }> = [];
    let failCommentRead = false;
    let failCommentWrite = false;
    let closedCarrier: TestPull | undefined;
    const carrier: TestPull = {
      ...pr,
      number: 44,
      body: "Carries #42",
      author_association: "MEMBER",
      user: member,
    };
    const releaseWrites: string[] = [];
    const commentWrites: Array<[string, string, unknown]> = [];

    const { api } = fixture([claimedPr]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (path === "graphql") {
        const body = data as { query?: string; variables?: { states?: string[] } } | undefined;
        const closed = pr42State.state === "closed" ? [pr42State, { ...secondPr, state: "closed", merged: false }] : [];
        const sweep = sweepGraphqlResponse(body?.query ?? "", body?.variables, [
          ...openPulls,
          ...(closedCarrier ? [...closed, closedCarrier] : closed),
        ]);
        if (sweep) return sweep;
      }
      if (method === "GET" && route === "pulls") {
        if (path.includes("state=closed")) {
          const closed = pr42State.state === "closed" ? [pr42State, { ...secondPr, state: "closed", merged: false }] : [];
          return Response.json(closedCarrier ? [...closed, closedCarrier] : closed);
        }
        return Response.json(openPulls);
      }
      if (method === "GET" && route === "git/ref/heads/next") {
        return Response.json({ object: { sha: closedCarrier?.head.sha ?? "f".repeat(40) } });
      }
      if (method === "GET" && route.startsWith("compare/")) return Response.json({ status: "ahead" });
      if (method === "GET" && route === "pulls/42") return Response.json(pr42State);
      if (method === "GET" && route === "pulls/43") return Response.json(secondPr);
      if (method === "GET" && route === "pulls/43/commits") return Response.json([{ ...commit, sha: secondPr.head.sha }]);
      if (method === "GET" && route === "pulls/43/reviews") return Response.json([]);
      if (method === "GET" && route === "issues/43/comments") return Response.json([]);
      if (method === "GET" && route === "issues/7") {
        return Response.json({ number: 7, state: "open", labels: issueLabels });
      }
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) {
        return Response.json(issueLabels.some(l => l.name === "outside/claimed")
          ? [{ number: 7, state: "open", labels: issueLabels }]
          : []);
      }
      if (method === "GET" && route === "issues/7/comments") {
        if (failCommentRead) throw new Error("GET issues/7/comments returned 500");
        return Response.json(issueComments);
      }
      if (method === "POST" && route === "issues/7/labels") {
        issueLabels = [{ name: "outside/claimed" }];
        return Response.json({});
      }
      if (method === "DELETE" && route === "issues/7/labels/outside%2Fclaimed") {
        releaseWrites.push("remove");
        issueLabels = [];
        return Response.json({});
      }
      if (method === "POST" && route === "issues/7/comments") {
        commentWrites.push([method, route, data]);
        issueComments.push({
          id: 900 + issueComments.length,
          body: (data as { body: string }).body,
          created_at: at(1),
          user: { login: "github-actions[bot]", type: "Bot" },
        });
        return Response.json({});
      }
      if (method === "PATCH" && route.startsWith("issues/comments/")) {
        if (failCommentWrite) throw new Error("PATCH issues/comments/900 returned 500");
        releaseWrites.push("comment");
        commentWrites.push([method, route, data]);
        const id = Number(route.slice("issues/comments/".length));
        const target = issueComments.find(c => c.id === id);
        if (target) target.body = (data as { body: string }).body;
        return Response.json({});
      }
      return api(path, method, data);
    };

    // 1. Reserve: posts one comment with plain login (no @) and hidden marker.
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now);
    expect(issueComments).toHaveLength(1);
    expect(issueComments[0]!.body).toContain("This one is taken: alice is working on it in #42.");
    expect(issueComments[0]!.body).not.toContain("@alice");
    expect(issueComments[0]!.body).toContain("<!-- outside-claim");

    // 2. Reserve again: no second comment and no unnecessary PATCH.
    commentWrites.length = 0;
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now);
    expect(issueComments).toHaveLength(1);
    expect(commentWrites).toEqual([]);

    // 3. Second PR on the same issue: still one comment; when first closes without landing, updates to #43.
    openPulls = [claimedPr, secondPr];
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now);
    expect(issueComments).toHaveLength(1);
    expect(commentWrites).toEqual([]);

    pr42State = { ...claimedPr, state: "closed", merged: false };
    openPulls = [secondPr];
    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now);
    expect(issueComments).toHaveLength(1);
    expect(commentWrites).toEqual([
      ["PATCH", "issues/comments/900", { body: expect.stringContaining("This one is taken: bob is working on it in #43.") }],
    ]);
    expect(issueComments[0]!.body).toContain("<!-- outside-claim: 42,43 -->");

    commentWrites.length = 0;
    releaseWrites.length = 0;
    openPulls = scenario === "open carry" ? [carrier] : [];
    if (scenario === "merged carry") closedCarrier = { ...carrier, state: "closed", merged: true };

    if (scenario === "read error" || scenario === "write error") {
      failCommentRead = scenario === "read error";
      failCommentWrite = scenario === "write error";
      const outcome = await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now)
        .then(() => null, (error: unknown) => error);
      expect(issueLabels).toEqual([{ name: "outside/claimed" }]);
      expect(outcome).toBeInstanceOf(Error);
      expect(String(outcome)).toContain("remove claim #7");
      expect(releaseWrites).toEqual([]);
      failCommentRead = false;
      failCommentWrite = false;
    }

    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now);
    expect(issueComments).toHaveLength(1);
    if (scenario === "merged carry" || scenario === "open carry") {
      expect(commentWrites).toEqual([]);
      expect(issueComments[0]!.body).toContain("This one is taken");
      expect(issueLabels).toEqual(scenario === "open carry" ? [{ name: "outside/claimed" }] : []);
      return;
    }
    expect(commentWrites).toEqual([
      ["PATCH", "issues/comments/900", { body: expect.stringContaining("This one is free again.") }],
    ]);
    expect(releaseWrites).toEqual(["comment", "remove"]);
    expect(issueLabels).toEqual([]);
  });

  test("ignores an outsider's comment carrying the claim marker and still posts our own bot comment", async () => {
    const claimedPr = { ...pr, number: 42, body: "Fixes #7", user: { login: "alice", type: "User" } };
    const issueComments: Array<{ id: number; body: string; created_at: string; user: { login: string; type: string } }> = [
      { id: 501, body: "spoofed <!-- outside-claim -->", created_at: at(0), user: { login: "mallory", type: "User" } },
    ];
    const commentWrites: Array<[string, string, unknown]> = [];
    const { api } = fixture([claimedPr]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && route === "pulls") return Response.json(path.includes("state=closed") ? [] : [claimedPr]);
      if (method === "GET" && route === "pulls/42") return Response.json(claimedPr);
      if (method === "GET" && route === "issues/7") return Response.json({ number: 7, state: "open", labels: [] });
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) return Response.json([]);
      if (method === "GET" && route === "issues/7/comments") return Response.json(issueComments);
      if (method === "POST" && route === "issues/7/labels") return Response.json({});
      if (method === "POST" && route === "issues/7/comments") {
        commentWrites.push([method, route, data]);
        issueComments.push({ id: 900, body: (data as { body: string }).body, created_at: at(1), user: { login: "github-actions[bot]", type: "Bot" } });
        return Response.json({});
      }
      if (method === "PATCH" && route.startsWith("issues/comments/")) {
        commentWrites.push([method, route, data]);
        return Response.json({});
      }
      return api(path, method, data);
    };

    await reconcile(wrapped, "workflow_run", { workflow_run: signal }, now);
    expect(commentWrites).toEqual([
      ["POST", "issues/7/comments", { body: expect.stringContaining("This one is taken: alice is working on it in #42.") }],
    ]);
    expect(issueComments[0]!.body).toBe("spoofed <!-- outside-claim -->");
  });

  test("marks a claim comment 'free again' only when no carry or merged fix exists and closed pulls are readable", async () => {
    const takenBody = "This one is taken: alice is working on it in #42.\n\n<!-- outside-claim -->";
    const closedOriginal: TestPull = { ...pr, number: 42, state: "closed", merged: false, body: "Fixes #7", user: { login: "alice", type: "User" } };
    const mergedOriginal: TestPull = { ...pr, number: 42, state: "closed", merged: true, merged_at: at(5), body: "Fixes #7", user: { login: "alice", type: "User" } };
    const teamCarryBase: TestPull = {
      ...pr,
      number: 500,
      user: member,
      author_association: "MEMBER",
      body: "Carries #42",
      head: { sha: "f".repeat(40), ref: "carry-42", repo: { id: 1, full_name: "floor/material" } },
    };

    async function runRemoval(opts: {
      openPulls: TestPull[];
      closedPulls: TestPull[] | "error";
      laterClosedPulls?: TestPull[];
      claimBody?: string;
    }) {
      const commentWrites: Array<[string, string, unknown]> = [];
      const { api } = fixture([]);
      const wrapped = async (path: string, method = "GET", data?: unknown) => {
        const route = path.split("?")[0];
        if (path === "graphql") {
          const body = data as { query?: string; variables?: { states?: string[] } } | undefined;
          const closed = opts.closedPulls === "error"
            ? []
            : [...opts.closedPulls, ...(opts.laterClosedPulls ?? [])];
          const sweep = sweepGraphqlResponse(body?.query ?? "", body?.variables, [...opts.openPulls, ...closed]);
          if (sweep) return sweep;
        }
        if (method === "GET" && route === "pulls") {
          if (path.includes("state=closed")) {
            if (opts.closedPulls === "error") {
              if (path.includes("per_page=100")) throw new Error("GET pulls?state=closed returned 500");
              return Response.json([]);
            }
            if (path.includes("&page=2")) return Response.json(opts.laterClosedPulls ?? []);
            return Response.json(opts.closedPulls, opts.laterClosedPulls && path.includes("&page=1")
              ? { headers: { link: '<https://api.github.com/pulls?page=2>; rel="next"' } }
              : undefined);
          }
          return Response.json(opts.openPulls);
        }
        if (method === "GET" && route === "pulls/42") return Response.json(closedOriginal);
        if (method === "GET" && route === "git/ref/heads/next") return Response.json({ object: { sha: "0".repeat(40) } });
        if (method === "GET" && route.startsWith("compare/")) return Response.json({ status: "diverged" });
        if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) {
          return Response.json([{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }]);
        }
        if (method === "GET" && route === "issues/7/comments") {
          return Response.json([
            { id: 900, body: opts.claimBody ?? takenBody, created_at: at(1), user: { login: "github-actions[bot]", type: "Bot" } },
          ]);
        }
        if (method === "DELETE" && route === "issues/7/labels/outside%2Fclaimed") return Response.json({});
        if (method === "PATCH" && route.startsWith("issues/comments/")) {
          commentWrites.push([method, route, data]);
          return Response.json({});
        }
        return api(path, method, data);
      };
      await reconcile(wrapped, "schedule", { schedule: "*/10 * * * *" }, now);
      return commentWrites;
    }

    // 1. Carry merged and original closed -> NOT free again.
    expect(await runRemoval({
      openPulls: [],
      closedPulls: [closedOriginal],
      laterClosedPulls: [{ ...teamCarryBase, state: "closed", merged: true, merged_at: at(6) }],
    })).toEqual([]);

    // 2. Carry still open and original closed -> NOT free again.
    expect(await runRemoval({
      openPulls: [{ ...teamCarryBase, state: "open", merged: false }],
      closedPulls: [closedOriginal],
    })).toEqual([]);

    // 3. Outside PR merged, claim removed one run later -> NOT free again.
    expect(await runRemoval({
      openPulls: [],
      closedPulls: [mergedOriginal],
    })).toEqual([]);

    // 4. Read error on closed pulls -> keep the claim and report a failure.
    await expect(runRemoval({
      openPulls: [],
      closedPulls: "error",
    })).rejects.toThrow(/remove claim #7.*500/);

    // An over-limit marker retains the claim instead of forgetting an earlier holder.
    await expect(runRemoval({
      openPulls: [],
      closedPulls: [closedOriginal],
      claimBody: takenBody.replace("<!-- outside-claim -->",
        `<!-- outside-claim: ${Array.from({ length: 33 }, (_, index) => index + 42).join(",")} -->`),
    })).rejects.toThrow(/remove claim #7.*invalid claim holder history/);

    // 5. Really abandoned -> free again, including the old marker without numbers.
    expect(await runRemoval({
      openPulls: [],
      closedPulls: [closedOriginal],
    })).toEqual([
      ["PATCH", "issues/comments/900", { body: expect.stringContaining("This one is free again.") }],
    ]);
  });

  test("one broken PR in a sweep does not stop reconciling the remaining PRs, skips claim removals, and fails at the end", async () => {
    const secondHead = "e".repeat(40);
    const secondPr = { ...pr, number: 43, body: "Fixes #9", head: { sha: secondHead, ref: "fix-two", repo: { id: 3, full_name: "second/material" } } };
    const { api, writes } = fixture([pr, secondPr]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && route === "pulls/42") {
        const error = new Error("GET pulls/42 returned 500") as Error & { status?: number };
        error.status = 500;
        throw error;
      }
      if (method === "GET" && route === "pulls/43") return Response.json(secondPr);
      if (method === "GET" && route === "pulls/43/commits") return Response.json([{ ...commit, sha: secondHead }]);
      if (method === "GET" && route === "pulls/43/reviews") return Response.json([]);
      if (method === "GET" && route === "issues/43/comments") return Response.json([]);
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) {
        return Response.json([{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }]);
      }
      if (method === "GET" && path.startsWith("issues?")) return Response.json([]);
      if (method === "GET" && route === "issues/9") return Response.json({ number: 9, state: "open", labels: [] });
      return api(path, method, data);
    };
    await expect(reconcile(wrapped, "schedule", {}, now)).rejects.toThrow(/pulls\/42|#42/);
    expect(writes).toContainEqual(["POST", "issues/43/labels", { labels: ["outside/needs-review"] }]);
    expect(writes).toContainEqual(["POST", "issues/9/labels", { labels: ["outside/claimed"] }]);
    expect(writes).not.toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
    expect(writes).toContainEqual(["POST", `statuses/${secondHead}`, expect.objectContaining({ context: "three-lab-review", state: "pending" })]);
    const patch = writes.find(([method, path]) => method === "PATCH" && path === "issues/91");
    expect(patch).toBeDefined();
    expect((patch![2] as { body: string }).body).toContain("- #43 — outside/needs-review");
  });

  test("a GraphQL failure reading closingIssuesReferences never removes existing claims, still adds valid claims, and fails at the end", async () => {
    const secondHead = "e".repeat(40);
    const secondPr = { ...pr, number: 43, body: "Fixes #9", head: { sha: secondHead, ref: "fix-two", repo: { id: 3, full_name: "second/material" } } };
    const { api, writes } = fixture([{ ...pr, body: "" }, secondPr]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (path === "graphql") {
        const body = data as { query?: string; variables?: { number?: number } };
        if (body?.query?.includes("closingIssuesReferences") && body.variables?.number === 42) {
          const error = new Error("POST graphql returned 502") as Error & { status?: number };
          error.status = 502;
          throw error;
        }
      }
      if (method === "GET" && route === "pulls/43") return Response.json(secondPr);
      if (method === "GET" && route === "pulls/43/commits") return Response.json([{ ...commit, sha: secondHead }]);
      if (method === "GET" && route === "pulls/43/reviews") return Response.json([]);
      if (method === "GET" && route === "issues/43/comments") return Response.json([]);
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) {
        return Response.json([{ number: 7, state: "open", labels: [{ name: "outside/claimed" }] }]);
      }
      if (method === "GET" && path.startsWith("issues?")) return Response.json([]);
      if (method === "GET" && route === "issues/9") return Response.json({ number: 9, state: "open", labels: [] });
      return api(path, method, data);
    };
    await expect(reconcile(wrapped, "schedule", {}, now)).rejects.toThrow(/502|#42/);
    expect(writes).not.toContainEqual(["DELETE", "issues/7/labels/outside%2Fclaimed", undefined]);
    expect(writes).toContainEqual(["POST", "issues/9/labels", { labels: ["outside/claimed"] }]);
  });

  test("DELETE of an already-removed label (404) counts as done", async () => {
    const labeledPr = { ...pr, labels: [{ name: "outside/waiting-on-author" }] };
    const { api, writes } = fixture([labeledPr]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET" && path.startsWith("issues?") && path.includes("labels=")) {
        return Response.json([{ number: 8, state: "open", labels: [{ name: "outside/claimed" }] }]);
      }
      if (method === "DELETE" && (path === "issues/42/labels/outside%2Fwaiting-on-author" || path === "issues/8/labels/outside%2Fclaimed")) {
        const error = new Error(`DELETE ${path} returned 404`) as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return api(path, method, data);
    };
    await reconcile(wrapped, "schedule", {}, now);
    expect(writes).toContainEqual(["POST", "issues/42/labels", { labels: ["outside/needs-review"] }]);
  });

  test("a missing queue section is rebuilt instead of failing", async () => {
    const brokenQueue = {
      number: 1,
      title: "Outside queue",
      body: "Maintainers follow up on every outside pull request.",
      author: { login: "floor" },
    };
    const { api, writes } = fixture([pr]);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      if (path === "graphql") {
        const body = data as { query?: string } | undefined;
        if (body?.query?.includes("pinnedIssues")) {
          return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: brokenQueue }] } } } });
        }
      }
      return api(path, method, data);
    };
    await reconcile(wrapped, "schedule", {}, now);
    const patch = writes.find(([method, path]) => method === "PATCH" && path === "issues/1");
    expect(patch).toBeDefined();
    expect((patch![2] as { body: string }).body).toBe(
      "Maintainers follow up on every outside pull request.\n\n<!-- outside-queue:start -->\n- #42 — outside/needs-review\n<!-- outside-queue:end -->",
    );
  });

  test("permissionless signal, default-branch writer, no checkout or fork artifact", async () => {
    const read = (file: string) => Bun.file(".github/workflows/outside-pr-state" + file + ".yml").text();
    const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
    const source = YAML.parse(await read("-pr")) as {
      permissions: object;
      on: { pull_request: { types: string[] }; pull_request_review: { types: string[] } };
    };
    expect(source.permissions).toEqual({});
    expect(source.on.pull_request.types).toEqual(expect.arrayContaining(["opened", "edited", "synchronize", "reopened", "ready_for_review"]));
    expect(source.on.pull_request_review.types).toContain("submitted");
    const raw = await read("");
    const writer = YAML.parse(raw) as { permissions: object; on: { schedule: { cron: string }[]; push?: { branches: string[] } } };
    expect(writer.permissions).toEqual({ actions: "read", checks: "read", contents: "read", issues: "write", "pull-requests": "write", statuses: "write" });
    expect(writer.on.schedule).toEqual([{ cron: "*/10 * * * *" }]);
    expect(writer.on.push).toEqual({ branches: ["next"] });
    expect(raw).toContain("$GITHUB_WORKFLOW_SHA");
    expect(raw).toContain("outside-claims");
    expect(raw).toContain("outside-thanks");
    expect(raw).toContain("outside-greeting.mjs");
    expect(raw).toContain("OUTSIDE_COMMENTS: ${{ vars.OUTSIDE_COMMENTS }}");
    expect(raw).not.toMatch(/checkout@|download-artifact|github\.event\.comment\.body/);
  });

  test("outside-pr-state.yml keeps pull-requests: write so state labels never 403 (#2375)", async () => {
    const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
    const workflow = YAML.parse(await Bun.file(".github/workflows/outside-pr-state.yml").text()) as {
      permissions?: Record<string, string>;
    };
    expect(workflow.permissions?.["pull-requests"]).toBe("write");
  });
});

describe("automatic pull requests in a schedule round", () => {
  test("recorded data of #2373 writes no label, status, comment or queue line", async () => {
    const pr2373 = {
      number: 2373,
      state: "open",
      draft: false,
      commits: 6,
      created_at: "2026-12-28T09:05:23Z",
      updated_at: "2026-12-28T09:22:58Z",
      labels: [{ name: "full-ci" }],
      title: "chore(release): forward-merge v3.23.16 into next",
      body: "chore(release): forward-merge v3.23.16 into next",
      user: { login: "github-actions[bot]", type: "Bot" },
      author_association: "CONTRIBUTOR",
      base: { ref: "next", repo: { id: 31100067, full_name: "floor/material" } },
      head: {
        sha: "ceac45730ff93175171b5515ef06264f645605d1",
        ref: "forward-merge/v3.23.16",
        repo: { id: 31100067, full_name: "floor/material" },
      },
    };
    const writes: unknown[] = [];
    const queue = {
      number: 91,
      title: "Outside queue",
      author: { login: "floor" },
      body: "Maintainers follow up.\n<!-- outside-queue:start -->\nNo open outside pull requests.\n<!-- outside-queue:end -->",
    };
    const labels = ["needs-review", "maintainer-fixing", "waiting-on-author", "ready-to-merge", "claimed"]
      .map(suffix => ({ name: "outside/" + suffix }));
    const api = async (path: string, method = "GET", data?: unknown) => {
      if (path === "graphql") {
        const body = data as { query: string; variables?: { states?: string[] } };
        const sweep = sweepGraphqlResponse(body.query, body.variables, [pr2373 as TestPull]);
        if (sweep) return sweep;
        if (body.query.includes("closingIssuesReferences")) {
          return Response.json({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } });
        }
        if (body.query.startsWith("mutation")) writes.push([method, path, data]);
        return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: queue }] } } } });
      }
      if (method !== "GET") {
        writes.push([method, path.split("?")[0], data]);
        return Response.json({});
      }
      const route = path.split("?")[0];
      if (route === "pulls") return Response.json(path.includes("state=closed") ? [] : [pr2373]);
      if (route === "pulls/2373") return Response.json(pr2373);
      if (route === "pulls/2373/commits") return Response.json([]);
      if (route === "pulls/2373/reviews") return Response.json([]);
      if (route === "issues/2373/comments") return Response.json([]);
      if (route === "labels") return Response.json(labels);
      if (route === "issues") return Response.json([]);
      if (route === "actions/runs") return Response.json({ workflow_runs: [] });
      if (route.endsWith("/statuses")) return Response.json([]);
      throw new Error(path);
    };
    await reconcile(api, "schedule", {}, Date.parse("2026-12-28T09:15:00Z"));
    expect(writes).toEqual([]);
  });
});

describe("recorded GitHub event payload replays", () => {
  const forkRepo = { id: 987654321, full_name: "luckey8031/material" };
  const recordedHead = "1ed2fcadce82a7679aa995f0323217e175510d3e";
  const recordedPr = {
    number: 1863,
    user: { login: "luckey8031", type: "User" },
    author_association: "FIRST_TIME_CONTRIBUTOR",
    state: "open",
    draft: false,
    created_at: at(0),
    commits: 1,
    labels: [],
    body: "Fixes #1746",
    title: "test(conformance): measure loading indicator container corners",
    base: { ref: "next", repo: { full_name: "floor/material" } },
    head: { sha: recordedHead, ref: "fix/loading-indicator-corners", repo: forkRepo },
  };
  const recordedCommit = {
    sha: recordedHead,
    author: { login: "luckey8031" },
    committer: { login: "luckey8031" },
    commit: {
      message: "test(conformance): measure loading indicator container corners",
      author: { date: at(0) },
      committer: { date: at(0) },
    },
  };
  const recordedCiRun = {
    id: 204810001,
    name: "CI",
    event: "pull_request",
    path: ".github/workflows/ci.yml",
    display_title: "test(conformance): measure loading indicator container corners",
    status: "completed",
    conclusion: "success",
    created_at: at(0.2),
    head_sha: recordedHead,
    head_repository: forkRepo,
    head_branch: "fix/loading-indicator-corners",
    pull_requests: [],
  };
  const recordedSignalRun = {
    id: 204810002,
    name: "Outside PR signal",
    event: "pull_request",
    path: ".github/workflows/outside-pr-state-pr.yml",
    display_title: "Outside PR 1863",
    status: "completed",
    conclusion: "success",
    created_at: at(0.1),
    head_sha: recordedHead,
    head_repository: forkRepo,
    head_branch: "fix/loading-indicator-corners",
    pull_requests: [],
  };
  const recordedApprovals = ["Gemini", "GPT", "DeepSeek"].map(model =>
    comment(`Approve at ${recordedHead}\n\n**Agent:** ${model} · high · reviewer`, 0.5));

  function replayFixture(comments = [] as typeof recordedApprovals) {
    const writes: unknown[] = [];
    const existingLabels = ["needs-review", "maintainer-fixing", "waiting-on-author", "ready-to-merge", "claimed"]
      .map(suffix => ({ name: "outside/" + suffix }));
    const api = async (path: string, method = "GET", data?: unknown) => {
      if (path === "graphql") {
        const body = data as { query: string; variables?: { states?: string[] } };
        const sweep = sweepGraphqlResponse(body.query, body.variables, [recordedPr as TestPull]);
        if (sweep) return sweep;
        if (body.query.includes("closingIssuesReferences")) {
          return Response.json({
            data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } },
          });
        }
        return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: queue }] } } } });
      }
      if (method !== "GET") {
        writes.push([method, path, data]);
        return Response.json({});
      }
      const route = path.split("?")[0];
      if (route === "pulls") return Response.json([recordedPr]);
      if (route === "pulls/1863") return Response.json(recordedPr);
      if (route === "pulls/1863/commits") return Response.json([recordedCommit]);
      if (route === "pulls/1863/reviews") return Response.json([]);
      if (route === "issues/1863/comments") return Response.json(comments);
      if (route === "labels") return Response.json(existingLabels);
      if (route === "issues") return Response.json([]);
      if (route === "issues/1746") return Response.json({ number: 1746, state: "open", labels: [] });
      if (route === "issues/1746/comments") return Response.json([]);
      if (route === "actions/runs") return Response.json({ workflow_runs: [recordedCiRun, recordedSignalRun] });
      if (route.endsWith("/statuses")) return Response.json([]);
      throw new Error(path);
    };
    return { api, writes };
  }

  for (const [label, event, payload, comments, expectedState, expectedStatus] of [
    [
      "workflow_run (Outside PR signal, pull_request)",
      "workflow_run",
      { action: "completed", workflow_run: recordedSignalRun },
      [],
      "outside/needs-review",
      "pending",
    ],
    [
      "workflow_run (Outside PR signal, pull_request_review)",
      "workflow_run",
      { action: "completed", workflow_run: { ...recordedSignalRun, id: 204810003, event: "pull_request_review" } },
      recordedApprovals,
      "outside/ready-to-merge",
      "success",
    ],
    [
      "workflow_run (CI, pull_request)",
      "workflow_run",
      { action: "completed", workflow_run: recordedCiRun },
      recordedApprovals,
      "outside/ready-to-merge",
      "success",
    ],
    [
      "issue_comment (created on PR)",
      "issue_comment",
      {
        action: "created",
        issue: { number: 1863, pull_request: { url: "https://api.github.com/repos/floor/material/pulls/1863" } },
        comment: { id: 9001, user: member, body: recordedApprovals[2].body },
      },
      recordedApprovals,
      "outside/ready-to-merge",
      "success",
    ],
    [
      "check_suite (completed with empty fork pull_requests)",
      "check_suite",
      { action: "completed", check_suite: { id: 77, head_sha: recordedHead, pull_requests: [] } },
      recordedApprovals,
      "outside/ready-to-merge",
      "success",
    ],
    [
      "check_run (completed with empty fork pull_requests)",
      "check_run",
      { action: "completed", check_run: { id: 88, head_sha: recordedHead, pull_requests: [] } },
      recordedApprovals,
      "outside/ready-to-merge",
      "success",
    ],
    [
      "schedule (10-minute sweep)",
      "schedule",
      { schedule: "*/10 * * * *" },
      [],
      "outside/needs-review",
      "pending",
    ],
  ] as const) {
    test(`replays ${label}`, async () => {
      const { api, writes } = replayFixture([...comments]);
      await reconcile(api, event, payload, now);
      expect(writes).toContainEqual(["POST", "issues/1863/labels", { labels: [expectedState] }]);
      expect(writes).toContainEqual(["POST", "issues/1746/labels", { labels: ["outside/claimed"] }]);
      expect(writes).toContainEqual([
        "POST",
        `statuses/${recordedHead}`,
        expect.objectContaining({ context: "three-lab-review", state: expectedStatus }),
      ]);
    });
  }

  test("ignores unrelated workflow_run events", async () => {
    const { api, writes } = replayFixture();
    await reconcile(api, "workflow_run", {
      action: "completed",
      workflow_run: { ...recordedCiRun, event: "push" },
    }, now);
    expect(writes).toEqual([]);
  });
});

describe("no change to next: code already reviewed there", () => {
  const tip = "c".repeat(40);
  const staleTip = "9".repeat(40);
  const mergeSha = "d".repeat(40);
  const tree = "e".repeat(40);
  const otherTree = "f".repeat(40);
  const reviewed = "1".repeat(40);
  const otherHead = "2".repeat(40);
  const nextBase = { ref: "next", repo: { full_name: "floor/material" } };
  const noChange = (commit: string, tipSha = tip) =>
    `no change to next at ${tipSha.slice(0, 12)}: code already reviewed in ${commit}`;
  const alreadyThere = (tipSha: string) =>
    `no change to next at ${tipSha.slice(0, 12)}: code already there`;
  const contributorComment = (body: string, time = 0.5) =>
    ({ body, created_at: at(time), user });

  type MergeOpts = {
    pull?: Record<string, unknown>;
    comments?: { body: string; created_at: string; user: { login: string; type: string } }[];
    reviews?: { body: string | null; created_at: string; user: { login: string; type: string }; state: string; submitted_at: string; commit_id: string }[];
    runs?: typeof run[];
    tipSha?: string | null;
    mergeParents?: string[];
    mergeTree?: string;
    tipTree?: string;
    mergeable?: boolean | null;
    mergeCommit?: string | null;
    files?: { filename: string }[];
    pathCommits?: { sha: string; parents?: { sha: string }[] }[];
    tipError?: boolean;
    mergeError?: boolean;
    compareStatus?: string;
    compareError?: boolean;
    compareFiles?: { filename: string }[];
    compareNextPage?: boolean;
  };

  function mergeFixture(opts: MergeOpts = {}) {
    const pull = {
      ...pr,
      base: nextBase,
      mergeable: opts.mergeable === undefined ? true : opts.mergeable,
      merge_commit_sha: opts.mergeCommit === undefined ? mergeSha : opts.mergeCommit,
      ...opts.pull,
    };
    const comments = opts.comments ?? [];
    const reviews = opts.reviews ?? [];
    const runs = opts.runs ?? [run, signal];
    const { api, writes } = fixture([pull as TestPull], comments, reviews);
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && route === "pulls/42") return Response.json(pull);
      if (method === "GET" && route === "actions/runs") return Response.json({ workflow_runs: runs });
      if (method === "GET" && route === "git/ref/heads/next") {
        if (opts.tipError) throw new Error("GET git/ref/heads/next returned 502");
        if (opts.tipSha === null) return new Response("missing", { status: 404 });
        return Response.json({ object: { sha: opts.tipSha ?? tip } });
      }
      if (method === "GET" && route === "git/ref/pull/42/merge") {
        if (opts.mergeCommit === null) return new Response("missing", { status: 404 });
        return Response.json({ object: { sha: opts.mergeCommit ?? mergeSha } });
      }
      if (method === "GET" && route === `git/commits/${opts.mergeCommit ?? mergeSha}`) {
        if (opts.mergeError) throw new Error("GET git/commits merge returned 502");
        const parents = (opts.mergeParents ?? [opts.tipSha ?? tip, pull.head.sha]).map(sha => ({ sha }));
        return Response.json({
          sha: opts.mergeCommit ?? mergeSha,
          parents,
          tree: { sha: opts.mergeTree ?? tree },
          commit: { tree: { sha: opts.mergeTree ?? tree } },
        });
      }
      if (method === "GET" && route === `git/commits/${opts.tipSha ?? tip}`) {
        return Response.json({
          sha: opts.tipSha ?? tip,
          parents: [{ sha: staleTip }],
          tree: { sha: opts.tipTree ?? tree },
          commit: { tree: { sha: opts.tipTree ?? tree } },
        });
      }
      if (method === "GET" && route === "pulls/42/files") {
        return Response.json(opts.files ?? [{ filename: "src/components/button/button.ts" }]);
      }
      if (method === "GET" && route === "commits") {
        return Response.json(opts.pathCommits ?? [{ sha: reviewed, parents: [{ sha: staleTip }, { sha: otherHead }] }]);
      }
      if (method === "GET" && route === `git/commits/${reviewed}`) {
        return Response.json({
          sha: reviewed,
          parents: [{ sha: staleTip }, { sha: otherHead }],
          tree: { sha: tree },
          commit: { tree: { sha: tree } },
        });
      }
      if (method === "GET" && route.startsWith("compare/")) {
        if (opts.compareError) throw new Error("GET compare returned 502");
        const headers = opts.compareNextPage ? { link: '<https://api.github.com/compare?page=2>; rel="next"' } : undefined;
        return Response.json({
          status: opts.compareStatus ?? "ahead",
          files: opts.compareFiles,
        }, headers ? { headers } : undefined);
      }
      return api(path, method, data);
    };
    return { api: wrapped, writes, pull };
  }

  const statusWrite = (writes: unknown[]) =>
    writes.find(write => Array.isArray(write) && write[0] === "POST" && String(write[1]).startsWith("statuses/")) as
      [string, string, { state: string; context: string; description: string }] | undefined;

  test("an equal merge tree into the current next tip passes without three labs", async () => {
    const { api, writes } = mergeFixture();
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      context: "three-lab-review",
      state: "success",
      description: alreadyThere(tip),
    }));
    expect(statusWrite(writes)?.[2].description.length).toBeLessThanOrEqual(140);
  });

  test("when no verified landing note names a commit, the compared tip is named", async () => {
    const { api, writes } = mergeFixture({ pathCommits: [] });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      state: "success",
      description: alreadyThere(tip),
    }));
  });

  test("a contributor landing note does not name its commit", async () => {
    const { api, writes } = mergeFixture({
      comments: [contributorComment(`Landed in next as ${reviewed}`)],
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      state: "success",
      description: alreadyThere(tip),
    }));
  });

  test("a team landing note names its commit only when that commit is in next", async () => {
    const { api, writes } = mergeFixture({
      comments: [comment(`Landed in next as ${reviewed}`)],
      compareStatus: "ahead",
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      state: "success",
      description: noChange(reviewed),
    }));
    expect(statusWrite(writes)?.[2].description.length).toBeLessThanOrEqual(140);
  });

  test("a team landing note whose commit is not in next names the compared tip", async () => {
    const { api, writes } = mergeFixture({
      comments: [comment(`Landed in next as ${reviewed}`)],
      compareStatus: "diverged",
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      state: "success",
      description: alreadyThere(tip),
    }));
  });

  test("a compare error on a team landing note names the compared tip", async () => {
    const { api, writes } = mergeFixture({
      comments: [comment(`Landed in next as ${reviewed}`)],
      compareError: true,
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      state: "success",
      description: alreadyThere(tip),
    }));
  });

  test("one line of difference stays pending", async () => {
    const { api, writes } = mergeFixture({ mergeTree: otherTree });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      context: "three-lab-review",
      state: "pending",
    }));
  });

  test("a stale merge first parent stays pending", async () => {
    const { api, writes } = mergeFixture({ mergeParents: [staleTip, sha] });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
  });

  test("an empty compare against the current next tip passes even when the trial merge still names the old next", async () => {
    const { api, writes } = mergeFixture({
      mergeParents: [staleTip, sha],
      compareFiles: [],
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      state: "success",
      description: alreadyThere(tip),
    }));

    const changed = mergeFixture({
      mergeParents: [tip, sha],
      compareFiles: [{ filename: "src/a.ts" }, { filename: "src/b.ts" }, { filename: "src/c.ts" }, { filename: "src/d.ts" }, { filename: "src/e.ts" }],
    });
    await reconcile(changed.api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(changed.writes)?.[2].state).toBe("success");

    const many = mergeFixture({
      mergeParents: [staleTip, sha],
      compareFiles: Array.from({ length: 300 }, (_, i) => ({ filename: "src/f" + i + ".ts" })),
    });
    await reconcile(many.api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(many.writes)?.[2].state).toBe("pending");

    const paged = mergeFixture({
      mergeParents: [staleTip, sha],
      compareFiles: [],
      compareNextPage: true,
    });
    await reconcile(paged.api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(paged.writes)?.[2].state).toBe("pending");
  });

  test("a merge whose second parent is not the head stays pending", async () => {
    const { api, writes } = mergeFixture({ mergeParents: [tip, otherHead] });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
  });

  test("a conflict stays pending", async () => {
    const { api, writes } = mergeFixture({ mergeable: false, mergeCommit: null });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
  });

  test("a missing merge stays pending", async () => {
    const { api, writes } = mergeFixture({ mergeCommit: null, mergeable: null });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
  });

  test("an API error stays pending", async () => {
    const { api, writes } = mergeFixture({ tipError: true });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
  });

  test("a draft never passes even when the trees are equal", async () => {
    const { api, writes } = mergeFixture({ pull: { draft: true } });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
  });

  test("red or missing CI stays pending even when the trees are equal", async () => {
    for (const runs of [[signal], [{ ...run, conclusion: "failure" }, signal]]) {
      const { api, writes } = mergeFixture({ runs });
      await reconcile(api, "workflow_run", { workflow_run: signal }, now);
      expect(statusWrite(writes)?.[2].state).toBe("pending");
    }
  });

  test("a request for changes still blocks an equal tree", async () => {
    const { api, writes } = mergeFixture({ reviews: [review] });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
  });

  test("a COMMENTED team review whose first line requests changes still blocks an equal tree", async () => {
    const { api, writes } = mergeFixture({
      reviews: [{
        ...comment("Changes requested at " + sha),
        state: "COMMENTED",
        submitted_at: at(0.5),
        commit_id: sha,
      }],
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
  });

  test("a COMMENTED team review does not block when the first line, commit or state does not count", async () => {
    for (const reviews of [
      [{ ...comment("Looks fine\nChanges requested at " + sha), state: "COMMENTED", submitted_at: at(0.5), commit_id: sha }],
      [{ ...comment("Changes requested at " + sha), state: "COMMENTED", submitted_at: at(0.5), commit_id: old }],
      [{ ...comment("Changes requested at " + sha), state: "DISMISSED", submitted_at: at(0.5), commit_id: sha }],
      [{ ...comment("Changes requested at " + sha), state: "PENDING", submitted_at: at(0.5), commit_id: sha }],
    ]) {
      const { api, writes } = mergeFixture({ reviews });
      await reconcile(api, "workflow_run", { workflow_run: signal }, now);
      expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
        state: "success",
        description: alreadyThere(tip),
      }));
    }
  });

  test("a contributor request for changes does not block an equal tree", async () => {
    const { api, writes } = mergeFixture({
      comments: [contributorComment("Changes requested at " + sha)],
      reviews: [{ ...review, user }],
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      state: "success",
      description: alreadyThere(tip),
    }));
  });

  test("moved from main to next while the merge still has main's tip as first parent stays pending", async () => {
    const mainTip = "8".repeat(40);
    const { api, writes } = mergeFixture({
      pull: { base: { ref: "main", repo: { full_name: "floor/material" } } },
      mergeParents: [mainTip, sha],
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(writes).toContainEqual(["PATCH", "pulls/42", { base: "next" }]);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
    expect(statusWrite(writes)?.[2].description).not.toContain("no change to next");
  });

  test("a pull request into main that shouldMoveToNext leaves alone stays pending", async () => {
    const { api, writes } = mergeFixture({
      pull: {
        base: { ref: "main", repo: { full_name: "floor/material" } },
        user: { login: "contributor" },
      },
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(writes).not.toContainEqual(["PATCH", "pulls/42", { base: "next" }]);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
    expect(statusWrite(writes)?.[2].description).not.toContain("no change to next");
  });

  test("a bot pull request into main gets no status write at all", async () => {
    const { api, writes } = mergeFixture({
      pull: {
        base: { ref: "main", repo: { full_name: "floor/material" } },
        user: { login: "contributor", type: "Bot" },
      },
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(writes).not.toContainEqual(["PATCH", "pulls/42", { base: "next" }]);
    expect(statusWrite(writes)).toBeUndefined();
  });

  test("a push to next rechecks every open outside pull request and the recently closed ones", async () => {
    const closed = { ...pr, number: 43, state: "closed", merged: true, merged_at: at(1) };
    const { api, writes, pull } = mergeFixture();
    const seen: Array<{ path: string; query?: string; states?: string[] }> = [];
    const wrapped = async (path: string, method = "GET", data?: unknown) => {
      if (path === "graphql") {
        const body = data as { query?: string; variables?: { states?: string[] } } | undefined;
        seen.push({ path, query: body?.query, states: body?.variables?.states });
        const sweep = sweepGraphqlResponse(body?.query ?? "", body?.variables, [pull as TestPull, closed]);
        if (sweep) return sweep;
      } else {
        seen.push({ path });
      }
      if (method === "GET" && path.split("?")[0] === "pulls") {
        return Response.json(path.includes("state=closed") ? [closed] : [pull]);
      }
      if (method === "GET" && path.split("?")[0] === "pulls/43") return Response.json(closed);
      return api(path, method, data);
    };
    await reconcile(wrapped, "push", { ref: "refs/heads/next" }, now);
    expect(seen.some(entry =>
      (entry.query ?? "").includes("pullRequests")
      && (entry.states ?? []).some(state => state === "CLOSED" || state === "MERGED")
    )).toBe(true);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      state: "success",
      description: alreadyThere(tip),
    }));
  });

  test("a push to next turns a stale no-change success back to pending", async () => {
    const moved = "7".repeat(40);
    const { api, writes } = mergeFixture({
      tipSha: moved,
      mergeParents: [tip, sha],
    });
    await reconcile(api, "push", { ref: "refs/heads/next" }, now);
    expect(statusWrite(writes)?.[2].state).toBe("pending");
    expect(statusWrite(writes)?.[2].description).not.toContain("no change to next");
  });

  test("an own pull request is unchanged", async () => {
    const { api, writes } = mergeFixture({
      pull: { author_association: "MEMBER", user: member },
    });
    await reconcile(api, "workflow_run", { workflow_run: signal }, now);
    expect(statusWrite(writes)?.[2]).toEqual(expect.objectContaining({
      context: "three-lab-review",
      state: "success",
      description: "Review requirements met",
    }));
  });
});

describe("outside free-form Agent lines (#2483 and #2485)", () => {
  const real2483 = "test(elements): cover switch custom element\n\nAgent: OpenAI coding assistant";
  const real2485 = "test(elements): cover checkbox custom element\n\nAgent: OpenAI coding assistant";

  test("real free-form Agent lines do not block three-lab-review and count openai as an author lab that cannot approve", () => {
    for (const message of [real2483, real2485]) {
      const outsideCommit = { sha, author: user, committer: user, commit: { message } };
      // OpenAI (GPT) approval must NOT count because the commit names OpenAI -> only 2 valid approvals (Gemini, DeepSeek) -> not ready-to-merge.
      expect(outsideState(pr, [], ["Gemini", "GPT", "DeepSeek"].map(sign), [run], [outsideCommit], now)?.state).toBe("maintainer-fixing");
      // Three other labs (Gemini, DeepSeek, Claude) DO satisfy three-lab-review -> ready-to-merge.
      expect(outsideState(pr, [], ["Gemini", "DeepSeek", "Claude"].map(sign), [run], [outsideCommit], now)?.state).toBe(ready);
    }
  });

  test("outside commit with unknown free-form Agent line or no Agent line does not block three-lab-review", () => {
    const unknownCommit = { sha, author: user, committer: user, commit: { message: "fix(button): tweak\n\nAgent: custom helper" } };
    expect(outsideState(pr, [], ["Gemini", "GPT", "DeepSeek"].map(sign), [run], [unknownCommit], now)?.state).toBe(ready);
    const plainCommit = { sha, author: user, committer: user, commit: { message: "fix(button): tweak" } };
    expect(outsideState(pr, [], ["Gemini", "GPT", "DeepSeek"].map(sign), [run], [plainCommit], now)?.state).toBe(ready);
  });

  test("team commit with free-form Agent line still blocks three-lab-review", () => {
    const teamFreeform = { sha, author: member, committer: member, commit: { message: real2483 } };
    expect(outsideState(pr, [], ["Gemini", "DeepSeek", "Claude"].map(sign), [run], [teamFreeform], now)?.state).toBe("maintainer-fixing");
  });
});
