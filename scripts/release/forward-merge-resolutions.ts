import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

export const resolutionPath = "scripts/release/forward-merge-resolutions.json";
const overlaps = new Set(["README.md", "scripts/ci-checks.ts"]);

export function staysForForwardMerge(file: string): boolean {
  return file === "package.json" || file === "SIZES.md" ||
    file === "scripts/fixtures/sass-config-baseline.json" || /^conformance\/matrix\/[^/]+\.json$/.test(file);
}

export function needsResolution(file: string): boolean {
  return file !== resolutionPath && !overlaps.has(file) && !staysForForwardMerge(file);
}
const ruleFiles = [
  "scripts/release/forward-merge.ts", "scripts/release/forward-merge-overlap.ts",
  "scripts/release/forward-merge-resolutions.ts", "scripts/changelog-fragments.ts",
];
const oid = /^[0-9a-f]{40}$/;
const pathPattern = /^[\w.-]+(?:\/[\w.-]+)*$/;
const testFile = /^test\/[\w./-]+\.test\.ts$/;
const validPath = (path: string) => pathPattern.test(path) && !path.split("/").some(part =>
  part === "." || part === ".." || part.toLowerCase() === ".git");

type TestPin = { path: string; mode: string; next: string; release: string; merged: string };
type Resolution = {
  path: string;
  mode: string;
  base: string;
  next: string;
  release: string;
  tests: TestPin[];
};

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", "--literal-pathspecs", ...args], { cwd });
  if (result.exitCode !== 0) throw new Error(String(result.stderr ?? "git failed").trim());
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

function ancestor(cwd: string, rules: string, ref: string): boolean {
  return Bun.spawnSync(["git", "merge-base", "--is-ancestor", rules, ref], { cwd }).exitCode === 0;
}

function checkRules(cwd: string, rules: string, release: string, next: string, merging = false) {
  if (!oid.test(rules) || rules === release) throw new Error("Expected a separate rules commit");
  if (!ancestor(cwd, rules, next)) {
    const parents = git(cwd, "rev-list", "--parents", "-1", release).trim().split(" ");
    if (!merging || parents.length !== 3 || !ancestor(cwd, rules, parents[1]!)) {
      throw new Error("Rules are outside the trusted history, stop and ask");
    }
  }
  for (const path of ruleFiles) {
    const expected = entry(cwd, rules, path);
    const actual = entry(cwd, release, path);
    if (expected.blob !== actual.blob || expected.mode !== actual.mode) throw new Error(`Release changed ${path}`);
    const current = entry(cwd, next, path);
    if (expected.blob !== current.blob || expected.mode !== current.mode) throw new Error(`Next changed ${path}`);
  }
}

function rulesCheckout() {
  const root = join(import.meta.dir, "../..");
  for (const path of ruleFiles) {
    if (git(root, "diff", "HEAD", "--", path)) throw new Error(`Uncommitted rule: ${path}`);
  }
  return git(root, "rev-parse", "HEAD").trim();
}

function pinTest(cwd: string, base: string, next: string, release: string, path: string, merged?: string): TestPin {
  if (!validPath(path) || !testFile.test(path)) throw new Error(`Expected a release test file: ${path}`);
  const theirs = entry(cwd, release, path);
  const ours = entry(cwd, next, path);
  if (git(cwd, "ls-tree", base, "--", path) === git(cwd, "ls-tree", release, "--", path)) {
    throw new Error(`The release did not change ${path}`);
  }
  const result = merged ? entry(cwd, merged, path) : undefined;
  if (ours.mode !== theirs.mode || (result && result.mode !== theirs.mode)) throw new Error(`Mode changed: ${path}`);
  return { path, mode: theirs.mode, next: ours.blob, release: theirs.blob, merged: result?.blob ?? "" };
}

function describe(cwd: string, base: string, next: string, release: string, path: string, tests: string[], merged?: string): Resolution {
  if (!validPath(path) || path === resolutionPath) throw new Error(`Invalid resolution path: ${path}`);
  const original = entry(cwd, base, path);
  const ours = entry(cwd, next, path);
  const theirs = entry(cwd, release, path);
  if (original.mode !== ours.mode || ours.mode !== theirs.mode) throw new Error(`Mode changed: ${path}`);
  if (!tests.length) throw new Error(`Missing release test: ${path}`);
  const pins = tests.map(test => pinTest(cwd, base, next, release, test, merged));
  return { path, mode: original.mode, base: original.blob, next: ours.blob, release: theirs.blob, tests: pins };
}

/** The record is read from the release commit, never from the working copy. */
export function reviewedResolutions(
  cwd: string, main: string, version: string, conflicts: readonly string[], preview?: { next: string; merged: string; rules: string },
) {
  const nextRef = preview?.next ?? "HEAD";
  const released = git(cwd, "ls-tree", main, "--", resolutionPath);
  const next = git(cwd, "ls-tree", nextRef, "--", resolutionPath);
  if (!released && !next) return { reviewed: [], consume: false };
  const base = commonBase(cwd, nextRef, main);
  const previous = git(cwd, "ls-tree", base, "--", resolutionPath);
  if (next && next !== previous) throw new Error("Resolution record changed on next");
  // Main keeps the previous record after next consumes it. Only a new or changed record can authorize a resolution.
  if (!released || released === previous) return { reviewed: [], consume: !!next && !!released };
  const current = entry(cwd, main, resolutionPath);
  if (!preview && previous && !next) {
    const old = entry(cwd, base, resolutionPath);
    const stages = git(cwd, "ls-files", "-u", "-z", "--", resolutionPath);
    const expected = `${old.mode} ${old.blob} 1\t${resolutionPath}\0` +
      `${current.mode} ${current.blob} 3\t${resolutionPath}\0`;
    if (stages !== expected) throw new Error("Expected a modify/delete conflict on the previous record");
  }
  const record = JSON.parse(git(cwd, "show", main + ":" + resolutionPath));
  if (preview && record.rules !== preview.rules) throw new Error("Record names different rules, stop and ask");
  checkRules(cwd, record.rules, main, nextRef, !preview);
  if (record.version !== version || JSON.parse(git(cwd, "show", main + ":package.json")).version !== version ||
      !Array.isArray(record.resolutions) || !record.resolutions.length) {
    throw new Error("Invalid forward-merge release or empty record");
  }
  const seen = new Set<string>();
  const reviewed: Resolution[] = record.resolutions.map((item: Resolution) => {
    if (typeof item.path !== "string" || !conflicts.includes(item.path) || seen.has(item.path) || !Array.isArray(item.tests) ||
        item.tests.some(test => typeof test?.path !== "string")) throw new Error(`Unexpected resolution: ${item.path}`);
    seen.add(item.path);
    const expected = describe(cwd, base, nextRef, main, item.path, item.tests.map(test => test.path), preview?.merged);
    const stages = preview ? undefined : git(cwd, "ls-files", "-u", "-z", "--", item.path);
    const required = [expected.base, expected.next, expected.release].map((blob, i) =>
      `${expected.mode} ${blob} ${i + 1}\t${item.path}\0`).join("");
    if ((!preview && stages !== required) || item.mode !== expected.mode || item.base !== expected.base ||
        item.next !== expected.next || item.release !== expected.release) {
      throw new Error(`Stale resolution: ${item.path}`);
    }
    for (const [i, test] of expected.tests.entries()) {
      const actual = item.tests[i]!;
      if (conflicts.includes(test.path) || test.mode !== actual.mode || test.next !== actual.next ||
          test.release !== actual.release || !oid.test(actual.merged) || (preview && test.merged !== actual.merged)) {
        throw new Error(`Stale release test: ${test.path}`);
      }
    }
    return item;
  });
  return { reviewed, consume: true };
}

export function reviewedChecks(cwd: string, resolutions: readonly Resolution[]) {
  return resolutions.flatMap(item => item.tests.map(({ path, mode, merged }) => {
    const staged = git(cwd, "ls-files", "--stage", "-z", "--", path);
    if (staged !== `${mode} ${merged} 0\t${path}\0`) throw new Error(`Stale merged test: ${path}`);
    return { file: item.path, args: ["test", "--isolate", path] };
  }));
}

function previewMerge(cwd: string, next: string, release: string) {
  const preview = Bun.spawnSync(["git", "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", next, release], { cwd });
  const [merged, ...conflicts] = preview.stdout.toString().split("\0").filter(Boolean);
  if (!merged || !oid.test(merged) || ![0, 1].includes(preview.exitCode)) throw new Error("Cannot preview the merge");
  return { merged, conflicts };
}

function verifyResolutions(cwd: string, next: string, release: string, rules: string) {
  if (!oid.test(next) || !oid.test(release)) throw new Error("Expected full next and release SHAs");
  if (!oid.test(rules) || rulesCheckout() !== rules || git(cwd, "rev-parse", "HEAD").trim() !== rules) {
    throw new Error("Wrong rules checkout, stop and ask");
  }
  const remote = git(cwd, "for-each-ref", "--format=%(refname) %(objectname)", "refs/remotes/origin/next")
    .split("\n").find(line => line.startsWith("refs/remotes/origin/next "))?.split(" ")[1];
  console.log(`Next ${next}${remote ? remote === next ? " matches origin/next" : " differs from origin/next" : ""}.`);
  const { merged, conflicts } = previewMerge(cwd, next, release);
  const version = JSON.parse(git(cwd, "show", release + ":package.json")).version;
  const unknown = conflicts.filter(needsResolution);
  const { reviewed } = reviewedResolutions(cwd, release, version, unknown, { next, merged, rules });
  const missing = unknown.filter(path => !reviewed.some(item => item.path === path));
  if (conflicts.includes(resolutionPath) && !reviewed.length) missing.push(resolutionPath);
  if (missing.length) throw new Error("Unreviewed conflicts: " + missing.join(", "));
  if (!reviewed.length) {
    const bases = git(cwd, "merge-base", "--all", next, release).trim().split("\n");
    const changed = new Set(bases.flatMap(base =>
      git(cwd, "diff", "--no-renames", "--name-only", base, release, "--", ...ruleFiles).trim().split("\n").filter(Boolean)));
    console.log("Release rule changes since base: " + ([...changed].join(", ") || "none"));
  }
  console.log(reviewed.length ? `Verified ${reviewed.length} resolution(s) against ${next}.` : "No resolution record.");
}

/** Run at the release head: --next SHA --file PATH --test PATH [--test PATH] [--file PATH ...]. */
export async function writeResolutions(cwd: string, next: string, files: { path: string; tests: string[] }[], rules = rulesCheckout()) {
  if (!oid.test(next) || !files.length || new Set(files.map(file => file.path)).size !== files.length) {
    throw new Error("Expected a full next SHA and distinct resolution paths");
  }
  const release = git(cwd, "rev-parse", "HEAD").trim();
  checkRules(cwd, rules, release, next);
  const version = JSON.parse(git(cwd, "show", release + ":package.json")).version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Expected a stable release");
  const base = commonBase(cwd, next, release);
  const { merged, conflicts } = previewMerge(cwd, next, release);
  const resolutions = files.map(({ path, tests }) => {
    if (!conflicts.includes(path)) throw new Error(`No conflict at ${path}`);
    const item = describe(cwd, base, next, release, path, tests, merged);
    for (const ref of [release, next]) {
      console.log(`\n${path}: ${base} to ${ref}`);
      process.stdout.write(git(cwd, "diff", "--no-ext-diff", "--no-textconv", "--full-index", base, ref, "--", path));
    }
    for (const test of item.tests) {
      if (conflicts.includes(test.path)) throw new Error(`Conflicting release test: ${test.path}`);
      console.log(`\n${test.path}: ${release} to ${merged}`);
      process.stdout.write(git(cwd, "diff", "--no-ext-diff", "--no-textconv", "--full-index", release, merged, "--", test.path));
    }
    return item;
  });
  await writeFile(join(cwd, resolutionPath), JSON.stringify({ version, rules, resolutions }, null, 2) + "\n");
}

if (import.meta.main) {
  const { values, tokens } = parseArgs({ options: {
    verify: { type: "boolean" }, next: { type: "string" }, release: { type: "string" }, rules: { type: "string" },
    file: { type: "string", multiple: true }, test: { type: "string", multiple: true },
  }, tokens: true });
  const files: { path: string; tests: string[] }[] = [];
  for (const token of tokens) {
    if (token.kind === "option" && token.name === "verify") continue;
    if (token.kind !== "option" || !token.value) throw new Error("Expected named options");
    if (token.name === "file") files.push({ path: token.value, tests: [] });
    if (token.name === "test") {
      if (!files.length) throw new Error("Specify --file before --test");
      files.at(-1)!.tests.push(token.value);
    }
  }
  if (values.verify) {
    if (files.length || !values.rules) throw new Error("--verify requires --rules, --next and --release");
    verifyResolutions(process.cwd(), values.next ?? "", values.release ?? "", values.rules);
  } else {
    if (values.release) throw new Error("Use --release only with --verify");
    const rules = rulesCheckout();
    if (values.rules && values.rules !== rules) throw new Error("The --rules SHA must match the writer's checkout");
    await writeResolutions(process.cwd(), values.next ?? "", files, rules);
  }
}
