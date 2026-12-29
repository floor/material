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

test("multi-line GROUPS entry with an added check in next is accepted", () => {
  const wrap = (body: string) => `export const GROUPS: readonly Group[] = [\n${body}\n];\nexport const after = 1;\n`;
  const base = wrap(`  {\n    group: "scaffold-b", browsers: "chromium firefox webkit",\n    checks: ["scaffold-split-pane:check", "scaffold-rail-regions:check"],\n  },`);
  const main = wrap(`  {\n    group: "scaffold-b", browsers: "chromium firefox webkit",\n    checks: ["scaffold-split-pane:check", "scaffold-rail-regions:check"],\n  },`);
  const next = wrap(`  {\n    group: "scaffold-b", browsers: "chromium firefox webkit",\n    checks: ["scaffold-split-pane:check", "scaffold-rail-regions:check", "scaffold-new:check"],\n  },`);
  expect(nextCoversMainCiChecks(base, next, main)).toBe(true);
});

test("multi-line GROUPS check that main removed while next still has it is refused", () => {
  const wrap = (body: string) => `export const GROUPS: readonly Group[] = [\n${body}\n];\n`;
  const base = wrap(`  {\n    group: "scaffold-b", browsers: "chromium firefox webkit",\n    checks: ["scaffold-split-pane:check", "scaffold-old:check"],\n  },`);
  const main = wrap(`  {\n    group: "scaffold-b", browsers: "chromium firefox webkit",\n    checks: ["scaffold-split-pane:check"],\n  },`);
  const next = wrap(`  {\n    group: "scaffold-b", browsers: "chromium firefox webkit",\n    checks: ["scaffold-split-pane:check", "scaffold-old:check"],\n  },`);
  expect(nextCoversMainCiChecks(base, next, main)).toBe(false);
});

test("three-way rest rule accepts a next-only change outside GROUPS and refuses a main-only change outside GROUPS", () => {
  const wrap = (body: string, tail: string) => `export const GROUPS = [\n${body}\n];\n${tail}\n`;
  const baseGroup = `  { group: "a", browsers: "chromium", checks: ["a:check"] },`;
  const nextGroup = `  { group: "a", browsers: "chromium", checks: ["a:check", "b:check"] },`;
  const base = wrap(baseGroup, "export const forkFast = false;");
  const next = wrap(nextGroup, "export const forkFast = true;");
  const mainSameRest = wrap(baseGroup, "export const forkFast = false;");
  const mainChangedRest = wrap(baseGroup, "export const forkFast = 'main';");
  expect(nextCoversMainCiChecks(base, next, mainSameRest)).toBe(true);
  expect(nextCoversMainCiChecks(base, next, mainChangedRest)).toBe(false);
});

test("scripts/ci-check-groups.json overlap resolves when next is a superset and refuses when main added or removed a check", async () => {
  const json = (groups: Array<{ group: string; browsers: string; checks: string[] }>) => `${JSON.stringify(groups, null, 2)}\n`;
  const baseJson = json([{ group: "a", browsers: "chromium", checks: ["a:check", "b:check"] }]);
  const nextSuperset = json([{ group: "a", browsers: "chromium", checks: ["a:check", "b:check", "c:check"] }]);
  const mainExtra = json([{ group: "a", browsers: "chromium", checks: ["a:check", "b:check", "d:check"] }]);
  const mainDropped = json([{ group: "a", browsers: "chromium", checks: ["a:check"] }]);

  const extra = await fixture(
    { "scripts/ci-check-groups.json": nextSuperset },
    { "scripts/ci-check-groups.json": mainExtra },
    { "scripts/ci-check-groups.json": baseJson },
  );
  try {
    const res = await merge(extra.dir, extra.mainSha, extra.nextSha);
    expect(res.status).toBe("conflict");
  } finally {
    await rm(extra.dir, { recursive: true, force: true });
  }

  const dropped = await fixture(
    { "scripts/ci-check-groups.json": nextSuperset },
    { "scripts/ci-check-groups.json": mainDropped },
    { "scripts/ci-check-groups.json": baseJson },
  );
  try {
    const res = await merge(dropped.dir, dropped.mainSha, dropped.nextSha);
    expect(res.status).toBe("conflict");
  } finally {
    await rm(dropped.dir, { recursive: true, force: true });
  }

  const covered = await fixture(
    { "scripts/ci-check-groups.json": json([{ group: "a", browsers: "chromium", checks: ["a:check", "b:check", "c:check", "d:check"] }]) },
    { "scripts/ci-check-groups.json": mainExtra },
    { "scripts/ci-check-groups.json": baseJson },
  );
  try {
    const res = await merge(covered.dir, covered.mainSha, covered.nextSha);
    expect(res.status).toBe("merged");
    expect(await readFile(join(covered.dir, "scripts/ci-check-groups.json"), "utf8")).toContain("c:check");
  } finally {
    await rm(covered.dir, { recursive: true, force: true });
  }
});

test("transition merge resolves when next moved GROUPS to scripts/ci-check-groups.json and main only edited inline GROUPS", async () => {
  const inline = (checks: string[], tail = "export const selector = 1;") =>
    `export const GROUPS: readonly Group[] = [\n  {\n    group: "a", browsers: "chromium",\n    checks: [${checks.map(c => `"${c}"`).join(", ")}],\n  },\n];\n${tail}\n`;
  const nextTs = `export const GROUPS: readonly Group[] = readCheckGroups(".");\nexport const selector = 2;\n`;
  const nextJson = `${JSON.stringify([{ group: "a", browsers: "chromium", checks: ["a:check", "b:check", "c:check"] }], null, 2)}\n`;

  const ok = await fixture(
    { "scripts/ci-checks.ts": nextTs, "scripts/ci-check-groups.json": nextJson },
    { "scripts/ci-checks.ts": inline(["a:check", "b:check"]) },
    { "scripts/ci-checks.ts": inline(["a:check"]) },
  );
  try {
    const res = await merge(ok.dir, ok.mainSha, ok.nextSha);
    expect(res.status).toBe("merged");
    expect(await readFile(join(ok.dir, "scripts/ci-checks.ts"), "utf8")).toContain("selector = 2");
  } finally {
    await rm(ok.dir, { recursive: true, force: true });
  }

  const mainChangedRest = await fixture(
    { "scripts/ci-checks.ts": nextTs, "scripts/ci-check-groups.json": nextJson },
    { "scripts/ci-checks.ts": inline(["a:check", "b:check"], "export const selector = 99;") },
    { "scripts/ci-checks.ts": inline(["a:check"]) },
  );
  try {
    const res = await merge(mainChangedRest.dir, mainChangedRest.mainSha, mainChangedRest.nextSha);
    expect(res.status).toBe("conflict");
  } finally {
    await rm(mainChangedRest.dir, { recursive: true, force: true });
  }
});

test("reordering checks inside a group or reordering groups follows the three-way order rule", () => {
  const wrap = (groups: Array<{ group: string; browsers: string; checks: string[] }>) =>
    `export const GROUPS = [\n${groups.map(g => `  { group: "${g.group}", browsers: "${g.browsers}", checks: [${g.checks.map(c => `"${c}"`).join(", ")}] },`).join("\n")}\n];\n`;

  // 1) Checks inside a group
  const baseChecks = wrap([{ group: "a", browsers: "chromium", checks: ["a:check", "b:check"] }]);
  const mainReordered = wrap([{ group: "a", browsers: "chromium", checks: ["b:check", "a:check"] }]);
  const nextOldOrderPlus = wrap([{ group: "a", browsers: "chromium", checks: ["a:check", "b:check", "c:check"] }]);
  const nextReorderedAlone = wrap([{ group: "a", browsers: "chromium", checks: ["b:check", "a:check", "c:check"] }]);

  // main reorders + next adds one in old order -> refuse
  expect(nextCoversMainCiChecks(baseChecks, nextOldOrderPlus, mainReordered)).toBe(false);
  // next reorders alone (main kept base order) -> pass
  expect(nextCoversMainCiChecks(baseChecks, nextReorderedAlone, baseChecks)).toBe(true);
  // both have the same new order (even with extra check in next) -> pass
  expect(nextCoversMainCiChecks(baseChecks, nextReorderedAlone, mainReordered)).toBe(true);

  // 2) Order of groups themselves
  const gA = { group: "a", browsers: "chromium", checks: ["a:check"] };
  const gB = { group: "b", browsers: "chromium", checks: ["b:check"] };
  const gC = { group: "c", browsers: "chromium", checks: ["c:check"] };
  const baseGroups = wrap([gA, gB]);
  const mainGroupsReordered = wrap([gB, gA]);
  const nextGroupsOldPlus = wrap([gA, gB, gC]);
  const nextGroupsNewPlus = wrap([gB, gC, gA]);

  expect(nextCoversMainCiChecks(baseGroups, nextGroupsOldPlus, mainGroupsReordered)).toBe(false);
  expect(nextCoversMainCiChecks(baseGroups, nextGroupsNewPlus, baseGroups)).toBe(true);
  expect(nextCoversMainCiChecks(baseGroups, nextGroupsNewPlus, mainGroupsReordered)).toBe(true);
});
