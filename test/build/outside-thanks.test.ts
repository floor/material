// test/build/outside-thanks.test.ts
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  landedInBranch,
  landedMarker,
  landedMessage,
  previousStableVersion,
  pullNumbersFromCommitMessages,
  pullNumbersFromCommitSubjects,
  remindWaitingAuthor,
  revertedPullNumbers,
  shippedMarker,
  shippedMessage,
  thankCarriedOutsidePulls,
  thankLandedPull,
  thankStableRelease,
  thankedByPersonAfter,
  waitingReminderMarker,
  waitingReminderMessage,
} from "../../scripts/outside-thanks";

const outside = {
  number: 500,
  state: "closed",
  merged: true,
  merged_at: "2026-12-20T12:00:00Z",
  merge_commit_sha: "d".repeat(40),
  base: { ref: "next" },
  user: { login: "alice-contributor", type: "User" },
  author_association: "CONTRIBUTOR",
  body: "Fixes #7",
  title: "@someone **markdown** title",
};
const team = {
  number: 600,
  state: "closed",
  merged: true,
  merged_at: "2026-12-20T12:00:00Z",
  merge_commit_sha: "e".repeat(40),
  base: { ref: "next" },
  user: { login: "floor", type: "User" },
  author_association: "OWNER",
  body: "Carries #500",
  title: "internal title",
};

function fixture(
  pulls: Record<number, unknown>,
  comments: Record<number, unknown[]> = {},
  cherryPicks: Record<string, number[]> = {},
) {
  const store: Record<number, Record<string, unknown>[]> = {};
  for (const [key, values] of Object.entries(comments)) store[Number(key)] = [...values as Record<string, unknown>[]];
  const writes: unknown[] = [];
  const api = async (path: string, method = "GET", data?: unknown) => {
    const route = path.split("?")[0]!;
    if (method === "POST" || method === "PATCH") {
      writes.push([method, route, data]);
      const commentsMatch = /^issues\/(\d+)\/comments$/.exec(route);
      if (method === "POST" && commentsMatch) {
        const number = Number(commentsMatch[1]);
        (store[number] ??= []).push({
          id: 1000 + store[number]!.length,
          user: { login: "github-actions[bot]", type: "Bot" },
          body: (data as { body: string }).body,
          created_at: "2026-12-20T12:00:01Z",
        });
      }
      const editMatch = /^issues\/comments\/(\d+)$/.exec(route);
      if (method === "PATCH" && editMatch) {
        const id = Number(editMatch[1]);
        for (const values of Object.values(store)) {
          const found = values.find(comment => comment.id === id);
          if (found) found.body = (data as { body: string }).body;
        }
      }
      return Response.json({});
    }
    const pullMatch = /^pulls\/(\d+)$/.exec(route);
    if (pullMatch) {
      const pull = pulls[Number(pullMatch[1])];
      return pull ? Response.json(pull) : Response.json({ message: "Not Found" }, { status: 404 });
    }
    const commentsMatch = /^issues\/(\d+)\/comments$/.exec(route);
    if (commentsMatch) return Response.json(store[Number(commentsMatch[1])] ?? []);
    const commitPullsMatch = /^commits\/([0-9a-f]{40})\/pulls$/.exec(route);
    if (commitPullsMatch) {
      return Response.json((cherryPicks[commitPullsMatch[1]!] ?? []).map(number => ({ number })));
    }
    throw new Error(`unexpected request ${path}`);
  };
  return { api, writes, store };
}

test("the landed and shipped messages are the fixed text plus handle, version and link only", () => {
  expect(landedMessage("alice-contributor", "next")).toBe(
    "Thank you, @alice-contributor! Your change is merged and ships in the next release. Nothing more is needed from you.",
  );
  expect(landedMessage("alice-contributor", "main")).toBe(
    "Thank you, @alice-contributor! Your change is merged and ships in the next stable release. Nothing more is needed from you.",
  );
  expect(landedMessage("alice-contributor", "3.18.x")).toContain("ships in the next patch release.");
  expect(landedMessage("alice-contributor", "release/3.18.x")).toContain("ships in the next patch release.");
  expect(landedMessage("alice-contributor", "next")).not.toMatch(/\b(seat|model|machine|agent|tracker|flo)\b/i);
  expect(shippedMessage("alice-contributor", "3.24.0")).toBe(
    "Released today in material 3.24.0: https://github.com/floor/material/releases/tag/v3.24.0. Thank you, @alice-contributor!",
  );
  expect(shippedMessage("alice-contributor", "3.24.0", [500])).toBe(
    "Released today in material 3.24.0: https://github.com/floor/material/releases/tag/v3.24.0. Thank you, @alice-contributor! This release also includes your pull request #500.",
  );
  expect(shippedMessage("alice-contributor", "3.24.0", [501, 500])).toBe(
    "Released today in material 3.24.0: https://github.com/floor/material/releases/tag/v3.24.0. Thank you, @alice-contributor! This release also includes your pull requests #500, #501.",
  );
  expect(waitingReminderMessage("alice-contributor")).toContain("day 14");
  expect(waitingReminderMessage("alice-contributor")).toContain("pull request stays open");
  for (const text of [landedMessage("alice", "next"), shippedMessage("alice", "3.24.0")]) {
    expect(text).not.toContain("@someone");
    expect(text).not.toContain("markdown");
    expect(text).not.toContain("internal title");
  }
});

test("a landed outside pull request gets one marked thank-you and a later marker or shipped comment suppresses it", async () => {
  const { api, writes } = fixture({ 500: outside });
  const mergedAt = Date.parse(outside.merged_at);
  expect(await thankLandedPull(api, outside)).toBe(true);
  expect(writes).toEqual([
    ["POST", "issues/500/comments", { body: `${landedMarker(500)}\n\n${landedMessage("alice-contributor", "next")}` }],
  ]);
  expect((writes[0] as [string, string, { body: string }])[2].body).toContain("<!-- outside-thanks:landed:500 -->");
  expect(await thankLandedPull(api, outside)).toBe(false);
  expect(writes).toHaveLength(1);

  const shippedOnly = fixture({ 500: outside }, {
    500: [{ id: 1, user: { login: "github-actions[bot]", type: "Bot" }, body: `${shippedMarker(500)}` }],
  });
  expect(await thankLandedPull(shippedOnly.api, outside)).toBe(false);
  expect(shippedOnly.writes).toEqual([]);
});

test("a merge commit of ours still thanks the outside author once, and a carried PR thanks its outside pull request", async () => {
  const { api, writes } = fixture({ 500: outside, 600: team });
  expect(await thankCarriedOutsidePulls(api, team)).toEqual([500]);
  expect(writes).toEqual([
    ["POST", "issues/500/comments", { body: `${landedMarker(500)}\n\n${landedMessage("alice-contributor", "next")}` }],
  ]);
  expect(await thankCarriedOutsidePulls(api, team)).toEqual([]);
  expect(writes).toHaveLength(1);
  expect(await thankLandedPull(api, team)).toBe(false);

  // A contributor who later became a collaborator still gets their credit.
  const promoted = { ...outside, author_association: "COLLABORATOR" };
  const promotedFixture = fixture({ 500: promoted });
  expect(await thankLandedPull(promotedFixture.api, promoted)).toBe(true);
});

test("a team member thanking after the merge suppresses the automatic comment, but before the merge does not", async () => {
  const after = fixture({ 500: outside }, {
    500: [{
      id: 1,
      user: { login: "floor", type: "User" },
      author_association: "OWNER",
      body: "Thank you @alice-contributor!",
      created_at: "2026-12-20T13:00:00Z",
    }],
  });
  expect(await thankLandedPull(after.api, outside)).toBe(false);
  expect(after.writes).toEqual([]);

  const before = fixture({ 500: outside }, {
    500: [{
      id: 1,
      user: { login: "floor", type: "User" },
      author_association: "OWNER",
      body: "Thanks for opening this.",
      created_at: "2026-12-20T11:00:00Z",
    }],
  });
  expect(await thankLandedPull(before.api, outside)).toBe(true);
  expect(before.writes).toHaveLength(1);

  expect(thankedByPersonAfter([{
    user: { login: "github-actions[bot]", type: "Bot" },
    body: "Thank you for your contribution to material.",
    created_at: "2026-12-20T13:00:00Z",
  }], Date.parse(outside.merged_at))).toBe(false);
});

test("landed means the merge commit is in the target branch, not just merged true", async () => {
  const head = "f".repeat(40);
  const apiFor = (status: string, merge = outside.merge_commit_sha) => async (path: string) => {
    if (path === "git/ref/heads/next") return Response.json({ object: { sha: head } });
    if (path === `compare/${merge}...${head}`) return Response.json({ status });
    throw new Error(path);
  };
  expect(await landedInBranch(apiFor("ahead") as never, outside)).toBe(true);
  expect(await landedInBranch(apiFor("identical") as never, outside)).toBe(true);
  expect(await landedInBranch(apiFor("diverged") as never, outside)).toBe(false);
  expect(await landedInBranch(apiFor("ahead") as never, { ...outside, merged: false, merged_at: null })).toBe(false);
  expect(await landedInBranch(apiFor("ahead") as never, { ...outside, merge_commit_sha: null, head: { sha: head } })).toBe(true);
});

test("commit subjects and full messages name pull requests from GitHub, merge-train and Carries lines", () => {
  expect(pullNumbersFromCommitSubjects([
    "Merge pull request #500: fix button",
    "Merge PR #501: carry fix",
    "Merge #502: carry fix",
    "merge: #1584 unbound rows",
    "fix(button): squash change (#503)",
    "Fixes #999",
    "Merge pull request #0: bad",
  ])).toEqual([500, 501, 502, 503, 1584]);
  expect(pullNumbersFromCommitMessages([
    "merge: #1584 unbound rows\n\nCarries #1583 by an outside contributor",
    "Carries #601 by @bob: carried change",
    "Fix #999 is not a pull request",
  ])).toEqual([601, 1583, 1584]);
  expect(previousStableVersion(
    "# Changelog\n\n[3.24.0]: https://github.com/floor/material/compare/v3.23.15...v3.24.0\n",
    "3.24.0",
  )).toBe("3.23.15");
  expect(previousStableVersion("# Changelog\n", "3.24.0")).toBeUndefined();
});

test("a stable release comments version and notes link once, on the first stable version only", async () => {
  const otherOutside = { ...outside, number: 601, user: { login: "bob-contributor", type: "User" }, body: "Fixes #8" };
  const teamOther = { ...team, number: 502, body: "Internal change" };
  const carriedTeam = { ...team, number: 600, body: "Carries #601" };
  const { api, writes, store } = fixture({ 500: outside, 502: teamOther, 600: carriedTeam, 601: otherOutside });
  const messages = [
    "Merge pull request #500: outside work",
    "Merge PR #600: carry outside work",
    "Merge pull request #502: ours",
  ];
  const releaseNow = Date.parse("2026-12-22T12:00:00Z");
  expect(await thankStableRelease(api, "3.24.0", messages, releaseNow)).toEqual([500, 601]);
  const expected500 = `${shippedMarker(500)}\n\n${shippedMessage("alice-contributor", "3.24.0")}`;
  const expected601 = `${shippedMarker(601)}\n\n${shippedMessage("bob-contributor", "3.24.0")}`;
  expect(writes).toEqual([
    ["POST", "issues/500/comments", { body: expected500 }],
    ["POST", "issues/601/comments", { body: expected601 }],
  ]);
  expect(store[500]![0]!.body).toContain("<!-- outside-thanks:shipped:500 -->");
  expect(await thankStableRelease(api, "3.24.0", messages, releaseNow)).toEqual([]);
  // A backport or republished release never posts a second version message.
  expect(await thankStableRelease(api, "3.23.17", messages, releaseNow + 3 * 24 * 3_600_000)).toEqual([]);
  expect(writes).toHaveLength(2);
});

test("one shipped message per person per release goes on their latest pull request and names the others", async () => {
  const second = { ...outside, number: 501, created_at: "2026-12-21T12:00:00Z" };
  const { api, writes, store } = fixture({ 500: outside, 501: second });
  const messages = ["Merge pull request #500: first", "Merge pull request #501: second"];
  const releaseNow = Date.parse("2026-12-22T12:00:00Z");
  expect(await thankStableRelease(api, "3.24.0", messages, releaseNow)).toEqual([501]);
  expect(writes).toEqual([
    ["POST", "issues/501/comments", {
      body: `${shippedMarker(500)}\n${shippedMarker(501)}\n\n${shippedMessage("alice-contributor", "3.24.0", [500])}`,
    }],
  ]);
  expect(store[500]).toBeUndefined();
  expect(await thankStableRelease(api, "3.24.0", messages, releaseNow)).toEqual([]);
  expect(writes).toHaveLength(1);
});

test("reverted work gets no shipped message", async () => {
  expect(revertedPullNumbers([
    'Revert "Merge pull request #500: outside work"',
    'Revert "fix(button): round shape (#501)"',
  ])).toEqual([500, 501]);
  const { api, writes } = fixture({ 500: outside, 600: team });
  expect(await thankStableRelease(api, "3.24.0", [
    "Merge pull request #500: outside work",
    'Revert "Merge pull request #500: outside work"',
  ], Date.parse("2026-12-22T12:00:00Z"))).toEqual([]);
  expect(writes).toEqual([]);
  expect(await thankStableRelease(api, "3.24.0", [
    "Merge PR #600: carry outside work",
    'Revert "Merge PR #600: carry outside work"',
  ], Date.parse("2026-12-22T12:00:00Z"))).toEqual([]);
  expect(writes).toEqual([]);
});

test("the day-10 waiting reminder is sent once, stays out before day 10 and at day 14", async () => {
  const { api, writes } = fixture({ 500: outside });
  expect(await remindWaitingAuthor(api, outside, 9 * 24 * 3_600_000)).toBe(false);
  expect(await remindWaitingAuthor(api, outside, 14 * 24 * 3_600_000)).toBe(false);
  expect(writes).toEqual([]);
  expect(await remindWaitingAuthor(api, outside, 10 * 24 * 3_600_000)).toBe(true);
  expect(writes).toEqual([
    ["POST", "issues/500/comments", {
      body: `${waitingReminderMarker(500)}\n\n${waitingReminderMessage("alice-contributor")}`,
    }],
  ]);
  expect(await remindWaitingAuthor(api, outside, 10 * 24 * 3_600_000)).toBe(false);
  expect(writes).toHaveLength(1);
  expect(waitingReminderMessage("alice-contributor")).not.toContain("@someone");
});

test("a cherry-picked commit without a PR number in its subject resolves the original commit's pull request", async () => {
  const original = "a".repeat(40);
  const { api, writes } = fixture({ 500: outside }, {}, { [original]: [500] });
  expect(await thankStableRelease(api, "3.24.0", [
    `fix(button): round shape\n\n(cherry picked from commit ${original})`,
  ], Date.parse("2026-12-22T12:00:00Z"))).toEqual([500]);
  expect(writes).toEqual([
    ["POST", "issues/500/comments", { body: `${shippedMarker(500)}\n\n${shippedMessage("alice-contributor", "3.24.0")}` }],
  ]);
});

test("a release within a day of the merge replaces the landed comment with one shipped comment", async () => {
  const mergedAt = Date.parse(outside.merged_at);
  const released = mergedAt + 2 * 3_600_000;
  const landed = {
    500: [{
      id: 77,
      user: { login: "github-actions[bot]", type: "Bot" },
      body: `${landedMarker(500)}\n\n${landedMessage("alice-contributor", "next")}`,
      created_at: outside.merged_at,
    }],
  };
  const existing = fixture({ 500: outside }, landed);
  expect(await thankStableRelease(existing.api, "3.24.0", ["Merge pull request #500: work"], released)).toEqual([500]);
  expect(existing.writes).toEqual([
    ["PATCH", "issues/comments/77", {
      body: `${landedMarker(500)}\n${shippedMarker(500)}\n\n${shippedMessage("alice-contributor", "3.24.0")}`,
    }],
  ]);
  expect(existing.store[500]).toHaveLength(1);

  const early = fixture({ 500: outside });
  expect(await thankStableRelease(early.api, "3.24.0", ["Merge pull request #500: work"], released)).toEqual([500]);
  expect(early.writes).toEqual([
    ["POST", "issues/500/comments", {
      body: `${landedMarker(500)}\n${shippedMarker(500)}\n\n${shippedMessage("alice-contributor", "3.24.0")}`,
    }],
  ]);
  // The landing handler sees the landed marker in the shipped comment and stays quiet.
  expect(await thankLandedPull(early.api, outside)).toBe(false);
});

test("both stable release paths post the release comment with the needed job permissions", async () => {
  const { YAML } = Bun as unknown as { YAML: { parse(text: string): any } };
  const source = await Bun.file(".github/workflows/publish.yml").text();
  const workflow = YAML.parse(source);
  for (const job of ["github-release", "release-github"]) {
    expect(workflow.jobs[job].permissions).toEqual({
      contents: "write",
      issues: "write",
      "pull-requests": "read",
    });
  }
  expect(source).toContain('bun scripts/outside-thanks.ts release "${GITHUB_REF_NAME#v}"');
  expect(source).toContain('bun scripts/outside-thanks.ts release "$VERSION"');
});

async function releaseCliFixture(dryRun: boolean, revertKind?: "body" | "subject") {
  const cwd = mkdtempSync(join(tmpdir(), "outside-thanks-release-"));
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
  };
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
    if (!result.success) throw new Error(`git ${args[0]}: ${String(result.stderr)}`);
    return result.stdout.toString().trim();
  };
  const writes: { method: string; path: string; body: string }[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (request.method !== "GET") {
        const payload = await request.json() as { body: string };
        writes.push({ method: request.method, path: url.pathname, body: payload.body });
        return Response.json({});
      }
      if (url.pathname === "/repos/floor/material/pulls/500") {
        return Response.json({
          number: 500, merged: true, merged_at: "2026-12-20T10:00:00Z",
          merge_commit_sha: "d".repeat(40),
          user: { login: "alice-contributor", type: "User" }, author_association: "CONTRIBUTOR",
          title: "**@someone** markdown title",
          base: { ref: "next" },
        });
      }
      if (url.pathname === "/repos/floor/material/issues/500/comments") return Response.json([]);
      return Response.json({ message: "Not Found" }, { status: 404 });
    },
  });
  git("init", "--quiet");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  writeFileSync(join(cwd, "CHANGELOG.md"), "# Changelog\n\n[3.24.0]: https://github.com/floor/material/compare/v3.23.15...v3.24.0\n");
  git("add", "CHANGELOG.md");
  git("commit", "-m", "base");
  git("tag", "v3.23.15");
  writeFileSync(join(cwd, "note.txt"), "release\n");
  git("add", "note.txt");
  git("commit", "-m", "Merge pull request #500: outside work");
  const outsideCommit = git("rev-parse", "HEAD");
  if (revertKind) {
    writeFileSync(join(cwd, "note.txt"), "undo\n");
    git("add", "note.txt");
    if (revertKind === "subject") {
      git("commit", "-m", 'Revert "Merge pull request #500: outside work"');
    } else {
      git("commit", "-m", "fix: undo outside work", "-m", `This reverts commit ${outsideCommit}.`);
    }
  }
  const proc = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, "../../scripts/outside-thanks.ts"), "release", "3.24.0", ...(dryRun ? ["--dry-run"] : [])],
    {
      cwd,
      env: {
        ...env,
        GITHUB_TOKEN: "test-token",
        GITHUB_REPOSITORY: "floor/material",
        GITHUB_API_URL: `http://127.0.0.1:${server.port}`,
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return {
    cleanup() { server.stop(true); rmSync(cwd, { recursive: true, force: true }); },
    writes, stdout, stderr, exitCode,
  };
}

test("the release CLI reads the stable range and posts the release comment", async () => {
  const run = await releaseCliFixture(false);
  try {
    expect(run.exitCode, run.stderr).toBe(0);
    expect(run.writes).toEqual([{
      method: "POST",
      path: "/repos/floor/material/issues/500/comments",
      body: `${shippedMarker(500)}\n\n${shippedMessage("alice-contributor", "3.24.0")}`,
    }]);
    expect(run.writes[0]!.body).not.toContain("@someone");
  } finally {
    run.cleanup();
  }
});

test("the release CLI drops a pull request reverted with This reverts commit", async () => {
  const run = await releaseCliFixture(false, "body");
  try {
    expect(run.exitCode, run.stderr).toBe(0);
    expect(run.writes).toEqual([]);
    expect(run.stdout).toContain("0 comment(s)");
  } finally {
    run.cleanup();
  }
});

test("the release --dry-run prints the exact comment body and sends no write", async () => {
  const run = await releaseCliFixture(true);
  try {
    expect(run.exitCode, run.stderr).toBe(0);
    expect(run.writes).toEqual([]);
    expect(run.stdout).toContain(`POST issues/500/comments\n${shippedMarker(500)}\n\n${shippedMessage("alice-contributor", "3.24.0")}`);
  } finally {
    run.cleanup();
  }
});
