import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as sass from "sass";

import { matrixMeasurementHash, sourceHash } from "../../scripts/check-matrix-provenance";
import { HEAP_JSON, HEAP_MARKDOWN, renderHeapMarkdown, type HeapBudgetReport } from "../../scripts/heap-budget-report";
import { buildReleaseTables, tableDiffs, tableRowDiffs } from "../../scripts/release-tables";
import { README_SIZE_ROWS } from "../../scripts/readme-sizes";

const rows = README_SIZE_ROWS.length;
const sizeBlock = ["<!-- sizes -->", "| Bundle | Size |", "| --- | ---: |",
  ...README_SIZE_ROWS.map((name) => `| \`${name}\` | 1.0 kB |`), "<!-- /sizes -->"].join("\n");
const readme = `# Fixture\n\n${sizeBlock}\n`;

const sizes = Object.fromEntries(README_SIZE_ROWS.map((name, index) => [name, { gzip: (index + 1) * 1000 }]));

const prepareScript = resolve(import.meta.dir, "../../scripts/release-prepare.ts");
const workflowFixture = resolve(import.meta.dir, "../fixtures/stylesheet-nightly-fetch.ts");
const spawnPrepare = (root: string, args: string[], nightly: "fresh" | "stale" | "unavailable" = "fresh") =>
  Bun.spawn(["bun", "--preload", workflowFixture, prepareScript, "--root", root, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, FIXTURE_STYLESHEET_NIGHTLY: nightly },
  });

const pins = "scripts/fixtures/sass-config-release-baseline.json";
const digest = (css: string) => new Bun.CryptoHasher("sha256").update(css).digest("hex");
const expectedPins = {
  buildInputs: {},
  sources: { main: digest(".field {\n  color: red;\n}") },
  contrastSplit: { sha256: digest(".field{color:red}"), length: ".field{color:red}".length },
  payloads: { "styles.css": digest("built CSS"), "elements/styles.js": digest("built JS") },
  ssr: { modes: { inline: digest(""), link: digest("") } },
};

const fixture = async (withStyles = false, matchingBaseline = false): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "release-prepare-"));
  await mkdir(join(root, ".changes"), { recursive: true });
  await mkdir(join(root, "conformance"), { recursive: true });
  await mkdir(join(root, "analysis"), { recursive: true });
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, "src/index.ts"), "export const fixture = true;\n");
  await writeFile(join(root, "package.json"), `${JSON.stringify({ name: "fixture", version: "1.0.0" }, null, 2)}\n`);
  await writeFile(join(root, "CHANGELOG.md"), [
    "# Changelog", "", "## [Unreleased]", "", "## [1.0.0] - 2026-01-01", "", "First.", "",
    "[Unreleased]: https://github.com/floor/material/compare/v1.0.0...HEAD",
    "[1.0.0]: https://github.com/floor/material/compare/v0.9.0...v1.0.0", "",
  ].join("\n"));
  await writeFile(join(root, "conformance/matrix.json"), `${JSON.stringify({ schema: 1, material: "1.0.0" }, null, 2)}\n`);
  await writeFile(join(root, ".changes/one.md"), "Section: Fixed\n\n**A fixture change.** It assembles.\n");
  await writeFile(join(root, "README.md"), readme);
  await writeFile(join(root, "SIZES.md"), [
    "# Component sizes", "", "Measured at 0000000 on 2026-01-01. Regenerate with", "",
    "| Component | Minified | Gzipped | vs core | Deferred |", "| --- | ---: | ---: | ---: | ---: |",
    "| core | 1.0 KB | 0.9 KB | — |  |", "",
  ].join("\n"));
  await writeFile(join(root, "analysis/component-size.json"), JSON.stringify({
    rows: [],
    results: [{ name: "core", minBytes: 1024, gzBytes: 900, brBytes: 800, deferredGzBytes: 0, minKB: 1, gzKB: 0.9, deltaKB: 0 }],
  }));
  await writeFile(join(root, "analysis/package-size.json"), JSON.stringify({ rows: [], sizes, package: { size: 1000 } }));
  if (withStyles) {
    await mkdir(join(root, "scripts/fixtures"), { recursive: true });
    await mkdir(join(root, "src/styles"));
    await mkdir(join(root, "dist/elements"), { recursive: true });
    await writeFile(join(root, "src/styles/main.scss"), ".field { color: red; }");
    await writeFile(join(root, "dist/source-hash"), await sourceHash(root));
    await writeFile(join(root, "dist/styles.css"), "/*! material v1.0.0 */\nbuilt CSS");
    await writeFile(join(root, "dist/elements/styles.js"), "built JS");
    await writeFile(join(root, pins), JSON.stringify({
      bun: Bun.version, sass: sass.info, sourceOptions: { loadPaths: ["src/styles"] },
      ...(matchingBaseline ? expectedPins : {
        buildInputs: {}, sources: { main: "old" }, contrastSplit: { sha256: "old", length: 0 },
        payloads: { "styles.css": "old", "elements/styles.js": "old" },
        ssr: { rows: [], modes: { inline: digest(""), link: digest("") } },
      }),
      ...(matchingBaseline ? { ssr: { rows: [], ...expectedPins.ssr } } : {}),
    }));
  }
  // The release guard checks the fixture's recorded source content hash.
  await git(root, "init", "-q");
  await git(root, "config", "user.email", "fixture@example.com");
  await git(root, "config", "user.name", "Fixture");
  await git(root, "add", "-A");
  await git(root, "commit", "-q", "-m", "fixture");
  const measured = (await git(root, "rev-parse", "HEAD")).trim();
  const hash = await sourceHash(root);
  const components: unknown[] = [{ id: "fixture", properties: [{ id: "fixture/row", material: { value: "1px" } }] }];
  const matrix = {
    schema: 1, material: "1.0.0", commit: measured, sourceHash: hash,
    measurementHash: matrixMeasurementHash(components, hash), components,
  };
  await writeFile(join(root, "conformance/matrix.json"), `${JSON.stringify(matrix, null, 2)}\n`);
  await writeFile(join(root, "conformance/reference.json"), JSON.stringify({
    materialCommit: measured, measured: "2026-11-27",
    reference: { compose: { commit: "a".repeat(40), version: "1.5.0" } },
    tokenHashes: { "FixtureTokens.kt": "b".repeat(64) },
  }));
  await git(root, "add", "-A");
  await git(root, "commit", "-q", "-m", "matrix");
  return root;
};

const stableInstall = `<!-- install -->

\`\`\`sh
npm install material
\`\`\`

<!-- /install -->`;

describe("release:prepare preview dry run", () => {
  for (const [current, version] of [
    ["3.16.11", "3.17.0-next.0"],
    ["3.17.0-next.9", "3.17.0-next.10"],
  ]) {
    test(`plans ${version} from ${current} without writing the tree`, async () => {
      const root = await fixture();
      try {
        const contents = `${readme}\n${stableInstall}\n`;
        await writeFile(join(root, "package.json"), JSON.stringify({ name: "fixture", version: current }));
        await writeFile(join(root, "README.md"), contents);

        const child = spawnPrepare(root, ["--version", version!, "--dry-run"]);
        const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        expect(stderr).toBe("");
        expect(code).toBe(0);
        expect(stdout).toContain(`package.json: version ${current} → ${version}`);
        expect(stdout).toContain(`CHANGELOG.md: a ${version} section`);
        expect(stdout).toContain("dry run: no file written, no fragment deleted, no commit made");
        expect(JSON.parse(await readFile(join(root, "package.json"), "utf8")).version).toBe(current!);
        expect(await readFile(join(root, "README.md"), "utf8")).toBe(contents);
        expect(await readFile(join(root, ".changes/one.md"), "utf8")).toContain("A fixture change.");
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }

  test("a fragment already in a dated section is skipped and still consumed with the rest", async () => {
    const root = await fixture();
    try {
      const changelogFile = join(root, "CHANGELOG.md");
      const text = await readFile(changelogFile, "utf8");
      await writeFile(changelogFile, text.replace("First.", "### Fixed\n\n- **Old fix.** A released bullet. (#9)\n\nFirst."));
      await writeFile(join(root, ".changes/dup.md"), "Section: Fixed\n\n**Old fix.** A released bullet. (#9)\n");
      const child = spawnPrepare(root, ["--version", "1.1.0", "--dry-run"]);
      const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(stderr).toBe("");
      expect(code).toBe(0);
      expect(stdout).toContain("CHANGELOG.md: a 1.1.0 section from 1 fragment(s) (1 already released and skipped: .changes/dup.md), and .changes/dup.md, .changes/one.md deleted");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("refuses npm install material@next in the README, even for a preview version", async () => {
    const root = await fixture();
    try {
      await writeFile(join(root, "README.md"), `${readme}\n${stableInstall.replace("npm install material", "npm install material@next")}\n`);
      const child = spawnPrepare(root, ["--version", "3.17.0-next.0", "--dry-run"]);
      const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
      expect(code).toBe(1);
      expect(stderr).toContain("README.md: the install line");
      expect(stderr).toContain("npm install material@next");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

test.each(["prepare", "dry run"])("an empty conformance reference refuses release %s", async (mode) => {
  const root = await fixture();
  try {
    await writeFile(join(root, "conformance/reference.json"), "{}\n");
    await git(root, "add", "conformance/reference.json");
    await git(root, "commit", "-q", "-m", "empty reference");
    const flags = mode === "dry run" ? ["--dry-run"] : ["--trailer", "Agent: fixture"];
    const child = spawnPrepare(root, ["--version", "1.1.0", "--skip-measure", ...flags]);
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code).toBe(1);
    expect(stderr).toContain("matrix-provenance: conformance/reference.json materialCommit must be a full 40-character hex SHA");
    expect(stdout).toBe("");
    expect(await git(root, "status", "--porcelain")).toBe("");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

describe("release:prepare with a declared stable release", () => {
  for (const { caseName, tagged, changelogHasRelease, expectedError } of [
    { caseName: "accepts a declared version with no changelog section", tagged: "1.0.0" },
    { caseName: "rejects a declared version with an existing section", tagged: "1.0.0", changelogHasRelease: true,
      expectedError: "CHANGELOG.md already has a section for 1.1.0" },
    { caseName: "rejects a declared version equal to the latest stable tag", tagged: "1.1.0",
      expectedError: "must be newer than the latest stable tag v1.1.0" },
    { caseName: "rejects a declared version older than the latest stable tag", tagged: "1.10.0",
      expectedError: "must be newer than the latest stable tag v1.10.0" },
  ]) {
    test(caseName, async () => {
      const root = await fixture();
      try {
        const manifest = join(root, "package.json");
        await writeFile(manifest, JSON.stringify({ name: "fixture", version: "1.1.0" }));
        const matrixFile = join(root, "conformance/matrix.json");
        const matrix = JSON.parse(await readFile(matrixFile, "utf8"));
        await writeFile(matrixFile, JSON.stringify({ ...matrix, material: "1.1.0" }));
        await git(root, "tag", `v${tagged}`);
        await git(root, "tag", "v1.20.0-next.0");
        if (changelogHasRelease) {
          const changelogFile = join(root, "CHANGELOG.md");
          const text = await readFile(changelogFile, "utf8");
          await writeFile(changelogFile, text.replace("## [1.0.0]", "## [1.1.0] - 2026-01-02\n\nReleased.\n\n## [1.0.0]"));
        }
        const child = spawnPrepare(root, ["--version", "1.1.0", "--dry-run"]);
        const [stdout, stderr, status] = await Promise.all([
          new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
        ]);
        if (expectedError) {
          expect(status).toBe(1);
          expect(stderr).toContain(expectedError);
        } else {
          expect(status).toBe(0);
          expect(stderr).toBe("");
          expect(stdout).toContain("CHANGELOG.md: a 1.1.0 section");
        }
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});

describe("release:prepare dry run", () => {
  test("a recent successful scheduled run keeps the plan quiet and writes nothing", async () => {
    const root = await fixture();
    try {
      const child = spawnPrepare(root, ["--analysis", join(root, "analysis"),
        "--version", "1.1.0", "--date", "2026-11-28", "--dry-run", "--skip-measure"]);
      const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(stderr).toBe("");
      expect(code).toBe(0);
      expect(stdout).toContain("release:prepare 1.1.0 (dry run)");
      for (const path of ["package.json", "CHANGELOG.md", "conformance/matrix.json", "SIZES.md", "README.md"]) {
        expect(stdout).toContain(path);
      }
      expect(stdout).toContain("no file written");
      // Nothing written, nothing deleted.
      expect(JSON.parse(await readFile(join(root, "package.json"), "utf8")).version).toBe("1.0.0");
      expect(await readFile(join(root, "CHANGELOG.md"), "utf8")).not.toContain("## [1.1.0]");
      expect(await readFile(join(root, ".changes/one.md"), "utf8")).toContain("A fixture change.");
      expect(JSON.parse(await readFile(join(root, "conformance/matrix.json"), "utf8")).material).toBe("1.0.0");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("unavailable workflow history produces a warning and leaves the plan usable", async () => {
    const root = await fixture();
    try {
      const child = spawnPrepare(root, ["--version", "1.1.0", "--dry-run"], "unavailable");
      const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code).toBe(0);
      expect(stderr).toContain("Could not verify the combined stylesheet nightly on main");
      expect(stdout).toContain("no file written");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

const analysis = (root: string) => ({
  rows: [{ name: "Packed", gate: "packed", bytes: 1000 }],
  sizes,
  package: { size: 1000 },
});

/** A tree with the two analysis files a size run leaves. */
const measuredTree = async (wrong: boolean): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "release-gate-"));
  await mkdir(join(root, "analysis"), { recursive: true });
  await writeFile(join(root, "analysis/package-size.json"), JSON.stringify(analysis(root)));
  await writeFile(join(root, "analysis/component-size.json"), JSON.stringify({
    rows: [{ name: "Component core gzip", gate: "component-gzip", bytes: 900 }],
    results: [{ name: "core", minBytes: 1024, gzBytes: 900, brBytes: 800, deferredGzBytes: 0, minKB: 1, gzKB: 0.9, deltaKB: 0 }],
  }));
  const committed = wrong ? readme.replace("| 1.0 kB |", "| 9.9 kB |") : readme;
  await writeFile(join(root, "README.md"), committed);
  await writeFile(join(root, "SIZES.md"), "");
  return root;
};

const runReleaseSizeReport = async (base: string, head: string) => {
  const script = resolve(import.meta.dir, "../../scripts/size-report.ts");
  const child = Bun.spawn(["bun", script], {
    cwd: head,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      MTRL_SIZE_BASE: base, MTRL_SIZE_TAG: "v1.0.0", MTRL_SIZE_RELEASE: "true",
      GITHUB_SHA: "abc1234", GITHUB_EVENT_PATH: "", GITHUB_STEP_SUMMARY: "",
    },
  });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { stdout, stderr, code };
};

const sizeTableMeta = { commit: "abc1234", date: "2026-01-01" };
const sizeTableCases: { name: string; change: (text: string) => string; code: number }[] = [
  { name: "an added blank line", change: text => text + "\n", code: 1 },
  { name: "a missing final newline", change: text => text.slice(0, -1), code: 1 },
  { name: "a trailing space", change: text => text.replace(/^# Component sizes$/m, "$& "), code: 1 },
  {
    name: "a different Measured-at line",
    change: text => text.replace(/^Measured at .*$/m, "Measured at def5678 on 2026-02-01. Regenerate with"),
    code: 0,
  },
];

describe("the release run gates the committed tables", () => {
  test("a wrong committed size fails the release run", async () => {
    const base = await measuredTree(false);
    const head = await measuredTree(true);
    try {
      const { stdout, stderr, code } = await runReleaseSizeReport(base, head);
      expect(code).toBe(1);
      const output = `${stdout}\n${stderr}`;
      expect(output).toContain("differ from this run's measurement");
      expect(output).toContain("Replace them with this run's files from the package-sizes artifact");
      expect(output).toContain("do not re-measure locally");
      expect(output).toContain("README.md");
      expect(output).toContain("measured:");
      expect(output).toContain("9.9 kB");
    } finally {
      await rm(base, { recursive: true, force: true });
      await rm(head, { recursive: true, force: true });
    }
  });

  for (const { name, change, code } of sizeTableCases) {
    test(`SIZES.md with ${name} exits ${code}`, async () => {
      const root = await measuredTree(false);
      try {
        const tables = await buildReleaseTables(root, join(root, "analysis"), sizeTableMeta);
        const measured = tables["SIZES.md"]!;
        expect(measured.endsWith("\n")).toBe(true);
        const changed = change(measured);
        expect(changed).not.toBe(measured);
        await Promise.all(Object.entries({ ...tables, "SIZES.md": changed })
          .map(([file, text]) => writeFile(join(root, file), text)));

        const result = await runReleaseSizeReport(root, root);
        expect(result.code).toBe(code);
        if (code === 1) {
          expect(result.stderr).toContain("The committed release size tables differ");
          expect(result.stderr.match(/^- .* — /gm)).toEqual(["- SIZES.md — "]);
        } else {
          expect(result.stderr).toBe("");
        }
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});

const git = async (root: string, ...args: string[]): Promise<string> => {
  const child = Bun.spawn(["git", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${stderr}`);
  return stdout;
};

describe("release:prepare refuses to write outside its own files", () => {
  test("a dry run does not measure at all, and the checkout's scratch survives it", async () => {
    const root = await fixture();
    try {
      // Markers prove whether the size commands ran, and a sentinel in the
      // size scratch proves the checkout is untouched.
      await mkdir(join(root, "tools"), { recursive: true });
      await mkdir(join(root, "tmp/size"), { recursive: true });
      await writeFile(join(root, "tmp/size/sentinel.txt"), "survives a dry run\n");
      await writeFile(join(root, "tools/size.ts"), `import { writeFileSync } from "node:fs";\nwriteFileSync("size-ran.txt", "the dry run measured");\n`);
      await writeFile(join(root, "package.json"), `${JSON.stringify({
        name: "fixture", version: "1.0.0",
        scripts: { size: "bun run ./tools/size.ts", "size:check": "bun run ./tools/size.ts", "heap-budgets:check": "bun run ./tools/size.ts" },
      }, null, 2)}\n`);

      const child = spawnPrepare(root, ["--analysis", join(root, "analysis"),
        "--version", "1.1.0", "--date", "2026-11-28", "--dry-run"]);
      const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code).toBe(0);
      expect(stdout).toContain("(dry run)");
      expect(stdout).toContain("no file written");
      expect(stdout).toContain("no release-owned stylesheet baseline in this tree");
      expect(stderr).toBe("");
      expect(await readFile(join(root, "tmp/size/sentinel.txt"), "utf8")).toBe("survives a dry run\n");
      expect(await readFile(join(root, "size-ran.txt"), "utf8").catch(() => null)).toBeNull();
      expect(JSON.parse(await readFile(join(root, "package.json"), "utf8")).version).toBe("1.0.0");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a dry run without a measurement says how to make one", async () => {
    const root = await fixture();
    try {
      await rm(join(root, "analysis"), { recursive: true, force: true });
      const child = spawnPrepare(root, ["--analysis", join(root, "analysis"),
        "--version", "1.1.0", "--date", "2026-11-28", "--dry-run"]);
      const [, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code).not.toBe(0);
      expect(stderr).toContain("a dry run writes nothing, measurement included");
      expect(stderr).toContain("bun run size");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a staged unrelated file refuses the release commit", async () => {
    const root = await fixture();
    try {
      await writeFile(join(root, "unrelated.txt"), "staged by mistake\n");
      await git(root, "add", "unrelated.txt");

      const child = spawnPrepare(root, ["--analysis", join(root, "analysis"),
        "--version", "1.1.0", "--date", "2026-11-28", "--skip-measure", "--trailer", "Agent: fixture"]);
      const [, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code).not.toBe(0);
      expect(stderr).toContain("needs a clean index and worktree");
      expect(stderr).toContain("unrelated.txt");
      expect((await git(root, "log", "--oneline")).trim().split("\n")).toHaveLength(2);
      expect(JSON.parse(await readFile(join(root, "package.json"), "utf8")).version).toBe("1.0.0");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("pins:update --combined prints the release-owned baseline diff before writing", async () => {
    const root = await fixture(true);
    try {
      const update = async (...args: string[]) => {
        const child = Bun.spawn(["bun", resolve(import.meta.dir, "../../scripts/pins-update.ts"),
          "--combined", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
        const [stdout, stderr, code] = await Promise.all([
          new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
        ]);
        return { stdout, stderr, code };
      };
      const file = Bun.file(join(root, pins));
      const original = await file.text();
      const firstCheck = await update("--check");
      expect(firstCheck.code).toBe(1);
      expect(firstCheck.stdout).toContain("Release-owned stylesheet baseline changes:");
      expect(firstCheck.stdout).toContain('~ sources.main: "old" ->');
      expect(firstCheck.stdout).toContain('~ payloads.styles.css: "old" ->');
      expect(firstCheck.stdout).not.toContain('"buildInputs": {');
      expect(await file.text()).toBe(original);
      const applied = await update();
      expect(applied.code).toBe(0);
      expect(applied.stdout).toContain('~ sources.main: "old" ->');
      expect(await file.json()).toMatchObject(expectedPins);
      const settled = await update("--check");
      expect(settled.code).toBe(0);
      expect(settled.stdout).toContain("No release-owned stylesheet baseline values change.");
      const refreshed = await file.text();
      await writeFile(join(root, "src/styles/main.scss"), ".changed { color: blue; }");
      expect((await update()).code).toBe(1);
      expect(await file.text()).toBe(refreshed);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a dry run on a built tree prints the release-owned baseline diff and writes nothing", async () => {
    const root = await fixture(true);
    try {
      const before = await readFile(join(root, pins), "utf8");
      const child = spawnPrepare(root, ["--analysis", join(root, "analysis"),
        "--version", "1.1.0", "--date", "2026-11-28", "--dry-run", "--skip-measure"]);
      const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(stderr).toBe("");
      expect(code).toBe(0);
      expect(stdout).toContain("Release-owned stylesheet baseline changes:");
      expect(stdout).toContain('~ sources.main: "old" ->');
      expect(stdout).toContain('~ payloads.styles.css: "old" ->');
      expect(await readFile(join(root, pins), "utf8")).toBe(before);
      expect(await Bun.file(join(root, "analysis/release-baseline-pr-body.md")).exists()).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a dry run with a matching release baseline says there is no diff", async () => {
    const root = await fixture(true, true);
    try {
      const child = spawnPrepare(root, ["--analysis", join(root, "analysis"),
        "--version", "1.1.0", "--date", "2026-11-28", "--dry-run", "--skip-measure"]);
      const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(stderr).toBe("");
      expect(code).toBe(0);
      expect(stdout).toContain("No release-owned stylesheet baseline values change.");
      expect(stdout).not.toContain("~ sources.main:");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a real run with a matching release baseline writes an empty PR body section", async () => {
    const root = await fixture(true, true);
    try {
      const child = spawnPrepare(root, ["--analysis", join(root, "analysis"),
        "--version", "1.1.0", "--date", "2026-11-28", "--skip-measure", "--trailer", "Agent: fixture"]);
      const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(stderr).toBe("");
      expect(code).toBe(0);
      expect(stdout).toContain("No release-owned stylesheet baseline values change.");
      expect(stdout).not.toContain("~ sources.main:");
      const prBody = await readFile(join(root, "analysis/release-baseline-pr-body.md"), "utf8");
      expect(prBody).toContain("### Release-owned stylesheet baseline");
      expect(prBody).toContain("No release-owned stylesheet baseline values change.");
      expect(prBody).not.toContain("~ sources.main:");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a clean tree warns about a missing recent nightly and writes one release commit", async () => {
    const root = await fixture(true);
    try {
      const report: HeapBudgetReport = await Bun.file(HEAP_JSON).json();
      report.version = "1.1.0";
      await writeFile(join(root, "analysis", HEAP_JSON), JSON.stringify(report));
      await writeFile(join(root, "analysis", HEAP_MARKDOWN), renderHeapMarkdown(report));
      const manifestFile = join(root, "package.json");
      const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
      manifest.scripts = { "heap-budgets:check": "bun -e 'throw Error(\"unexpected measurement\")'" };
      await writeFile(manifestFile, JSON.stringify(manifest));
      await git(root, "add", "package.json", `analysis/${HEAP_JSON}`, `analysis/${HEAP_MARKDOWN}`);
      await git(root, "commit", "-qm", "prepare heap report fixture");
      const child = spawnPrepare(root, ["--analysis", join(root, "analysis"),
        "--version", "1.1.0", "--date", "2026-11-28", "--skip-measure", "--trailer", "Agent: fixture"], "stale");
      const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(stderr).toContain("No successful scheduled combined stylesheet pin run on main in the last 36 hours");
      expect(code).toBe(0);
      expect(stdout).toContain("Release-owned stylesheet baseline changes:");
      expect(stdout).toContain('~ sources.main: "old" ->');
      expect(stdout).toContain('~ payloads.styles.css: "old" ->');
      expect(stdout).toContain("release:prepare wrote");
      const prBody = await readFile(join(root, "analysis/release-baseline-pr-body.md"), "utf8");
      expect(prBody).toContain("### Release-owned stylesheet baseline");
      expect(prBody).toContain('- `~ sources.main: "old" ->');
      expect(prBody).toContain('- `~ payloads.styles.css: "old" ->');
      expect((await git(root, "rev-list", "--count", "HEAD")).trim()).toBe("4");
      const log = await git(root, "log", "-1", "--format=%s%n%b");
      expect(log).toContain("release: bump material to 1.1.0");
      expect(log).toContain("Agent: fixture");
      expect(JSON.parse(await readFile(join(root, "package.json"), "utf8")).version).toBe("1.1.0");
      expect(await readFile(join(root, "CHANGELOG.md"), "utf8")).toContain("## [1.1.0] - 2026-11-28");
      expect(await readFile(join(root, ".changes/one.md"), "utf8").catch(() => null)).toBeNull();
      expect(JSON.parse(await readFile(join(root, "conformance/matrix.json"), "utf8")).material).toBe("1.1.0");
      expect(JSON.parse(await git(root, "show", `HEAD:${pins}`))).toMatchObject(expectedPins);
      expect(JSON.parse(await git(root, "show", `HEAD:${HEAP_JSON}`))).toEqual(report);
      expect(await git(root, "show", `HEAD:${HEAP_MARKDOWN}`)).toBe(renderHeapMarkdown(report));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("release table comparison", () => {
  test("identical tables produce no difference", () => {
    expect(tableDiffs({ "README.md": readme, "SIZES.md": "Measured at abc on 2026-01-01. Regenerate with\nx" }, {
      "README.md": readme, "SIZES.md": "Measured at abc on 2026-01-01. Regenerate with\nx",
    })).toEqual([]);
  });

  test("the measured-at line is provenance, not a size", () => {
    expect(tableDiffs({ "SIZES.md": "Measured at abc on 2026-01-01. Regenerate with\nx" }, {
      "SIZES.md": "Measured at def1234 on 2026-11-28. Regenerate with\nx",
    })).toEqual([]);
  });

  test("a wrong committed size fails, naming the line", () => {
    const wrong = readme.replace("| 1.0 kB |", "| 9.9 kB |");
    const diffs = tableDiffs({ "README.md": readme }, { "README.md": wrong });
    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toContain("README.md");
    expect(diffs[0]).toContain("line");
    expect(diffs[0]).toContain("9.9 kB");
  });

  test("the row diff names each row, its measured and its committed value", () => {
    const wrong = readme.replace("| 1.0 kB |", "| 9.9 kB |");
    const rows = tableRowDiffs({ "README.md": readme }, { "README.md": wrong });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.file).toBe("README.md");
    expect(rows[0]!.row).toContain("`" + README_SIZE_ROWS[0] + "`");
    expect(rows[0]!.measured).toContain("1.0 kB");
    expect(rows[0]!.committed).toContain("9.9 kB");
  });

  test("a trailing space in a committed row is a difference", () => {
    const spaced = readme.replace("| 1.0 kB |\n", "| 1.0 kB | \n");
    expect(spaced).not.toBe(readme);
    const diffs = tableDiffs({ "README.md": readme }, { "README.md": spaced });
    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toContain("README.md");
    const rows = tableRowDiffs({ "README.md": readme }, { "README.md": spaced });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.row).toContain("`" + README_SIZE_ROWS[0] + "`");
    expect(rows[0]!.measured).toBe("| `" + README_SIZE_ROWS[0] + "` | 1.0 kB |");
    expect(rows[0]!.committed).toBe("| `" + README_SIZE_ROWS[0] + "` | 1.0 kB | ");
  });

  test("a missing final newline is a difference", () => {
    const trimmed = readme.replace(/\n$/, "");
    expect(tableDiffs({ "README.md": readme }, { "README.md": trimmed })).toHaveLength(1);
  });

  for (const { name, change, code } of sizeTableCases) {
    test(`the row diff for SIZES.md with ${name}`, () => {
      const measured = "# Component sizes\n\nMeasured at abc1234 on 2026-01-01. Regenerate with\n\n| core | 0.9 KB |\n";
      const changed = change(measured);
      expect(changed).not.toBe(measured);
      const differences = tableRowDiffs({ "SIZES.md": measured }, { "SIZES.md": changed });
      expect(differences.map(diff => diff.file)).toEqual(code === 1 ? ["SIZES.md"] : []);
    });
  }

  test("a missing committed table fails", () => {
    expect(tableDiffs({ "SIZES.md": "x" }, {})).toEqual(["SIZES.md: the tree has no table at this path"]);
  });

  test(`the fixture table has ${rows} rows`, () => {
    expect((readme.match(/\| [\d.]+ kB \|$/gm) ?? []).length).toBe(rows);
  });
});
