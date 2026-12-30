// test/build/outside-greeting.test.ts
import { afterAll, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CLOSING_ISSUES_QUERY,
  collectReservations,
  greetingCommentBody,
  greetingMarker,
  greetingText,
  greetPull,
  hasGreetingMarker,
  moveToNext,
  parseClosingIssuesReferencesResponse,
  priorGreetingMarkers,
  reservedIssues,
  shouldMoveToNext,
} from "../../scripts/outside-greeting.mjs";
import {
  CLOSING_ISSUES_QUERY as CLAIMS_CLOSING_ISSUES_QUERY,
  linkedIssueResult,
  parseClosingIssuesReferencesResponse as parseClaimsClosingIssuesReferencesResponse,
} from "../../scripts/outside-claims";

const savedOutsideComments = process.env.OUTSIDE_COMMENTS;
process.env.OUTSIDE_COMMENTS = "on";
afterAll(() => {
  if (savedOutsideComments === undefined) delete process.env.OUTSIDE_COMMENTS;
  else process.env.OUTSIDE_COMMENTS = savedOutsideComments;
});

test("the material greeting says what happens next and by when, with the exact fixed wording", () => {
  expect(greetingText("A fix.")).toBe([
    "Thank you for this pull request. **Nothing is needed from you right now.**",
    "",
    "- A maintainer usually replies here within one hour.",
    "- We take care of generated files, the changelog and other routine work.",
    "- If this solves an issue, add `Fixes #123` to the description and we will reserve it for you.",
    "",
    "_This is an automatic message._",
  ].join("\n"));
  expect(greetingText("A fix.")).not.toContain("same day");
});

test("a pull request moved from main to next says so, while fixed/working-on lines stay exact", () => {
  const moved = greetingText("Fixes #7", { movedToNext: true });
  expect(moved).toContain("Thank you for this pull request. **Nothing is needed from you right now.**\n\nWe moved it to `next`, where the coming release is built. If that causes any conflicts, we will fix them for you.\n\n- A maintainer usually replies here within one hour.");
  expect(greetingText("Fixes #7", { movedToNext: false })).not.toContain("We moved it");
});

test("closing words reserve at most five issues and never Refs", () => {
  expect(reservedIssues("Fixes #7, #8")).toEqual({ issues: [7, 8], overLimit: false });
  expect(reservedIssues("Closes floor/material#7\nResolved: https://github.com/floor/material/issues/9")).toEqual({
    issues: [7, 9],
    overLimit: false,
  });
  expect(reservedIssues("Refs #7\nref: floor/material#8")).toEqual({ issues: [], overLimit: false });
  expect(reservedIssues("Fixes #1, #2, #3, #4, #5, #6")).toEqual({ issues: [], overLimit: true });
  expect(reservedIssues("Fixes #1, #2, #3, #4, #5", [6])).toEqual({ issues: [], overLimit: true });
  expect(reservedIssues("<!-- Fixes #1 -->\n`Closes #2`\n> Resolves #3\n```\nFixes #4\n```")).toEqual({
    issues: [],
    overLimit: false,
  });
  expect(reservedIssues("", [7, 8])).toEqual({ issues: [7, 8], overLimit: false });
  expect(reservedIssues("", [7, 8, 9, 10, 11, 12])).toEqual({ issues: [], overLimit: true });
  expect(reservedIssues(null)).toEqual({ issues: [], overLimit: false });
});

test("reserved issues get one line each, already-worked issues name the other pull request, and none gets the Fixes prompt", () => {
  const reserved = greetingText("Fixes #7, floor/material#9");
  expect(reserved).toContain("- #7 is reserved for you while you work on it.\n- #9 is reserved for you while you work on it.\n\n_This is an automatic message._");
  expect(reserved).not.toContain("If this solves an issue");
  const already = greetingText("Fixes #7, #9", {
    alreadyReserved: new Map([[7, 100]]),
    closingIssuesReferences: [11],
    freeGoodFirstIssue: 12,
  });
  expect(already).toContain("- #7 is already being worked on in #100. A maintainer will reply here with the next step.");
  expect(already).toContain("- #9 is reserved for you while you work on it.");
  expect(already).toContain("- #11 is reserved for you while you work on it.");
  expect(already).toContain("- #12 is a free good first issue you could work on instead.");
  expect(already).not.toContain("If this solves an issue");
  const sidebarOnly = greetingText("No closing word here.", { closingIssuesReferences: [12] });
  expect(sidebarOnly).toContain("- #12 is reserved for you while you work on it.");
  expect(sidebarOnly).not.toContain("If this solves an issue");
  const none = greetingText("Refs #7\nFixes #1, #2, #3, #4, #5, #6");
  expect(none).toContain("- If this solves an issue, add `Fixes #123` to the description and we will reserve it for you.\n\n_This is an automatic message._");
  expect(none).not.toContain("is reserved for you while you work on it");
});

test("the greeting parser and scripts/outside-claims.ts agree on 49 recorded old descriptions and edge cases", async () => {
  const fixture = await Bun.file("test/fixtures/outside-events/old-pr-descriptions.json").json() as { number: number; body: string }[];
  expect(fixture).toHaveLength(49);
  const descriptions = [
    ...fixture.map(item => item.body),
    "fixes #1", "FIX #2", "FiXeD #3", "close #4", "CLOSES #5", "ClOsEd #6",
    "resolve #7", "RESOLVES #8", "ReSoLvEd #9",
    "closes floor/material#10, #11",
    "closes: https://github.com/floor/material/issues/12",
    "refs #13\nRef #14",
    "fixes other/material#15\ncloses https://github.com/floor/else/issues/16",
    "fixes #0. closes #123abc. fixes #9007199254740992. fixes #007.",
    "<!-- fixes #17 -->\n`closes #18`\n> resolves #19\n```md\nfixes #20\n```",
    "fixes #1, #2, #3, #4, #5, #6",
    "",
  ];
  for (const body of descriptions) {
    const shared = reservedIssues(body);
    const claims = linkedIssueResult(body);
    expect(shared.issues, body).toEqual([...claims.issues]);
    expect(shared.overLimit, body).toBe(claims.overLimit);
  }
  for (const sidebar of [[], [7], [7, 8], [1, 2, 3, 4, 5, 6], [7, 7]]) {
    const body = "Fixes #7, #8";
    expect(reservedIssues(body, sidebar).issues).toEqual([...linkedIssueResult(body, sidebar).issues]);
    expect(reservedIssues(body, sidebar).overLimit).toBe(linkedIssueResult(body, sidebar).overLimit);
  }
  const sample = {
    repository: {
      pullRequest: {
        closingIssuesReferences: {
          nodes: [
            { number: 7, repository: { nameWithOwner: "floor/material" } },
            { number: 8, repository: { nameWithOwner: "other/repo" } },
          ],
        },
      },
    },
  };
  expect(parseClosingIssuesReferencesResponse(sample, 500, "floor/material"))
    .toEqual(parseClaimsClosingIssuesReferencesResponse(sample, 500, "floor/material"));
  expect(CLOSING_ISSUES_QUERY.replace(/\s+/g, " ").trim())
    .toBe(CLAIMS_CLOSING_ISSUES_QUERY.replace(/\s+/g, " ").trim());
});

test("the hidden marker is the existing pull_request marker and an older marker also prevents a second greeting", () => {
  expect(greetingMarker(42)).toBe("<!-- outside-intake:pull_request:42 -->");
  expect(priorGreetingMarkers(42)).toEqual([
    "<!-- outside-intake:pull_request:42 -->",
    "<!-- outside-intake:pull_request_target:42 -->",
  ]);
  expect(greetingCommentBody(42, "Fixes #7").startsWith("<!-- outside-intake:pull_request:42 -->\n\nThank you for this pull request.")).toBe(true);
  const bot = { user: { login: "github-actions[bot]", type: "Bot" } };
  expect(hasGreetingMarker([{ ...bot, body: "hello\n<!-- outside-intake:pull_request:42 -->" }], 42)).toBe(true);
  expect(hasGreetingMarker([{ ...bot, body: "<!-- outside-intake:pull_request_target:42 -->" }], 42)).toBe(true);
  expect(hasGreetingMarker([{ ...bot, body: "<!-- outside-intake:pull_request:43 -->" }], 42)).toBe(false);
  expect(hasGreetingMarker([{ user: { login: "contributor", type: "User" }, body: "<!-- outside-intake:pull_request:42 -->" }], 42)).toBe(false);
});

test("the sweep greets an unmarked pull request once and posts nothing on a rerun", async () => {
  const comments: { user: { login: string; type: string }; body: string }[] = [];
  const writes: unknown[] = [];
  const api = async (path: string, method = "GET", data?: unknown) => {
    if (method === "POST") {
      writes.push([method, path, data]);
      if (path === "issues/42/comments") {
        comments.push({ user: { login: "github-actions[bot]", type: "Bot" }, body: (data as { body: string }).body });
      }
      return Response.json({});
    }
    if (path.startsWith("issues/42/comments")) return Response.json(comments);
    throw new Error(path);
  };
  const pull = { number: 42, body: "Fixes #7", title: "@someone **markdown**" };
  expect(await greetPull(api, pull)).toBe(true);
  expect(writes).toEqual([["POST", "issues/42/comments", { body: greetingCommentBody(42, "Fixes #7") }]]);
  expect(await greetPull(api, pull)).toBe(false);
  expect(writes).toHaveLength(1);
  expect(JSON.stringify(writes)).not.toContain("@someone");
});

test("greetPull posts nothing unless OUTSIDE_COMMENTS is exactly on", async () => {
  const saved = process.env.OUTSIDE_COMMENTS;
  const writes: unknown[] = [];
  const api = async (path: string, method = "GET", data?: unknown) => {
    writes.push([method, path, data]);
    if (method === "POST") return Response.json({});
    if (path.startsWith("issues/42/comments")) return Response.json([]);
    throw new Error(path);
  };
  const pull = { number: 42, body: "Fixes #7", title: "title" };
  try {
    for (const value of [undefined, "", "ON", "true", "on "]) {
      if (value === undefined) delete process.env.OUTSIDE_COMMENTS;
      else process.env.OUTSIDE_COMMENTS = value;
      writes.length = 0;
      expect(await greetPull(api, pull)).toBe(false);
      expect(writes).toEqual([]);
    }
    process.env.OUTSIDE_COMMENTS = "on";
    expect(await greetPull(api, pull)).toBe(true);
    expect(writes.filter((w) => Array.isArray(w) && w[0] === "POST")).toHaveLength(1);
  } finally {
    if (saved === undefined) delete process.env.OUTSIDE_COMMENTS;
    else process.env.OUTSIDE_COMMENTS = saved;
  }
});

test("sidebar links reserve issues and another open pull request linking one is named with a free good first issue", async () => {
  const graphql = async (path: string, method = "GET", data?: unknown) => {
    if (path !== "graphql") {
      if (path.startsWith("issues?state=open&labels=")) {
        return Response.json([
          { number: 12, state: "open", labels: [{ name: "good first issue" }] },
          { number: 13, state: "open", labels: [{ name: "good first issue" }, { name: "outside/claimed" }] },
          { number: 14, state: "open", labels: [{ name: "good first issue" }], assignees: [{ login: "someone" }] },
          { number: 15, state: "open", labels: [{ name: "good first issue" }], pull_request: {} },
        ]);
      }
      throw new Error(path);
    }
    expect(method).toBe("POST");
    const variables = (data as { variables: { number: number } }).variables;
    const nodes = variables.number === 42
      ? [{ number: 7, repository: { nameWithOwner: "floor/material" } }]
      : variables.number === 43
        ? [{ number: 7, repository: { nameWithOwner: "floor/material" } }]
        : [];
    return Response.json({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes } } } } });
  };
  const pull = { number: 42, state: "open", body: "", title: "**@someone** title" };
  const openPulls = [
    { number: 42, state: "open", body: "", title: "new" },
    { number: 43, state: "open", body: "Fixes #7", title: "older open PR" },
    { number: 44, state: "closed", body: "Fixes #7", title: "closed PR" },
  ];
  const context = await collectReservations(graphql, pull, openPulls, "floor/material");
  expect(context.closingIssuesReferences).toEqual([7]);
  expect([...context.alreadyReserved.entries()]).toEqual([[7, 43]]);
  expect(context.freeGoodFirstIssue).toBe(12);
  const text = greetingText(pull.body, context);
  expect(text).toContain("- #7 is already being worked on in #43. A maintainer will reply here with the next step.");
  expect(text).toContain("- #12 is a free good first issue you could work on instead.");
  expect(text).not.toContain("is reserved for you while you work on it");
});

test("outside PRs based on main are moved to next; internal hotfixes and PRs already on next are not", async () => {
  const outsideMain = {
    number: 42, state: "open", user: { login: "contributor", type: "User" }, author_association: "FIRST_TIME_CONTRIBUTOR",
    base: { ref: "main", repo: { full_name: "floor/material" } },
  };
  expect(shouldMoveToNext(outsideMain, "floor/material")).toBe(true);
  expect(shouldMoveToNext({ ...outsideMain, user: { login: "floor", type: "User" }, author_association: "OWNER" }, "floor/material")).toBe(false);
  expect(shouldMoveToNext({ ...outsideMain, user: { login: "drjonze", type: "User" }, author_association: "MEMBER" }, "floor/material")).toBe(false);
  expect(shouldMoveToNext({ ...outsideMain, base: { ref: "next", repo: { full_name: "floor/material" } } }, "floor/material")).toBe(false);
  expect(shouldMoveToNext({ ...outsideMain, state: "closed" }, "floor/material")).toBe(false);
  const writes: unknown[] = [];
  const api = async (path: string, method = "GET", data?: unknown) => {
    writes.push([method, path, data]);
    return Response.json({});
  };
  expect(await moveToNext(api, outsideMain, "floor/material")).toBe(true);
  expect(writes).toEqual([["PATCH", "pulls/42", { base: "next" }]]);
  expect(await moveToNext(api, { ...outsideMain, user: { login: "floor", type: "User" }, author_association: "OWNER" }, "floor/material")).toBe(false);
});

test("outside-intake shares the greeting script for material pull requests and leaves issues and other repositories alone", async () => {
  const raw = await Bun.file(".github/workflows/outside-intake.yml").text();
  expect(raw).toContain("if: github.repository == 'floor/material'");
  expect(raw).toContain("scripts/outside-greeting.mjs");
  expect(raw).toContain("greetingCommentBody(issue.number, issue.body, { ...context, movedToNext })");
  expect(raw).toContain("greeting.hasGreetingMarker");
  expect(raw).toContain("greeting.collectReservations(apiAdapter, issue, openPulls, repository)");
  expect(raw).toContain("pull-requests: write");
  expect(raw).toContain("Thanks for opening this. The ${teamName} team will reply here");
  const pullGuard = raw.indexOf("fetchedPull.state !== 'open'");
  expect(pullGuard).toBeGreaterThan(0);
  expect(raw).toContain("fetchedPull.base?.repo?.full_name !== repository");
  expect(raw).toContain("!isOutsideAccount(fetchedPull)");
  expect(pullGuard).toBeLessThan(raw.indexOf("await greeting.moveToNext"));
  expect(pullGuard).toBeLessThan(raw.indexOf("await request('POST', discussion + '/comments'"));
  expect(pullGuard).toBeLessThan(raw.indexOf("await request('POST', discussion + '/labels'"));
  const { YAML } = Bun as unknown as { YAML: { parse(text: string): { on: Record<string, unknown>; concurrency: Record<string, unknown> } } };
  const intake = YAML.parse(raw);
  expect(Object.keys(intake.on)).toEqual(["issues", "issue_comment", "workflow_run"]);
  const stateRaw = await Bun.file(".github/workflows/outside-pr-state.yml").text();
  const state = YAML.parse(stateRaw);
  expect(intake.concurrency).toEqual({ group: "outside-pr-writes", queue: "max", "cancel-in-progress": false });
  expect(state.concurrency["cancel-in-progress"]).toBe(false);
  expect(String(state.concurrency.group)).toContain("'outside-pr-state'");
  expect(String(state.concurrency.group)).toContain("outside-pr-state-skip-");
  expect(raw).toContain("OUTSIDE_COMMENTS: ${{ vars.OUTSIDE_COMMENTS }}");
  expect(raw).toContain("const commentsOn = process.env.OUTSIDE_COMMENTS === 'on'");
  expect(stateRaw).toContain("OUTSIDE_COMMENTS: ${{ vars.OUTSIDE_COMMENTS }}");
});

test("the outside-intake workflow posts no comment without OUTSIDE_COMMENTS exactly on, and still labels", async () => {
  const raw = await Bun.file(".github/workflows/outside-intake.yml").text();
  const match = /node --input-type=module <<'JS'\n([\s\S]*?)\n\s*JS\n/.exec(raw);
  expect(match).not.toBeNull();
  const code = match![1]!.replaceAll("'https://api.github.com/'", "'http://127.0.0.1:0/'");
  const writes: { method: string; path: string; body: unknown }[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      if (request.method !== "GET") {
        const body = await request.json().catch(() => ({}));
        writes.push({ method: request.method, path, body });
        if (path.endsWith("/labels")) {
          const labels = ((body as { labels?: string[] }).labels ?? []).map((name) => ({ name }));
          return Response.json(labels);
        }
        return Response.json({ id: 1 });
      }
      if (path === "/repos/floor/material/issues/42") {
        return Response.json({
          number: 42, state: "open", title: "a fix",
          user: { login: "new-contributor", type: "User" },
          author_association: "FIRST_TIME_CONTRIBUTOR",
          body: "Fixes #7", labels: [],
        });
      }
      if (path === "/repos/floor/material/issues/42/comments") {
        return Response.json([]);
      }
      if (path.startsWith("/repos/floor/material/labels/")) {
        return Response.json({ name: path.split("/").pop() });
      }
      return Response.json({ message: "Not Found" }, { status: 404 });
    },
  });
  const dir = mkdtempSync(join(tmpdir(), "outside-intake-"));
  try {
    writeFileSync(join(dir, "intake.mjs"), code.replaceAll("'http://127.0.0.1:0/'", `'http://127.0.0.1:${server.port}/'`));
    cpSync("scripts/outside-greeting.mjs", join(dir, "outside-greeting.mjs"));
    writeFileSync(join(dir, "event.json"), JSON.stringify({
      action: "opened",
      repository: { private: false, name: "material", full_name: "floor/material" },
      issue: {
        number: 42, state: "open", title: "a fix",
        user: { login: "new-contributor", type: "User" },
        author_association: "FIRST_TIME_CONTRIBUTOR",
        body: "Fixes #7", labels: [],
      },
    }));
    const run = async (value: string | undefined) => {
      writes.length = 0;
      const env: Record<string, string | undefined> = {
        ...process.env,
        GITHUB_TOKEN: "test-token",
        GITHUB_REPOSITORY: "floor/material",
        GITHUB_EVENT_NAME: "issues",
        GITHUB_EVENT_PATH: join(dir, "event.json"),
        RUNNER_TEMP: dir,
      };
      if (value === undefined) delete env.OUTSIDE_COMMENTS;
      else env.OUTSIDE_COMMENTS = value;
      const proc = Bun.spawn([process.execPath, join(dir, "intake.mjs")], { env, stdout: "pipe", stderr: "pipe" });
      const [, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      expect(stderr).toBe("");
      expect(exitCode).toBe(0);
      return [...writes];
    };
    for (const value of [undefined, "", "ON", "true"]) {
      const result = await run(value);
      expect(result.filter((w) => w.path.endsWith("/comments"))).toEqual([]);
      expect(result.some((w) => w.path.endsWith("/labels"))).toBe(true);
    }
    const on = await run("on");
    expect(on.filter((w) => w.path === "/repos/floor/material/issues/42/comments")).toHaveLength(1);
  } finally {
    server.stop(true);
    rmSync(dir, { recursive: true, force: true });
  }
});
