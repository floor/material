// test/build/backport-command.test.ts
import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  agentTrailerFromMessage,
  nextPatchFromTags,
  parseBackportCliArgs,
  readPrInfo,
  rewriteCherryPickMessage,
  runBackportCli,
  runBackportInRepo,
  type BackportPrInfo,
} from "../../scripts/backport";
import { parseCommitAuthorLab } from "../../scripts/release-on-merge";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const writeFiles = (cwd: string, files: Record<string, string>): void => {
  for (const [path, text] of Object.entries(files)) {
    const target = join(cwd, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
};

const commit = (cwd: string, message: string, files: Record<string, string>): string => {
  writeFiles(cwd, files);
  git(cwd, "add", ".");
  git(cwd, "commit", "-qm", message);
  return git(cwd, "rev-parse", "HEAD");
};

interface Fixture {
  root: string;
  base: string;
  c1: string;
  side: string;
  merge: string;
  fragmentCommit: string;
  originalBranch: string;
  pr: BackportPrInfo;
}

function fixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), "mtrl-backport-"));
  roots.push(root);
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "Test Seat");
  git(root, "config", "user.email", "test@example.test");
  const packageJson = `${JSON.stringify({
    name: "material",
    version: "3.23.1",
    exports: { ".": "./dist/index.js" },
  }, null, 2)}\n`;
  const base = commit(root, "chore: base", {
    "package.json": packageJson,
    "src/button.ts": "export const a = 1;\n",
    "scripts/fixtures/sass-config-release-baseline.json": `${JSON.stringify({ sources: { main: "base" } }, null, 2)}\n`,
  });
  git(root, "tag", "v3.23.0", base);
  git(root, "tag", "v3.23.1", base);
  git(root, "checkout", "-qb", "pr-fix");
  const c1 = commit(root, [
    "fix(button): preserve shape",
    "",
    "Keep the pressed corner.",
    "",
    "Agent: GPT Sol 6.2 · builder",
    "Co-authored-by: helper <helper@example.test>",
  ].join("\n"), { "src/button.ts": "export const a = 2;\n" });
  git(root, "checkout", "-qb", "side");
  const side = commit(root, [
    "fix(side): keep edge",
    "",
    "Agent: DeepSeek V4.1 Flash · implementer",
  ].join("\n"), { "src/side.ts": "export const side = 1;\n" });
  git(root, "checkout", "-q", "pr-fix");
  git(root, "merge", "--no-ff", "-q", "side", "-m", "Merge branch 'side' into pr-fix");
  const merge = git(root, "rev-parse", "HEAD");
  const fragmentCommit = commit(root, [
    "docs(changes): add the button fragment",
    "",
    "Agent: DeepSeek V4.1 Flash · implementer",
  ].join("\n"), { ".changes/fix.md": "Section: Fixed\n\n**Button**: Preserve the pressed corner. (#2206)\n" });
  const headPackageJson = git(root, "show", `${fragmentCommit}:package.json`);
  git(root, "checkout", "-q", "main");
  return {
    root,
    base,
    c1,
    side,
    merge,
    fragmentCommit,
    originalBranch: "main",
    pr: {
      number: 2206,
      title: "fix(button): preserve shape",
      state: "MERGED",
      mergedAt: "2026-12-24T00:00:00Z",
      baseRefName: "next",
      baseRefOid: "a".repeat(40),
      headRefOid: fragmentCommit,
      files: [{ path: "src/button.ts" }, { path: "src/side.ts" }, { path: ".changes/fix.md" }],
      commits: [{ oid: c1 }, { oid: side }, { oid: merge }, { oid: fragmentCommit }],
      basePackageJson: packageJson,
      headPackageJson,
    },
  };
}

describe("backport command arguments and version", () => {
  test("parseBackportCliArgs accepts a PR number and optional --dry-run only", () => {
    expect(parseBackportCliArgs(["2206"])).toEqual({ prNumber: 2206, dryRun: false });
    expect(parseBackportCliArgs(["2206", "--dry-run"])).toEqual({ prNumber: 2206, dryRun: true });
    expect(parseBackportCliArgs(["--dry-run", "2206"])).toEqual({ prNumber: 2206, dryRun: true });
    expect(() => parseBackportCliArgs([])).toThrow();
    expect(() => parseBackportCliArgs(["abc"])).toThrow();
    expect(() => parseBackportCliArgs(["0"])).toThrow();
    expect(() => parseBackportCliArgs(["2206", "--extra"])).toThrow();
    expect(() => parseBackportCliArgs(["2206", "2207"])).toThrow();
  });

  test("nextPatchFromTags cuts the next 3.23 patch from the numeric latest 3.23 tag", () => {
    expect(nextPatchFromTags(["v3.22.9", "v3.23.1", "v3.23.10", "v3.24.0", "v3.23.2"])).toEqual({
      baseTag: "v3.23.10",
      version: "3.23.11",
      branch: "release/3.23.11",
    });
    expect(nextPatchFromTags(["v3.23.0", "v3.23.1"])).toEqual({
      baseTag: "v3.23.1",
      version: "3.23.2",
      branch: "release/3.23.2",
    });
    expect(() => nextPatchFromTags(["v3.22.1", "v3.24.0"])).toThrow(/v3\.23/);
  });
});

describe("trailer rewrite against main's parseCommitAuthorLab", () => {
  const source = "b".repeat(40);

  test("moves Agent after Co-authored-by and immediately before the cherry-pick line", () => {
    const original = [
      "fix(button): preserve shape",
      "",
      "Body paragraph.",
      "",
      "Agent: GPT Sol 6.2 · builder",
      "Co-authored-by: helper <helper@example.test>",
      "",
    ].join("\n");
    const rewritten = rewriteCherryPickMessage(original, source);
    const lines = rewritten.trimEnd().split("\n");
    expect(lines.slice(-3)).toEqual([
      "Co-authored-by: helper <helper@example.test>",
      "Agent: GPT Sol 6.2 · builder",
      `(cherry picked from commit ${source})`,
    ]);
    expect(parseCommitAuthorLab(original)).toBeNull();
    expect(parseCommitAuthorLab(rewritten)).toEqual({ model: "GPT Sol 6.2", lab: "openai" });
  });

  test("keeps the body, replaces an older cherry-pick line, and validates a second lab", () => {
    const original = [
      "fix(menu): keep opener",
      "",
      "Details.",
      "",
      "Agent: Gemini Neon 4 · reviewer",
      "Co-authored-by: one <one@example.test>",
      "Co-authored-by: two <two@example.test>",
      "(cherry picked from commit " + "c".repeat(40) + ")",
    ].join("\n");
    const rewritten = rewriteCherryPickMessage(original, source);
    expect(rewritten).toContain("Details.");
    expect(rewritten).not.toContain("c".repeat(40));
    const lines = rewritten.trimEnd().split("\n");
    expect(lines.slice(-4)).toEqual([
      "Co-authored-by: one <one@example.test>",
      "Co-authored-by: two <two@example.test>",
      "Agent: Gemini Neon 4 · reviewer",
      `(cherry picked from commit ${source})`,
    ]);
    expect(parseCommitAuthorLab(rewritten)).toEqual({ model: "Gemini Neon 4", lab: "google" });
  });

  test("refuses a commit with no Agent trailer or one main's parser cannot recognize", () => {
    expect(() => rewriteCherryPickMessage("fix(button): no trailer\n\nBody.\n", source)).toThrow(/Agent/);
    expect(() => agentTrailerFromMessage("fix(button): no trailer\n")).toThrow(/Agent/);
    expect(() => rewriteCherryPickMessage("fix(button): unknown\n\nAgent: Mystery Model · reviewer\n", source)).toThrow();
  });
});

const prepareArgsOf = (args: readonly string[]): { version: string; date: string; trailer: string } => {
  const value = (flag: string): string => {
    const index = args.indexOf(flag);
    const found = index >= 0 ? args[index + 1] : undefined;
    if (!found) throw new Error(`missing ${flag}`);
    return found;
  };
  return { version: value("--version"), date: value("--date"), trailer: value("--trailer") };
};

describe("runBackportInRepo", () => {
  test("--dry-run prints the plan and changes nothing", async () => {
    const f = fixture();
    const calls: string[] = [];
    const logs: string[] = [];
    const result = await runBackportInRepo({
      cwd: f.root,
      remote: "origin",
      pr: f.pr,
      dryRun: true,
      now: () => new Date("2026-12-24T05:06:07Z"),
      build: async () => { calls.push("build"); },
      prepare: async () => { calls.push("prepare"); },
      push: async () => { calls.push("push"); },
      openPr: async () => { calls.push("openPr"); return "https://example.test/pr/1"; },
      log: (line) => logs.push(line),
    });
    expect(result.status).toBe("dry-run");
    expect(result.plan).toMatchObject({
      version: "3.23.2",
      branch: "release/3.23.2",
      baseTag: "v3.23.1",
      baseSha: f.base,
      fragments: [".changes/fix.md"],
      prepareDate: "2026-12-24",
    });
    expect(result.plan.skippedMergeCommits).toEqual([f.merge]);
    expect(result.plan.commits.map((entry) => entry.sourceSha)).toEqual([f.c1, f.side, f.fragmentCommit]);
    expect(result.plan.prepareTrailer).toBe("Agent: DeepSeek V4.1 Flash · implementer");
    for (const entry of result.plan.commits) {
      const lines = entry.message.trimEnd().split("\n");
      expect(lines.at(-1)).toBe(`(cherry picked from commit ${entry.sourceSha})`);
      expect(lines.at(-2)).toMatch(/^Agent: /);
      expect(parseCommitAuthorLab(entry.message)).not.toBeNull();
    }
    expect(calls).toEqual([]);
    expect(logs.join("\n")).toContain("release/3.23.2");
    expect(logs.join("\n")).toContain("v3.23.1");
    expect(logs.join("\n")).toContain(".changes/fix.md");
    expect(logs.join("\n")).toContain("--version 3.23.2");
    expect(logs.join("\n")).toContain("--date 2026-12-24");
    expect(logs.join("\n")).toMatch(/dry run/i);
    expect(git(f.root, "branch", "--list", "release/3.23.2")).toBe("");
    expect(git(f.root, "rev-parse", "--abbrev-ref", "HEAD")).toBe(f.originalBranch);
    expect(git(f.root, "status", "--porcelain")).toBe("");
  });

  test("cherry-picks non-merge commits with rewritten trailers, copies the fragment, prepares, pushes and opens the PR", async () => {
    const f = fixture();
    const prepared: { cwd: string; args: string[] }[] = [];
    const pushed: string[] = [];
    const opened: any[] = [];
    const result = await runBackportInRepo({
      cwd: f.root,
      remote: "origin",
      pr: f.pr,
      dryRun: false,
      now: () => new Date("2026-12-24T05:06:07Z"),
      build: async () => {},
      prepare: async (cwd, args) => {
        prepared.push({ cwd, args: [...args] });
        const { version, trailer } = prepareArgsOf(args);
        commit(cwd, `release: bump material to ${version}\n\n${trailer}`, {
          "RELEASE.md": `${version}\n`,
          "scripts/fixtures/sass-config-release-baseline.json": `${JSON.stringify({ sources: { main: "next" } }, null, 2)}\n`,
        });
      },
      push: async (_cwd, branch) => { pushed.push(branch); },
      openPr: async (_cwd, spec) => { opened.push(spec); return "https://github.com/floor/material/pull/999"; },
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected an opened release PR");
    expect(result.prUrl).toBe("https://github.com/floor/material/pull/999");
    expect(prepared).toHaveLength(1);
    expect(prepareArgsOf(prepared[0]!.args)).toEqual({
      version: "3.23.2",
      date: "2026-12-24",
      trailer: "Agent: DeepSeek V4.1 Flash · implementer",
    });
    expect(pushed).toEqual(["release/3.23.2"]);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({
      base: "main",
      branch: "release/3.23.2",
      labels: ["release", "full-ci"],
    });
    expect(opened[0].title).toMatch(/3\.23\.2/);
    expect(opened[0].body).toContain("#2206");
    expect(opened[0].body).toContain("### Release-owned stylesheet baseline");
    expect(opened[0].body).toContain('- `~ sources.main: "base" -> "next"`');
    expect(result.headSha).toBeDefined();
    expect(result.headSha).toBe(git(f.root, "rev-parse", "release/3.23.2"));
    expect(git(f.root, "rev-parse", "--abbrev-ref", "HEAD")).toBe(f.originalBranch);
    expect(git(f.root, "status", "--porcelain")).toBe("");
    expect(git(f.root, "show", "release/3.23.2:src/button.ts")).toContain("a = 2");
    expect(git(f.root, "show", "release/3.23.2:src/side.ts")).toContain("side = 1");
    expect(git(f.root, "show", "release/3.23.2:.changes/fix.md")).toContain("Preserve the pressed corner");
    expect(git(f.root, "show", "release/3.23.2:RELEASE.md")).toBe("3.23.2");
    const log = git(f.root, "log", "--format=%H%x1f%B%x1e", `${f.base}..release/3.23.2`);
    const entries = log.split("\x1e").map((entry) => entry.trim()).filter(Boolean).map((entry) => {
      const [sha, ...rest] = entry.split("\x1f");
      return { sha: sha!, message: rest.join("\x1f") };
    });
    expect(entries.some((entry) => entry.message.startsWith("Merge branch 'side'"))).toBe(false);
    for (const entry of entries.filter((entry) => !entry.message.startsWith("release: bump material"))) {
      expect(parseCommitAuthorLab(entry.message), entry.message).not.toBeNull();
    }
    for (const source of [f.c1, f.side, f.fragmentCommit]) {
      const picked = entries.find((entry) => entry.message.includes(`(cherry picked from commit ${source})`));
      expect(picked).toBeDefined();
      const lines = picked!.message.trimEnd().split("\n");
      expect(lines.at(-1)).toBe(`(cherry picked from commit ${source})`);
      expect(lines.at(-2)).toMatch(/^Agent: /);
    }
  });

  test("copies a PR fragment that the picked commits did not bring", async () => {
    const f = fixture();
    const pr: BackportPrInfo = { ...f.pr, commits: [{ oid: f.c1 }] };
    const result = await runBackportInRepo({
      cwd: f.root,
      remote: "origin",
      pr,
      dryRun: false,
      now: () => new Date("2026-12-24T05:06:07Z"),
      build: async () => {},
      prepare: async (cwd, args) => {
        const { version, trailer } = prepareArgsOf(args);
        commit(cwd, `release: bump material to ${version}\n\n${trailer}`, { "RELEASE.md": `${version}\n` });
      },
      push: async () => {},
      openPr: async () => "https://example.test/pr/2",
    });
    expect(result.status).toBe("ok");
    expect(git(f.root, "show", "release/3.23.2:.changes/fix.md")).toContain("Preserve the pressed corner");
    expect(git(f.root, "ls-tree", "--name-only", "release/3.23.2", "src/side.ts")).toBe("");
  });

  test("refuses a PR that touches the API surface before changing anything", async () => {
    const f = fixture();
    const exportsChanged = `${JSON.stringify({
      name: "material",
      version: "3.23.1",
      exports: { ".": "./dist/index.js", "./extra": "./dist/extra.js" },
    }, null, 2)}\n`;
    for (const pr of [
      { ...f.pr, files: [...f.pr.files, { path: "scripts/fixtures/root-exports.json" }] },
      { ...f.pr, files: [{ path: "package.json" }], headPackageJson: exportsChanged },
    ]) {
      await expect(runBackportInRepo({
        cwd: f.root,
        remote: "origin",
        pr,
        dryRun: false,
        now: () => new Date("2026-12-24T05:06:07Z"),
        build: async () => { throw new Error("build must not run"); },
        prepare: async () => { throw new Error("prepare must not run"); },
        push: async () => { throw new Error("push must not run"); },
        openPr: async () => { throw new Error("openPr must not run"); },
      })).rejects.toThrow(/API surface/);
    }
    expect(git(f.root, "branch", "--list", "release/3.23.2")).toBe("");
    expect(git(f.root, "status", "--porcelain")).toBe("");
  });

  test("builds the receiving tree after the picks and before release:prepare", async () => {
    const f = fixture();
    const steps: string[] = [];
    const result = await runBackportInRepo({
      cwd: f.root,
      remote: "origin",
      pr: f.pr,
      dryRun: false,
      now: () => new Date("2026-12-24T05:06:07Z"),
      build: async (cwd) => {
        steps.push("build");
        expect(readFileSync(join(cwd, "src/button.ts"), "utf8")).toContain("a = 2");
        expect(existsSync(join(cwd, ".changes/fix.md"))).toBe(true);
        writeFiles(cwd, { "dist/source-hash": "receiving-tree-hash\n" });
      },
      prepare: async (cwd, args) => {
        steps.push("prepare");
        if (!existsSync(join(cwd, "dist/source-hash"))) {
          throw new Error("assertDistFromTree: missing dist/source-hash");
        }
        const { version, trailer } = prepareArgsOf(args);
        commit(cwd, `release: bump material to ${version}\n\n${trailer}`, { "RELEASE.md": `${version}\n` });
      },
      push: async () => { steps.push("push"); },
      openPr: async () => { steps.push("openPr"); return "https://example.test/pr/3"; },
    });
    expect(result.status).toBe("ok");
    expect(steps).toEqual(["build", "prepare", "push", "openPr"]);
  });

  test("a failed run removes the local release branch it created", async () => {
    const f = fixture();
    await expect(runBackportInRepo({
      cwd: f.root,
      remote: "origin",
      pr: f.pr,
      dryRun: false,
      now: () => new Date("2026-12-24T05:06:07Z"),
      build: async () => {},
      prepare: async () => { throw new Error("prepare failed"); },
      push: async () => { throw new Error("push must not run"); },
      openPr: async () => { throw new Error("openPr must not run"); },
    })).rejects.toThrow(/prepare failed/);
    expect(git(f.root, "branch", "--list", "release/3.23.2")).toBe("");
    expect(git(f.root, "rev-parse", "--abbrev-ref", "HEAD")).toBe(f.originalBranch);
    expect(git(f.root, "status", "--porcelain")).toBe("");
  });

  test("refuses a PR with no .changes fragment, an unmerged PR, or a PR not into next", async () => {
    const f = fixture();
    const run = (pr: BackportPrInfo) => runBackportInRepo({
      cwd: f.root,
      remote: "origin",
      pr,
      dryRun: true,
      now: () => new Date("2026-12-24T05:06:07Z"),
    });
    await expect(run({ ...f.pr, files: [{ path: "src/button.ts" }] })).rejects.toThrow(/fragment/);
    await expect(run({ ...f.pr, state: "OPEN" })).rejects.toThrow(/merged/i);
    await expect(run({ ...f.pr, baseRefName: "main" })).rejects.toThrow(/next/);
    expect(existsSync(join(f.root, ".changes", "fix.md"))).toBe(false);
    expect(git(f.root, "branch", "--list", "release/3.23.2")).toBe("");
  });
});

describe("backport CLI input", () => {
  test("reads the base package at the PR merge commit's first parent, not next's later tip", async () => {
    const baseAtMerge = "4".repeat(40);
    const laterTip = "5".repeat(40);
    const mergeCommit = "6".repeat(40);
    const headCommit = "7".repeat(40);
    const cleanBase = JSON.stringify({
      name: "material",
      version: "3.23.1",
      exports: { ".": "./dist/index.js" },
    });
    const laterBase = JSON.stringify({
      name: "material",
      version: "3.24.0",
      exports: { ".": "./dist/index.js", "./new": "./dist/new.js" },
    });
    const seen: string[] = [];
    const gh = async (args: readonly string[]): Promise<string> => {
      seen.push(args.join(" "));
      if (args[0] === "repo") return "floor/material";
      if (args[0] === "pr") {
        return JSON.stringify({
          number: 2206,
          title: "fix(button): preserve shape",
          state: "MERGED",
          mergedAt: "2026-12-24T00:00:00Z",
          baseRefName: "next",
          baseRefOid: laterTip,
          headRefOid: headCommit,
          mergeCommit: { oid: mergeCommit },
          commits: [{ oid: headCommit }],
        });
      }
      if (args[0] === "api" && args[1]?.includes("/pulls/2206/files")) {
        return JSON.stringify([
          { filename: "src/button.ts" },
          { filename: ".changes/fix.md" },
          { filename: "package.json" },
        ]);
      }
      if (args[0] === "api" && args[1]?.includes(`/git/commits/${mergeCommit}`)) {
        return JSON.stringify({ sha: mergeCommit, parents: [{ sha: baseAtMerge }], tree: { sha: "8".repeat(40) } });
      }
      if (args[0] === "api" && args[1]?.includes(`contents/package.json?ref=${baseAtMerge}`)) return cleanBase;
      if (args[0] === "api" && args[1]?.includes(`contents/package.json?ref=${headCommit}`)) return cleanBase;
      if (args[0] === "api" && args[1]?.includes(`contents/package.json?ref=${laterTip}`)) return laterBase;
      throw new Error(`unexpected gh ${args.join(" ")}`);
    };
    const info = await readPrInfo("/tmp", 2206, gh as never);
    expect(info.basePackageJson).toBe(cleanBase);
    expect(info.headPackageJson).toBe(cleanBase);
    expect(seen.some((line) => line.includes(`contents/package.json?ref=${baseAtMerge}`))).toBe(true);
    expect(seen.some((line) => line.includes(`contents/package.json?ref=${laterTip}`))).toBe(false);
  });

  test("--dry-run still fetches tags before planning", async () => {
    const f = fixture();
    let fetched = 0;
    const result = await runBackportCli(["2206", "--dry-run"], {
      cwd: f.root,
      now: () => new Date("2026-12-24T05:06:07Z"),
      fetchTags: async () => { fetched++; },
      readPr: async () => f.pr,
      log: () => {},
    });
    expect(fetched).toBe(1);
    expect(result.status).toBe("dry-run");
    if (result.status !== "dry-run") throw new Error("expected dry-run");
    expect(result.plan.version).toBe("3.23.2");
  });
});
