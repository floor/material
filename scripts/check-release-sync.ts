#!/usr/bin/env bun
// Fails when the newest stable v* release tag is not an ancestor of the
// checked commit (HEAD by default). Keeps `next` synced with `main` after a
// release so `git describe` and size baselines compare against the latest
// published version.
//
//   bun run release-sync:check [ref]

export const STABLE_TAG_PATTERN = /^v\d+\.\d+\.\d+$/;

const runGit = (args: string[], cwd?: string) =>
  Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });

export function latestStableTag(cwd?: string): string | null {
  const res = runGit(["tag", "--list", "v*", "--sort=-v:refname"], cwd);
  if (res.exitCode !== 0) {
    throw new Error(`git tag failed: ${res.stderr.toString().trim()}`);
  }
  const tags = res.stdout
    .toString()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((tag) => STABLE_TAG_PATTERN.test(tag));
  return tags[0] ?? null;
}

export interface ReleaseSyncResult {
  ok: boolean;
  tag: string | null;
  ref: string;
  message: string;
}

export function checkReleaseSync(ref = "HEAD", cwd?: string): ReleaseSyncResult {
  const tag = latestStableTag(cwd);
  if (!tag) {
    return {
      ok: false,
      tag: null,
      ref,
      message: "release-sync:check: no stable v* release tag found in repository",
    };
  }
  const res = runGit(["merge-base", "--is-ancestor", tag, ref], cwd);
  if (res.exitCode === 0) {
    return {
      ok: true,
      tag,
      ref,
      message: `release-sync:check: ${tag} is an ancestor of ${ref}`,
    };
  }
  if (res.exitCode === 1) {
    return {
      ok: false,
      tag,
      ref,
      message: `release-sync:check: ${tag} is not an ancestor of ${ref}; merge main into next so the latest release tag is reachable`,
    };
  }
  const detail = res.stderr.toString().trim() || `exit ${res.exitCode}`;
  return {
    ok: false,
    tag,
    ref,
    message: `release-sync:check: failed to check ancestry of ${tag} in ${ref} (${detail})`,
  };
}

if (import.meta.main) {
  const ref = process.argv[2] ?? "HEAD";
  const result = checkReleaseSync(ref);
  if (!result.ok) {
    console.error(result.message);
    process.exit(1);
  }
  console.log(result.message);
}
