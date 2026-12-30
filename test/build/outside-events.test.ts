// test/build/outside-events.test.ts
//
// Replay recorded-like workflow event payloads through the real default-branch
// CLI entry point against a local API, not just through individual functions.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { landedMarker, landedMessage } from "../../scripts/outside-thanks";

const fixture = (name: string) => resolve(import.meta.dir, "../fixtures/outside-events", name);
const script = resolve(import.meta.dir, "../../scripts/outside-pr-state.ts");
const preloadDir = mkdtempSync(join(tmpdir(), "outside-events-fetch-guard-"));
const fetchGuard = join(preloadDir, "fetch-guard.ts");
writeFileSync(fetchGuard, [
  "const allowed = process.env.MTRL_TEST_ALLOWED_ORIGIN;",
  "const realFetch = globalThis.fetch;",
  "globalThis.fetch = Object.assign(async (input, init) => {",
  "  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;",
  "  if (!allowed || new URL(url).origin !== allowed) {",
  "    throw new Error('Blocked external network request from outside-events test: ' + url);",
  "  }",
  "  return realFetch(input, init);",
  "}, realFetch);",
].join("\n"));
afterAll(() => rmSync(preloadDir, { recursive: true, force: true }));

/**
 * Build a child environment with no inherited GITHUB_* variables, then set only
 * the test's GitHub values; both API URLs point at the local stand-in server.
 */
function testChildEnv(
  server: { port: number },
  values: Record<string, string | undefined>,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith("GITHUB_")) env[key] = value;
  }
  const api = `http://127.0.0.1:${server.port}`;
  const assigned: Record<string, string | undefined> = {
    GITHUB_TOKEN: "test-token",
    GITHUB_REPOSITORY: "floor/material",
    GITHUB_API_URL: api,
    GITHUB_GRAPHQL_URL: `${api}/graphql`,
    MTRL_TEST_ALLOWED_ORIGIN: api,
    ...values,
  };
  for (const [key, value] of Object.entries(assigned)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

const pr1583 = {
  number: 1583,
  state: "closed",
  merged: true,
  merged_at: "2026-12-12T18:27:14Z",
  merge_commit_sha: "4e313e38d8b1bcd972e5cf9e5a582f3ffd476ca3",
  user: { login: "jay23606", type: "User" },
  author_association: "CONTRIBUTOR",
  base: { ref: "next", repo: { id: 31100067, full_name: "floor/material" } },
  head: {
    sha: "75a14546ac38223f5d1a62da8409945a6d7b71df",
    ref: "pr-go/1327-conformance-unbound-rows-cannot-cite-a-t",
    repo: { id: 31100067, full_name: "jay23606/material" },
  },
  labels: [],
  title: "**@someone** conformance: pin unbound citation",
  body: "Fixes #1327",
};
const pr1584 = {
  number: 1584,
  state: "closed",
  merged: true,
  merged_at: "2026-12-12T18:17:22Z",
  merge_commit_sha: "35e8ddcebe228cc9aa7e424a2edd0b824f155e05",
  user: { login: "floor", type: "User" },
  author_association: "OWNER",
  base: { ref: "3.18.x", repo: { id: 31100067, full_name: "floor/material" } },
  head: {
    sha: "4d00860cc07c6891d3e9e5c05f06295928d62682",
    ref: "land/1583-matrix-composite-citation",
    repo: { id: 31100067 },
  },
  labels: [],
  title: "conformance: carry #1583",
  body: "Carries #1583 by @jay23606.\n\n## Summary\n\nCarries the contributor's fix.",
};

async function replay(
  eventFile: string, pulls: Record<number, unknown>, eventName = "workflow_run", unreadableClaim?: number, outsideComments: string | null = "on", statuses404 = false,
) {
  const comments: Record<number, { id: number; user: { login: string; type: string }; body: string; created_at: string }[]> = {};
  const writes: { method: string; path: string; body?: string }[] = [];
  const requests: { method: string; path: string }[] = [];
  const queue = {
    number: 91,
    title: "Outside queue",
    author: { login: "floor" },
    body: "Maintainers follow up.\n<!-- outside-queue:start -->\n\n<!-- outside-queue:end -->",
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      requests.push({ method: request.method, path });
      if (request.method !== "GET") {
        const payload = await request.json().catch(() => ({})) as { body?: string; query?: string };
        writes.push({ method: request.method, path, body: payload.body });
        if (path === "/graphql") {
          if (payload.query?.includes("closingIssuesReferences")) {
            return Response.json({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } });
          }
          return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: queue }] } } } });
        }
        const commentMatch = /^\/repos\/floor\/material\/issues\/(\d+)\/comments$/.exec(path);
        if (request.method === "POST" && commentMatch) {
          const number = Number(commentMatch[1]);
          const list = comments[number] ??= [];
          list.push({
            id: 7000 + list.length,
            user: { login: "github-actions[bot]", type: "Bot" },
            body: payload.body ?? "",
            created_at: "2026-12-12T18:30:00Z",
          });
          return Response.json({ id: 7000 });
        }
        return Response.json({});
      }
      const pullCommitsMatch = /^\/repos\/floor\/material\/pulls\/(\d+)\/commits$/.exec(path);
      if (pullCommitsMatch) {
        const number = Number(pullCommitsMatch[1]);
        if (number === 1583) {
          return Response.json([{
            sha: "75a14546ac38223f5d1a62da8409945a6d7b71df",
            author: { login: "jay23606" },
            commit: { author: { email: "jay23606@users.noreply.github.com" } },
          }]);
        }
        if (number === 1584) {
          return Response.json([{
            sha: "9".repeat(40),
            author: { login: "floor" },
            commit: { author: { email: "jay23606@users.noreply.github.com" } },
          }]);
        }
        return Response.json([]);
      }
      const pullMatch = /^\/repos\/floor\/material\/pulls\/(\d+)$/.exec(path);
      if (pullMatch) {
        const pull = pulls[Number(pullMatch[1])];
        return pull ? Response.json(pull) : Response.json({ message: "Not Found" }, { status: 404 });
      }
      if (path === "/repos/floor/material/pulls") return Response.json([]);
      if (path === "/repos/floor/material/labels") return Response.json([]);
      if (path === "/repos/floor/material/issues") {
        return Response.json(unreadableClaim !== undefined && url.searchParams.get("labels") === "outside/claimed"
          ? [{ number: unreadableClaim, state: "open", labels: [{ name: "outside/claimed" }] }]
          : []);
      }
      const commentsMatch = /^\/repos\/floor\/material\/issues\/(\d+)\/comments$/.exec(path);
      if (commentsMatch) {
        const number = Number(commentsMatch[1]);
        if (number === unreadableClaim) return Response.json({ message: "Not Found" }, { status: 404 });
        return Response.json(comments[number] ?? []);
      }
      const refMatch = /^\/repos\/floor\/material\/git\/ref\/heads\/(.+)$/.exec(path);
      if (refMatch) return Response.json({ object: { sha: "f".repeat(40) } });
      if (/^\/repos\/floor\/material\/compare\/.+\.\.\.[0-9a-f]{40}$/.test(path)) {
        return Response.json({ status: "ahead" });
      }
      if (path === "/graphql") {
        return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: queue }] } } } });
      }
      if (/^\/repos\/floor\/material\/commits\/[0-9a-f]{40}\/statuses$/.test(path)) {
        if (statuses404) return Response.json({ message: "Not Found" }, { status: 404 });
        return Response.json([]);
      }
      return Response.json({ message: "Not Found" }, { status: 404 });
    },
  });
  const env = testChildEnv(server, {
    GITHUB_EVENT_NAME: eventName,
    GITHUB_EVENT_PATH: fixture(eventFile),
    OUTSIDE_COMMENTS: outsideComments === null ? undefined : outsideComments,
  });
  const run = async () => {
    const proc = Bun.spawn([process.execPath, "--preload", fetchGuard, script], { env, stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { stdout, stderr, exitCode };
  };
  return {
    comments,
    writes,
    requests,
    run,
    cleanup() { server.stop(true); },
  };
}

test("replaying the recorded merged outside PR workflow_run payload thanks the author once with the marked next-release text", async () => {
  const replayRun = await replay("workflow-run-pr-1583-merged.json", { 1583: pr1583 });
  try {
    const first = await replayRun.run();
    expect(first.exitCode, first.stderr).toBe(0);
    const second = await replayRun.run();
    expect(second.exitCode, second.stderr).toBe(0);
    const commentPosts = replayRun.writes.filter(write => write.method === "POST" && write.path === "/repos/floor/material/issues/1583/comments");
    expect(commentPosts).toHaveLength(1);
    expect(commentPosts[0]!.body).toBe(
      `${landedMarker(1583)}\n\n${landedMessage("jay23606", "next")}`,
    );
    expect(commentPosts[0]!.body).not.toContain("@someone");
    expect(commentPosts[0]!.body).not.toContain("**");
    expect(replayRun.comments[1583]).toHaveLength(1);
  } finally {
    replayRun.cleanup();
  }
});

test("the replay entry point writes no comment unless OUTSIDE_COMMENTS is exactly on", async () => {
  for (const value of [null, "ON", "true"]) {
    const replayRun = await replay("workflow-run-pr-1583-merged.json", { 1583: pr1583 }, "workflow_run", undefined, value);
    try {
      const result = await replayRun.run();
      expect(result.exitCode, result.stderr).toBe(0);
      expect(replayRun.writes.filter(write => write.method !== "GET" && write.path.includes("/comments"))).toEqual([]);
    } finally {
      replayRun.cleanup();
    }
  }
});

test("replaying the recorded merged carrier workflow_run payload thanks the carried outside PR once its merge is in the target branch", async () => {
  const replayRun = await replay("workflow-run-pr-1584-merged.json", { 1583: pr1583, 1584: pr1584 });
  try {
    const first = await replayRun.run();
    expect(first.exitCode, first.stderr).toBe(0);
    const second = await replayRun.run();
    expect(second.exitCode, second.stderr).toBe(0);
    const commentPosts = replayRun.writes.filter(write => write.method === "POST" && write.path === "/repos/floor/material/issues/1583/comments");
    expect(commentPosts).toHaveLength(1);
    expect(commentPosts[0]!.body).toBe(
      `${landedMarker(1583)}\n\n${landedMessage("jay23606", "3.18.x")}`,
    );
    expect(replayRun.comments[1583]).toHaveLength(1);
  } finally {
    replayRun.cleanup();
  }
});

test("a recorded schedule payload is accepted by the same entry point and posts no message for an empty queue", async () => {
  const replayRun = await replay("schedule-10-minutes.json", {}, "schedule");
  try {
    const first = await replayRun.run();
    expect(first.exitCode, first.stderr).toBe(0);
    const second = await replayRun.run();
    expect(second.exitCode, second.stderr).toBe(0);
    expect(replayRun.writes.filter(write => write.path.includes("/comments"))).toEqual([]);
  } finally {
    replayRun.cleanup();
  }
});

test("a foreign GITHUB_GRAPHQL_URL in the parent cannot redirect the stand-in replay", async () => {
  const previous = process.env.GITHUB_GRAPHQL_URL;
  process.env.GITHUB_GRAPHQL_URL = "http://127.0.0.1:9/graphql";
  try {
    const replayRun = await replay("workflow-run-pr-1583-merged.json", { 1583: pr1583 });
    try {
      const result = await replayRun.run();
      expect(result.exitCode, result.stderr).toBe(0);
      expect(replayRun.requests.some(request => request.path === "/graphql")).toBe(true);
    } finally {
      replayRun.cleanup();
    }
  } finally {
    if (previous === undefined) delete process.env.GITHUB_GRAPHQL_URL;
    else process.env.GITHUB_GRAPHQL_URL = previous;
  }
});

test("the network guard rejects every origin other than the stand-in server", () => {
  const blocked = Bun.spawnSync(
    [process.execPath, "--preload", fetchGuard, "-e", "await fetch('https://api.github.com/repos/floor/material');"],
    { env: testChildEnv({ port: 1 }, {}), stdout: "pipe", stderr: "pipe" },
  );
  expect(blocked.exitCode).not.toBe(0);
  expect(blocked.stderr.toString()).toContain("Blocked external network request from outside-events test");
});

test("a 404 reading a merged pull request mark still thanks the author and ends the run red", async () => {
  const replayRun = await replay("workflow-run-pr-1583-merged.json", { 1583: pr1583 }, "workflow_run", undefined, "on", true);
  try {
    const result = await replayRun.run();
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/commits\/75a14546ac38223f5d1a62da8409945a6d7b71df\/statuses.*returned 404/);
    const commentPosts = replayRun.writes.filter(write => write.method === "POST" && write.path === "/repos/floor/material/issues/1583/comments");
    expect(commentPosts).toHaveLength(1);
    expect(commentPosts[0]!.body).toBe(
      `${landedMarker(1583)}\n\n${landedMessage("jay23606", "next")}`,
    );
  } finally {
    replayRun.cleanup();
  }
});

test("a 404 reading a claim comment reports the error and keeps the label", async () => {
  const replayRun = await replay("schedule-10-minutes.json", {}, "schedule", 7);
  try {
    const result = await replayRun.run();
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/remove claim #7: GET issues\/7\/comments.*returned 404/);
    expect(replayRun.writes.some(write => write.path.startsWith("/repos/floor/material/issues/7/"))).toBe(false);
  } finally {
    replayRun.cleanup();
  }
});

test("replaying the recorded schedule payload greets an open unmarked outside PR once with the shared wording", async () => {
  const pr = {
    number: 42,
    user: { login: "new-contributor", type: "User" },
    author_association: "FIRST_TIME_CONTRIBUTOR",
    state: "open",
    draft: false,
    commits: 1,
    created_at: "2026-12-28T08:00:00Z",
    labels: [] as { name: string }[],
    base: { ref: "main", repo: { id: 31100067, full_name: "floor/material" } },
    head: { sha: "a".repeat(40), ref: "topic", repo: { id: 31100067, full_name: "new-contributor/material" } },
    title: "**@someone** markdown title",
    body: "Fixes #7. Refs #8 should not reserve.",
  };
  const otherPr = {
    number: 43,
    user: { login: "floor", type: "User" },
    author_association: "MEMBER",
    state: "open",
    draft: false,
    commits: 1,
    created_at: "2026-12-27T08:00:00Z",
    labels: [],
    base: { ref: "next", repo: { id: 31100067, full_name: "floor/material" } },
    head: { sha: "b".repeat(40), ref: "other", repo: { id: 31100067 } },
    title: "**@someone** internal title",
    body: "",
  };
  const queue = {
    number: 91,
    title: "Outside queue",
    author: { login: "floor" },
    body: "Maintainers follow up.\n<!-- outside-queue:start -->\n\n<!-- outside-queue:end -->",
  };
  const comments: Record<number, { id: number; user: { login: string; type: string }; body: string; created_at: string }[]> = {};
  const labels: { name: string }[] = [];
  const statuses: { context: string; state: string }[] = [];
  const writes: { method: string; path: string; body?: string }[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      if (request.method !== "GET") {
        const payload = await request.json().catch(() => ({})) as { body?: string; labels?: string[]; state?: string; context?: string; query?: string; variables?: { number?: number } };
        writes.push({ method: request.method, path, body: payload.body });
        if (path === "/graphql") {
          if (payload.query?.includes("closingIssuesReferences")) {
            const number = payload.variables?.number;
            const nodes = number === 42 || number === 43
              ? [{ number: 9, repository: { nameWithOwner: "floor/material" } }]
              : [];
            return Response.json({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes } } } } });
          }
          return Response.json({ data: { repository: { pinnedIssues: { nodes: [{ issue: queue }] } } } });
        }
        if (path === "/repos/floor/material/pulls/42" && request.method === "PATCH") {
          pr.base.ref = "next";
          return Response.json(pr);
        }
        const issueComments = /^\/repos\/floor\/material\/issues\/(7|9|42)\/comments$/.exec(path);
        if (request.method === "POST" && issueComments) {
          const list = comments[Number(issueComments[1])] ??= [];
          list.push({
            id: 8000 + list.length,
            user: { login: "github-actions[bot]", type: "Bot" },
            body: payload.body ?? "",
            created_at: "2026-12-28T08:10:00Z",
          });
          return Response.json({});
        }
        if (path === "/repos/floor/material/labels") {
          labels.push({ name: payload.labels?.[0] ?? "" });
          return Response.json({});
        }
        if (path === "/repos/floor/material/issues/42/labels") {
          pr.labels.push(...(payload.labels ?? []).map(name => ({ name })));
          return Response.json(pr.labels);
        }
        if (/^\/repos\/floor\/material\/commits\/[0-9a-f]{40}\/statuses$/.test(path)) {
          statuses.push({ context: payload.context ?? "", state: payload.state ?? "" });
          return Response.json({});
        }
        return Response.json({});
      }
      if (path === "/repos/floor/material/pulls") {
        return Response.json(url.searchParams.get("state") === "closed" ? [] : [pr, otherPr]);
      }
      if (path === "/repos/floor/material/pulls/42") return Response.json(pr);
      if (path === "/repos/floor/material/pulls/42/reviews") return Response.json([]);
      if (path === "/repos/floor/material/pulls/42/commits") return Response.json([]);
      const issueComments = /^\/repos\/floor\/material\/issues\/(7|9|42)\/comments$/.exec(path);
      if (issueComments) return Response.json(comments[Number(issueComments[1])] ?? []);
      if (path === "/repos/floor/material/actions/runs") return Response.json({ workflow_runs: [] });
      if (path === "/repos/floor/material/labels") return Response.json(labels);
      if (path === "/repos/floor/material/issues/7") return Response.json({ number: 7, state: "open", labels: [] });
      if (path === "/repos/floor/material/issues/9") return Response.json({ number: 9, state: "open", labels: [] });
      if (path === "/repos/floor/material/issues") {
        if (url.searchParams.get("labels") === "good first issue") {
          return Response.json([{ number: 12, state: "open", labels: [{ name: "good first issue" }] }]);
        }
        return Response.json([]);
      }
      if (/^\/repos\/floor\/material\/commits\/[0-9a-f]{40}\/statuses$/.test(path)) return Response.json(statuses);
      if (path === "/graphql") return Response.json({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } });
      return Response.json({ message: "Not Found" }, { status: 404 });
    },
  });
  try {
    const env = testChildEnv(server, {
      GITHUB_EVENT_NAME: "schedule",
      GITHUB_EVENT_PATH: fixture("schedule-10-minutes.json"),
      OUTSIDE_COMMENTS: "on",
    });
    const run = async () => {
      const proc = Bun.spawn([process.execPath, "--preload", fetchGuard, script], { env, stdout: "pipe", stderr: "pipe" });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      return { stdout, stderr, exitCode };
    };
    const first = await run();
    expect(first.exitCode, first.stderr).toBe(0);
    const second = await run();
    expect(second.exitCode, second.stderr).toBe(0);
    expect(writes.some(write => write.method === "PATCH" && write.path === "/repos/floor/material/pulls/42")).toBe(true);
    expect(pr.base.ref).toBe("next");
    expect(comments[7]).toHaveLength(1);
    expect(comments[7]![0]!.body).toContain("This one is taken: new-contributor is working on it in #42.");
    expect(comments[42]).toHaveLength(1);
    expect(comments[42]![0]!.body).toContain("<!-- outside-intake:pull_request:42 -->");
    expect(comments[42]![0]!.body).toContain("We moved it to `next`, where the coming release is built. If that causes any conflicts, we will fix them for you.");
    expect(comments[42]![0]!.body).toContain("- #7 is reserved for you while you work on it.");
    expect(comments[42]![0]!.body).toContain("- #9 is already being worked on in #43. A maintainer will reply here with the next step.");
    expect(comments[42]![0]!.body).toContain("- #12 is a free good first issue you could work on instead.");
    expect(comments[42]![0]!.body).not.toContain("#8 is reserved");
    expect(comments[42]![0]!.body).not.toContain("@someone");
    expect(comments[42]![0]!.body).not.toContain("markdown");
    expect(comments[42]![0]!.body).toContain("- A maintainer usually replies here within one hour.");
    expect(comments[42]![0]!.body).toContain("other routine work");
    expect(comments[42]![0]!.body).not.toContain("same day");
  } finally {
    server.stop(true);
  }
});
