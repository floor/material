// test/build/issue-status.test.ts
import { describe, expect, test } from "bun:test";
import { linkedIssues, updateIssueStatus } from "../../scripts/issue-status";

const repository = { full_name: "floor/material" };
const merge = "c".repeat(40);
const api = "https://api.github.com/repos/floor/material/";
const target = "workflow_run";
const sha = "a".repeat(40);
const sourceRepo = { id: 2, owner: { login: "contributor" } };
const source = { ref: "fix/issue", sha, repo: sourceRepo };
const pull = (action: string, body = "Fixes #7", ref = "next", merged = false) => ({
  action, repository,
  workflow_run: {
    path: ".github/workflows/issue-status-pr.yml",
    event: "pull_request",
    conclusion: "success",
    head_sha: sha,
    head_branch: source.ref,
    head_repository: sourceRepo,
    pull_requests: [{ number: 31 }],
  },
  pull_request: {
    number: 31, body, state: action === "closed" ? "closed" : "open",
    base: { ref, repo: repository }, head: source,
    merged, merge_commit_sha: merged ? merge : null,
  },
});

type EventFixture = Parameters<typeof updateIssueStatus>[1] & {
  pull_request?: ReturnType<typeof pull>["pull_request"] & { draft?: boolean; labels?: { name: string }[] };
};

function fixture(options: {
  issues?: Record<number, object>;
  open?: { number: number; body: string | null }[];
  version?: string;
  mainVersion?: string;
  ignoreStatus?: boolean;
  failFirstPatch?: boolean;
} = {}) {
  const calls: string[] = [];
  const writes: [string, unknown][] = [];
  let livePull: EventFixture["pull_request"];
  let failNextPatch = options.failFirstPatch;
  const request = async (url: string, init: RequestInit) => {
    calls.push(url);
    if (url === `https://raw.githubusercontent.com/floor/material/${merge}/package.json`) {
      expect(init.headers).toBeUndefined();
      return Response.json({ version: options.version ?? "3.18.3" });
    }
    if (url === "https://raw.githubusercontent.com/floor/material/main/package.json") {
      expect(init.headers).toBeUndefined();
      return Response.json({ version: options.mainVersion ?? "3.23.16" });
    }
    expect(url.startsWith(api)).toBe(true);
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer test-token");
    const path = url.slice(api.length);
    if (path === "pulls/31") return Response.json(livePull);
    if (path.startsWith("pulls?state=all&head=")) return Response.json([livePull]);
    const page = /^pulls\?state=open&per_page=100&page=(\d+)$/.exec(path);
    if (page) {
      const start = (Number(page[1]) - 1) * 100;
      return Response.json((options.open ?? []).slice(start, start + 100));
    }
    const match = /^issues\/(\d+)(\/comments)?$/.exec(path);
    if (!match) throw new Error(`Unexpected path ${path}`);
    const number = Number(match[1]);
    if (init.method === "GET") return Response.json({ number, state: "open", ...options.issues?.[number] });
    const data = JSON.parse(String(init.body));
    writes.push([`${init.method} ${path}`, data]);
    if (failNextPatch && init.method === "PATCH") {
      failNextPatch = false;
      return new Response(null, { status: 503 });
    }
    return Response.json({ number, status: options.ignoreStatus ? null : { name: data.status } });
  };
  return {
    calls, writes,
    run: (event: EventFixture, name = target, delivery = { number: 31, action: event.action, head: sha }) => {
      const { pull_request, ...metadata } = event;
      livePull = pull_request;
      return updateIssueStatus(name, metadata, "test-token", request, delivery);
    },
  };
}

describe("linked issues", () => {
  test("accepts local closing keywords, qualified links and lists, once per number", () => {
    expect([...linkedIssues("FiXeS #7, #8. CLOSES floor/material#7\nresolves: https://github.com/floor/material/issues/9")])
      .toEqual([7, 8, 9]);
  });

  test("ignores examples, incidental mentions and cross-repository links", () => {
    const body = [
      "See #3. Prefixes #7. Fixes other/material#6. Closes https://github.com/floor/else/issues/8",
      "Resolves floor/another#9. Fixes #0. Closes #123abc. Fixes #9007199254740992",
      "<!-- Fixes #1 -->", "`Fixes #2`", "> Resolves #3", "```md", "closes #4", "```",
    ].join("\n");
    expect([...linkedIssues(body)]).toEqual([]);
    expect(linkedIssues(null).size).toBe(0);
  });
});

describe("issue status events", () => {
  for (const action of ["opened", "reopened", "edited", "ready_for_review"]) {
    test(`${action} from a fork moves only linked open local issues to review`, async () => {
      const { run, writes, calls } = fixture({
        issues: { 9: { state: "closed" }, 10: { pull_request: {} }, 11: { status: { name: "In review" } } },
      });
      await run(pull(action, "Fixes #7, #8. Closes #9, #10, #11. Resolves other/repo#12", "feature"));
      expect(writes).toEqual([
        ["PATCH issues/7", { status: "In review" }], ["PATCH issues/8", { status: "In review" }],
      ]);
      expect(calls.some(url => url.endsWith("/12"))).toBe(false);
    });
  }

  test("ignores deliveries to forks, unrelated events and empty descriptions", async () => {
    const { run, writes } = fixture();
    const event = pull("opened");
    await run({ ...event, repository: { full_name: "outsider/material" } });
    await run({ ...event, pull_request: { ...event.pull_request, base: { ref: "main", repo: { full_name: "other/material" } } } });
    await run(event, "pull_request");
    await run(pull("synchronize"));
    await run(pull("closed", ""));
    expect(writes).toEqual([]);
  });

  test("binds the artifact to the recorder run and re-reads current PR state", async () => {
    const { run, writes, calls } = fixture();
    const event = pull("opened");
    await run(event, target, { number: 32, action: "opened", head: sha });
    await run(event, target, { number: 31, action: "opened", head: merge });
    await run({ ...event, workflow_run: { ...event.workflow_run, path: ".github/workflows/other.yml" } });
    expect(calls).toEqual([]);
    await run({ ...event, pull_request: { ...event.pull_request, head: { ...source, sha: merge } } });
    expect(writes).toEqual([]);
    await run({ ...event, workflow_run: { ...event.workflow_run, pull_requests: [] } });
    expect(calls.some(url => url.includes("pulls?state=all&head=contributor%3Afix%2Fissue"))).toBe(true);
    expect(writes).toEqual([["PATCH issues/7", { status: "In review" }]]);
  });

  for (const action of ["opened", "reopened", "edited", "ready_for_review"]) {
    test(`${action} keeps a draft in progress until ready for review`, async () => {
      const { run, writes } = fixture();
      const event = pull(action);
      const draft = { ...event.pull_request, draft: true };
      await run({ ...event, pull_request: draft });
      expect(writes).toEqual([["PATCH issues/7", { status: "In progress" }]]);
    });
  }

  test("converting a PR to draft restores In progress", async () => {
    const { run, writes } = fixture();
    const event = pull("converted_to_draft");
    await run({ ...event, pull_request: { ...event.pull_request, draft: true } });
    expect(writes).toEqual([["PATCH issues/7", { status: "In progress" }]]);
  });

  test("unmerged closure checks other open PRs across pages, regardless of base", async () => {
    const open = Array.from({ length: 100 }, (_, i) => ({ number: i + 100, body: "Closes other/repo#7" }));
    open.push({ number: 201, body: "Resolves #8" });
    const { run, writes, calls } = fixture({ open });
    await run(pull("closed", "Fixes #7, #8"));
    expect(calls.filter(url => url.includes("pulls?"))).toHaveLength(2);
    expect(writes).toEqual([["PATCH issues/7", { status: "Todo" }]]);
  });

  test("main leaves closure to GitHub and sets Done even after auto-closure", async () => {
    const { run, writes } = fixture({
      issues: { 8: { state: "closed", state_reason: "completed" }, 9: { state: "closed", state_reason: "not_planned" } },
    });
    await run(pull("closed", "Fixes #7, #8, #9", "main", true));
    expect(writes).toEqual([["PATCH issues/7", { status: "Done" }], ["PATCH issues/8", { status: "Done" }]]);
  });

  for (const [base, release] of [
    ["3.18.x", "`3.18.4`"],
    ["next", "the next `3.18.3-next.N` preview and `3.18.3`"],
    ["integration", "a future release"],
  ] as const) {
    test(`merging into ${base} comments and closes each open issue once`, async () => {
      const { run, writes, calls } = fixture({ issues: { 9: { state: "closed", status: { name: "Done" } } } });
      await run(pull("closed", "Fixes #7, #8, #9. Resolves #7", base, true));
      expect(writes).toEqual([7, 8].flatMap(number => [
        [`PATCH issues/${number}`, { status: "Done", state: "closed", state_reason: "completed" }],
        [`POST issues/${number}/comments`, { body: `Merged into \`${base}\` in #31 (${merge}). It ships in ${release}.` }],
      ]));
      expect(calls.filter(url => url.endsWith("/package.json"))).toHaveLength(base === "integration" ? 0 : 1);
    });
  }

  test("a release branch already carries its shipping version on a patch line", async () => {
    const { run, writes } = fixture({ version: "3.18.4" });
    const event = pull("closed", "Fixes #7", "3.18.x", true);
    event.pull_request.head = { ...source, ref: "release/3.18.4" };
    event.workflow_run.head_branch = event.pull_request.head.ref;
    await run(event);
    expect(writes[1]).toEqual(["POST issues/7/comments", {
      body: `Merged into \`3.18.x\` in #31 (${merge}). It ships in \`3.18.4\`.`,
    }]);
  });

  test("merging into next with the backport label names the current main minor patch line", async () => {
    const { run, writes, calls } = fixture({ version: "3.24.0", mainVersion: "3.23.16" });
    const event: EventFixture = pull("closed", "Fixes #7", "next", true);
    event.pull_request!.labels = [{ name: "backport" }];
    await run(event);
    expect(writes).toEqual([
      ["PATCH issues/7", { status: "Done", state: "closed", state_reason: "completed" }],
      ["POST issues/7/comments", {
        body: `Merged into \`next\` in #31 (${merge}). It ships in one of the next \`3.23\` patches.`,
      }],
    ]);
    expect(calls.filter(url => url.endsWith("/main/package.json"))).toHaveLength(1);
    expect(calls.filter(url => url.endsWith(`/${merge}/package.json`))).toHaveLength(0);
  });

  test("merging into next with no-backport or no label keeps the next preview and minor note", async () => {
    for (const labels of [[{ name: "no-backport" }], []]) {
      const { run, writes, calls } = fixture({ version: "3.24.0", mainVersion: "3.23.16" });
      const event: EventFixture = pull("closed", "Fixes #7", "next", true);
      event.pull_request!.labels = labels;
      await run(event);
      expect(writes).toEqual([
        ["PATCH issues/7", { status: "Done", state: "closed", state_reason: "completed" }],
        ["POST issues/7/comments", {
          body: `Merged into \`next\` in #31 (${merge}). It ships in the next \`3.24.0-next.N\` preview and \`3.24.0\`.`,
        }],
      ]);
      expect(calls.filter(url => url.endsWith(`/${merge}/package.json`))).toHaveLength(1);
      expect(calls.filter(url => url.endsWith("/main/package.json"))).toHaveLength(0);
    }
  });

  test("a backport PR merged into next closing two issues posts the patch note on both and reads main once", async () => {
    const { run, writes, calls } = fixture({ version: "3.24.0", mainVersion: "3.23.16" });
    const event: EventFixture = pull("closed", "Fixes #7, #8", "next", true);
    event.pull_request!.labels = [{ name: "backport" }];
    await run(event);
    expect(writes).toEqual([7, 8].flatMap(number => [
      [`PATCH issues/${number}`, { status: "Done", state: "closed", state_reason: "completed" }],
      [`POST issues/${number}/comments`, {
        body: `Merged into \`next\` in #31 (${merge}). It ships in one of the next \`3.23\` patches.`,
      }],
    ]));
    expect(calls.filter(url => url.endsWith("/main/package.json"))).toHaveLength(1);
  });

  test("a failed close followed by a retry posts a single merge comment", async () => {
    const { run, writes } = fixture({ failFirstPatch: true });
    const event = pull("closed", "Fixes #7", "next", true);
    await expect(run(event)).rejects.toThrow("HTTP 503");
    await run(event);
    expect(writes.map(([path]) => path)).toEqual(["PATCH issues/7", "PATCH issues/7", "POST issues/7/comments"]);
  });

  test("rejects malformed release data before commenting or closing", async () => {
    const { run, writes } = fixture({ version: "bad" });
    await expect(run(pull("closed", "Fixes #7", "next", true))).rejects.toThrow("stable version");
    expect(writes).toEqual([]);
  });

  test("only a new first-line Claim from a team login on an issue counts", async () => {
    const { run, writes, calls } = fixture();
    const claim = (login: string, body: string, issue = {}, action = "created") => run({
      action, repository, issue: { number: 7, state: "open", ...issue }, comment: { user: { login }, body },
    }, "issue_comment");
    await claim("outsider", "Claim");
    await claim("floor", "Discussion\nClaim");
    await claim("floor", "Claim", { pull_request: {} });
    await claim("floor", "Claim", {}, "edited");
    expect(calls).toEqual([]);
    for (const login of ["floor", "drjonze"]) await claim(login, "Claim for a contributor\nMore details");
    expect(writes).toEqual(Array(2).fill(["PATCH issues/7", { status: "In progress" }]));
  });

  test("reports an ignored status field and still attempts the remaining issues", async () => {
    const { run, writes } = fixture({ ignoreStatus: true });
    await expect(run(pull("opened", "Fixes #7, #8"))).rejects.toThrow("API did not confirm");
    expect(writes).toHaveLength(2);
  });
});

describe("issue-status workflow", () => {
  const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
  const path = ".github/workflows/issue-status.yml";
  const read = async (file = path) => YAML.parse(await Bun.file(file).text()) as {
    on: Record<string, { types?: string[]; workflows?: string[]; inputs?: Record<string, unknown> }>;
    permissions: Record<string, string>;
    jobs: Record<string, { if: string; steps: { with?: { script?: string } }[] }>;
  };

  test("uses event deliveries only, with a trusted handler and no PR checkout", async () => {
    const workflow = await read();
    const recorder = await read(".github/workflows/issue-status-pr.yml");
    expect(Object.keys(workflow.on).sort()).toEqual(["issue_comment", "workflow_dispatch", "workflow_run"]);
    expect(workflow.on.workflow_run).toEqual({ types: ["completed"], workflows: ["Issue status (PR)"] });
    expect(Object.keys(recorder.on)).toEqual(["pull_request"]);
    expect(recorder.on.pull_request.types).toEqual([
      "opened", "reopened", "edited", "ready_for_review", "converted_to_draft", "closed",
    ]);
    expect(workflow.on.issue_comment.types).toEqual(["created"]);
    expect(recorder.permissions).toEqual({});
    expect(workflow.permissions).toEqual({ actions: "read", issues: "write", "pull-requests": "read" });
    expect(workflow.jobs.update.if).toContain("github.event.workflow_run.conclusion == 'success'");
    const steps = JSON.stringify([workflow.jobs, recorder.jobs]);
    expect(steps).not.toContain("actions/checkout");
    expect(steps).not.toContain("pull_request.head.sha");
    expect(steps).toContain("floor/material/$GITHUB_WORKFLOW_SHA/scripts/issue-status.ts");
  });

  test("the manual probe reapplies only the current status", async () => {
    const workflow = await read();
    const probe = workflow.jobs.probe;
    expect(workflow.on.workflow_dispatch.inputs?.probe_issue).toMatchObject({ type: "number", required: true });
    expect(probe.if).toContain("github.event_name == 'workflow_dispatch'");
    const script = probe.steps[0].with?.script;
    if (!script) throw new Error("Missing probe");
    // Run the actual inline step with an in-memory GitHub client.
    const run = new Function("context", "github", "console", "return (async () => {\n" + script + "\n})()");
    const repo = { owner: "floor", repo: "material" };
    for (const [eventName, issue_number] of [["workflow_dispatch", 42]] as const) {
      const calls: unknown[] = [];
      const data = { status: { name: "In review" } };
      const github = {
        rest: { issues: { get: (params: object) => { calls.push(params); return { data }; } } },
        request: (route: string, params: object) => { calls.push([route, params]); return { status: 200, data }; },
      };
      const context = { repo, eventName, payload: { inputs: { probe_issue: "42" } } };
      await run(context, github, { log: (text: string) => calls.push(JSON.parse(text)) });
      expect(calls).toEqual([
        { ...repo, issue_number },
        ["PATCH /repos/{owner}/{repo}/issues/{issue_number}", { ...repo, issue_number, status: "In review" }],
        { http: 200, response: data },
      ]);
    }
  });
});
