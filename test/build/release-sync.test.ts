// test/build/release-sync.test.ts
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkReleaseSync, latestStableTag, STABLE_TAG_PATTERN } from "../../scripts/check-release-sync";

const git = (cwd: string, ...args: string[]) => {
  const res = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (res.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${res.stderr.toString().trim()}`);
  }
  return res.stdout.toString().trim();
};

const initRepo = async () => {
  const dir = await mkdtemp(join(tmpdir(), "release-sync-"));
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.com");
  await writeFile(join(dir, "file.txt"), "base\n");
  git(dir, "add", "file.txt");
  git(dir, "commit", "-m", "base");
  git(dir, "tag", "v3.17.4");
  return dir;
};

describe("release-sync:check", () => {
  test("matches only stable vX.Y.Z tags", () => {
    expect(STABLE_TAG_PATTERN.test("v3.18.0")).toBe(true);
    expect(STABLE_TAG_PATTERN.test("v3.18.0-next.1")).toBe(false);
    expect(STABLE_TAG_PATTERN.test("v3.18.0-rc.0")).toBe(false);
    expect(STABLE_TAG_PATTERN.test("3.18.0")).toBe(false);
  });

  test("fails naming the newest stable tag when it is not an ancestor, and passes after merge", async () => {
    const dir = await initRepo();
    try {
      // Create a next branch before the v3.18.0 release on main
      git(dir, "checkout", "-b", "next");
      await writeFile(join(dir, "next.txt"), "work\n");
      git(dir, "add", "next.txt");
      git(dir, "commit", "-m", "next work");

      // Release v3.18.0 on main (plus a higher-sorting prerelease tag that must be ignored)
      git(dir, "checkout", "main");
      await writeFile(join(dir, "release.txt"), "3.18.0\n");
      git(dir, "add", "release.txt");
      git(dir, "commit", "-m", "release 3.18.0");
      git(dir, "tag", "v3.18.0");
      git(dir, "tag", "v3.19.0-next.0");

      git(dir, "checkout", "next");
      expect(latestStableTag(dir)).toBe("v3.18.0");

      const red = checkReleaseSync("HEAD", dir);
      expect(red.ok).toBe(false);
      expect(red.tag).toBe("v3.18.0");
      expect(red.message).toContain("v3.18.0");

      // Merge main into next -> now v3.18.0 is an ancestor of HEAD
      git(dir, "merge", "--no-ff", "main", "-m", "sync main into next");
      const green = checkReleaseSync("HEAD", dir);
      expect(green.ok).toBe(true);
      expect(green.tag).toBe("v3.18.0");
      expect(green.message).toBe("release-sync:check: v3.18.0 is an ancestor of HEAD");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
