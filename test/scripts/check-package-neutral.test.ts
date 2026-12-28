import { describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

const publishWorkflow = `name: Publish
on: workflow_dispatch
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - name: Stage the published tree
        run: bun scripts/stage-package.ts
      - name: The published manifest and README
        working-directory: .package-stage
        run: |
          npm pkg delete scripts eslintConfig typedocOptions
      - name: Pack the tarball
        working-directory: .package-stage
        run: |
          npm pack --pack-destination ..
          set -- ../material-*.tgz
          if [ "$#" -ne 1 ] || [ ! -f "$1" ]; then
            echo "expected exactly one tarball, found $#" >&2
            exit 1
          fi
          sha512="$(node -e 'const fs=require("fs"),crypto=require("crypto");process.stdout.write(crypto.createHash("sha512").update(fs.readFileSync(process.argv[1])).digest("hex"))' "$1")"
          name="$(node -p 'require("./package.json").name')"
          version="$(node -p 'require("./package.json").version')"
          printf 'name=%s\\nversion=%s\\nsha512=%s\\n' "$name" "$version" "$sha512" >> "$GITHUB_OUTPUT"
  release-verify:
    runs-on: ubuntu-latest
    steps:
      - name: Reuse release candidate tarball from verified CI
        id: candidate
        run: |
          # pkg.name !== EXPECTED_NAME || pkg.version !== EXPECTED_VERSION
          # meta.name !== pkg.name || meta.version !== pkg.version || meta.sha512 !== sha512 || meta.integrity !== integrity
          true
      - name: Stage the published tree
        if: steps.gate.outputs.release == 'true' && steps.candidate.outputs.reused != 'true'
        run: bun scripts/stage-package.ts
      - name: The published manifest and README
        if: steps.gate.outputs.release == 'true' && steps.candidate.outputs.reused != 'true'
        working-directory: .package-stage
        run: |
          npm pkg delete scripts eslintConfig typedocOptions
      - name: Pack the tarball
        if: steps.gate.outputs.release == 'true' && steps.candidate.outputs.reused != 'true'
        working-directory: .package-stage
        run: |
          npm pack --pack-destination ..
          set -- ../material-*.tgz
          if [ "$#" -ne 1 ] || [ ! -f "$1" ]; then
            echo "expected exactly one tarball, found $#" >&2
            exit 1
          fi
          sha512="$(node -e 'const fs=require("fs"),crypto=require("crypto");process.stdout.write(crypto.createHash("sha512").update(fs.readFileSync(process.argv[1])).digest("hex"))' "$1")"
          integrity="sha512-$(node -e 'const fs=require("fs"),crypto=require("crypto");process.stdout.write(crypto.createHash("sha512").update(fs.readFileSync(process.argv[1])).digest("base64"))' "$1")"
          printf 'sha512=%s\\nintegrity=%s\\n' "$sha512" "$integrity" >> "$GITHUB_OUTPUT"
`;

const ciWorkflow = `name: CI
on: pull_request
jobs:
  package:
    runs-on: ubuntu-latest
    steps:
      - name: Pack release candidate tarball
        run: |
          mkdir -p analysis/release-candidate
          bun scripts/stage-package.ts
          (
            cd .package-stage
            npm pkg delete scripts eslintConfig typedocOptions
            npm pack --pack-destination ../analysis/release-candidate
          )
          set -- analysis/release-candidate/material-*.tgz
          if [ "$#" -ne 1 ] || [ ! -f "$1" ]; then
            echo "expected exactly one candidate tarball, found $#" >&2
            exit 1
          fi
          tgz="$1"
          node -e '
            const fs = require("fs");
            const path = require("path");
            const crypto = require("crypto");
            const { execFileSync } = require("child_process");
            const tgz = process.argv[1];
            const bytes = fs.readFileSync(tgz);
            const sha512 = crypto.createHash("sha512").update(bytes).digest("hex");
            const integrity = "sha512-" + crypto.createHash("sha512").update(bytes).digest("base64");
            const pkg = JSON.parse(execFileSync("tar", ["-xzOf", tgz, "package/package.json"], { encoding: "utf8" }));
            const meta = {
              name: pkg.name,
              version: pkg.version,
              filename: path.basename(tgz),
              sha512,
              integrity,
              commit: process.env.GITHUB_SHA || "",
            };
            fs.writeFileSync("analysis/release-candidate/release-tarball.json", JSON.stringify(meta, null, 2) + "\\n");
          ' "$tgz"
`;

const catalogueBuild = (note?: string) => `import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("dist/tokens", { recursive: true });
writeFileSync("dist/out.txt", readFileSync("src/source.txt", "utf8"));
const commit = process.env.MTRL_CATALOGUE_COMMIT ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
writeFileSync("dist/tokens/catalogue.json", JSON.stringify({ sourceCommit: commit${note ? `, note: ${JSON.stringify(note)}` : ""} }) + "\\n");
`;

function writeFixtureFiles(repo: string, packageJson: typeof basePackage, options: { build?: string; readme?: string; source?: string; workflow?: string; ciWorkflow?: string } = {}) {
  mkdirSync(join(repo, "src/styles"), { recursive: true });
  mkdirSync(join(repo, ".github/workflows"), { recursive: true });
  mkdirSync(join(repo, "scripts"), { recursive: true });
  writeFileSync(join(repo, "package.json"), JSON.stringify(packageJson, null, 2) + "\n");
  writeFileSync(join(repo, "README.md"), options.readme ?? "# Package neutral fixture\n");
  writeFileSync(join(repo, "LICENSE"), "MIT\n");
  writeFileSync(join(repo, "src/source.txt"), options.source ?? "same content\n");
  writeFileSync(join(repo, "src/styles/fixture.scss"), "a { color: red; }\n");
  writeFileSync(join(repo, "build-fixture.ts"), options.build ?? buildSource);
  writeFileSync(join(repo, ".github/workflows/publish.yml"), options.workflow ?? publishWorkflow);
  writeFileSync(join(repo, ".github/workflows/ci.yml"), options.ciWorkflow ?? ciWorkflow);
  // Use the repository's real staging entry point and helpers in the fixture.
  for (const file of ["scripts/stage-package.ts", "scripts/package-stage.ts", "scripts/package-styles.ts"]) {
    writeFileSync(join(repo, file), readFileSync(join(repoRoot, file), "utf8"));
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

function fixtureRepo(options: { build?: string; workflow?: string; ciWorkflow?: string } = {}): { repo: string; base: string } {
  const repo = mkdtempSync(join(tmpdir(), "package-neutral-test-"));
  writeFixtureFiles(repo, basePackage, { build: options.build, workflow: options.workflow, ciWorkflow: options.ciWorkflow });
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
      expect(result.stderr).toContain('"Pack the tarball" step drifted');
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
      expect(result.stderr).toContain("release-verify");
      expect(result.stderr).toContain('"Pack the tarball" step drifted');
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
      expect(result.stderr).toContain('"Pack the tarball" step drifted');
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
      expect(result.stderr).toContain('"Pack the tarball" step drifted');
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
});
