import { describe, expect, test } from "bun:test";
import { outsideState, reconcile } from "../../scripts/outside-pr-state";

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
  head: { sha, ref: "topic", repo: { id: 123 } },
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
  test("a fork needs review, members have no state", () => {
    expect(outsideState(pr, [], [], [], [commit], now)).toEqual({ state: "needs-review", overdue: false });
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

  test("strict clocks survive reminders and a push clears stale requests", () => {
    const waiting = [wait, comment(wait.body, 2)];
    expect(outsideState(pr, [], waiting, [], [], opened + 2.5 * hour)?.overdue).toBe(false);
    expect(outsideState(pr, [], waiting, [], [], now)?.overdue).toBe(true);
    expect(outsideState(pr, [review], waiting, [{ ...signal, created_at: at(2.5) }], [], now))
      .toEqual({ state: "needs-review", overdue: false });
    expect(outsideState(pr, [], [], [], [], opened + 4 * hour)?.overdue).toBe(false);
    expect(outsideState(pr, [], [], [], [], opened + 4 * hour + 1)?.overdue).toBe(true);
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
    for (const build of [{ ...run, head_sha: old }, { ...run, head_repository: { id: 456 } },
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
    const coAuthor = "Co-authored-by: gemini-code-assist <gemini-code-assist@users.noreply.github.com>";
    expect(outsideState(pr, [], approvals, [run], [{ ...commit, commit: { message: "Fix\n\nAgent: Grok 4.7 · high · builder\n" + coAuthor } }], now)?.state).toBe(ready);
    expect(outsideState(pr, [], approvals, [run], [{ ...commit, commit: { message: "Fix\n\n" + coAuthor + "\nAgent: Grok 4.7 · high · builder" } }], now)?.state).toBe(ready);
  });
});

const queue = {
  number: 91, title: "Outside queue", author: member,
  body: "intro\n<!-- outside-queue:start -->\n- #5 — outside/needs-review\n<!-- outside-queue:end -->\nfooter",
};

function fixture(pulls = [pr], comments = [] as typeof approvals, reviews = [] as typeof review[], fresh = false) {
  const writes: unknown[] = [];
  let pinned = !fresh;
  const labels: { name: string }[] = [];
  const api = async (path: string, method = "GET", data?: unknown) => {
    if (path === "graphql") {
      const { query } = data as { query: string };
      if (query.startsWith("mutation")) { writes.push("pin"); pinned = true; }
      return Response.json({ data: { repository: { pinnedIssues: { nodes: pinned ? [{ issue: queue }] : [] } } } });
    }
    if (method !== "GET") {
      writes.push([method, path, data]);
      if (path === "labels") labels.push(data as { name: string });
      if (path === "issues") return Response.json({ ...queue, node_id: "issue" });
      return Response.json({});
    }
    const route = path.split("?")[0];
    if (route === "pulls") return Response.json(pulls);
    if (route === "labels") return Response.json(labels);
    if (route === "issues") return Response.json([]);
    if (route === "pulls/42") return Response.json(pulls[0]);
    if (route === "pulls/42/commits") return Response.json([commit]);
    if (route === "pulls/42/reviews") return Response.json(reviews);
    if (route === "issues/42/comments") return Response.json(comments);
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
    expect(writes).toEqual([]);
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
    expect(writes).toEqual([]);
    await reconcile(async (path, method, data) => {
      if (!path.startsWith("issues/42/comments?")) return api(path, method, data);
      if (path.endsWith("page=1")) return Response.json(approvals, { headers: { link: '<url>; rel="next"' } });
      return Response.json([comment("Changes requested at " + sha, 1)]);
    }, "workflow_run", { workflow_run: run }, now);
    expect(writes).toContainEqual(["POST", "statuses/" + sha, expect.objectContaining({ state: "pending" })]);
  });

  test("a scheduled sweep creates and pins once, removes closed entries and adds overdue separately", async () => {
    const { api, writes } = fixture([pr], [wait], [], true);
    await reconcile(api, "schedule", {}, now);
    await reconcile(api, "schedule", {}, now);
    expect(writes.filter(w => w === "pin")).toHaveLength(1);
    expect(writes.filter(w => Array.isArray(w) && w[1] === "issues")).toHaveLength(1);
    expect(writes.filter(w => Array.isArray(w) && w[1] === "labels")).toHaveLength(5);
    expect(writes).toContainEqual(["POST", "issues/42/labels", { labels: ["outside/waiting-on-author", "outside/overdue"] }]);
    const patch = JSON.stringify(writes.filter(w => Array.isArray(w) && w[0] === "PATCH"));
    expect(patch).toContain("- #42 — outside/waiting-on-author outside/overdue");
    expect(patch).not.toContain("- #5");
    expect(patch).toContain("footer");
  });

  test("permissionless signal, default-branch writer, no checkout or fork artifact", async () => {
    const read = (file: string) => Bun.file(".github/workflows/outside-pr-state" + file + ".yml").text();
    const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
    const source = YAML.parse(await read("-pr")) as {
      permissions: object;
      on: { pull_request: { types: string[] }; pull_request_review: { types: string[] } };
    };
    expect(source.permissions).toEqual({});
    expect(source.on.pull_request.types).toEqual(expect.arrayContaining(["opened", "synchronize", "reopened", "ready_for_review"]));
    expect(source.on.pull_request_review.types).toContain("submitted");
    const raw = await read("");
    const writer = YAML.parse(raw) as { permissions: object; on: { schedule: { cron: string }[] } };
    expect(writer.permissions).toEqual({ actions: "read", issues: "write", "pull-requests": "read", statuses: "write" });
    expect(writer.on.schedule).toEqual([{ cron: "7,37 * * * *" }]);
    expect(raw).toContain("$GITHUB_WORKFLOW_SHA");
    expect(raw).not.toMatch(/checkout@|download-artifact|github\.event\.comment\.body/);
  });
});
