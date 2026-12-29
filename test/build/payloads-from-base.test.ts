// Payload hashes are compared with the pull request base build, not with a
// committed per-file list. These cases fail until that comparison exists.
import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  changedPathsSinceBase,
  combinedStylesheetPayloads,
  comparePayloadsWithBase,
  packedPreviewPayloadSkipLine,
  payloadBuildInputsChanged,
  skipPayloadComparisonForPackedPreview,
} from "../../scripts/stylesheet-pins";
import { updatePins } from "../../scripts/pins-update";
import baseline from "../../scripts/fixtures/sass-config-baseline.json";

const digest = (text: string): string => new Bun.CryptoHasher("sha256").update(text).digest("hex");

describe("payload comparison with the base build", () => {
  test("a source change may move a payload, and the summary lists it", () => {
    const result = comparePayloadsWithBase({
      head: { "components/button.js": digest("head"), "styles/button.css": digest("css") },
      base: { "components/button.js": digest("base"), "styles/button.css": digest("css") },
      changedPaths: ["src/components/button/button.ts"],
    });
    expect(result.ok).toBe(true);
    expect(result.changed).toEqual(["components/button.js"]);
    expect(result.summary).toContain("~ components/button.js");
  });

  test("a payload change with no build input change is red", () => {
    const result = comparePayloadsWithBase({
      head: { "components/button.js": digest("head") },
      base: { "components/button.js": digest("base") },
      changedPaths: ["README.md", "test/components/button/button.test.ts"],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("no build input changed");
    expect(result.changed).toEqual(["components/button.js"]);
  });

  test("added and removed files are listed", () => {
    const result = comparePayloadsWithBase({
      head: { "added.js": digest("new"), "kept.js": digest("same") },
      base: { "gone.js": digest("old"), "kept.js": digest("same") },
      changedPaths: ["src/index.ts"],
    });
    expect(result.ok).toBe(true);
    expect(result.added).toEqual(["added.js"]);
    expect(result.removed).toEqual(["gone.js"]);
    expect(result.summary).toContain("+ added.js");
    expect(result.summary).toContain("- gone.js");
  });

  test("a missing or incomplete build is red", () => {
    expect(comparePayloadsWithBase({
      head: { "a.js": digest("a") },
      base: null,
      changedPaths: ["src/index.ts"],
    }).ok).toBe(false);
    expect(comparePayloadsWithBase({
      head: {},
      base: { "a.js": digest("a") },
      changedPaths: ["src/index.ts"],
    }).reason).toContain("incomplete");
  });

  test("src, build scripts, package.json and bun.lock count as build inputs", () => {
    expect(payloadBuildInputsChanged(["src/styles/main.scss"])).toBe(true);
    expect(payloadBuildInputsChanged(["scripts/build.ts"])).toBe(true);
    expect(payloadBuildInputsChanged(["package.json"])).toBe(true);
    expect(payloadBuildInputsChanged(["bun.lock"])).toBe(true);
    expect(payloadBuildInputsChanged(["README.md", "test/foo.test.ts"])).toBe(false);
  });

  test("every script the build loads, and the tsconfig it reads, counts as a build input", async () => {
    for (const path of [
      "scripts/svelte-package.ts",
      "scripts/dist-modules.ts",
      "scripts/consolidate-declarations.ts",
      "scripts/prune-declarations.ts",
      "scripts/strip-internal-declaration-docs.ts",
      "scripts/generate-token-catalogue.ts",
      "scripts/catalogue-input-graph.ts",
      "scripts/conformance/matrix-hash.ts",
      "scripts/check-declaration-identity.ts",
      "tsconfig.json",
    ]) {
      expect(payloadBuildInputsChanged([path]), path).toBe(true);
    }
    const source = await Bun.file("scripts/build.ts").text();
    const loaded = [...source.matchAll(/from\s+"(\.\/[^"]+)"/g)].map(([, specifier]) => {
      const relative = specifier.replace(/^\.\//, "");
      return relative.endsWith(".ts") ? `scripts/${relative}` : `scripts/${relative}.ts`;
    });
    expect(loaded.length).toBeGreaterThan(0);
    for (const path of loaded) {
      expect(payloadBuildInputsChanged([path]), path).toBe(true);
    }
  });
});

describe("a packed preview without a base build", () => {
  test("skips only the payload comparison when the tarball is set and the base is not", () => {
    expect(skipPayloadComparisonForPackedPreview({
      MTRL_PACKAGE_TARBALL: "/tmp/material.tgz",
    })).toBe(true);
    expect(packedPreviewPayloadSkipLine).toContain("full CI of that commit");
    expect(skipPayloadComparisonForPackedPreview({
      MTRL_PACKAGE_TARBALL: "/tmp/material.tgz",
      MTRL_SIZE_BASE: ".size-release-base",
    })).toBe(false);
    expect(skipPayloadComparisonForPackedPreview({})).toBe(false);
    expect(skipPayloadComparisonForPackedPreview({
      MTRL_SIZE_BASE: ".size-release-base",
    })).toBe(false);
  });

  test("a missing base stays an error when the preview skip does not apply", () => {
    expect(comparePayloadsWithBase({
      head: { "a.js": digest("a") },
      base: null,
      changedPaths: ["src/index.ts"],
    }).ok).toBe(false);
  });
});

describe("the fixture no longer holds the per-file payload list", () => {
  test("payloads keeps only the combined stylesheet pins", () => {
    expect(Object.keys(baseline.payloads).sort()).toEqual([...combinedStylesheetPayloads].sort());
  });
});

describe("pins:update no longer writes per-file payload hashes", () => {
  test("a moved built file leaves the fixture payloads as they were", async () => {
    const root = await mkdtemp(join(tmpdir(), "payloads-from-base-"));
    try {
      await mkdir(join(root, "scripts/fixtures"), { recursive: true });
      await mkdir(join(root, "dist"), { recursive: true });
      const original = `${JSON.stringify({
        tested: "base",
        payloads: { "styles.css": "c".repeat(64), "elements/styles.js": "e".repeat(64) },
      }, null, 2)}\n`;
      await writeFile(join(root, "scripts/fixtures/sass-config-baseline.json"), original);
      await writeFile(join(root, "scripts/check-bottom-app-bar-toolbar.ts"), 'check(legacyAfter.length === 12_345, "legacy entry raw bytes");\n');
      await writeFile(join(root, "dist/a.js"), "export const a = 9;\n");
      const result = await updatePins(root, { legacyBytes: async () => 12_345 });
      expect(result.written).toBe(false);
      expect(await readFile(join(root, "scripts/fixtures/sass-config-baseline.json"), "utf8")).toBe(original);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("the package job passes the base build to the styles check", () => {
  test("styles-package:check reads the size baseline checkout and its sha", async () => {
    const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
    const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as {
      jobs: { package: { steps: { name?: string; run?: string; env?: Record<string, string> }[] } };
    };
    const step = workflow.jobs.package.steps.find(candidate => candidate.run === "bun run styles-package:check");
    expect(step?.env?.MTRL_SIZE_BASE).toBe(".size-release-base");
    expect(step?.env?.MTRL_SIZE_BASE_SHA).toBe("${{ steps.release.outputs.sha }}");
    expect(step?.env?.MTRL_PACKAGE_TARBALL).toBeUndefined();
    for (const candidate of workflow.jobs.package.steps) {
      expect(candidate.env?.MTRL_PACKAGE_TARBALL).toBeUndefined();
    }
  });
});

describe("changed paths since the base for the payload comparison", () => {
  const git = (cwd: string, ...args: string[]): string => {
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com",
    };
    const result = Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
    if (result.exitCode !== 0) throw new Error(`git ${args[0]}: ${result.stderr}`);
    return result.stdout.toString().trim();
  };

  test("an uncommitted merge counts its staged build input change", async () => {
    const root = await mkdtemp(join(tmpdir(), "payload-merge-"));
    try {
      git(root, "init", "--quiet", "-b", "next");
      await mkdir(join(root, "src/styles"), { recursive: true });
      await writeFile(join(root, "src/styles/main.scss"), "base\n");
      git(root, "add", "--all");
      git(root, "commit", "-m", "base");
      const base = git(root, "rev-parse", "HEAD");
      git(root, "checkout", "-b", "main");
      await writeFile(join(root, "src/styles/main.scss"), "main changed\n");
      git(root, "add", "--all");
      git(root, "commit", "-m", "main change");
      git(root, "checkout", "next");
      git(root, "merge", "--no-commit", "--no-ff", "main");
      expect(git(root, "rev-parse", "HEAD")).toBe(base);
      const changedPaths = await changedPathsSinceBase(base, root);
      expect(changedPaths).toContain("src/styles/main.scss");
      const result = comparePayloadsWithBase({
        head: { "styles/main.css": digest("head") },
        base: { "styles/main.css": digest("base") },
        changedPaths,
      });
      expect(result.ok).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a committed head lists its changed paths as before", async () => {
    const root = await mkdtemp(join(tmpdir(), "payload-committed-"));
    try {
      git(root, "init", "--quiet", "-b", "next");
      await mkdir(join(root, "src/styles"), { recursive: true });
      await writeFile(join(root, "src/styles/main.scss"), "base\n");
      git(root, "add", "--all");
      git(root, "commit", "-m", "base");
      const base = git(root, "rev-parse", "HEAD");
      await writeFile(join(root, "src/styles/main.scss"), "committed\n");
      git(root, "add", "--all");
      git(root, "commit", "-m", "change");
      expect(await changedPathsSinceBase(base, root)).toEqual(["src/styles/main.scss"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("an unreadable diff fails instead of counting as empty", async () => {
    const root = await mkdtemp(join(tmpdir(), "payload-unreadable-"));
    try {
      git(root, "init", "--quiet", "-b", "next");
      await writeFile(join(root, "README.md"), "base\n");
      git(root, "add", "--all");
      git(root, "commit", "-m", "base");
      await expect(changedPathsSinceBase("0".repeat(40), root)).rejects.toThrow(/Could not read changed paths/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
