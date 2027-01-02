import { expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runForwardMergeInRepo } from "../../scripts/release/forward-merge";
import { writeResolutions } from "../../scripts/release/forward-merge-resolutions";
import { changesIncludedInNext, nextCoversMainCiChecks } from "../../scripts/release/forward-merge-overlap";

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed (${code}): ${stderr || stdout}`);
  return stdout.trim();
}

function packageJson(version: string, scripts: Record<string, string> = { "changelog:check": "bun -e 'process.exit(0)'" }): string {
  return `${JSON.stringify({ name: "material", version, scripts }, null, 2)}\n`;
}

function readme(intro: string, size: string, end = "Guide"): string {
  return `\n# Material\n${intro}\n\n<!-- sizes -->\n| Import | ${size} kB |\n<!-- /sizes -->\n\n${end}\n\n`;
}

async function writeFiles(dir: string, files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    const target = join(dir, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  }
}

async function fixture(
  nextFiles: Record<string, string>,
  mainFiles: Record<string, string>,
  baseFiles: Record<string, string> = {},
): Promise<{ dir: string; mainSha: string; nextSha: string }> {
  const dir = await mkdtemp(join(tmpdir(), "mtrl-fm-overlap-"));
  await git(dir, ["init", "-b", "main"]);
  await git(dir, ["config", "user.name", "Test"]);
  await git(dir, ["config", "user.email", "test@example.invalid"]);
  const base: Record<string, string> = {
    "package.json": packageJson("3.21.0"),
    "CHANGELOG.md": "# Changelog\n\n## [3.21.0] - 2026-12-20\n\n### Fixed\n\n- Base fix.\n",
    "README.md": readme("Base", "1.0"),
    "SIZES.md": "base sizes\n",
    "shared.txt": "base\n",
    ...baseFiles,
  };
  await writeFiles(dir, base);
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "chore: base"]);

  await git(dir, ["checkout", "-b", "next"]);
  const next: Record<string, string> = {
    "package.json": packageJson("3.22.0"),
    "README.md": readme("Next instructions", "2.0"),
    "SIZES.md": "next sizes\n",
    ...nextFiles,
  };
  await writeFiles(dir, next);
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "chore: next"]);
  const nextSha = await git(dir, ["rev-parse", "HEAD"]);

  await git(dir, ["checkout", "main"]);
  const main: Record<string, string> = {
    "package.json": packageJson("3.21.1"),
    "CHANGELOG.md": "# Changelog\n\n## [3.21.1] - 2026-12-21\n\n### Fixed\n\n- Release fix.\n\n## [3.21.0] - 2026-12-20\n\n### Fixed\n\n- Base fix.\n",
    "README.md": readme("Base", "3.0", "Released guide"),
    "SIZES.md": "release 3.21.1 sizes\n",
    ...mainFiles,
  };
  await writeFiles(dir, main);
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "release: bump material to 3.21.1"]);
  const mainSha = await git(dir, ["rev-parse", "HEAD"]);
  await git(dir, ["tag", "v3.21.1", mainSha]);
  return { dir, mainSha, nextSha };
}

async function merge(dir: string, mainSha: string, nextSha: string, version = "3.21.1") {
  return runForwardMergeInRepo({
    cwd: dir,
    remote: "origin",
    mainRef: mainSha,
    nextRef: nextSha,
    version,
    npmLatestVersion: version,
    push: false,
  });
}

test("the bot treats a wildcard in a released fragment name literally", async () => {
  const { dir, mainSha, nextSha } = await fixture({
    ".changes/fix-*.md": "Section: Fixed\n\nRelease fix.\n",
    ".changes/fix-pending.md": "Section: Fixed\n\nPending fix.\n",
  }, {});
  try {
    expect((await merge(dir, mainSha, nextSha)).status).toBe("merged");
    expect(await git(dir, ["ls-files", ".changes"])).toBe(".changes/fix-pending.md");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the bot leaves an already merged fragment deletion alone", async () => {
  const path = ".changes/shared.md";
  const { dir, nextSha } = await fixture({}, {}, { [path]: "Section: Fixed\n\nRelease fix.\n" });
  try {
    await git(dir, ["rm", path]);
    await git(dir, ["commit", "--amend", "--no-edit"]);
    expect((await merge(dir, await git(dir, ["rev-parse", "HEAD"]), nextSha)).status).toBe("merged");
    expect(await git(dir, ["ls-files", path])).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the bot removes complete released entries only, including older duplicates", async () => {
  const note = "Section: Fixed\n\nBase fix.\n";
  const pending = {
    ".changes/wrong-section.md": note.replace("Fixed", "Changed"),
    ".changes/wrong-continuation.md": note + "Another line.\n",
    ".changes/on-main.md": note,
    ".changes/preview.md": "Section: Fixed\n\nPreview.\n",
    ".changes/unreleased.md": "Section: Fixed\n\nPending.\n",
  };
  const { dir, mainSha, nextSha } = await fixture({
    ...pending, ".changes/a.md": note, ".changes/b.md": note,
    ".changes/new.md": "Section: Fixed\n\nRelease fix.\n",
  }, {
    ".changes/on-main.md": note,
    "CHANGELOG.md": "# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- Pending.\n\n" +
      "## [3.22.0-next.1] - 2026-12-22\n\n### Fixed\n\n- Preview.\n\n" +
      "## [3.21.1] - 2026-12-21\n\n### Fixed\n\n- Release fix.\n\n" +
      "## [3.21.0] - 2026-12-20\n\n### Fixed\n\n- Base fix.\n",
  });
  try {
    expect((await merge(dir, mainSha, nextSha)).status).toBe("merged");
    const files = await git(dir, ["ls-tree", "-r", "--name-only", "HEAD", ".changes"]);
    expect(files.split("\n")).toEqual(Object.keys(pending).sort());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const recordPath = "scripts/release/forward-merge-resolutions.json";
const ruleFiles = [
  "scripts/release/forward-merge.ts", "scripts/release/forward-merge-overlap.ts",
  "scripts/release/forward-merge-resolutions.ts", "scripts/changelog-fragments.ts",
];
const conflictPath = "src/control.ts";
const checkPath = "test/control.test.ts";
const check = `import { expect, test } from "bun:test";
import { values } from "../src/control";
test("both release changes survive", () => {
  expect(values).toEqual(["next", "fixed"]);
});\n`;

test.each([false, true])("an inherited record grants no resolution, new conflict %p", async conflict => {
  const { dir, mainSha } = await fixture(
    { "shared.txt": "next\n" }, conflict ? { "shared.txt": "release\n" } : {},
    { [recordPath]: JSON.stringify({ version: "3.21.0", resolutions: [] }) },
  );
  try {
    await git(dir, ["checkout", "next"]);
    await git(dir, ["rm", recordPath]);
    await git(dir, ["commit", "-m", "consume the previous record"]);
    const next = await git(dir, ["rev-parse", "HEAD"]);
    const result = await merge(dir, mainSha, next);
    expect(result.status).toBe(conflict ? "conflict" : "merged");
    if (result.status === "conflict") expect(result.detail).toContain("shared.txt");
    expect(await git(dir, ["ls-files", recordPath])).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test.each(["second release", "manual merge", "changed next record"])("a record after a %s", async kind => {
  const { dir, mainSha, nextSha } = await reviewedFixture("valid");
  try {
    const first = await merge(dir, mainSha, nextSha);
    expect(first.status).toBe("merged");
    if (kind === "second release") {
      await writeFiles(dir, {
        [conflictPath]: 'export const values = ["next", "fixed again"];\n',
        [checkPath]: check.replace("fixed", "fixed again"),
      });
    } else {
      await git(dir, ["checkout", mainSha, "--", recordPath]);
      if (kind === "changed next record") await writeFiles(dir, { [recordPath]: "{}\n" });
    }
    await git(dir, ["commit", "-am", "next after the first release"]);
    const next = await git(dir, ["rev-parse", "HEAD"]);
    await git(dir, ["checkout", "main"]);
    await writeFiles(dir, { "package.json": packageJson("3.21.2") });
    if (kind === "second release") {
      await writeFiles(dir, {
        [conflictPath]: 'export const values = ["release", "fixed again"];\n',
        [checkPath]: check.replace("fixed", "fixed again"),
      });
    }
    await git(dir, ["commit", "-am", "second release"]);
    if (kind === "second release") {
      await writeResolutions(dir, next, [{ path: conflictPath, tests: [checkPath] }], mainSha);
      await git(dir, ["commit", "-am", "second record"]);
    }
    const result = await merge(dir, await git(dir, ["rev-parse", "HEAD"]), next, "3.21.2");
    expect(result.status).toBe(kind === "changed next record" ? "conflict" : "merged");
    if (result.status === "merged") expect(await git(dir, ["ls-files", recordPath])).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function reviewedFixture(kind: string) {
  const source = (first: string, last: string) =>
    `export const values = [\n  "${first}",\n  // untouched\n  // untouched\n  // untouched\n  // untouched\n  "${last}",\n];\n`;
  const base = source("base", "old");
  const next = source("next", kind === "partial revert" ? "old" : "fixed");
  const release = source("release", "fixed") + (kind === "release only" ? "export const extra = true;\n" : "");
  const scripts = { "control:check": "bun test test/control.test.ts" };
  const testSource = kind === "always passes" ? check.replace("  expect", "  return;\n  expect") :
    kind === "release only" ? check + 'test("release-only line", async () => expect((await import("../src/control")).extra).toBe(true));\n' :
    kind === "tokens" ? check + `test("home but no token", () => {
  expect(process.env.HOME).toBe(${JSON.stringify(process.env.HOME)});
  expect(process.env.GH_TOKEN).toBeUndefined();
});\n` : check;
  const rules = Object.fromEntries(await Promise.all(ruleFiles.map(async path =>
    [path, await readFile(join(import.meta.dir, "../..", path), "utf8")])));
  const { dir, mainSha, nextSha } = await fixture(
    { [conflictPath]: next, ...(kind === "missing next" ? {} : { [checkPath]: testSource }),
      ...(kind === "unknown" ? { "shared.txt": "next\n" } : {}), "package.json": packageJson("3.22.0", scripts) },
    { [conflictPath]: release, [checkPath]: testSource,
      ...(kind === "unknown" ? { "shared.txt": "main\n" } : {}), "package.json": packageJson("3.21.1", scripts) },
    { ...rules, ...(kind === "added" ? {} : { [conflictPath]: base }),
      ...(kind === "untouched test" ? { [checkPath]: testSource } :
        kind === "writer" || kind === "changed release test" ? { [checkPath]: check + "// old\n" } : {}),
      "package.json": packageJson("3.21.0", scripts) },
  );
  const common = await git(dir, ["merge-base", nextSha, mainSha]);
  const blob = (ref: string) => git(dir, ["rev-parse", ref + ":" + conflictPath]);
  const testBlob = await git(dir, ["rev-parse", mainSha + ":" + checkPath]);
  const record = {
    rules: common,
    version: kind === "wrong version" ? "3.21.0" : "3.21.1",
    resolutions: [{
      path: kind === "outside" ? "../control.ts" : conflictPath,
      mode: kind === "wrong mode" ? "100755" : "100644",
      base: kind === "added" ? "0".repeat(40) : await blob(common), next: await blob(nextSha),
      release: await blob(kind === "stale" ? common : mainSha),
      tests: kind === "no test" ? [] : [{
        path: kind === "missing test" ? "test/missing.test.ts" : kind === "named check" ? "control:check" :
          kind === "unknown check" ? "missing:check" : checkPath,
        mode: "100644", release: testBlob, next: testBlob, merged: kind === "stale result" ? "0".repeat(40) : testBlob,
      }],
    }],
  };
  if (kind === "deleted") await git(dir, ["rm", "--", conflictPath]);
  if (kind === "renamed") await git(dir, ["mv", conflictPath, "src/other.ts"]);
  if (kind === "no conflict") await writeFiles(dir, { [conflictPath]: next });
  if (kind === "writer") {
    await mkdir(dirname(join(dir, recordPath)), { recursive: true });
    await writeResolutions(dir, nextSha, [{ path: conflictPath, tests: [checkPath] }], common);
    expect(JSON.parse(await readFile(join(dir, recordPath), "utf8"))).toEqual(record);
  } else if (kind !== "no record") await writeFiles(dir, { [recordPath]: JSON.stringify(record) + "\n" });
  await git(dir, ["add", "."]);
  if (kind !== "no record") await git(dir, ["commit", "-m", "record"]);
  if (kind === "changed release test") {
    await writeFiles(dir, { [checkPath]: "// edited after review\n" + testSource });
    await git(dir, ["commit", "-m", "change the release test after review", "--", checkPath]);
  }
  return { dir, nextSha, mainSha: await git(dir, ["rev-parse", "HEAD"]) };
}

test.each([true, false])("the verifier rejects a new unrelated conflict with a record: %p", async recorded => {
  const { dir, mainSha, nextSha } = await reviewedFixture(recorded ? "writer" : "no record");
  try {
    const rules = await git(dir, ["merge-base", mainSha, nextSha]);
    const trusted = join(dir, "trusted");
    await git(dir, ["worktree", "add", "--detach", trusted, rules]);
    if (!recorded) {
      await git(dir, ["checkout", nextSha, "--", conflictPath]);
      await git(dir, ["commit", "-m", "remove the only conflict"]);
    }
    await writeFiles(dir, { "shared.txt": "release\n" });
    await git(dir, ["commit", "-am", "release change"]);
    const release = await git(dir, ["rev-parse", "HEAD"]);
    const verify = (next: string) => Bun.spawnSync([
      process.execPath, ruleFiles[2]!, "--verify", "--rules", rules, "--next", next, "--release", release,
    ], { cwd: trusted, stderr: "pipe" });
    expect(verify(nextSha).exitCode).toBe(0);
    await git(dir, ["checkout", "next"]);
    await writeFiles(dir, { "shared.txt": "next\n" });
    await git(dir, ["commit", "-am", "new conflict"]);
    const result = verify(await git(dir, ["rev-parse", "HEAD"]));
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("shared.txt");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("without a record the rules checkout can be ahead of next on main", async () => {
  const { dir, nextSha } = await reviewedFixture("no record");
  try {
    await git(dir, ["checkout", nextSha, "--", conflictPath]);
    await writeFiles(dir, { [ruleFiles[0]!]: "// main only\n" });
    await git(dir, ["commit", "-am", "update the rules on main"]);
    const rules = await git(dir, ["rev-parse", "HEAD"]);
    const result = Bun.spawnSync([process.execPath, ruleFiles[2]!, "--verify", "--rules", rules,
      "--next", nextSha, "--release", rules], { cwd: dir });
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain("Release rule changes since base: " + ruleFiles[0]);
    expect(result.stdout.toString()).toContain("No resolution record.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a failed restore aborts the merge", async () => {
  const { dir, mainSha, nextSha } = await reviewedFixture("writer");
  const spawn = Bun.spawn;
  const mock = spyOn(Bun, "spawn").mockImplementation(new Proxy(spawn, {
    apply(target, receiver, args) {
      if (args[0]?.[2] === "restore") throw new Error("restore failed");
      return Reflect.apply(target, receiver, args);
    },
  }));
  try {
    const result = await merge(dir, mainSha, nextSha);
    expect(result.status).toBe("conflict");
    if (result.status === "conflict") expect(result.detail).toContain("restore failed");
    expect(await Bun.file(join(dir, ".git/MERGE_HEAD")).exists()).toBe(false);
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
  } finally {
    mock.mockRestore();
    await rm(dir, { recursive: true, force: true });
  }
});

async function expectCleanTestMerge(dir: string, next: string, release: string): Promise<void> {
  const tree = Bun.spawnSync(["git", "merge-tree", "--write-tree", "--name-only", next, release], { cwd: dir });
  expect(tree.exitCode).toBe(1);
  const conflicts = tree.stdout.toString().split("\n\n")[0]!.split("\n").slice(1);
  expect(conflicts).toContain(conflictPath);
  expect(conflicts).not.toContain(checkPath);
}

test("the release verifier checks both parents from the pinned rules checkout", async () => {
  const { dir, mainSha, nextSha } = await reviewedFixture("writer");
  const trusted = join(dir, "trusted");
  const rules = await git(dir, ["merge-base", mainSha, nextSha]);
  const verify = (next: string, release = mainSha) => Bun.spawnSync([
    process.execPath, ruleFiles[2]!, "--verify", "--rules", rules, "--next", next, "--release", release,
  ], { cwd: trusted, stderr: "pipe" });
  try {
    await git(dir, ["worktree", "add", "--detach", trusted, rules]);
    expect(verify(nextSha).exitCode).toBe(0);
    await writeFiles(dir, { [ruleFiles[2]!]: "process.exit(0);\n" });
    await git(dir, ["commit", "-am", "weaken the release verifier"]);
    const weakened = verify(nextSha, await git(dir, ["rev-parse", "HEAD"]));
    expect(weakened.exitCode).toBe(1);
    expect(weakened.stderr.toString()).toContain(ruleFiles[2]!);
    await git(dir, ["checkout", "next"]);
    await writeFiles(dir, { [checkPath]: "// changed\n" + check });
    await git(dir, ["commit", "-am", "change the test after review"]);
    const moved = await git(dir, ["rev-parse", "HEAD"]);
    await git(dir, ["checkout", "main"]);
    await expectCleanTestMerge(dir, moved, mainSha);
    const result = verify(moved);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain(`Stale release test: ${checkPath}`);
    expect(await git(trusted, ["status", "--porcelain"])).toBe("");
    const empty = verify(nextSha, rules);
    expect(empty.exitCode).toBe(0);
    expect(empty.stdout.toString()).toContain("No resolution record.");
    expect(empty.stdout.toString()).toContain("Release rule changes since base: none");
    await git(dir, ["update-ref", "refs/remotes/origin/next", nextSha]);
    expect(verify(nextSha).stdout.toString()).toContain("matches origin/next");
    expect(verify(moved, rules).stdout.toString()).toContain("differs from origin/next");
    await git(dir, ["checkout", "next"]);
    await writeFiles(dir, { [ruleFiles[0]!]: "// changed on next\n" });
    await git(dir, ["commit", "-am", "change a rule on next"]);
    const changed = verify(await git(dir, ["rev-parse", "HEAD"]));
    expect(changed.exitCode).toBe(1);
    expect(changed.stderr.toString()).toContain(ruleFiles[0]!);
    await git(trusted, ["checkout", "--detach", nextSha]);
    expect(verify(nextSha).exitCode).toBe(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a return inserted on next after review invalidates the test", async () => {
  const { dir, mainSha } = await reviewedFixture("writer");
  try {
    await git(dir, ["checkout", "next"]);
    await writeFiles(dir, { [checkPath]: check.replace("  expect", "  return;\n  expect") });
    await git(dir, ["commit", "-am", "bypass the assertion"]);
    const moved = await git(dir, ["rev-parse", "HEAD"]);
    await expectCleanTestMerge(dir, moved, mainSha);
    const result = await merge(dir, mainSha, moved);
    expect(result.status).toBe("conflict");
    if (result.status === "conflict") expect(result.detail).toContain(`Stale release test: ${checkPath}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("reviewed checks inherit HOME but not workflow tokens", async () => {
  const { dir, mainSha, nextSha } = await reviewedFixture("tokens");
  try {
    const program = `
      import { runForwardMergeInRepo } from "./scripts/release/forward-merge";
      const result = await runForwardMergeInRepo({
        cwd: ${JSON.stringify(dir)}, remote: "origin", mainRef: "${mainSha}", nextRef: "${nextSha}",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      console.log(result.status);
    `;
    const child = Bun.spawnSync([process.execPath, "-e", program], {
      cwd: join(import.meta.dir, "../.."), env: { ...process.env, GH_TOKEN: "test-only" },
    });
    expect(child.stdout.toString().trim()).toBe("merged");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test.each(["valid", "writer"])("a reviewed rewrite keeps the exact next blob, runs the test and drops the record: %s", async kind => {
  const { dir, mainSha, nextSha } = await reviewedFixture(kind);
  try {
    const result = await merge(dir, mainSha, nextSha);
    expect(result.status).toBe("merged");
    expect(await git(dir, ["rev-parse", "HEAD:" + conflictPath])).toBe(await git(dir, ["rev-parse", nextSha + ":" + conflictPath]));
    expect(await git(dir, ["ls-files", recordPath])).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test.each(["always passes", "partial revert", "release only", "stale", "no record", "unknown", "wrong version", "wrong mode", "outside",
  "added", "deleted", "renamed", "no conflict", "no test", "missing test", "unknown check", "named check",
  "untouched test", "missing next", "stale result", "changed release test"])("refuses a reviewed merge with %s", async kind => {
  const { dir, mainSha, nextSha } = await reviewedFixture(kind);
  try {
    if (kind === "changed release test") await expectCleanTestMerge(dir, nextSha, mainSha);
    const result = await merge(dir, mainSha, nextSha);
    expect(result.status).toBe("conflict");
    if (result.status === "conflict") {
      if (kind === "changed release test") expect(result.detail).toContain(`Stale release test: ${checkPath}`);
      if (kind === "partial revert" || kind === "release only") expect(result.detail).toContain(checkPath);
    }
    expect(await git(dir, ["rev-parse", "HEAD"])).toBe(nextSha);
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("package overlap accepts only changes next already holds", () => {
  expect(changesIncludedInNext(
    { scripts: { a: "1", b: "base" } },
    { scripts: { a: "1", b: "next" } },
    { scripts: { a: "1" } },
  )).toBe(false);
  expect(changesIncludedInNext(
    { scripts: { a: "base" } },
    { scripts: { a: "next" } },
    { scripts: { a: "main" } },
  )).toBe(false);
  expect(changesIncludedInNext(
    { scripts: { a: "base" } },
    { scripts: { a: "base", extra: "next" } },
    { scripts: { a: "base" } },
  )).toBe(true);
});

test("ci-checks overlap accepts only a superset that drops nothing main dropped", async () => {
  const checks = (groups: string) => `export const GROUPS = [\n${groups}\n];\n`;
  const group = (name: string, browsers: string, values: string[]) =>
    `  { group: "${name}", browsers: "${browsers}", checks: [${values.map(value => `"${value}:check"`).join(", ")}] },`;
  const base = checks([group("a", "chromium", ["a"]), group("b", "chromium", ["b", "c"])].join("\n"));
  const main = checks([group("a", "chromium", ["a"]), group("b", "chromium", ["b"]), group("c", "chromium", ["c"])].join("\n"));
  const next = checks([group("a", "chromium", ["a", "x"]), group("b", "chromium", ["b"]), group("c", "chromium", ["c"])].join("\n"));
  expect(await nextCoversMainCiChecks(base, next, main)).toBe(true);
  expect(await nextCoversMainCiChecks(base, next, checks([group("a", "chromium", ["x"]), group("b", "chromium", ["b"])].join("\n")))).toBe(false);
  expect(await nextCoversMainCiChecks(base, next, checks([group("a", "firefox", ["a"]), group("b", "chromium", ["b"]), group("c", "chromium", ["c"])].join("\n")))).toBe(false);
});

test("ci-checks overlap keeps next-only code when both sides moved the tabs check", async () => {
  const matrix = (moved: boolean, extra = false) => [
    "const SHARDS = {",
    '  "host-02": ["elements-b", "styles", "divider-sheet-conformance", "md2"],',
    moved ? '  "container-09": ["carousel-compare", "tabs-indicator-scroll"],' : '  "container-09": ["carousel-compare"],',
    "};",
    "export const GROUPS = [",
    ...(moved ? ['  { group: "tabs-indicator-scroll", browsers: "chromium firefox webkit", checks: ["tabs-indicator-scroll:check"] },'] : []),
    `  { group: "components-b", browsers: "chromium firefox webkit", checks: ["tabs:check"${moved ? "" : ', "tabs-indicator-scroll:check"'}] },`,
    `  { group: "components-b-interactions", browsers: "chromium webkit", checks: ["switch-transition:check"${extra ? ', "switch-unselected-icon:check"' : ""}] },`,
    "];",
    ...(extra ? ["export const shards = browserShards(GROUPS);"] : []),
  ].join("\n");
  const base = matrix(false);
  const main = matrix(true);
  const next = matrix(true, true);
  expect(await nextCoversMainCiChecks(base, next, main)).toBe(true);
  expect(await nextCoversMainCiChecks(base, next, main + "\nexport const release = true;")).toBe(false);
  expect(await nextCoversMainCiChecks(base, next, main.replace(/.*"host-02".*\n/, ""))).toBe(false);
});

test("a README prose conflict stops the forward merge with nothing staged", async () => {
  const { dir, mainSha, nextSha } = await fixture({ "README.md": readme("Next", "2.0") }, { "README.md": readme("Main", "3.0") });
  try {
    const result = await merge(dir, mainSha, nextSha);
    expect(result.status).toBe("conflict");
    expect(await readFile(join(dir, "README.md"), "utf8")).toContain("Next");
    expect(await readFile(join(dir, "SIZES.md"), "utf8")).toContain("next sizes");
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("next already includes the release script and adds another at the same place", async () => {
  const scripts = { "changelog:check": "bun -e 'process.exit(0)'" };
  const next = packageJson("3.22.0", { ...scripts, a: "a", b: "b" });
  const { dir, mainSha, nextSha } = await fixture(
    { "package.json": next }, { "package.json": packageJson("3.21.1", { ...scripts, a: "a" }) },
    { "package.json": packageJson("3.21.0", scripts) },
  );
  try {
    expect((await merge(dir, mainSha, nextSha)).status).toBe("merged");
    expect(await git(dir, ["show", "HEAD:package.json"])).toBe(next.trim());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a release cannot appoint its own rules for verification or merge", async () => {
  const { dir, nextSha } = await reviewedFixture("writer");
  try {
    await writeFiles(dir, { [ruleFiles[0]!]: "// replaced by the release\n" });
    await git(dir, ["commit", "-am", "change the rules"]);
    const rules = await git(dir, ["rev-parse", "HEAD"]);
    const record = JSON.parse(await readFile(join(dir, recordPath), "utf8"));
    await writeFiles(dir, { [recordPath]: JSON.stringify({ ...record, rules }) });
    await git(dir, ["commit", "-am", "appoint the release rules"]);
    const release = await git(dir, ["rev-parse", "HEAD"]);
    const trusted = join(dir, "trusted");
    await git(dir, ["worktree", "add", "--detach", trusted, rules]);
    const result = Bun.spawnSync([process.execPath, ruleFiles[2]!, "--verify", "--rules", rules,
      "--next", nextSha, "--release", release], { cwd: trusted, stderr: "pipe" });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("stop and ask");
    expect((await merge(dir, release, nextSha)).status).toBe("conflict");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a version conflict preserves independent scripts from both parents", async () => {
  const scripts = { a: "base", b: "base", c: "base", d: "base", e: "base", f: "base" };
  const { dir, mainSha, nextSha } = await fixture(
    { "package.json": packageJson("3.22.0", { ...scripts, a: "next" }) },
    { "package.json": packageJson("3.21.1", { ...scripts, f: "release" }) },
    { "package.json": packageJson("3.21.0", scripts) },
  );
  try {
    expect((await merge(dir, mainSha, nextSha)).status).toBe("merged");
    expect(await git(dir, ["show", "HEAD:package.json"])).toBe(packageJson("3.22.0", {
      ...scripts, a: "next", f: "release",
    }).trim());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a package overlap where main removed a key next still has refuses", async () => {
  const base = packageJson("3.21.0", { "changelog:check": "bun -e 'process.exit(0)'", a: "base", b: "base" });
  const next = packageJson("3.22.0", { "changelog:check": "bun -e 'process.exit(0)'", a: "base", b: "next" });
  const main = packageJson("3.21.1", { "changelog:check": "bun -e 'process.exit(0)'", a: "base" });
  const { dir, mainSha, nextSha } = await fixture({ "package.json": next }, { "package.json": main }, { "package.json": base });
  try {
    const result = await merge(dir, mainSha, nextSha);
    expect(result.status).toBe("conflict");
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a package overlap where next has a different value than main refuses", async () => {
  const base = packageJson("3.21.0", { "changelog:check": "bun -e 'process.exit(0)'", a: "base" });
  const next = packageJson("3.22.0", { "changelog:check": "bun -e 'process.exit(0)'", a: "next" });
  const main = packageJson("3.21.1", { "changelog:check": "bun -e 'process.exit(0)'", a: "main" });
  const { dir, mainSha, nextSha } = await fixture({ "package.json": next }, { "package.json": main }, { "package.json": base });
  try {
    const result = await merge(dir, mainSha, nextSha);
    expect(result.status).toBe("conflict");
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an unknown fourth conflicting file refuses before anything is staged", async () => {
  const group = (name: string, values: string[]) =>
    `  { group: "${name}", browsers: "chromium", checks: [${values.map(value => `"${value}:check"`).join(", ")}] },`;
  const ciChecks = (groups: string[]) => `export const GROUPS = [\n${groups.join("\n")}\n];\n`;
  const baseChecks = ciChecks([group("a", ["a"]), group("b", ["b", "c"])]);
  const nextChecks = ciChecks([group("a", ["a", "x"]), group("b", ["b"]), group("c", ["c"])]);
  const mainChecks = ciChecks([group("a", ["a"]), group("b", ["b"]), group("c", ["c"])]);
  const { dir, mainSha, nextSha } = await fixture(
    { "scripts/ci-checks.ts": nextChecks, "shared.txt": "next-side\n" },
    { "scripts/ci-checks.ts": mainChecks, "shared.txt": "main-side\n" },
    { "scripts/ci-checks.ts": baseChecks },
  );
  try {
    const result = await merge(dir, mainSha, nextSha);
    expect(result.status).toBe("conflict");
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
    expect(await readFile(join(dir, "README.md"), "utf8")).toContain("Next instructions");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
