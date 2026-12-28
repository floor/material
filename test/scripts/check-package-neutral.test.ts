import { describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repoRoot = resolve(import.meta.dir, "../..");
const script = resolve(repoRoot, "scripts/release/check-package-neutral.ts");

const buildSource = `import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("dist", { recursive: true });
writeFileSync("dist/out.txt", readFileSync("src/source.txt", "utf8"));
`;

const basePackage = {
  name: "package-neutral-fixture",
  version: "1.0.0",
  files: ["dist", "src/styles"],
  scripts: { build: "bun build-fixture.ts" },
};

function writeFixtureFiles(repo: string, packageJson: typeof basePackage, options: { build?: string; readme?: string; source?: string } = {}) {
  mkdirSync(join(repo, "src/styles"), { recursive: true });
  mkdirSync(join(repo, ".github/workflows"), { recursive: true });
  writeFileSync(join(repo, "package.json"), JSON.stringify(packageJson, null, 2) + "\n");
  writeFileSync(join(repo, "README.md"), options.readme ?? "# Package neutral fixture\n");
  writeFileSync(join(repo, "LICENSE"), "MIT\n");
  writeFileSync(join(repo, "src/source.txt"), options.source ?? "same content\n");
  writeFileSync(join(repo, "src/styles/fixture.scss"), "a { color: red; }\n");
  writeFileSync(join(repo, "build-fixture.ts"), options.build ?? buildSource);
  writeFileSync(join(repo, ".github/workflows/publish.yml"), `name: Publish
on: workflow_dispatch
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - name: The published manifest and README
        run: |
          npm pkg delete scripts eslintConfig typedocOptions
`);
}

function git(repo: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd: repo,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
  }).trim();
}

function fixtureRepo(options: { build?: string } = {}): { repo: string; base: string } {
  const repo = mkdtempSync(join(tmpdir(), "package-neutral-test-"));
  writeFixtureFiles(repo, basePackage, { build: options.build });
  git(repo, ["init", "-q"]);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "base"]);
  return { repo, base: git(repo, ["rev-parse", "HEAD"]) };
}

function commit(repo: string, message: string, change: () => void): string {
  change();
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", message]);
  return git(repo, ["rev-parse", "HEAD"]);
}

function check(repo: string, base: string, head: string): { status: number; stdout: string; stderr: string } {
  const result = spawnSync("bun", [script, base, head], { cwd: repo, encoding: "utf8" });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

describe("check-package-neutral", () => {
  test("passes for a scripts-only package.json change", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "scripts only", () => {
        const pkg = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
        pkg.scripts.lint = "echo fixture";
        writeFileSync(join(repo, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: identical");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("ignores checkout-specific token catalogue sourceCommit provenance", () => {
    const catalogueBuild = `import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("dist/tokens", { recursive: true });
writeFileSync("dist/out.txt", readFileSync("src/source.txt", "utf8"));
const commit = process.env.MTRL_CATALOGUE_COMMIT ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
writeFileSync("dist/tokens/catalogue.json", JSON.stringify({ sourceCommit: commit }) + "\\n");
`;
    const { repo, base } = fixtureRepo({ build: catalogueBuild });
    try {
      const head = commit(repo, "tooling only after catalogue build", () => {
        writeFileSync(join(repo, "scripts-note.txt"), "tooling\n");
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: identical");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("passes as README.md only and prints the README difference", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "readme change", () => {
        writeFileSync(join(repo, "README.md"), "# Package neutral fixture\nchanged line\n");
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: README.md only");
      expect(result.stdout).toContain("package/README.md: byte ");
      expect(result.stdout).toMatch(/(?:0x[0-9a-f]{2}|EOF) != (?:0x[0-9a-f]{2}|EOF)/);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when README changes along with one byte in dist", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "readme and dist byte", () => {
        writeFileSync(join(repo, "README.md"), "# Package neutral fixture\nchanged line\n");
        writeFileSync(join(repo, "src/source.txt"), "same contenT\n");
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package neutral: FAILED");
      expect(result.stderr).toContain("package/README.md: byte ");
      expect(result.stderr).toContain("package/dist/out.txt: byte ");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when a second README differs", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "second readme", () => {
        writeFileSync(join(repo, "README.md"), "# Package neutral fixture\nchanged line\n");
        writeFileSync(join(repo, "build-fixture.ts"), `import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("dist", { recursive: true });
writeFileSync("dist/out.txt", readFileSync("src/source.txt", "utf8"));
writeFileSync("dist/README.md", "other readme\\n");
`);
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package/dist/README.md: only in with-tooling");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails and lists a changed byte in dist", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "dist byte", () => {
        writeFileSync(join(repo, "src/source.txt"), "same contenT\n");
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package/dist/out.txt: byte ");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("errors on identical input commits", () => {
    const { repo, base } = fixtureRepo();
    try {
      const result = check(repo, base, base);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("identical input commits");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("errors when a build produces no dist output", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "no build output", () => {
        writeFileSync(join(repo, "build-fixture.ts"), `import { mkdirSync } from "node:fs";\nmkdirSync("dist", { recursive: true });\n`);
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("missing build output");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);
});
