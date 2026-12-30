import { afterAll, describe, expect, test } from "bun:test";
import { outsideStateDetails, reconcile } from "../../scripts/outside-pr-state";
import * as outsidePrState from "../../scripts/outside-pr-state";

const savedOutsideComments = process.env.OUTSIDE_COMMENTS;
process.env.OUTSIDE_COMMENTS = "on";
afterAll(() => {
  if (savedOutsideComments === undefined) delete process.env.OUTSIDE_COMMENTS;
  else process.env.OUTSIDE_COMMENTS = savedOutsideComments;
});

const hour = 3_600_000;
const minute = 60_000;
const opened = Date.parse("2026-12-15T00:00:00Z");
const at = (hours: number) => new Date(opened + hours * hour).toISOString();
const sha = "a".repeat(40);
const member = { login: "floor", type: "User" };
const user = { login: "contributor", type: "User" };
const pendingReview = "Awaiting three independent approvals and green CI";
const provisioned = [
  "outside/needs-review",
  "outside/maintainer-fixing",
  "outside/waiting-on-author",
  "outside/ready-to-merge",
  "outside/claimed",
];

const { YAML } = Bun as unknown as {
  YAML: {
    parse(text: string): {
      concurrency: Record<string, unknown>;
      permissions: Record<string, string>;
      jobs: { reconcile: { if: string; permissions?: Record<string, string> } };
    };
  };
};

const collapse = (value: string) => value.replace(/\s+/g, " ").trim();

const unwrapExpression = (value: string): string => {
  const match = /^\$\{\{\s*([\s\S]*?)\s*\}\}$/.exec(value.trim());
  return match ? match[1]! : value.trim();
};

interface StateEvent {
  repository: string;
  event_name: string;
  pull_request?: unknown;
  workflow_run_event?: string;
  run_id: number;
}

const lookupState = (path: string, event: StateEvent): unknown => {
  if (path === "github.repository") return event.repository;
  if (path === "github.event_name") return event.event_name;
  if (path === "github.event.issue.pull_request") return event.pull_request ?? null;
  if (path === "github.event.workflow_run.event") return event.workflow_run_event ?? null;
  if (path === "github.run_id") return event.run_id;
  throw new Error("unhandled context " + path);
};

const tokenizeState = (source: string): string[] => {
  const tokens: string[] = [];
  const pattern = /\s*(==|!=|&&|\|\||\(|\)|,|'[^']*'|[A-Za-z_][\w.]*)/y;
  let index = 0;
  while (index < source.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (!match) throw new Error("cannot tokenize " + source.slice(index));
    tokens.push(match[1]!);
    index = pattern.lastIndex;
  }
  return tokens;
};

const evaluateState = (source: string, event: StateEvent): unknown => {
  const tokens = tokenizeState(unwrapExpression(source));
  let cursor = 0;
  const peek = (): string | undefined => tokens[cursor];
  const take = (): string => {
    const token = tokens[cursor];
    if (token === undefined) throw new Error("unexpected end of " + source);
    cursor += 1;
    return token;
  };

  const primary = (): unknown => {
    const token = take();
    if (token === "(") {
      const value = or();
      expect(take()).toBe(")");
      return value;
    }
    if (token.startsWith("'")) return token.slice(1, -1);
    if (token === "format") {
      expect(take()).toBe("(");
      const template = primary();
      expect(take()).toBe(",");
      const argument = or();
      expect(take()).toBe(")");
      return String(template).replace("{0}", String(argument));
    }
    return lookupState(token, event);
  };

  const comparison = (): unknown => {
    let left = primary();
    while (peek() === "==" || peek() === "!=") {
      const operator = take();
      const right = primary();
      left = operator === "==" ? left === right : left !== right;
    }
    return left;
  };

  const and = (): unknown => {
    let left = comparison();
    while (peek() === "&&") {
      take();
      const right = comparison();
      left = left && right;
    }
    return left;
  };

  const or = (): unknown => {
    let left = and();
    while (peek() === "||") {
      take();
      const right = and();
      left = left || right;
    }
    return left;
  };

  const value = or();
  if (cursor !== tokens.length) throw new Error("trailing tokens in " + source);
  return value;
};

function pull(number: number, extra: Record<string, unknown> = {}) {
  const head = String(number).padStart(40, "b");
  return {
    number,
    user,
    author_association: "CONTRIBUTOR",
    state: "open",
    draft: false,
    commits: 1,
    created_at: at(0),
    updated_at: at(1),
    labels: [{ name: "unrelated" }] as { name: string }[],
    base: { ref: "next", repo: { full_name: "floor/material" } },
    head: { sha: head, ref: "topic-" + number, repo: { id: 1000 + number, full_name: "contributor/material" } },
    body: "",
    title: "Outside " + number,
    mergeable: true,
    merge_commit_sha: null as string | null,
    merged: false,
    changed_files: 1,
    merge_tree: "f".repeat(40),
    merge_parents: ["1".repeat(40), "2".repeat(40)] as string[],
    ...extra,
  };
}

const runFor = (pr: ReturnType<typeof pull>, id: number) => ({
  id,
  event: "pull_request",
  path: ".github/workflows/ci.yml",
  display_title: "CI",
  conclusion: "success",
  created_at: at(0),
  head_sha: pr.head.sha,
  head_repository: pr.head.repo,
  head_branch: pr.head.ref,
  pull_requests: [] as { number: number }[],
});

const signalFor = (pr: ReturnType<typeof pull>, id: number) => ({
  ...runFor(pr, id),
  path: ".github/workflows/outside-pr-state-pr.yml",
  display_title: "Outside PR " + pr.number,
});

const commitFor = (pr: ReturnType<typeof pull>) => ({
  sha: pr.head.sha,
  author: user,
  committer: user,
  commit: { message: "Contributor change", author: { name: "Contributor", date: at(0) }, committer: { name: "Contributor", date: at(0) } },
});

type Comment = { id?: number; body: string; created_at: string; user: { login: string; type: string } };
type Review = Comment & { submitted_at: string; state: string; commit_id: string };
type Status = { context: string; state: string; description?: string };

interface SweepOpts {
  pulls?: ReturnType<typeof pull>[];
  closed?: ReturnType<typeof pull>[];
  comments?: Record<number, Comment[]>;
  reviews?: Record<number, Review[]>;
  statuses?: Record<string, Status[]>;
  overflowComments?: number;
  overflowReviews?: number;
  overflowCommits?: number;
  overflowChecks?: number;
  queueBody?: string;
  labelsReady?: boolean;
  cold?: boolean;
  graphqlError?: boolean;
  omitChangedFiles?: boolean;
  omitPotentialMergeCommit?: boolean;
  compareFiles?: { filename: string }[];
}

function graphqlLogin(user: { login: string; type: string }) {
  return user.type === "Bot" ? user.login.replace(/\[bot\]$/, "") : user.login;
}

function graphqlNodeCount(query: string): number {
  const src = query.replace(/#[^\n]*/g, "");
  let i = 0;
  const skip = () => { while (i < src.length && /\s|,/.test(src[i]!)) i++; };
  const ident = () => {
    skip();
    const start = i;
    while (i < src.length && /[A-Za-z0-9_]/.test(src[i]!)) i++;
    return src.slice(start, i);
  };
  const parseSet = (parent: number): number => {
    let total = 0;
    while (i < src.length) {
      skip();
      if (src[i] === "}") { i++; return total; }
      if (src[i] === "{") { i++; total += parseSet(parent); continue; }
      ident();
      skip();
      if (src[i] === ":") { i++; ident(); }
      skip();
      let nodes = parent;
      let connection = false;
      if (src[i] === "(") {
        const close = src.indexOf(")", i);
        const args = src.slice(i, close + 1);
        i = close + 1;
        const first = /(?:^|[^\w])first:\s*(\d+)/.exec(args);
        const last = /(?:^|[^\w])last:\s*(\d+)/.exec(args);
        if (first || last) {
          connection = true;
          nodes = parent * Number((first ?? last)![1]);
          total += nodes;
        }
      }
      skip();
      if (src[i] === "{") {
        i++;
        total += parseSet(connection ? nodes : parent);
      }
    }
    return total;
  };
  const brace = src.indexOf("{");
  i = brace + 1;
  return parseSet(1);
}

function queueIssue(body: string) {
  return {
    number: 91,
    title: "Outside queue",
    author: { login: "floor" },
    body,
    node_id: "issue",
  };
}

function graphqlPull(pr: ReturnType<typeof pull>, comments: Comment[], reviews: Review[], overflow: SweepOpts, statuses: Status[] = []) {
  const page = (nodes: unknown[], overflowed: boolean) => ({
    pageInfo: { hasNextPage: overflowed, endCursor: overflowed ? "more" : null },
    nodes,
    totalCount: overflowed ? nodes.length + 1 : nodes.length,
  });
  return {
    number: pr.number,
    updatedAt: pr.updated_at,
    createdAt: pr.created_at,
    title: pr.title,
    body: pr.body,
    isDraft: pr.draft,
    state: pr.state === "open" ? "OPEN" : pr.merged ? "MERGED" : "CLOSED",
    merged: Boolean(pr.merged),
    mergedAt: pr.merged ? at(1) : null,
    closedAt: pr.state === "closed" ? at(1) : null,
    author: { login: graphqlLogin(pr.user), __typename: pr.user.type },
    authorAssociation: pr.author_association,
    baseRefName: pr.base.ref,
    baseRepository: { nameWithOwner: pr.base.repo.full_name },
    headRefName: pr.head.ref,
    headRefOid: pr.head.sha,
    ...(overflow.omitChangedFiles ? {} : { changedFiles: pr.changed_files }),
    headRepository: pr.head.repo
      ? { databaseId: pr.head.repo.id, fullDatabaseId: String(pr.head.repo.id), nameWithOwner: pr.head.repo.full_name }
      : null,
    labels: page(pr.labels, false),
    comments: page(comments.map(comment => ({
      databaseId: comment.id ?? 1,
      fullDatabaseId: String(comment.id ?? 1),
      body: comment.body,
      createdAt: comment.created_at,
      author: { login: graphqlLogin(comment.user), __typename: comment.user.type },
    })), overflow.overflowComments === pr.number),
    reviews: page(reviews.map(review => ({
      body: review.body,
      submittedAt: review.submitted_at,
      createdAt: review.created_at,
      state: review.state,
      commit: { oid: review.commit_id },
      author: { login: graphqlLogin(review.user), __typename: review.user.type },
    })), overflow.overflowReviews === pr.number),
    commits: page([{
      commit: {
        oid: pr.head.sha,
        message: "Contributor change",
        authoredDate: at(0),
        committedDate: at(0),
        author: { name: "Contributor", user: { login: user.login } },
        committer: { name: "Contributor", user: { login: user.login } },
      },
    }], overflow.overflowCommits === pr.number),
    lastCommit: page([{
      commit: {
        oid: pr.head.sha,
        checkSuites: page([], overflow.overflowChecks === pr.number),
        status: { contexts: statuses.map(row => ({
          context: row.context,
          state: row.state.toUpperCase(),
          description: row.description ?? "",
        })) },
      },
    }], false),
    closingIssuesReferences: page([], false),
    mergeable: pr.mergeable === false ? "CONFLICTING" : pr.mergeable === null ? "UNKNOWN" : "MERGEABLE",
    mergeCommit: pr.merged && pr.merge_commit_sha ? { oid: pr.merge_commit_sha } : null,
    ...(overflow.omitPotentialMergeCommit ? {} : {
      potentialMergeCommit: pr.merged || pr.mergeable === false
        ? null
        : {
          oid: pr.merge_commit_sha ?? "d".repeat(40),
          tree: { oid: pr.merge_tree },
          parents: { nodes: pr.merge_parents.map(oid => ({ oid })) },
        },
    }),
  };
}

function sweepFixture(opts: SweepOpts = {}) {
  const pulls = opts.pulls ?? [pull(42)];
  const closed = opts.closed ?? [];
  const comments = opts.comments ?? {};
  const reviews = opts.reviews ?? {};
  const statuses = opts.statuses ?? {};
  const writes: unknown[] = [];
  const reads: string[] = [];
  const labels = opts.labelsReady || !opts.cold
    ? provisioned.map(name => ({ name }))
    : [];
  const queue = queueIssue(opts.queueBody ?? "Maintainers follow up.\n<!-- outside-queue:start -->\n\n<!-- outside-queue:end -->");
  const api = async (path: string, method = "GET", data?: unknown) => {
    reads.push(method + " " + path);
    if (path === "graphql") {
      const { query, variables } = data as { query: string; variables?: { states?: string[]; number?: number } };
      reads.push("graphql " + query);
      if (query.includes("pullRequests")) {
        const nodesRequested = graphqlNodeCount(query);
        if (opts.graphqlError || nodesRequested > 500_000) {
          return Response.json({
            errors: [{
              type: nodesRequested > 500_000 ? "MAX_NODE_LIMIT_EXCEEDED" : "ERROR",
              message: nodesRequested > 500_000
                ? nodesRequested + " of at most 500000 nodes"
                : "GraphQL error",
            }],
          });
        }
        const closedQuery = (variables?.states ?? []).some(state => state === "CLOSED" || state === "MERGED")
          || /states:\s*\[(?:CLOSED|MERGED)/.test(query);
        const nodes = (closedQuery ? closed : pulls).map(pr =>
          graphqlPull(pr, comments[pr.number] ?? [], reviews[pr.number] ?? [], opts, statuses[pr.head.sha] ?? []));
        return Response.json({
          data: {
            repository: {
              pullRequests: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes,
              },
            },
          },
        });
      }
      if (query.includes("closingIssuesReferences")) {
        return Response.json({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } });
      }
      if (query.startsWith("mutation")) writes.push("pin");
      return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: queue }] } } } });
    }
    if (method !== "GET") {
      writes.push([method, path, data]);
      if (path === "labels") labels.push(data as { name: string });
      if (path === "issues") return Response.json(queue);
      return Response.json({});
    }
    const route = path.split("?")[0]!;
    if (route === "pulls") {
      const list = path.includes("state=closed") ? closed : pulls;
      return Response.json(list);
    }
    if (route === "labels") return Response.json(labels);
    if (route === "issues") return Response.json([]);
    const pullMatch = /^pulls\/(\d+)$/.exec(route);
    if (pullMatch) {
      const found = [...pulls, ...closed].find(pr => pr.number === Number(pullMatch[1]));
      if (!found) throw new Error(path);
      return Response.json(found);
    }
    const commitsMatch = /^pulls\/(\d+)\/commits$/.exec(route);
    if (commitsMatch) {
      const found = [...pulls, ...closed].find(pr => pr.number === Number(commitsMatch[1]));
      return Response.json(found ? [commitFor(found)] : []);
    }
    const reviewsMatch = /^pulls\/(\d+)\/reviews$/.exec(route);
    if (reviewsMatch) return Response.json(reviews[Number(reviewsMatch[1])] ?? []);
    const commentsMatch = /^issues\/(\d+)\/comments$/.exec(route);
    if (commentsMatch) return Response.json(comments[Number(commentsMatch[1])] ?? []);
    if (route === "actions/runs") {
      const head = /head_sha=([0-9a-f]{40})/.exec(path)?.[1];
      const found = [...pulls, ...closed].find(pr => pr.head.sha === head);
      return Response.json({ workflow_runs: found ? [runFor(found, found.number), signalFor(found, found.number + 1000)] : [] });
    }
    const statusMatch = /^commits\/([0-9a-f]{40})\/statuses$/.exec(route);
    if (statusMatch) return Response.json(statuses[statusMatch[1]!] ?? []);
    if (route === "git/ref/heads/next") return Response.json({ object: { sha: "c".repeat(40) } });
    if (route.startsWith("git/ref/pull/") && route.endsWith("/merge")) {
      return Response.json({ object: { sha: "d".repeat(40) } });
    }
    if (route.startsWith("git/commits/")) {
      return Response.json({ sha: route.slice("git/commits/".length), parents: [], tree: { sha: "e".repeat(40) } });
    }
    if (route.startsWith("compare/")) {
      return Response.json(opts.compareFiles ? { status: "ahead", files: opts.compareFiles } : { status: "ahead" });
    }
    throw new Error(path);
  };
  return { api, writes, reads, pulls, closed };
}

function requestCount(reads: string[]) {
  return reads.filter(path => !path.startsWith("graphql ")).length;
}

describe("outside state coalesce", () => {
  test("state has its own never-cancelled group and intake keeps the queued writes group", async () => {
    const intake = YAML.parse(await Bun.file(".github/workflows/outside-intake.yml").text());
    const state = YAML.parse(await Bun.file(".github/workflows/outside-pr-state.yml").text());
    expect(intake.concurrency).toEqual({ group: "outside-pr-writes", queue: "max", "cancel-in-progress": false });
    expect(state.concurrency["cancel-in-progress"]).toBe(false);
    expect(String(state.concurrency.group)).toContain("'outside-pr-state'");
    expect(String(state.concurrency.group)).toContain("outside-pr-state-skip-");
    expect(state.concurrency.group).not.toBe(intake.concurrency.group);
    expect(state.concurrency).not.toHaveProperty("queue");
  });

  test("the concurrency group uses the same condition as the job if", async () => {
    const state = YAML.parse(await Bun.file(".github/workflows/outside-pr-state.yml").text());
    const jobIf = collapse(state.jobs.reconcile.if);
    const group = collapse(unwrapExpression(String(state.concurrency.group)));
    const suffix = " && 'outside-pr-state' || format('outside-pr-state-skip-{0}', github.run_id)";
    expect(group.endsWith(suffix)).toBe(true);
    expect(group.slice(0, group.length - suffix.length)).toBe(jobIf);
  });

  test("an irrelevant event never enters the shared outside-pr-state group", async () => {
    const state = YAML.parse(await Bun.file(".github/workflows/outside-pr-state.yml").text());
    const group = String(state.concurrency.group);
    const run = (event: Omit<StateEvent, "repository" | "run_id">): string =>
      String(evaluateState(group, { repository: "floor/material", run_id: 90, ...event }));

    // A comment on a plain issue, and a workflow_run that is not a pull request.
    expect(run({ event_name: "issue_comment" })).toBe("outside-pr-state-skip-90");
    expect(run({ event_name: "workflow_run", workflow_run_event: "push" })).toBe("outside-pr-state-skip-90");
    expect(run({ event_name: "workflow_run", workflow_run_event: "schedule" })).toBe("outside-pr-state-skip-90");

    expect(run({ event_name: "issue_comment", pull_request: {} })).toBe("outside-pr-state");
    expect(run({ event_name: "workflow_run", workflow_run_event: "pull_request" })).toBe("outside-pr-state");
    expect(run({ event_name: "workflow_run", workflow_run_event: "pull_request_review" })).toBe("outside-pr-state");
    expect(run({ event_name: "push" })).toBe("outside-pr-state");
    expect(run({ event_name: "schedule" })).toBe("outside-pr-state");
    expect(run({ event_name: "check_suite" })).toBe("outside-pr-state");
    expect(run({ event_name: "check_run" })).toBe("outside-pr-state");
  });

  test("every state event sweeps all open outside pull requests and the 30 recently closed ones", async () => {
    const open = [pull(42), pull(43, { head: { sha: "f".repeat(40), ref: "other", repo: { id: 1043, full_name: "contributor/material" } } })];
    const closed = [pull(44, { state: "closed", merged: true, labels: [{ name: "outside/needs-review" }] })];
    for (const [event, data] of [
      ["workflow_run", { workflow_run: signalFor(open[0]!, 1) }],
      ["issue_comment", { issue: { number: 42, pull_request: {} } }],
      ["check_suite", { check_suite: { head_sha: open[0]!.head.sha } }],
      ["push", { ref: "refs/heads/next" }],
      ["schedule", {}],
    ] as const) {
      const { api, writes, reads } = sweepFixture({ pulls: open, closed, cold: true, labelsReady: false });
      await reconcile(api, event, data, opened + 3 * hour);
      expect(writes).toContainEqual(["POST", "issues/42/labels", { labels: ["outside/needs-review"] }]);
      expect(writes).toContainEqual(["POST", "issues/43/labels", { labels: ["outside/needs-review"] }]);
      expect(writes).toContainEqual(["DELETE", "issues/44/labels/outside%2Fneeds-review", undefined]);
      expect(reads.some(path => path.includes("pullRequests") || path.includes("state=closed"))).toBe(true);
    }
  });

  test("a state run greets or moves only a pull request opened more than 20 minutes ago without a marker", async () => {
    const young = pull(42, {
      created_at: new Date(opened + 3 * hour - 10 * minute).toISOString(),
      base: { ref: "main", repo: { full_name: "floor/material" } },
    });
    const youngRun = sweepFixture({ pulls: [young], cold: true });
    await reconcile(youngRun.api, "schedule", {}, opened + 3 * hour);
    expect(youngRun.writes.filter(write => Array.isArray(write) && write[1] === "issues/42/comments")).toEqual([]);
    expect(youngRun.writes).not.toContainEqual(["PATCH", "pulls/42", { base: "next" }]);

    const aged = pull(42, {
      created_at: new Date(opened + 3 * hour - 21 * minute).toISOString(),
      base: { ref: "main", repo: { full_name: "floor/material" } },
    });
    const agedRun = sweepFixture({ pulls: [aged], cold: true });
    await reconcile(agedRun.api, "workflow_run", { workflow_run: signalFor(aged, 1) }, opened + 3 * hour);
    expect(agedRun.writes).toContainEqual(["PATCH", "pulls/42", { base: "next" }]);
    expect(agedRun.writes.some(write => Array.isArray(write) && write[0] === "POST" && write[1] === "issues/42/comments")).toBe(true);

    const marked = pull(43, { created_at: new Date(opened).toISOString() });
    const markedRun = sweepFixture({
      pulls: [marked],
      comments: {
        43: [{
          body: "<!-- outside-intake:pull_request:43 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
    });
    await reconcile(markedRun.api, "schedule", {}, opened + 3 * hour);
    expect(markedRun.writes.filter(write => Array.isArray(write) && write[1] === "issues/43/comments")).toEqual([]);
  });

  test("the REST form and the GraphQL form of the same pull request give the same decision", () => {
    const map = (outsidePrState as { decisionInputsFromGraphql?: (node: unknown) => {
      pr: Parameters<typeof outsideStateDetails>[0];
      reviews: Parameters<typeof outsideStateDetails>[1];
      comments: Parameters<typeof outsideStateDetails>[2];
      commits: Parameters<typeof outsideStateDetails>[4];
    } }).decisionInputsFromGraphql;
    expect(typeof map).toBe("function");
    const pr = pull(42, { commits: 1 });
    const comments = [{ body: "Reviewed at " + pr.head.sha, created_at: at(0.5), user: member }];
    const reviews = [{
      body: "",
      created_at: at(0.4),
      submitted_at: at(0.4),
      state: "CHANGES_REQUESTED",
      commit_id: pr.head.sha,
      user: member,
    }];
    const runs = [runFor(pr, 1), signalFor(pr, 2)];
    const commits = [commitFor(pr)];
    const rest = outsideStateDetails(pr, reviews, comments, runs, commits, opened + 3 * hour);
    const mapped = map!(graphqlPull(pr, comments, reviews, {}));
    expect(outsideStateDetails(mapped.pr, mapped.reviews, mapped.comments, runs, mapped.commits, opened + 3 * hour)).toEqual(rest);
    expect(rest?.state).toBe("maintainer-fixing");
  });

  test("an unchanged sweep of 20 pull requests stays within 100 requests and writes nothing", async () => {
    const pulls = Array.from({ length: 20 }, (_, i) => pull(42 + i, { labels: [{ name: "outside/needs-review" }, { name: "unrelated" }] }));
    const lines = pulls.map(pr => `- #${pr.number} — outside/needs-review`).join("\n");
    const statuses = Object.fromEntries(pulls.map(pr => [pr.head.sha, [{
      context: "three-lab-review",
      state: "pending",
      description: pendingReview,
    }]]));
    const comments = Object.fromEntries(pulls.map(pr => [pr.number, [{
      body: "<!-- outside-intake:pull_request:" + pr.number + " -->\n\nThank you",
      created_at: at(0.1),
      user: { login: "github-actions[bot]", type: "Bot" },
    }]]));
    const { api, writes, reads } = sweepFixture({
      pulls,
      comments,
      statuses,
      labelsReady: true,
      queueBody: "Maintainers follow up.\n<!-- outside-queue:start -->\n" + lines + "\n<!-- outside-queue:end -->",
    });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    expect(requestCount(reads)).toBeLessThanOrEqual(100);
    expect(writes.filter(write => Array.isArray(write) && (
      String(write[1]).includes("/labels") || String(write[1]).startsWith("statuses/") || write[0] === "PATCH"
    ))).toEqual([]);
  });

  test("a cold sweep of 20 pull requests stays within 150 requests", async () => {
    const pulls = Array.from({ length: 20 }, (_, i) => pull(42 + i));
    const { api, reads } = sweepFixture({ pulls, cold: true, labelsReady: false });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    expect(requestCount(reads)).toBeLessThanOrEqual(150);
  });

  test("the sweep reads only the last commit's checks and the writer has read-only Checks permissions", async () => {
    const { api, reads } = sweepFixture({ pulls: [pull(42)], cold: true });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    const queries = reads.filter(path => path.startsWith("graphql ") && path.includes("pullRequests"));
    expect(queries.length).toBeGreaterThan(0);
    const workflow = YAML.parse(await Bun.file(".github/workflows/outside-pr-state.yml").text());
    const permissions = workflow.jobs.reconcile.permissions ?? workflow.permissions;
    for (const query of queries) {
      expect(query).toContain("commits(last: 1)");
      const lastCommit = query.slice(query.indexOf("lastCommit:"));
      expect(lastCommit).toContain("checkSuites");
      expect(permissions.checks).toBe("read");
      const firstCommits = /commits\(first: \d+\) \{[\s\S]*?\n  lastCommit:/.exec(query)?.[0] ?? "";
      expect(firstCommits.length).toBeGreaterThan(0);
      expect(firstCommits).not.toContain("checkSuites");
      expect(firstCommits).not.toContain("status {");
    }
  });

  test("comments, reviews, commits or checks that do not fit one GraphQL page fall back to REST", async () => {
    const pr = pull(42);
    for (const overflow of [
      { overflowComments: 42 },
      { overflowReviews: 42 },
      { overflowCommits: 42 },
      { overflowChecks: 42 },
    ]) {
      const { api, reads } = sweepFixture({ pulls: [pr], ...overflow, cold: true });
      await reconcile(api, "schedule", {}, opened + 3 * hour);
      expect(reads.some(path => path.includes("pullRequests"))).toBe(true);
      if (overflow.overflowComments) expect(reads.some(path => path.includes("issues/42/comments"))).toBe(true);
      if (overflow.overflowReviews) expect(reads.some(path => path.includes("pulls/42/reviews"))).toBe(true);
      if (overflow.overflowCommits) expect(reads.some(path => path.includes("pulls/42/commits"))).toBe(true);
      if (overflow.overflowChecks) expect(reads.some(path => path.includes("actions/runs"))).toBe(true);
    }
  });

  test("the no-change proof is asked whenever CI is green and three labs have not passed", async () => {
    const pr = pull(42, { merge_commit_sha: null, mergeable: true });
    const green = sweepFixture({
      pulls: [pr],
      comments: {
        42: [{
          body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
      omitPotentialMergeCommit: true,
    });
    await reconcile(green.api, "schedule", {}, opened + 3 * hour);
    expect(green.reads.some(path => path.includes("git/ref/pull/42/merge"))).toBe(true);

    const already = sweepFixture({
      pulls: [{ ...pr, labels: [{ name: "outside/needs-review" }] }],
      comments: {
        42: [{
          body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
      statuses: {
        [pr.head.sha]: [{
          context: "three-lab-review",
          state: "success",
          description: "no change to next at cccccccccccc: code already there",
        }],
      },
      labelsReady: true,
      queueBody: "Maintainers follow up.\n<!-- outside-queue:start -->\n- #42 — outside/needs-review\n<!-- outside-queue:end -->",
    });
    await reconcile(already.api, "schedule", {}, opened + 3 * hour);
    expect(already.reads.some(path => path.includes("compare/" + "c".repeat(40) + "..." + pr.head.sha))).toBe(false);
    expect(already.reads.some(path => path.includes("git/ref/pull/42/merge"))).toBe(false);

    const red = sweepFixture({
      pulls: [pr],
      comments: {
        42: [{
          body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
    });
    const redApi = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET" && path.startsWith("actions/runs")) {
        red.reads.push(method + " " + path);
        return Response.json({ workflow_runs: [{ ...runFor(pr, 1), conclusion: "failure" }, signalFor(pr, 2)] });
      }
      return red.api(path, method, data);
    };
    await reconcile(redApi, "schedule", {}, opened + 3 * hour);
    expect(red.reads.some(path => path.includes("git/ref/pull/42/merge"))).toBe(false);
  });

  test("the sweep query reads changedFiles with the head oid", async () => {
    const { api, reads } = sweepFixture({ pulls: [pull(42)], cold: true });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    const queries = reads.filter(path => path.startsWith("graphql ") && path.includes("pullRequests"));
    expect(queries.length).toBeGreaterThan(0);
    for (const query of queries) {
      expect(query).toContain("headRefOid");
      expect(query).toContain("changedFiles");
    }
  });

  test("the sweep query reads the trial merge tree and parents with potentialMergeCommit", async () => {
    const { api, reads } = sweepFixture({ pulls: [pull(42)], cold: true });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    const queries = reads.filter(path => path.startsWith("graphql ") && path.includes("pullRequests"));
    expect(queries.length).toBeGreaterThan(0);
    for (const query of queries) {
      expect(query).toContain("potentialMergeCommit { oid tree { oid } parents(first: 2) { nodes { oid } } }");
    }
  });

  test("a bulk trial merge with the next tip, the head and the tip tree proves no change without the two REST reads", async () => {
    const pr = pull(42, {
      merge_commit_sha: "d".repeat(40),
      mergeable: true,
      changed_files: 3,
      merge_tree: "e".repeat(40),
      merge_parents: ["c".repeat(40), String(42).padStart(40, "b")],
    });
    const { api, writes, reads } = sweepFixture({
      pulls: [pr],
      comments: {
        42: [{
          body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
    });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    expect(reads.some(path => path.includes("git/ref/pull/42/merge"))).toBe(false);
    expect(reads.some(path => path.includes("git/commits/" + "d".repeat(40)))).toBe(false);
    expect(writes).toContainEqual(["POST", "statuses/" + pr.head.sha, {
      state: "success",
      context: "three-lab-review",
      description: "no change to next at cccccccccccc: code already there",
    }]);
  });

  test("a conflicting pull request has no trial merge and reads no merge ref", async () => {
    const pr = pull(42, { merge_commit_sha: null, mergeable: false, changed_files: 3 });
    const { api, reads } = sweepFixture({
      pulls: [pr],
      comments: {
        42: [{
          body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
    });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    expect(reads.some(path => path.includes("git/ref/pull/42/merge"))).toBe(false);
    expect(reads.some(path => path.includes("git/commits/" + "d".repeat(40)))).toBe(false);
  });

  test("missing bulk trial merge data falls back to the two REST reads", async () => {
    const pr = pull(42, { merge_commit_sha: null, mergeable: true, changed_files: 3 });
    const { api, reads } = sweepFixture({
      pulls: [pr],
      comments: {
        42: [{
          body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
      omitPotentialMergeCommit: true,
    });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    expect(reads.some(path => path.includes("git/ref/pull/42/merge"))).toBe(true);
    expect(reads.some(path => path.includes("git/commits/" + "d".repeat(40)))).toBe(true);
  });

  test("changedFiles above 0 at this head skips compare and uses only the trial merge", async () => {
    const pr = pull(42, { merge_commit_sha: null, mergeable: true, changed_files: 3 });
    const { api, reads } = sweepFixture({
      pulls: [pr],
      comments: {
        42: [{
          body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
      omitPotentialMergeCommit: true,
    });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    expect(reads.some(path => path.includes("compare/" + "c".repeat(40) + "..." + pr.head.sha))).toBe(false);
    expect(reads.some(path => path.includes("git/ref/pull/42/merge"))).toBe(true);
  });

  test("changedFiles of 0 at this head confirms once with compare", async () => {
    const pr = pull(42, { merge_commit_sha: null, mergeable: true, changed_files: 0 });
    const empty = sweepFixture({
      pulls: [pr],
      comments: {
        42: [{
          body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
      compareFiles: [],
    });
    await reconcile(empty.api, "schedule", {}, opened + 3 * hour);
    expect(empty.reads.some(path => path.includes("compare/" + "c".repeat(40) + "..." + pr.head.sha))).toBe(true);
    expect(empty.writes).toContainEqual(["POST", "statuses/" + pr.head.sha, {
      state: "success",
      context: "three-lab-review",
      description: "no change to next at cccccccccccc: code already there",
    }]);
  });

  test("a bulk changedFiles of 0 alone never proves no change", async () => {
    const pr = pull(42, { merge_commit_sha: null, mergeable: true, changed_files: 0 });
    const marker = {
      body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
      created_at: at(0.1),
      user: { login: "github-actions[bot]", type: "Bot" },
    };
    const statusWrite = (writes: unknown[]) => writes.find(write =>
      Array.isArray(write) && String(write[1]).startsWith("statuses/")) as
      [string, string, { state: string; description: string }] | undefined;

    const missing = sweepFixture({
      pulls: [pr],
      comments: { 42: [marker] },
    });
    await reconcile(missing.api, "schedule", {}, opened + 3 * hour);
    expect(missing.reads.some(path => path.includes("compare/" + "c".repeat(40) + "..." + pr.head.sha))).toBe(true);
    expect(statusWrite(missing.writes)?.[2].state).toBe("pending");
    expect(statusWrite(missing.writes)?.[2].description).not.toContain("no change to next");

    const files = sweepFixture({
      pulls: [pr],
      comments: { 42: [marker] },
      compareFiles: [{ filename: "src/a.ts" }],
    });
    await reconcile(files.api, "schedule", {}, opened + 3 * hour);
    expect(files.reads.some(path => path.includes("compare/" + "c".repeat(40) + "..." + pr.head.sha))).toBe(true);
    expect(statusWrite(files.writes)?.[2].state).toBe("pending");
    expect(statusWrite(files.writes)?.[2].description).not.toContain("no change to next");
  });

  test("a success mark that names the current next tip is kept without a call", async () => {
    const pr = pull(42, { labels: [{ name: "outside/needs-review" }], changed_files: 0 });
    const { api, writes, reads } = sweepFixture({
      pulls: [pr],
      comments: {
        42: [{
          body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
      statuses: {
        [pr.head.sha]: [{
          context: "three-lab-review",
          state: "success",
          description: "no change to next at cccccccccccc: code already there",
        }],
      },
      labelsReady: true,
      queueBody: "Maintainers follow up.\n<!-- outside-queue:start -->\n- #42 — outside/needs-review\n<!-- outside-queue:end -->",
    });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    expect(reads.some(path => path.includes("compare/"))).toBe(false);
    expect(reads.some(path => path.includes("git/ref/pull/42/merge"))).toBe(false);
    expect(writes.filter(write => Array.isArray(write) && String(write[1]).startsWith("statuses/"))).toEqual([]);
  });

  test("overflow or a missing changedFiles count asks compare as now", async () => {
    const pr = pull(42, { merge_commit_sha: null, mergeable: true, changed_files: 3 });
    const marker = {
      body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
      created_at: at(0.1),
      user: { login: "github-actions[bot]", type: "Bot" },
    };
    const overflowed = sweepFixture({
      pulls: [pr],
      comments: { 42: [marker] },
      overflowComments: 42,
    });
    await reconcile(overflowed.api, "schedule", {}, opened + 3 * hour);
    expect(overflowed.reads.some(path => path.includes("compare/" + "c".repeat(40) + "..." + pr.head.sha))).toBe(true);

    const missing = sweepFixture({
      pulls: [pr],
      comments: { 42: [marker] },
      omitChangedFiles: true,
    });
    await reconcile(missing.api, "schedule", {}, opened + 3 * hour);
    expect(missing.reads.some(path => path.includes("compare/" + "c".repeat(40) + "..." + pr.head.sha))).toBe(true);
  });

  test("a GraphQL bot marker is found so the contributor is not greeted twice", async () => {
    const saved = process.env.OUTSIDE_COMMENTS;
    process.env.OUTSIDE_COMMENTS = "on";
    try {
      const pr = pull(42, { created_at: new Date(opened).toISOString() });
      const { api, writes } = sweepFixture({
        pulls: [pr],
        comments: {
          42: [{
            body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
            created_at: at(0.1),
            user: { login: "github-actions[bot]", type: "Bot" },
          }],
        },
      });
      await reconcile(api, "schedule", {}, opened + 3 * hour);
      expect(writes.filter(write => Array.isArray(write) && write[1] === "issues/42/comments")).toEqual([]);
    } finally {
      if (saved === undefined) delete process.env.OUTSIDE_COMMENTS;
      else process.env.OUTSIDE_COMMENTS = saved;
    }
  });

  test("the fake API refuses a sweep query above 500000 nodes", async () => {
    const { api, reads } = sweepFixture({ pulls: [pull(42)], cold: true });
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    const queries = reads.filter(path => path.startsWith("graphql ") && path.includes("pullRequests"));
    expect(queries.length).toBeGreaterThan(0);
    for (const query of queries) expect(graphqlNodeCount(query.slice("graphql ".length))).toBeLessThanOrEqual(100_000);
    const huge = "query { repository { pullRequests(first: 50) { nodes { commits(first: 100) { nodes { commit { checkSuites(first: 100) { nodes { id } } } } } } } } }";
    expect(graphqlNodeCount(huge)).toBeGreaterThan(500_000);
    const refused = await api("graphql", "POST", { query: huge, variables: { states: ["OPEN"] } });
    expect((await refused.json() as { errors?: { type?: string }[] }).errors?.[0]?.type).toBe("MAX_NODE_LIMIT_EXCEEDED");
  });

  test("a GraphQL error writes no status, label or comment", async () => {
    const { api, writes } = sweepFixture({ pulls: [pull(42)], cold: true, graphqlError: true });
    await expect(reconcile(api, "schedule", {}, opened + 3 * hour)).rejects.toThrow();
    expect(writes.filter(write => Array.isArray(write) && (
      String(write[1]).includes("/labels") || String(write[1]).startsWith("statuses/") || String(write[1]).includes("/comments")
    ))).toEqual([]);
  });

  test("a kept no-change success is re-proven against a change request and the next tip", async () => {
    const pr = pull(42, { labels: [{ name: "outside/needs-review" }] });
    const kept = {
      context: "three-lab-review",
      state: "success",
      description: "no change to next at cccccccccccc: code already there",
    };
    const marker = {
      body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
      created_at: at(0.1),
      user: { login: "github-actions[bot]", type: "Bot" },
    };
    const queueBody = "Maintainers follow up.\n<!-- outside-queue:start -->\n- #42 — outside/needs-review\n<!-- outside-queue:end -->";
    const statusWrite = (writes: unknown[]) => writes.find(write =>
      Array.isArray(write) && String(write[1]).startsWith("statuses/")) as
      [string, string, { state: string; description: string }] | undefined;

    const requested = sweepFixture({
      pulls: [pr],
      comments: {
        42: [marker, { body: "Changes requested at " + pr.head.sha, created_at: at(1), user: member }],
      },
      statuses: { [pr.head.sha]: [kept] },
      labelsReady: true,
      queueBody,
    });
    await reconcile(requested.api, "schedule", {}, opened + 3 * hour);
    expect(statusWrite(requested.writes)?.[2].state).toBe("pending");
    expect(statusWrite(requested.writes)?.[2].description).not.toContain("no change to next");

    const moved = sweepFixture({
      pulls: [pr],
      comments: { 42: [marker] },
      statuses: { [pr.head.sha]: [kept] },
      labelsReady: true,
      queueBody,
    });
    const movedApi = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET" && path.split("?")[0] === "git/ref/heads/next") {
        moved.reads.push(method + " " + path);
        return Response.json({ object: { sha: "7".repeat(40) } });
      }
      return moved.api(path, method, data);
    };
    await reconcile(movedApi, "schedule", {}, opened + 3 * hour);
    expect(statusWrite(moved.writes)?.[2].state).toBe("pending");
    expect(statusWrite(moved.writes)?.[2].description).not.toContain("no change to next");
  });

  test("overflow statuses are read from REST instead of the GraphQL page", async () => {
    const pr = pull(42, { labels: [{ name: "outside/needs-review" }] });
    const graphqlStatuses = [{
      context: "three-lab-review",
      state: "pending",
      description: pendingReview,
    }];
    const fixture = sweepFixture({
      pulls: [pr],
      comments: {
        42: [{
          body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
          created_at: at(0.1),
          user: { login: "github-actions[bot]", type: "Bot" },
        }],
      },
      statuses: { [pr.head.sha]: graphqlStatuses },
      overflowComments: 42,
      labelsReady: true,
      queueBody: "Maintainers follow up.\n<!-- outside-queue:start -->\n- #42 — outside/needs-review\n<!-- outside-queue:end -->",
    });
    const api = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET" && path.split("?")[0] === "commits/" + pr.head.sha + "/statuses") {
        fixture.reads.push(method + " " + path);
        return Response.json([]);
      }
      return fixture.api(path, method, data);
    };
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    expect(fixture.reads.some(path => path.includes("commits/" + pr.head.sha + "/statuses"))).toBe(true);
    expect(fixture.writes).toContainEqual(["POST", "statuses/" + pr.head.sha, {
      state: "pending",
      context: "three-lab-review",
      description: pendingReview,
    }]);
  });

  test("greeting reads the live comments right before the post", async () => {
    const pr = pull(42, { created_at: new Date(opened).toISOString() });
    const fixture = sweepFixture({ pulls: [pr], comments: { 42: [] }, cold: true });
    const live = [{
      body: "<!-- outside-intake:pull_request:42 -->\n\nThank you",
      created_at: at(0.1),
      user: { login: "github-actions[bot]", type: "Bot" },
    }];
    const api = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET" && path.split("?")[0] === "issues/42/comments") {
        fixture.reads.push(method + " " + path);
        return Response.json(live);
      }
      return fixture.api(path, method, data);
    };
    await reconcile(api, "schedule", {}, opened + 3 * hour);
    expect(fixture.reads.some(path => path.includes("issues/42/comments"))).toBe(true);
    expect(fixture.writes.filter(write => Array.isArray(write) && write[1] === "issues/42/comments")).toEqual([]);
  });

  test("a null GraphQL actor maps to login ghost as REST does", () => {
    const map = (outsidePrState as { decisionInputsFromGraphql?: (node: unknown) => {
      pr: { user: { login: string; type: string } };
      comments: { user: { login: string; type: string } }[];
      reviews: { user: { login: string; type: string } }[];
    } }).decisionInputsFromGraphql;
    expect(typeof map).toBe("function");
    const pr = pull(42);
    const node = graphqlPull(pr, [{
      body: "Deleted account comment",
      created_at: at(0.2),
      user: { login: "ghost", type: "User" },
    }], [{
      body: "",
      created_at: at(0.3),
      submitted_at: at(0.3),
      state: "COMMENTED",
      commit_id: pr.head.sha,
      user: { login: "ghost", type: "User" },
    }], {}) as {
      author: unknown;
      comments: { nodes: { author: unknown }[] };
      reviews: { nodes: { author: unknown }[] };
    };
    node.author = null;
    node.comments.nodes[0]!.author = null;
    node.reviews.nodes[0]!.author = null;
    const mapped = map!(node);
    expect(mapped.pr.user).toEqual({ login: "ghost", type: "User" });
    expect(mapped.comments[0]?.user).toEqual({ login: "ghost", type: "User" });
    expect(mapped.reviews[0]?.user).toEqual({ login: "ghost", type: "User" });
  });

  test("a closed pull request keeps its three-lab-review mark, except a merged pending mark whose merge is in next", async () => {
    const merged = pull(42, {
      state: "closed",
      merged: true,
      merge_commit_sha: "a".repeat(40),
      labels: [{ name: "outside/ready-to-merge" }],
    });
    const pending = sweepFixture({
      pulls: [],
      closed: [merged],
      statuses: {
        [merged.head.sha]: [{
          context: "three-lab-review",
          state: "pending",
          description: pendingReview,
        }],
      },
      labelsReady: true,
    });
    await reconcile(pending.api, "push", { ref: "refs/heads/next" }, opened + 3 * hour);
    expect(pending.writes).toContainEqual(["POST", "statuses/" + merged.head.sha, {
      state: "success",
      context: "three-lab-review",
      description: "merged",
    }]);

    const green = sweepFixture({
      pulls: [],
      closed: [merged],
      statuses: {
        [merged.head.sha]: [{
          context: "three-lab-review",
          state: "success",
          description: "Review requirements met",
        }],
      },
      labelsReady: true,
    });
    await reconcile(green.api, "push", { ref: "refs/heads/next" }, opened + 3 * hour);
    expect(green.writes.filter(write => Array.isArray(write) && String(write[1]).startsWith("statuses/"))).toEqual([]);

    const abandoned = pull(43, {
      state: "closed",
      merged: false,
      labels: [{ name: "outside/needs-review" }],
    });
    const closed = sweepFixture({
      pulls: [],
      closed: [abandoned],
      statuses: {
        [abandoned.head.sha]: [{
          context: "three-lab-review",
          state: "pending",
          description: pendingReview,
        }],
      },
      labelsReady: true,
    });
    await reconcile(closed.api, "push", { ref: "refs/heads/next" }, opened + 3 * hour);
    expect(closed.writes.filter(write => Array.isArray(write) && String(write[1]).startsWith("statuses/"))).toEqual([]);
  });

  test("an open pull request decides the mark when a merged pull request shares its head", async () => {
    const open = pull(42);
    const merged = pull(43, {
      head: open.head,
      state: "closed",
      merged: true,
      merge_commit_sha: sha,
    });
    const fixture = sweepFixture({
      pulls: [open],
      closed: [merged],
      statuses: { [open.head.sha]: [{ context: "three-lab-review", state: "pending", description: pendingReview }] },
    });
    await reconcile(fixture.api, "schedule", {}, opened + 3 * hour);
    expect(fixture.writes.filter(write => Array.isArray(write) && write[1] === "statuses/" + open.head.sha))
      .toEqual([]);
  });

  test("a closed outside pull request does not suppress the automatic mark of an open member pull request", async () => {
    const closed = pull(43, { state: "closed" });
    const open = pull(42, {
      user: member,
      author_association: "MEMBER",
      head: { ...closed.head, repo: { id: 1, full_name: "floor/material" } },
    });
    const fixture = sweepFixture({ pulls: [open], closed: [closed] });
    await reconcile(fixture.api, "schedule", {}, opened + 3 * hour);
    expect(fixture.writes.filter(write => Array.isArray(write) && write[1] === "statuses/" + open.head.sha))
      .toEqual([["POST", "statuses/" + open.head.sha, {
        context: "three-lab-review", state: "success", description: "Review requirements met",
      }]]);
  });

  test("an unreadable open pull request keeps its shared head pending", async () => {
    const first = pull(42, { changed_files: 0 });
    const second = pull(43, { head: first.head });
    const fixture = sweepFixture({
      pulls: [first, second],
      compareFiles: [],
      statuses: { [first.head.sha]: [{ context: "three-lab-review", state: "success" }] },
    });
    let runReads = 0;
    const api = async (path: string, method = "GET", data?: unknown) => {
      if (path.startsWith("actions/runs?") && ++runReads === 2) throw new Error("runs unavailable");
      return fixture.api(path, method, data);
    };
    await expect(reconcile(api, "schedule", {}, opened + 3 * hour)).rejects.toThrow("runs unavailable");
    expect(fixture.writes.filter(write => Array.isArray(write) && write[1] === "statuses/" + first.head.sha))
      .toEqual([["POST", "statuses/" + first.head.sha, {
        context: "three-lab-review", state: "pending", description: pendingReview,
      }]]);
  });

  test.each(["issue_comment", "schedule"])("%s reconciles a queued closure omitted by the recent closed page", async event => {
    const old = pull(130, { state: "closed", labels: [{ name: "outside/needs-review" }, { name: "unrelated" }] });
    const fixture = sweepFixture({
      pulls: [],
      closed: [...Array.from({ length: 30 }, (_, index) => pull(index + 42, { state: "closed" })), old],
      queueBody: "Maintainers follow up.\n<!-- outside-queue:start -->\n- #130 — outside/needs-review\n<!-- outside-queue:end -->",
    });
    await reconcile(fixture.api, event, event === "issue_comment" ? { issue: { number: 42, pull_request: {} } } : {}, opened + 3 * hour);
    const cleanup = fixture.writes.findIndex(write => Array.isArray(write) && write[0] === "DELETE" && write[1] === "issues/130/labels/outside%2Fneeds-review");
    const removal = fixture.writes.findIndex(write => Array.isArray(write) && write[0] === "PATCH" && write[1] === "issues/91");
    expect(cleanup).toBeGreaterThanOrEqual(0);
    expect(removal).toBeGreaterThan(cleanup);
    expect(fixture.writes[removal]).toEqual(["PATCH", "issues/91", {
      body: "Maintainers follow up.\n<!-- outside-queue:start -->\nNo open outside pull requests.\n<!-- outside-queue:end -->",
    }]);
  });

  test("a failed merged mark keeps its queue row for the next sweep", async () => {
    const merged = pull(42, {
      state: "closed",
      merged: true,
      merge_commit_sha: sha,
      labels: [{ name: "outside/ready-to-merge" }],
    });
    const fixture = sweepFixture({
      pulls: [],
      closed: [merged],
      statuses: { [merged.head.sha]: [{ context: "three-lab-review", state: "pending", description: pendingReview }] },
      queueBody: "Maintainers follow up.\n<!-- outside-queue:start -->\n- #42 — outside/ready-to-merge\n<!-- outside-queue:end -->",
    });
    const api = async (path: string, method = "GET", data?: unknown) => {
      if (method === "POST" && path === "statuses/" + merged.head.sha) throw new Error("status write unavailable");
      return fixture.api(path, method, data);
    };
    await expect(reconcile(api, "schedule", {}, opened + 3 * hour)).rejects.toThrow("status write unavailable");
    expect(fixture.writes.some(write => Array.isArray(write) && write[0] === "PATCH" && write[1] === "issues/91")).toBe(false);
    await reconcile(fixture.api, "schedule", {}, opened + 3 * hour);
    const status = fixture.writes.findIndex(write => Array.isArray(write) && write[1] === "statuses/" + merged.head.sha);
    const removal = fixture.writes.findIndex(write => Array.isArray(write) && write[0] === "PATCH" && write[1] === "issues/91");
    expect(status).toBeGreaterThanOrEqual(0);
    expect(removal).toBeGreaterThan(status);
  });

  test("a member's automatic mark survives a failed queue read", async () => {
    const open = pull(42, { user: member, author_association: "MEMBER" });
    const fixture = sweepFixture({ pulls: [open] });
    const api = async (path: string, method = "GET", data?: unknown) => {
      if (path === "graphql" && (data as { query: string }).query.includes("pinnedIssues")) {
        throw new Error("queue unavailable");
      }
      return fixture.api(path, method, data);
    };
    await expect(reconcile(api, "issue_comment", { issue: { number: 42, pull_request: {} } }, opened + 3 * hour))
      .rejects.toThrow("queue unavailable");
    expect(fixture.writes).toContainEqual(["POST", "statuses/" + open.head.sha, {
      state: "success", context: "three-lab-review", description: "Review requirements met",
    }]);
  });

  test("a closing signal recovers an older pull request without a queue row", async () => {
    const old = pull(130, { state: "closed", labels: [{ name: "outside/needs-review" }] });
    const fixture = sweepFixture({
      pulls: [],
      closed: [...Array.from({ length: 30 }, (_, index) => pull(index + 42, { state: "closed" })), old],
    });
    await reconcile(fixture.api, "workflow_run", { workflow_run: signalFor(old, 1) }, opened + 3 * hour);
    expect(fixture.reads).toContain("GET pulls/130");
    expect(fixture.writes).toContainEqual(["DELETE", "issues/130/labels/outside%2Fneeds-review", undefined]);
  });

  test("a 404 reading a merged pull request mark still thanks the author and goes on with the other pull requests", async () => {
    const merged = pull(42, {
      state: "closed",
      merged: true,
      merge_commit_sha: "a".repeat(40),
      labels: [{ name: "outside/needs-review" }],
    });
    const open = pull(43);
    const fixture = sweepFixture({
      pulls: [open],
      closed: [merged],
      overflowComments: 42,
      cold: true,
    });
    const api = async (path: string, method = "GET", data?: unknown) => {
      if (method === "GET" && path.split("?")[0] === "commits/" + merged.head.sha + "/statuses") {
        fixture.reads.push(method + " " + path);
        const error = new Error("GET commits/" + merged.head.sha + "/statuses returned 404") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return fixture.api(path, method, data);
    };
    await expect(reconcile(api, "push", { ref: "refs/heads/next" }, opened + 3 * hour)).rejects.toThrow(/404/);
    expect(fixture.writes.some(write => Array.isArray(write) && write[0] === "POST" && write[1] === "issues/42/comments")).toBe(true);
    expect(fixture.writes.some(write => Array.isArray(write) && write[0] === "POST" && write[1] === "issues/43/labels")).toBe(true);
  });
});
