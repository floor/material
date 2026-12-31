import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

export const resolutionPath = "scripts/release/forward-merge-resolutions.json";
const oid = /^[0-9a-f]{40}$/;
const pathPattern = /^[\w.-]+(?:\/[\w.-]+)*$/;
const testFile = /^test\/[\w./-]+\.test\.ts$/;
const checkName = /^[a-zA-Z0-9][\w-]*:check(?::[\w-]+)*$/;
const validPath = (path: string) => pathPattern.test(path) && !path.split("/").some(part =>
  part === "." || part === ".." || part.toLowerCase() === ".git");

type Resolution = {
  path: string;
  mode: string;
  base: string;
  next: string;
  release: string;
  tests: string[];
};

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim());
  return result.stdout.toString();
}

function entry(cwd: string, ref: string, path: string) {
  const raw = git(cwd, "ls-tree", "-z", ref, "--", path);
  const match = /^(100644|100755) blob ([a-f0-9]{40})\t([^\0]+)\0$/.exec(raw);
  if (!match || match[3] !== path) throw new Error(`Expected a regular file at ${ref}:${path}`);
  return { mode: match[1]!, blob: match[2]! };
}

function commonBase(cwd: string, next: string, release: string): string {
  const base = git(cwd, "merge-base", "--all", next, release).trim();
  if (!oid.test(base)) throw new Error("Expected one common base");
  return base;
}

function describe(cwd: string, base: string, next: string, release: string, path: string, tests: string[]): Resolution {
  if (!validPath(path) || path === resolutionPath) throw new Error(`Invalid resolution path: ${path}`);
  const original = entry(cwd, base, path);
  const ours = entry(cwd, next, path);
  const theirs = entry(cwd, release, path);
  if (original.mode !== ours.mode || ours.mode !== theirs.mode) throw new Error(`Mode changed: ${path}`);
  if (!tests.length) throw new Error(`Missing release test: ${path}`);
  const scripts = JSON.parse(git(cwd, "show", release + ":package.json")).scripts;
  for (const test of tests) {
    if (validPath(test) && testFile.test(test)) entry(cwd, release, test);
    else if (!checkName.test(test) || typeof scripts?.[test] !== "string" || !scripts[test].trim()) {
      throw new Error(`Unknown release check: ${test}`);
    }
  }
  return { path, mode: original.mode, base: original.blob, next: ours.blob, release: theirs.blob, tests };
}

/** The record is read from the release commit, never from the working copy. */
export function reviewedResolutions(cwd: string, main: string, version: string, conflicts: readonly string[]) {
  const released = git(cwd, "ls-tree", main, "--", resolutionPath);
  const next = git(cwd, "ls-tree", "HEAD", "--", resolutionPath);
  if (!released && !next) return { reviewed: [], consume: false };
  const base = commonBase(cwd, "HEAD", main);
  const previous = git(cwd, "ls-tree", base, "--", resolutionPath);
  if (next && next !== previous) throw new Error("Resolution record changed on next");
  // Main keeps the previous record after next consumes it. Only a new or changed record can authorize a resolution.
  if (!released || released === previous) return { reviewed: [], consume: !!next && !!released };
  const current = entry(cwd, main, resolutionPath);
  if (previous && !next) {
    const old = entry(cwd, base, resolutionPath);
    const stages = git(cwd, "ls-files", "-u", "-z", "--", resolutionPath);
    const expected = `${old.mode} ${old.blob} 1\t${resolutionPath}\0` +
      `${current.mode} ${current.blob} 3\t${resolutionPath}\0`;
    if (stages !== expected) throw new Error("Expected a modify/delete conflict on the previous record");
  }
  const record = JSON.parse(git(cwd, "show", main + ":" + resolutionPath));
  if (record.version !== version || JSON.parse(git(cwd, "show", main + ":package.json")).version !== version ||
      !Array.isArray(record.resolutions) || !record.resolutions.length) {
    throw new Error("Invalid forward-merge release or empty record");
  }
  const seen = new Set<string>();
  const reviewed = record.resolutions.map((item: Resolution) => {
    if (typeof item.path !== "string" || !conflicts.includes(item.path) || seen.has(item.path) || !Array.isArray(item.tests) ||
        item.tests.some(test => typeof test !== "string")) throw new Error(`Unexpected resolution: ${item.path}`);
    seen.add(item.path);
    const expected = describe(cwd, base, "HEAD", main, item.path, item.tests);
    const stages = git(cwd, "ls-files", "-u", "-z", "--", item.path);
    const required = [expected.base, expected.next, expected.release].map((blob, i) =>
      `${expected.mode} ${blob} ${i + 1}\t${item.path}\0`).join("");
    if (stages !== required || item.mode !== expected.mode || item.base !== expected.base ||
        item.next !== expected.next || item.release !== expected.release) {
      throw new Error(`Stale resolution: ${item.path}`);
    }
    return expected;
  });
  return { reviewed, consume: true };
}

/** Keep every released test line. Next may add cases of its own to the same file. */
export function reviewedChecks(cwd: string, main: string, resolutions: readonly Resolution[]): string[][] {
  const checks = [...new Set(resolutions.flatMap(item => item.tests))];
  return checks.map(test => {
    if (testFile.test(test)) {
      const { mode } = entry(cwd, main, test);
      const staged = git(cwd, "ls-files", "--stage", "-z", "--", test);
      const changes = git(cwd, "diff", "--cached", "--no-ext-diff", "--no-textconv", "--numstat", main, "--", test);
      if (!staged.startsWith(mode + " ") || !staged.endsWith(" 0\t" + test + "\0") ||
          (changes && !/^\d+\t0\t/.test(changes))) {
        throw new Error(`Missing or changed release test: ${test}`);
      }
      return ["test", "--isolate", test];
    }
    const released = JSON.parse(git(cwd, "show", main + ":package.json")).scripts;
    const merged = JSON.parse(git(cwd, "show", ":package.json")).scripts;
    if (released[test] !== merged?.[test]) throw new Error(`Missing or changed release check: ${test}`);
    return ["run", test];
  });
}

/** Run at the release head: --next SHA --file PATH --test NAME [--test NAME] [--file PATH ...]. */
export async function writeResolutions(cwd: string, next: string, files: { path: string; tests: string[] }[]) {
  if (!oid.test(next) || !files.length || new Set(files.map(file => file.path)).size !== files.length) {
    throw new Error("Expected a full next SHA and distinct resolution paths");
  }
  const release = git(cwd, "rev-parse", "HEAD").trim();
  const version = JSON.parse(git(cwd, "show", release + ":package.json")).version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Expected a stable release");
  const base = commonBase(cwd, next, release);
  const preview = Bun.spawnSync(["git", "merge-tree", "--write-tree", "--name-only", "--no-messages", next, release], { cwd });
  if (preview.exitCode !== 1) throw new Error("Expected a conflicting merge");
  const conflicts = preview.stdout.toString().trimEnd().split("\n").slice(1);
  const resolutions = files.map(({ path, tests }) => {
    if (!conflicts.includes(path)) throw new Error(`No conflict at ${path}`);
    const item = describe(cwd, base, next, release, path, tests);
    for (const ref of [release, next]) {
      console.log(`\n${path}: ${base} to ${ref}`);
      process.stdout.write(git(cwd, "diff", "--no-ext-diff", "--no-textconv", "--full-index", base, ref, "--", path));
    }
    return item;
  });
  await writeFile(join(cwd, resolutionPath), JSON.stringify({ version, resolutions }, null, 2) + "\n");
}

if (import.meta.main) {
  const { values, tokens } = parseArgs({ options: {
    next: { type: "string" }, file: { type: "string", multiple: true }, test: { type: "string", multiple: true },
  }, tokens: true });
  const files: { path: string; tests: string[] }[] = [];
  for (const token of tokens) {
    if (token.kind !== "option" || !token.value) throw new Error("Expected named options");
    if (token.name === "file") files.push({ path: token.value, tests: [] });
    if (token.name === "test") {
      if (!files.length) throw new Error("Specify --file before --test");
      files.at(-1)!.tests.push(token.value);
    }
  }
  await writeResolutions(process.cwd(), values.next ?? "", files);
}
