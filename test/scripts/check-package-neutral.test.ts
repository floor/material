import { describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { localActionSha256, validatePackageChain, workflowJobSha256 } from "../../scripts/release/check-package-neutral";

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

const realPublishWorkflow = readFileSync(join(repoRoot, ".github/workflows/publish.yml"), "utf8");
const realCiWorkflow = readFileSync(join(repoRoot, ".github/workflows/ci.yml"), "utf8");

function mainWorkflow(file: string): string | null {
  try {
    return execFileSync("git", ["show", `origin/main:${file}`], { cwd: repoRoot, encoding: "utf8" }).toString();
  } catch {
    return null;
  }
}
const realMainPublish = mainWorkflow(".github/workflows/publish.yml");
const realMainCi = mainWorkflow(".github/workflows/ci.yml");
const mainWorkflowsAvailable = realMainPublish !== null && realMainCi !== null;

// Exact origin/main (83ba1b2bf) versions of the two differing steps (fallback for shallow clones).
const fallbackMainPublishWorkflow = realPublishWorkflow.replace(
`          for delay in 15 30 0; do
            if bunx playwright install --with-deps chromium; then
              break
            else
              status=$?
            fi
            if [ "$delay" -eq 0 ]; then
              exit "$status"
            fi
            echo "::warning::Playwright Chromium install exited $status; retrying in \${delay}s"
            sleep "$delay"
          done`,
`          bunx playwright install --with-deps chromium`,
);

const nextCiLabels = "${{ (github.event.label.name == 'full-ci' || contains(github.event.pull_request.labels.*.name, 'full-ci')) && 'full-ci' || '' }}";
const mainCiLabels = "${{ join(github.event.pull_request.labels.*.name, ' ') }}";
const fallbackMainCiWorkflow = realCiWorkflow.replace(
`            pulls=$(gh api "repos/$GITHUB_REPOSITORY/commits/$sha/pulls")
            merged_found=$(jq -r --arg sha "$sha" --arg branch "$branch" '[.[] | select(.merged_at != null and .merge_commit_sha == $sha and .base.ref == $branch)] | length' <<< "$pulls")
            if [ "$merged_found" -gt 0 ]; then
              jq -r --arg sha "$sha" --arg branch "$branch" '[.[] | select(.merged_at != null and .merge_commit_sha == $sha and .base.ref == $branch) | .body // ""][0] // ""' <<< "$pulls" \\
                > analysis/size-push-pr-body.txt
            elif [ "$GITHUB_EVENT_NAME" = workflow_dispatch ] && [ -z "$NIGHTLY_NEXT_REVISION" ]; then
              head_ref="\${GITHUB_REF#refs/heads/}"
              if [ "$GITHUB_REF" = "refs/heads/$head_ref" ] && [[ "$head_ref" =~ ^forward-merge/v[0-9]+\\.[0-9]+\\.[0-9]+$ ]]; then
                jq -r --arg sha "$GITHUB_SHA" --arg head "$head_ref" --arg repo "$GITHUB_REPOSITORY" \\
                  '[.[] | select(.state == "open" and .merged_at == null and .head.sha == $sha and .head.ref == $head and .head.repo.full_name == $repo and .base.ref == "next" and .user.login == "github-actions[bot]") | .body // ""][0] // ""' \\
                  <<< "$pulls" > analysis/size-push-pr-body.txt
              else
                : > analysis/size-push-pr-body.txt
              fi
            else
              : > analysis/size-push-pr-body.txt
            fi`,
`            gh api "repos/$GITHUB_REPOSITORY/commits/$sha/pulls" |
              jq -r --arg sha "$sha" --arg branch "$branch" '[.[] | select(.merged_at != null and .merge_commit_sha == $sha and .base.ref == $branch) | .body // ""][0] // ""' \\
              > analysis/size-push-pr-body.txt`,
).replaceAll(nextCiLabels, mainCiLabels);
const mainPublishWorkflow = realMainPublish ?? fallbackMainPublishWorkflow;
const mainCiWorkflow = realMainCi ?? fallbackMainCiWorkflow;

const catalogueBuild = (note?: string) => `import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("dist/tokens", { recursive: true });
writeFileSync("dist/out.txt", readFileSync("src/source.txt", "utf8"));
const commit = process.env.MTRL_CATALOGUE_COMMIT ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
writeFileSync("dist/tokens/catalogue.json", JSON.stringify({ sourceCommit: commit${note ? `, note: ${JSON.stringify(note)}` : ""} }) + "\\n");
`;

function writeFixtureFiles(repo: string, packageJson: typeof basePackage, options: { build?: string; readme?: string; source?: string; workflow?: string; ciWorkflow?: string; extraFiles?: Record<string, string> } = {}) {
  mkdirSync(join(repo, "src/styles"), { recursive: true });
  mkdirSync(join(repo, ".github/workflows"), { recursive: true });
  mkdirSync(join(repo, "scripts"), { recursive: true });
  writeFileSync(join(repo, "package.json"), JSON.stringify(packageJson, null, 2) + "\n");
  writeFileSync(join(repo, "README.md"), options.readme ?? "# Package neutral fixture\n");
  writeFileSync(join(repo, "LICENSE"), "MIT\n");
  writeFileSync(join(repo, "src/source.txt"), options.source ?? "same content\n");
  writeFileSync(join(repo, "src/styles/fixture.scss"), "a { color: red; }\n");
  writeFileSync(join(repo, "build-fixture.ts"), options.build ?? buildSource);
  writeFileSync(join(repo, ".github/workflows/publish.yml"), options.workflow ?? realPublishWorkflow);
  writeFileSync(join(repo, ".github/workflows/ci.yml"), options.ciWorkflow ?? realCiWorkflow);
  // Use the repository's real staging entry point and helpers in the fixture.
  for (const file of ["scripts/stage-package.ts", "scripts/package-stage.ts", "scripts/package-styles.ts"]) {
    writeFileSync(join(repo, file), readFileSync(join(repoRoot, file), "utf8"));
  }
  for (const [file, content] of Object.entries(options.extraFiles ?? {})) {
    mkdirSync(join(repo, dirname(file)), { recursive: true });
    writeFileSync(join(repo, file), content);
  }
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

function fixtureRepo(options: { build?: string; workflow?: string; ciWorkflow?: string; extraFiles?: Record<string, string> } = {}): { repo: string; base: string } {
  const repo = mkdtempSync(join(tmpdir(), "package-neutral-test-"));
  writeFixtureFiles(repo, basePackage, { build: options.build, workflow: options.workflow, ciWorkflow: options.ciWorkflow, extraFiles: options.extraFiles });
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

type TarFile = { content: string | Buffer; mode?: number };

function writeTgz(destination: string, files: Record<string, TarFile>): string {
  const directory = mkdtempSync(join(tmpdir(), "package-neutral-tar-"));
  try {
    const entries = Object.keys(files).sort();
    for (const file of entries) {
      const full = join(directory, file);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, files[file]!.content);
      chmodSync(full, files[file]!.mode ?? 0o644);
    }
    execFileSync("tar", [
      "-czf", destination,
      "--format=gnu",
      "--mtime=@0",
      "--owner=0",
      "--group=0",
      "--numeric-owner",
      "--no-recursion",
      "-C", directory,
      ...entries,
    ], { stdio: "ignore" });
    return destination;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function twoCommits(): { repo: string; base: string; head: string } {
  const repo = mkdtempSync(join(tmpdir(), "package-neutral-given-"));
  git(repo, ["init", "-q"]);
  writeFileSync(join(repo, "note.txt"), "base\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "base"]);
  const base = git(repo, ["rev-parse", "HEAD"]);
  writeFileSync(join(repo, "note.txt"), "head\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "head"]);
  const head = git(repo, ["rev-parse", "HEAD"]);
  return { repo, base, head };
}

function checkGiven(
  repo: string,
  base: string,
  head: string,
  left: Record<string, TarFile>,
  right: Record<string, TarFile>,
): { status: number; stdout: string; stderr: string } {
  const directory = mkdtempSync(join(tmpdir(), "package-neutral-given-files-"));
  try {
    const leftTgz = writeTgz(join(directory, "without.tgz"), left);
    const rightTgz = writeTgz(join(directory, "with.tgz"), right);
    const result = spawnSync(
      "bun",
      [script, "--tgz", leftTgz, rightTgz, "--commits", base, head],
      { cwd: repo, encoding: "utf8" },
    );
    return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function fixturePackageJson(scripts: Record<string, string>, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    name: "package-neutral-fixture",
    version: "1.0.0",
    ...extra,
    scripts,
  }, null, 2) + "\n";
}

function fixtureTarFiles(packageJson: string | Buffer, overrides: Record<string, TarFile> = {}): Record<string, TarFile> {
  return {
    "package/package.json": { content: packageJson },
    "package/README.md": { content: "# Package neutral fixture\n" },
    "package/dist/out.txt": { content: "same content\n" },
    ...overrides,
  };
}

describe("check-package-neutral", () => {
  test("passes for a scripts-only package.json change with origin/next's real workflow files", () => {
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
      expect(result.stdout).toContain("package neutral: chain scripts:");
      expect(result.stdout).toContain("scripts/stage-package.ts [covered by packed comparison]");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("passes as sourceCommit only when each build records its own commit id", () => {
    const { repo, base } = fixtureRepo({ build: catalogueBuild() });
    try {
      const head = commit(repo, "tooling only after catalogue build", () => {
        writeFileSync(join(repo, "scripts-note.txt"), "tooling\n");
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: sourceCommit only");
      expect(result.stdout).toContain("dist/tokens/catalogue.json sourceCommit differs");
      expect(result.stdout).toContain(base);
      expect(result.stdout).toContain(head);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when one build records a wrong catalogue commit id", () => {
    const { repo, base } = fixtureRepo({ build: catalogueBuild() });
    try {
      const head = commit(repo, "wrong catalogue commit id", () => {
        writeFileSync(join(repo, "build-fixture.ts"), `import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("dist/tokens", { recursive: true });
writeFileSync("dist/out.txt", readFileSync("src/source.txt", "utf8"));
writeFileSync("dist/tokens/catalogue.json", JSON.stringify({ sourceCommit: ${JSON.stringify(base)} }) + "\\n");
`);
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package neutral: FAILED");
      expect(result.stderr).toContain("package/dist/tokens/catalogue.json");
      expect(result.stderr).toContain("sourceCommit");
      expect(result.stderr).toContain("does not equal packaged commit");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when a second catalogue field differs", () => {
    const { repo, base } = fixtureRepo({ build: catalogueBuild("base") });
    try {
      const head = commit(repo, "second catalogue field", () => {
        writeFileSync(join(repo, "build-fixture.ts"), catalogueBuild("head"));
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package neutral: FAILED");
      expect(result.stderr).toContain("package/dist/tokens/catalogue.json");
      expect(result.stderr).toContain("a field other than sourceCommit differs");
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

  test("passes README.md only with real catalogue sourceCommit differences", () => {
    const { repo, base } = fixtureRepo({ build: catalogueBuild() });
    try {
      const head = commit(repo, "readme and catalogue provenance", () => {
        writeFileSync(join(repo, "README.md"), "# Package neutral fixture\nchanged line\n");
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: README.md only");
      expect(result.stdout).toContain("dist/tokens/catalogue.json sourceCommit differs");
      expect(result.stdout).toContain("package/README.md: byte ");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when a commit changes only the staging entry point", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "stager change", () => {
        writeFileSync(join(repo, "scripts/stage-package.ts"), `import { writeFileSync } from "node:fs";
import { PACKAGE_STAGE, stagePackage } from "./package-stage";
await stagePackage(PACKAGE_STAGE);
writeFileSync(\`\${PACKAGE_STAGE}/dist/only-in-head.txt\`, "changed stager\\n");
`);
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package/dist/only-in-head.txt: only in with-tooling");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when publish.yml's staging step drifts", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "stage drift", () => {
        const workflow = readFileSync(join(repo, ".github/workflows/publish.yml"), "utf8");
        writeFileSync(
          join(repo, ".github/workflows/publish.yml"),
          workflow.replace("bun scripts/stage-package.ts", "bun scripts/other-stage.ts"),
        );
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('publish.yml "Stage the published tree" step drifted');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when publish.yml adds a pack option", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "extra pack option", () => {
        const path = join(repo, ".github/workflows/publish.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(path, workflow.replace("npm pack --pack-destination ..", "npm pack --pack-destination .. --ignore-scripts"));
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('publish.yml "Pack the tarball" step drifted');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when release-verify packaging drifts", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "release-verify pack drift", () => {
        const path = join(repo, ".github/workflows/publish.yml");
        const workflow = readFileSync(path, "utf8");
        const start = workflow.indexOf("  release-verify:");
        const drifted = workflow.slice(0, start) +
          workflow.slice(start).replace("npm pack --pack-destination ..", "npm pack --pack-destination .. --ignore-scripts");
        writeFileSync(path, drifted);
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('publish.yml release-verify "Pack the tarball" step drifted');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when ci.yml release candidate packing drifts", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "ci candidate pack drift", () => {
        const path = join(repo, ".github/workflows/ci.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(
          path,
          workflow.replace(
            "npm pack --pack-destination ../analysis/release-candidate",
            "npm pack --pack-destination ../analysis/release-candidate --ignore-scripts",
          ),
        );
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('ci.yml "Pack release candidate tarball" step drifted');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when publish.yml adds an extra command before npm pack", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "publish extra command before npm pack", () => {
        const path = join(repo, ".github/workflows/publish.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(
          path,
          workflow.replace(
            "          npm pack --pack-destination ..",
            "          echo extra >> dist/out.txt\n          npm pack --pack-destination ..",
          ),
        );
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('publish.yml "Pack the tarball" step drifted');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when publish.yml swaps two lines in Pack the tarball", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "publish swapped pack lines", () => {
        const path = join(repo, ".github/workflows/publish.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(
          path,
          workflow.replace(
            "          npm pack --pack-destination ..\n          set -- ../material-*.tgz",
            "          set -- ../material-*.tgz\n          npm pack --pack-destination ..",
          ),
        );
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('publish.yml "Pack the tarball" step drifted');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when ci.yml adds an extra command before npm pack", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "ci extra command before npm pack", () => {
        const path = join(repo, ".github/workflows/ci.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(
          path,
          workflow.replace(
            "            npm pack --pack-destination ../analysis/release-candidate",
            "            echo extra >> dist/out.txt\n            npm pack --pack-destination ../analysis/release-candidate",
          ),
        );
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('ci.yml "Pack release candidate tarball" step drifted');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when ci.yml swaps two lines in Pack release candidate tarball", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "ci swapped pack lines", () => {
        const path = join(repo, ".github/workflows/ci.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(
          path,
          workflow.replace(
            "            npm pkg delete scripts eslintConfig typedocOptions\n            npm pack --pack-destination ../analysis/release-candidate",
            "            npm pack --pack-destination ../analysis/release-candidate\n            npm pkg delete scripts eslintConfig typedocOptions",
          ),
        );
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('ci.yml "Pack release candidate tarball" step drifted');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("warns when publish.yml adds an extra root step between stage and pack and still passes when packages match", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "extra root step between stage and pack", () => {
        const path = join(repo, ".github/workflows/publish.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(
          path,
          workflow.replace(
            "      - name: Pack the tarball",
            "      - name: Extra root step\n        run: echo extra >> .package-stage/dist/out.txt\n      - name: Pack the tarball",
          ),
        );
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: identical");
      expect(result.stderr).toContain("a person must read these");
      expect(result.stderr).toContain("publish.yml verify");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("warns when publish.yml changes an env value in a package job and still passes when packages match", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "changed env in publish verify", () => {
        const path = join(repo, ".github/workflows/publish.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(
          path,
          workflow.replace('TEAM_LOGINS: "floor,drjonze"', 'TEAM_LOGINS: "floor"'),
        );
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: identical");
      expect(result.stderr).toContain("a person must read these");
      expect(result.stderr).toContain("publish.yml verify");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("warns when ci.yml adds an extra step in the candidate package job and still passes when packages match", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "extra step in ci package job", () => {
        const path = join(repo, ".github/workflows/ci.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(
          path,
          workflow.replace(
            "      - name: Pack release candidate tarball",
            "      - name: Extra CI package step\n        run: echo extra >> dist/out.txt\n      - name: Pack release candidate tarball",
          ),
        );
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: identical");
      expect(result.stderr).toContain("a person must read these");
      expect(result.stderr).toContain("ci.yml package");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("passes with origin/main's real publish.yml and ci.yml workflow jobs", () => {
    if (!mainWorkflowsAvailable) return;
    const { repo, base } = fixtureRepo({ workflow: mainPublishWorkflow, ciWorkflow: mainCiWorkflow });
    try {
      const head = commit(repo, "scripts only on main workflows", () => {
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

  test("warns when one byte changes in origin/main's publish.yml or ci.yml jobs and still passes when packages match", () => {
    if (!mainWorkflowsAvailable) return;
    const { repo, base } = fixtureRepo({ workflow: mainPublishWorkflow, ciWorkflow: mainCiWorkflow });
    try {
      const pubHead = commit(repo, "one byte change in main preview-verify", () => {
        writeFileSync(
          join(repo, ".github/workflows/publish.yml"),
          mainPublishWorkflow.replace("bunx playwright install --with-deps chromium", "bunx playwright install --with-deps chromiuM"),
        );
      });
      const pubResult = check(repo, base, pubHead);
      expect(pubResult.status, pubResult.stderr).toBe(0);
      expect(pubResult.stdout).toContain("package neutral: identical");
      expect(pubResult.stderr).toContain("a person must read these");
      expect(pubResult.stderr).toContain("publish.yml preview-verify");

      const ciHead = commit(repo, "one byte change in main ci package", () => {
        writeFileSync(join(repo, ".github/workflows/publish.yml"), mainPublishWorkflow);
        writeFileSync(
          join(repo, ".github/workflows/ci.yml"),
          mainCiWorkflow.replace("analysis/size-push-pr-body.txt", "analysis/size-push-pr-bodY.txt"),
        );
      });
      const ciResult = check(repo, base, ciHead);
      expect(ciResult.status, ciResult.stderr).toBe(0);
      expect(ciResult.stdout).toContain("package neutral: identical");
      expect(ciResult.stderr).toContain("a person must read these");
      expect(ciResult.stderr).toContain("ci.yml package");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("warns when only the ci build job changes and still passes when packages match", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "build job change", () => {
        const path = join(repo, ".github/workflows/ci.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(
          path,
          workflow.replace(
            "MTRL_CATALOGUE_INPUT_GRAPH: analysis/catalogue-identity-inputs.json",
            "MTRL_CATALOGUE_INPUT_GRAPH: analysis/catalogue-identity-inputs-v2.json",
          ),
        );
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: identical");
      expect(result.stderr).toContain("a person must read these");
      expect(result.stderr).toContain("ci.yml build");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("warns when a new job is inserted in between and still passes when packages match", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "new job in chain", () => {
        const path = join(repo, ".github/workflows/ci.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(
          path,
          workflow.replace(
            "  build:\n    needs: changes\n",
            "  prepare:\n    needs: changes\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo prepare\n  build:\n    needs: [changes, prepare]\n",
          ),
        );
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: identical");
      expect(result.stderr).toContain("a person must read these");
      expect(result.stderr).toContain("unknown job in package chain");
      expect(result.stderr).toContain("ci.yml#prepare");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when an uploaded artifact is renamed", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "renamed artifact", () => {
        const path = join(repo, ".github/workflows/ci.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(path, workflow.replace("          name: dist\n", "          name: dist-renamed\n"));
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('artifact name "dist" cannot be resolved');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when a chain need cannot be resolved", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "unresolved need", () => {
        const path = join(repo, ".github/workflows/ci.yml");
        const workflow = readFileSync(path, "utf8");
        writeFileSync(path, workflow.replace("  build:\n    needs: changes\n", "  build:\n    needs: [changes, missing]\n"));
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('needs "missing" cannot be resolved');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("passes when a covered build script changes without changing the packed package", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "covered build script comment", () => {
        const path = join(repo, "build-fixture.ts");
        writeFileSync(path, "// covered by the packed comparison\n" + readFileSync(path, "utf8"));
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: identical");
      expect(result.stdout).toContain("build-fixture.ts [covered by packed comparison]");
      expect(result.stderr).toContain("a person must read these");
      expect(result.stderr).toContain("changed script build-fixture.ts [covered by packed comparison]");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("warns when a non-covered repository script called by a chain job changes and still passes when packages match", () => {
    const { repo, base } = fixtureRepo({ extraFiles: { "scripts/ci-artifact.ts": "// base\n" } });
    try {
      const head = commit(repo, "non-covered script change", () => {
        writeFileSync(join(repo, "scripts/ci-artifact.ts"), "// head\n");
      });
      const result = check(repo, base, head);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: identical");
      expect(result.stderr).toContain("a person must read these");
      expect(result.stderr).toContain("changed script scripts/ci-artifact.ts [must match between commits]");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("warns when a local action used by a chain job changes", () => {
    const dir = mkdtempSync(join(tmpdir(), "package-neutral-action-"));
    try {
      mkdirSync(join(dir, ".github/workflows"), { recursive: true });
      mkdirSync(join(dir, ".github/actions/demo"), { recursive: true });
      const action = (message: string) => `name: Demo\ndescription: Demo\nruns:\n  using: composite\n  steps:\n    - run: echo ${message}\n      shell: bash\n`;
      writeFileSync(join(dir, ".github/actions/demo/action.yml"), action("base"));
      writeFileSync(
        join(dir, ".github/workflows/publish.yml"),
        "name: Publish\non: workflow_dispatch\njobs:\n  verify:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: ./.github/actions/demo\n      - name: Stage the published tree\n        run: bun scripts/stage-package.ts\n      - name: Pack the tarball\n        working-directory: .package-stage\n        run: npm pack --pack-destination ..\n",
      );
      const pins = {
        jobs: { ".github/workflows/publish.yml#verify": [workflowJobSha256(dir, ".github/workflows/publish.yml", "verify")] },
        localActions: { ".github/actions/demo": [localActionSha256(dir, ".github/actions/demo")] },
        reusableWorkflows: {},
      };
      const clean = validatePackageChain(dir, pins);
      expect(clean.localActions).toEqual([".github/actions/demo"]);
      expect(clean.warnings).toEqual([]);
      writeFileSync(join(dir, ".github/actions/demo/action.yml"), action("changed"));
      const changed = validatePackageChain(dir, pins);
      expect(changed.warnings.join("\n")).toContain("local action .github/actions/demo changed");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("fails when a commit changes bun.lock", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "lockfile change", () => {
        writeFileSync(join(repo, "bun.lock"), "this is not a valid bun lockfile\n");
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("install failed");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails when README content changes with its mode", () => {
    const { repo, base } = fixtureRepo();
    try {
      const head = commit(repo, "readme content and mode", () => {
        writeFileSync(join(repo, "README.md"), "# Package neutral fixture\nchanged line\n");
        chmodSync(join(repo, "README.md"), 0o755);
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package/README.md: archive metadata differs");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("fails on invalid UTF-8 in catalogue.json", () => {
    const invalidUtf8CatalogueBuild = `import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("dist/tokens", { recursive: true });
writeFileSync("dist/out.txt", readFileSync("src/source.txt", "utf8"));
const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
writeFileSync("dist/tokens/catalogue.json", Buffer.concat([
  Buffer.from('{"sourceCommit":"' + commit + '","note":"'),
  Buffer.from([0xff]),
  Buffer.from('"}'),
]));
`;
    const { repo, base } = fixtureRepo({ build: invalidUtf8CatalogueBuild });
    try {
      const head = commit(repo, "tooling only", () => {
        writeFileSync(join(repo, "scripts-note.txt"), "tooling\n");
      });
      const result = check(repo, base, head);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("not valid UTF-8");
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

  test("passes package.json scripts-only changes and prints changed, added and removed names in given-tgz mode", () => {
    const { repo, base, head } = twoCommits();
    try {
      const left = fixtureTarFiles(fixturePackageJson({
        build: "bun build-fixture.ts",
        lint: "echo old",
        old: "echo removed",
      }));
      const right = fixtureTarFiles(fixturePackageJson({
        build: "bun build-fixture.ts",
        lint: "echo new",
        added: "echo added",
      }));
      const result = checkGiven(repo, base, head, left, right);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: package.json scripts only");
      expect(result.stdout).toContain("package.json scripts: changed [lint]; added [added]; removed [old]");
      expect(result.stderr).toBe("");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("allows package.json scripts together with README.md and sourceCommit", () => {
    const { repo, base, head } = twoCommits();
    try {
      const catalogue = (commit: string) => `{"sourceCommit":"${commit}"}\n`;
      const left = fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts", lint: "echo old" }), {
        "package/README.md": { content: "# Package neutral fixture\nold\n" },
        "package/dist/tokens/catalogue.json": { content: catalogue(base) },
      });
      const right = fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts", lint: "echo new" }), {
        "package/README.md": { content: "# Package neutral fixture\nnew\n" },
        "package/dist/tokens/catalogue.json": { content: catalogue(head) },
      });
      const result = checkGiven(repo, base, head, left, right);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("package neutral: README.md and package.json scripts only");
      expect(result.stdout).toContain("dist/tokens/catalogue.json sourceCommit differs");
      expect(result.stdout).toContain("package.json scripts: changed [lint]; added [(none)]; removed [(none)]");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("refuses a new postinstall lifecycle script", () => {
    const { repo, base, head } = twoCommits();
    try {
      const left = fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts" }));
      const right = fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts", postinstall: "node hook.js" }));
      const result = checkGiven(repo, base, head, left, right);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package neutral: FAILED");
      expect(result.stderr).toContain('refused lifecycle/dependency script "postinstall" added');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("refuses every listed lifecycle/dependency script name added", () => {
    const { repo, base, head } = twoCommits();
    try {
      const left = fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts" }));
      for (const name of [
        "preinstall", "install", "postinstall", "preprepare", "prepare", "postprepare",
        "prepublish", "prepublishOnly", "prepack", "postpack", "publish", "postpublish", "dependencies",
      ]) {
        const right = fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts", [name]: "echo refused" }));
        const result = checkGiven(repo, base, head, left, right);
        expect(result.status, name).toBe(1);
        expect(result.stderr).toContain(`refused lifecycle/dependency script "${name}" added`);
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("refuses a changed top-level dependencies field", () => {
    const { repo, base, head } = twoCommits();
    try {
      const left = fixtureTarFiles(fixturePackageJson(
        { build: "bun build-fixture.ts" },
        { dependencies: { first: "1.0.0" } },
      ));
      const right = fixtureTarFiles(fixturePackageJson(
        { build: "bun build-fixture.ts", lint: "echo new" },
        { dependencies: { first: "2.0.0" } },
      ));
      const result = checkGiven(repo, base, head, left, right);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package/package.json: top-level fields other than scripts differ (dependencies)");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("refuses changed and removed lifecycle scripts", () => {
    const { repo, base, head } = twoCommits();
    try {
      const changed = checkGiven(repo, base, head,
        fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts", prepare: "echo old" })),
        fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts", prepare: "echo new" })));
      expect(changed.status).toBe(1);
      expect(changed.stderr).toContain('refused lifecycle/dependency script "prepare" changed');
      const removed = checkGiven(repo, base, head,
        fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts", postpack: "echo cleanup" })),
        fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts" })));
      expect(removed.status).toBe(1);
      expect(removed.stderr).toContain('refused lifecycle/dependency script "postpack" removed');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("refuses a changed top-level exports field", () => {
    const { repo, base, head } = twoCommits();
    try {
      const left = fixtureTarFiles(fixturePackageJson(
        { build: "bun build-fixture.ts" },
        { exports: { ".": "./dist/index.js" } },
      ));
      const right = fixtureTarFiles(fixturePackageJson(
        { build: "bun build-fixture.ts", lint: "echo new" },
        { exports: { ".": "./dist/other.js" } },
      ));
      const result = checkGiven(repo, base, head, left, right);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package neutral: FAILED");
      expect(result.stderr).toContain("package/package.json: top-level fields other than scripts differ (exports)");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("refuses a duplicate top-level scripts key", () => {
    const { repo, base, head } = twoCommits();
    try {
      const duplicate = `{
  "name": "package-neutral-fixture",
  "version": "1.0.0",
  "scripts": { "build": "bun build-fixture.ts" },
  "scripts": { "build": "bun build-fixture.ts", "lint": "echo new" }
}\n`;
      const left = fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts" }));
      const right = fixtureTarFiles(duplicate);
      const result = checkGiven(repo, base, head, left, right);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package neutral: FAILED");
      expect(result.stderr).toContain('duplicate JSON key "scripts"');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("refuses package.json archive metadata differences such as mode", () => {
    const { repo, base, head } = twoCommits();
    try {
      const left = fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts" }));
      const right = fixtureTarFiles(fixturePackageJson({ build: "bun build-fixture.ts", lint: "echo new" }), {
        "package/package.json": { content: fixturePackageJson({ build: "bun build-fixture.ts", lint: "echo new" }), mode: 0o755 },
      });
      const result = checkGiven(repo, base, head, left, right);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package/package.json: archive metadata differs");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);

  test("refuses package.json byte changes outside the top-level scripts object", () => {
    const { repo, base, head } = twoCommits();
    try {
      const left = fixtureTarFiles('{"name":"package-neutral-fixture","version":"1.0.0","scripts":{"build":"a"}}\n');
      const right = fixtureTarFiles('{"version":"1.0.0","name":"package-neutral-fixture","scripts":{"build":"a","lint":"b"}}\n');
      const result = checkGiven(repo, base, head, left, right);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("package/package.json: bytes outside the top-level scripts object differ");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);
});
