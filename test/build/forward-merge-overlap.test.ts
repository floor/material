import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runForwardMergeInRepo } from "../../scripts/release/forward-merge";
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

async function merge(dir: string, mainSha: string, nextSha: string) {
  return runForwardMergeInRepo({
    cwd: dir,
    remote: "origin",
    mainRef: mainSha,
    nextRef: nextSha,
    version: "3.21.1",
    npmLatestVersion: "3.21.1",
    push: false,
  });
}

test("the bot leaves an already merged fragment deletion alone", async () => {
  const path = ".changes/shared.md";
  const { dir, mainSha, nextSha } = await fixture({}, {}, { [path]: "Section: Fixed\n\nRelease fix.\n" });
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

test("ci-checks overlap accepts only a superset that drops nothing main dropped", () => {
  const checks = (groups: string) => `export const GROUPS = [\n${groups}\n];\n`;
  const group = (name: string, browsers: string, values: string[]) =>
    `  { group: "${name}", browsers: "${browsers}", checks: [${values.map(value => `"${value}:check"`).join(", ")}] },`;
  const base = checks([group("a", "chromium", ["a"]), group("b", "chromium", ["b", "c"])].join("\n"));
  const main = checks([group("a", "chromium", ["a"]), group("b", "chromium", ["b"]), group("c", "chromium", ["c"])].join("\n"));
  const next = checks([group("a", "chromium", ["a", "x"]), group("b", "chromium", ["b"]), group("c", "chromium", ["c"])].join("\n"));
  expect(nextCoversMainCiChecks(base, next, main)).toBe(true);
  expect(nextCoversMainCiChecks(base, next, checks([group("a", "chromium", ["x"]), group("b", "chromium", ["b"])].join("\n")))).toBe(false);
  expect(nextCoversMainCiChecks(base, next, checks([group("a", "firefox", ["a"]), group("b", "chromium", ["b"]), group("c", "chromium", ["c"])].join("\n")))).toBe(false);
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
