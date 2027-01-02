// test/build/outside-credit.test.ts
import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  handlesFromCommitAuthors,
  isOutsideCommitHandle,
  loginFromNoreply,
  missingCreditHandles,
  outsideCreditErrors,
  type CommitRecord,
} from "../../scripts/outside-credit";

test("GitHub noreply emails name the commit author handle; bot and team handles stay out", () => {
  expect(loginFromNoreply("4602056+jay23606@users.noreply.github.com")).toBe("jay23606");
  expect(loginFromNoreply("jay23606@users.noreply.github.com")).toBe("jay23606");
  expect(loginFromNoreply("4602056+jay23606@Users.NoReply.GitHub.com")).toBe("jay23606");
  expect(loginFromNoreply("alice@example.com")).toBeNull();
  expect(loginFromNoreply(null)).toBeNull();
  expect(isOutsideCommitHandle("jay23606")).toBe(true);
  expect(isOutsideCommitHandle("alice-contributor", "User")).toBe(true);
  expect(isOutsideCommitHandle("floor")).toBe(false);
  expect(isOutsideCommitHandle("drjonze")).toBe(false);
  expect(isOutsideCommitHandle("dependabot[bot]", "Bot")).toBe(false);
  expect(isOutsideCommitHandle("github-actions[bot]")).toBe(false);
  expect(isOutsideCommitHandle("bad login")).toBe(false);
});

test("a confirmed author address takes precedence over its unrelated GitHub login", async () => {
  const address = "pr-ai@users.noreply.github.com";
  expect(loginFromNoreply(address)).toBe("jay23606");
  expect(loginFromNoreply("PR-AI@Users.NoReply.GitHub.com")).toBe("jay23606");
  expect(loginFromNoreply("other@users.noreply.github.com")).toBe("other");
  expect(loginFromNoreply("123+pr-ai@users.noreply.github.com")).toBe("pr-ai");
  const handles = await handlesFromCommitAuthors(
    [address, address.toUpperCase()].map((email, index) => ({ sha: String(index + 1).repeat(40), email })),
    async () => { throw new Error("Noreply addresses need no API lookup"); },
  );
  expect(handles).toEqual(["jay23606"]);
  expect(outsideCreditErrors("### Fixed\n\n- @pr-ai", "3.24.0", handles)).toEqual([
    "outside credit: release 3.24.0: changelog section must name @jay23606",
  ]);
  expect(outsideCreditErrors("### Fixed\n\n- @jay23606", "3.24.0", handles)).toEqual([]);
});

test("credit is keyed on commit authors, resolving non-noreply emails once per email and honoring promoted contributors", async () => {
  const outsideSha = "a".repeat(40);
  const floorSha = "b".repeat(40);
  const jaySha = "c".repeat(40);
  const gitAuthorSha = "d".repeat(40);
  const commits: CommitRecord[] = [
    { sha: jaySha, email: "4602056+jay23606@users.noreply.github.com", name: "jay23606" },
    { sha: jaySha, email: "4602056+jay23606@users.noreply.github.com", name: "jay23606" },
    { sha: floorSha, email: "187733+floor@users.noreply.github.com", name: "floor" },
    { sha: outsideSha, email: "alice@example.com", name: "Alice" },
    { sha: outsideSha, email: "ALICE@example.com", name: "Alice" },
    { sha: floorSha, email: "admin@floor.io", name: "Floor" },
    { sha: gitAuthorSha, email: "someone@example.org", name: "Someone" },
  ];
  const calls: string[] = [];
  const read = async (sha: string) => {
    calls.push(sha);
    if (sha === outsideSha) return { login: "alice-contributor", type: "User" };
    if (sha === floorSha) return { login: "floor", type: "User" };
    return { login: "promoted-contributor", type: "User" };
  };
  expect(await handlesFromCommitAuthors(commits, read)).toEqual([
    "alice-contributor",
    "jay23606",
    "promoted-contributor",
  ]);
  expect(calls.sort()).toEqual([outsideSha, floorSha, gitAuthorSha].sort());
});

test("the changelog section must mention every outside commit author handle exactly as a mention", () => {
  const section = "### Fixed\n- **Button**: [@jay23606](https://github.com/jay23606) fixed the shape. (#500)";
  expect(missingCreditHandles(section, ["jay23606"])).toEqual([]);
  expect(missingCreditHandles("\n- **Button**: @JAY23606 fixed it.", ["jay23606"])).toEqual([]);
  expect(missingCreditHandles("- @jay23606x fixed it.", ["jay23606"])).toEqual(["jay23606"]);
  expect(outsideCreditErrors(section, "3.24.0", ["jay23606", "alice-contributor"])).toEqual([
    "outside credit: release 3.24.0: changelog section must name @alice-contributor",
  ]);
  expect(outsideCreditErrors(section, "3.24.0", ["jay23606"])).toEqual([]);
});

test("a release pull request fails when an outside commit author is missing from its changelog section", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "outside-credit-cli-"));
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
  const commit = (files: Record<string, string>, message: string, author?: { name: string; email: string }) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), content);
    }
    git("add", "--all");
    const commitEnv = author
      ? { ...env, GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email }
      : env;
    const result = Bun.spawnSync(["git", "commit", "-m", message], { cwd, env: commitEnv, stdout: "pipe", stderr: "pipe" });
    if (!result.success) throw new Error(`git commit: ${String(result.stderr)}`);
    return git("rev-parse", "HEAD");
  };
  let aliceSha = "";
  const requestedCommits: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      const match = /^\/repos\/floor\/material\/commits\/([0-9a-f]{40})$/.exec(url.pathname);
      if (match) {
        requestedCommits.push(match[1]!);
        if (match[1] === aliceSha) {
          return Response.json({ sha: aliceSha, author: { login: "alice-contributor", type: "User" } });
        }
        return Response.json({ sha: match[1], author: { login: "floor", type: "User" } });
      }
      return Response.json({ message: "Not Found" }, { status: 404 });
    },
  });
  try {
    git("init", "--quiet");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    const base = commit({ "package.json": '{"name":"material","version":"3.23.15"}\n', "CHANGELOG.md": "# Changelog\n\n[Unreleased]: https://github.com/floor/material/compare/v3.23.15...HEAD\n" }, "base");
    git("tag", "v3.23.15");
    // Cherry-picked/carried work keeps the contributor as commit author.
    commit({ "src/button.ts": "export const button = 1;\n" }, "fix(button): round shape (#500)", {
      name: "jay23606",
      email: "4602056+jay23606@users.noreply.github.com",
    });
    aliceSha = commit({ "src/carousel.ts": "export const carousel = 1;\n" }, "fix(carousel): slide image", {
      name: "Alice",
      email: "alice@example.com",
    });
    commit({ "src/menu.ts": "export const menu = 1;\n" }, "fix(menu): team change");
    const changelog = (credit: boolean) => [
      "# Changelog",
      "",
      "## [3.24.0] - 2026-12-28",
      "",
      "### Fixed",
      "",
      `- **Button**: [@jay23606](https://github.com/jay23606) fixed the round shape. (#500)${credit ? " [@alice-contributor](https://github.com/alice-contributor) fixed the carousel slide image." : ""}`,
      "",
      "[Unreleased]: https://github.com/floor/material/compare/v3.24.0...HEAD",
      "[3.24.0]: https://github.com/floor/material/compare/v3.23.15...v3.24.0",
      "",
    ].join("\n");
    const check = async (head: string, branch: string, baseRef = "main") => {
      const proc = Bun.spawn(
        [process.execPath, resolve(import.meta.dir, "../../scripts/changelog-fragments.ts"), "check"],
        {
          cwd,
          env: {
            ...env,
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_HEAD_REF: branch,
            CHANGELOG_BASE: base,
            CHANGELOG_BASE_REF: baseRef,
            CHANGELOG_HEAD: head,
            CHANGELOG_PR_BODY: "",
            GITHUB_REPOSITORY: "floor/material",
            GITHUB_API_URL: `http://127.0.0.1:${server.port}`,
            GITHUB_TOKEN: "test-token",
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
      return { stdout, stderr, exitCode };
    };
    const missing = commit({
      "package.json": '{"name":"material","version":"3.24.0"}\n',
      "CHANGELOG.md": changelog(false),
    }, "release: 3.24.0", { name: "floor", email: "187733+floor@users.noreply.github.com" });
    const failed = await check(missing, "release/3.24.0");
    expect(failed.exitCode, failed.stderr + failed.stdout).toBe(1);
    expect(failed.stderr).toContain("outside credit: release 3.24.0: changelog section must name @alice-contributor");
    expect(failed.stderr).not.toContain("jay23606");
    expect(failed.stderr).not.toContain("@floor");
    // A next -> main promotion release pull request has the same check.
    const promoted = await check(missing, "next", "main");
    expect(promoted.exitCode).toBe(1);
    expect(promoted.stderr).toContain("@alice-contributor");
    // A non-release pull request never runs the release-credit rule.
    const ordinary = await check(missing, "feat/ordinary", "next");
    expect(ordinary.stderr).not.toContain("outside credit:");
    const credited = commit({
      "CHANGELOG.md": changelog(true),
    }, "credit the carousel fix", { name: "floor", email: "187733+floor@users.noreply.github.com" });
    expect((await check(credited, "release/3.24.0")).exitCode).toBe(0);
    // The non-noreply commit author was resolved through the commit API.
    expect(requestedCommits).toContain(aliceSha);
  } finally {
    server.stop(true);
    rmSync(cwd, { recursive: true, force: true });
  }
});
