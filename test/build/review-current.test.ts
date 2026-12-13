// test/build/review-current.test.ts
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  authorLabs, cleanMerge, git, mergeBase, patchId, parseSignature, reportReview, type ReviewRecord,
} from "../../scripts/review-current";

import { eventSubject } from "../../scripts/check-review-current";

let repo: string;
let base: string;
const author = "Agent: GPT Sol 6.2 · builder";
const reviewer = "Agent: Gemini 4 Hydrogen · reviewer";
const write = (path: string, value: string | Uint8Array) => {
  const full = join(repo, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, value);
};
const run = (...args: string[]) => git(repo, args);
const commit = (text: string, agent = author) => {
  run("add", "-A");
  run("commit", "--allow-empty", "-m", text, "-m", agent);
  return run("rev-parse", "HEAD");
};

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "review-current-"));
  run("init", "--initial-branch=target");
  run("config", "user.name", "Fixture");
  run("config", "user.email", "fixture@example.test");
  write("code.txt", "a\nb\nc\nd\n");
  write("image.bin", Uint8Array.from([0, 1, 2]));
  base = commit("base", "");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

test("patch identity survives line shifts and a clean catch-up, but signs whitespace", () => {
  run("checkout", "-b", "topic");
  write("code.txt", "a\nb\nchanged\nd\n");
  const reviewed = commit("edit");
  const signed = patchId(repo, base, reviewed);

  run("checkout", "target");
  write("code.txt", "upstream\na\nb\nc\nd\n");
  const target = commit("upstream");
  run("checkout", "topic");
  run("merge", "--no-edit", "target");
  const levelled = run("rev-parse", "HEAD");
  expect(mergeBase(repo, target, levelled)).toBe(target);
  expect(patchId(repo, target, levelled)).toBe(signed);
  expect([...authorLabs(repo, author, target, levelled)]).toEqual(["OpenAI"]);

  run("checkout", "-b", "rebased", target);
  write("code.txt", "upstream\na\nb\nchanged\nd\n");
  expect(patchId(repo, target, commit("same change after rebase"))).toBe(signed);
  write("code.txt", "upstream\na\nb\nchanged \nd\n");
  expect(patchId(repo, target, commit("whitespace"))).not.toBe(signed);
});

test("mode, binary edits, fixture pins, unknown and nested records are signed", () => {
  run("update-index", "--chmod=+x", "code.txt");
  run("commit", "-m", "mode");
  const mode = run("rev-parse", "HEAD");
  expect(patchId(repo, base, mode)).not.toBe("empty");
  write("image.bin", Uint8Array.from([0, 4, 5]));
  const bytes = commit("binary");
  write("image.bin", Uint8Array.from([0, 4, 6]));
  expect(patchId(repo, mode, commit("other binary"))).not.toBe(patchId(repo, mode, bytes));
  for (const path of ["scripts/fixtures/root-exports.json", "conformance/matrix/future.json", "conformance/matrix/nested/button.json"]) {
    write(path, "{}");
    const parent = run("rev-parse", "HEAD");
    expect(patchId(repo, parent, commit(path))).not.toBe("empty");
  }
});

test("generated-only matrix changes have the explicit empty marker", () => {
  write("conformance/matrix/button.json", "{}");
  write("conformance/matrix/index.json", '{"measured":"a"}');
  expect(patchId(repo, base, commit("matrix"))).toBe("empty");
});

const record = (body: string, overrides: Partial<ReviewRecord> = {}): ReviewRecord => ({
  source: "comment", id: 1, body, association: "OWNER", login: "fixture", userType: "User", permission: "write", ...overrides,
});

test("only eligible comment and COMMENTED review signatures with exact lines are accepted", () => {
  const digest = "a".repeat(40);
  const body = `Review-Patch: v1 ${digest}\n${reviewer}`;
  expect(parseSignature(record(body))?.patch).toBe(digest);
  expect(parseSignature(record(body, { source: "review", state: "COMMENTED", commit: digest }))?.head).toBe(digest);
  expect(parseSignature(record(body, { source: "review", state: "APPROVED", commit: digest }))).toBeNull();
  expect(parseSignature(record(body, { source: "review", state: "DISMISSED", commit: digest }))).toBeNull();
  expect(parseSignature(record(body, { association: "CONTRIBUTOR" }))).toBeNull();
  expect(parseSignature(record(body, { userType: "Bot" }))).toBeNull();
  expect(parseSignature(record(body, { permission: "read" }))).toBeNull();
  expect(parseSignature(record(body, { id: 0 }))).toBeNull();
  expect(parseSignature(record(body.replace("v1", "v2")))).toBeNull();
  expect(parseSignature(record(`${body}\nReview-Patch: v1 empty`))).toBeNull();
  expect(parseSignature(record(`\`\`\`\n${body}\n\`\`\`\n${reviewer}`))).toBeNull();
  expect(parseSignature(record(body.replace(reviewer, "Agent: Gemini GPT · reviewer")))).toBeNull();
});

test("a missing or conflicting Agent declaration is unverifiable", () => {
  const head = commit("missing author trailer", "no agent here");
  expect(() => authorLabs(repo, author, base, head)).toThrow(head);
  expect(() => authorLabs(repo, "summary without agent", base, head)).toThrow("PR body");
  expect(() => authorLabs(repo, `Agent: Claude · builder\n${author}`, base, head)).toThrow("PR body");
});

test("Agent lines verify with or without an effort segment, and a malformed one does not", () => {
  const withEffort = commit("author with effort", "Agent: GPT Sol 6.2 · medium · builder");
  // Both documented forms: "Model · role" and "Model · effort · role".
  expect(authorLabs(repo, "Agent: Claude Opus 5.5 · orchestrator", base, withEffort))
    .toEqual(new Set(["Anthropic", "OpenAI"]));
  expect(authorLabs(repo, "Agent: Claude Opus 5.5 · high · orchestrator", base, withEffort))
    .toEqual(new Set(["Anthropic", "OpenAI"]));
  const digest = "b".repeat(40);
  const sign = (agent: string) => record(`Review-Patch: v1 ${digest}\n${agent}`);
  expect(parseSignature(sign("Agent: DeepSeek V4.1 Flash · implementer"))?.lab).toBe("DeepSeek");
  expect(parseSignature(sign("Agent: DeepSeek V4.1 Flash · max · implementer"))?.lab).toBe("DeepSeek");
  expect(parseSignature(sign("Agent: Gemini Neon 4 · low · reviewer"))?.lab).toBe("Google");
  // Malformed: an empty segment, four segments, a missing role, and a mixed family.
  expect(parseSignature(sign("Agent: Claude Opus 5.5 · · orchestrator"))).toBeNull();
  expect(parseSignature(sign("Agent: Claude Opus 5.5 · high · builder · extra"))).toBeNull();
  expect(parseSignature(sign("Agent: Claude Opus 5.5 ·"))).toBeNull();
  expect(parseSignature(sign("Agent: Gemini GPT · high · reviewer"))).toBeNull();
});

test("every author lab counts and an eligible distinct lab can sign the same account", () => {
  commit("first author");
  const head = commit("second author", "Agent: Gemini 4 · builder");
  const patch = patchId(repo, base, head);
  const sign = (agent: string) => record(`Review-Patch: v1 ${patch}\n${agent}`);
  const result = (records: ReviewRecord[]) => reportReview(repo, { target: base, head, body: author, records });
  expect(result([sign(reviewer)]).verdict).toBe("unverifiable");
  expect(result([sign(reviewer), sign("**Agent:** deepseek-v4 · reviewer")]).verdict).toBe("pass");
});

test("the report distinguishes a clean, stale and unverifiable review", () => {
  write("code.txt", "before\n");
  const reviewed = commit("reviewed");
  const patch = patchId(repo, base, reviewed);
  const proof = record(`Review-Patch: v1 ${patch} ${reviewed} ${base}\n${reviewer}`);
  const result = (head: string, records: ReviewRecord[]) => reportReview(repo, { target: base, head, body: author, records });
  expect(result(reviewed, [proof]).verdict).toBe("pass");
  write("code.txt", "after\n");
  const changed = commit("changed");
  const stale = result(changed, [proof]);
  expect(stale.verdict).toBe("fail");
  expect(stale.text).toContain(`The eligible reviewer signed \`${patch}\` under policy \`v1\`.`);
  expect(result(changed, [record("Review-Patch: v1 broken")]).verdict).toBe("unverifiable");
  expect(result(changed, []).verdict).toBe("fail");
});

test("a queue commit must have the expected parents and clean tree", () => {
  run("checkout", "-b", "topic");
  write("code.txt", "topic\n");
  const head = commit("topic");
  run("checkout", "target");
  write("else.txt", "target\n");
  const target = commit("target");
  run("merge", "--no-ff", "--no-edit", "topic");
  const queue = run("rev-parse", "HEAD");
  expect(cleanMerge(repo, queue, target, head)).toBe(true);
  expect(cleanMerge(repo, queue, base, head)).toBe(false);
  expect(cleanMerge(repo, queue, head, target)).toBe(false);
  const altered = run("commit-tree", run("show", "-s", "--format=%T", head), "-p", target, "-p", head, "-m", "altered merge");
  expect(cleanMerge(repo, altered, target, head)).toBe(false);
});

test("conflict resolutions without an Agent trailer are unverifiable", () => {
  run("checkout", "-b", "topic");
  write("code.txt", "topic\n");
  commit("topic");
  run("checkout", "target");
  write("code.txt", "target\n");
  const target = commit("target");
  run("checkout", "topic");
  expect(() => run("merge", "--no-edit", "target")).toThrow();
  write("code.txt", "resolved\n");
  const resolved = commit("resolve conflict", "");
  expect(() => authorLabs(repo, author, target, resolved)).toThrow(resolved);
});

test("qualified receipts are recomputed and a short COMMENTED review survives clean catch-up", () => {
  run("checkout", "-b", "topic");
  write("code.txt", "topic\n");
  const head = commit("topic");
  const digest = patchId(repo, base, head);
  run("checkout", "target");
  write("upstream.txt", "another change\n");
  const target = commit("upstream");
  run("checkout", "topic");
  run("merge", "--no-edit", "target");
  const levelled = run("rev-parse", "HEAD");
  const short = record(`Review-Patch: v1 ${digest}\n${reviewer}`, { source: "review", state: "COMMENTED", commit: head });
  const result = (records: ReviewRecord[]) => reportReview(repo, { target, head: levelled, body: author, records });
  expect(result([short]).verdict).toBe("pass");
  const wrongBase = record(`Review-Patch: v1 ${digest} ${head} ${target}\n${reviewer}`);
  expect(result([wrongBase]).verdict).toBe("unverifiable");
  expect(result([]).verdict).toBe("fail");
});

test("the queue event binds its PR number and target branch", () => {
  const group = {
    base_ref: "refs/heads/release/next", base_sha: base, head_sha: "b".repeat(40),
    head_ref: `refs/heads/gh-readonly-queue/release/next/pr-123-${base}`,
  };
  expect(eventSubject({ merge_group: group }, "merge_group")).toEqual({
    number: 123, target: base, targetRef: "release/next", queue: group.head_sha,
  });
  expect(eventSubject({ merge_group: { ...group, head_ref: group.head_ref.slice(0, -41) } }, "merge_group").number).toBe(123);
  expect(() => eventSubject({ merge_group: { ...group, head_ref: group.head_ref.replace("release/next", "other") } }, "merge_group")).toThrow("Refresh the queue entry");
});

test("the job prints its verdict, writes the step summary and exits successfully in report-only mode", async () => {
  run("checkout", "-b", "topic");
  write("code.txt", "reviewed\n");
  const original = commit("reviewed");
  const digest = patchId(repo, base, original);
  write("code.txt", "changed\n");
  const changed = commit("changed");
  run("checkout", "--detach", base);

  const pull = { number: 42, base: { ref: "target", sha: base, repo: { full_name: "example/project" } }, head: { sha: original }, body: author };
  const signedBody = `Review-Patch: v1 ${digest} ${original} ${base}
${reviewer}`;
  let reviewBody = signedBody;
  const unexpectedText = "UnexpectedIdentity";
  let malformedResponse = false;
  let listedReviews = 0;
  let listedComments = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      if (path === "/repos/example/project/pulls/42") return malformedResponse ? new Response(unexpectedText) : Response.json(pull);
      if (path.endsWith("/reviews")) {
        listedReviews++;
        return Response.json([{ id: 8, body: reviewBody, author_association: "OWNER", user: { login: "fixture", type: "User" }, state: "COMMENTED", commit_id: original }]);
      }
      if (path.endsWith("/comments")) {
        listedComments++;
        return Response.json([]);
      }
      if (path.endsWith("/collaborators/fixture/permission")) return Response.json({ permission: "write" });
      return new Response(null, { status: 404 });
    },
  });
  try {
    for (const [head, body, verdict, malformed = false] of [
      [original, signedBody, "pass"],
      [changed, signedBody, "fail"],
      [changed, "Review-Patch: v1 broken", "unverifiable"],
      [changed, signedBody, "unverifiable", true],
    ] as const) {
      pull.head.sha = head;
      reviewBody = body;
      malformedResponse = malformed;
      const eventPath = join(repo, "event.json");
      const summaryPath = join(repo, "summary.md");
      writeFileSync(eventPath, JSON.stringify({ pull_request: pull }));
      writeFileSync(summaryPath, "");
      const child = Bun.spawn([process.execPath, "run", resolve("scripts/check-review-current.ts")], {
        cwd: repo,
        env: {
          ...process.env, GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath,
          GITHUB_REPOSITORY: "example/project", GITHUB_API_URL: server.url.origin,
          GITHUB_STEP_SUMMARY: summaryPath, GH_TOKEN: "fixture-token",
        },
        stdout: "pipe", stderr: "pipe",
      });
      const output = await new Response(child.stdout).text();
      expect(await child.exited).toBe(0);
      const summary = await Bun.file(summaryPath).text();
      expect(summary).toStartWith(`## Review current: ${verdict}\n`);
      expect(output).toContain(summary);
      expect(output).not.toContain(unexpectedText);
      if (malformed) expect(summary).toContain("The GitHub API returned invalid review metadata.");
      if (process.env.REVIEW_CURRENT_FIXTURE_REPORTS === "1") console.log(summary);
    }
    expect(listedReviews).toBe(3);
    expect(listedComments).toBe(3);
  } finally {
    server.stop(true);
  }
});
