#!/usr/bin/env bun
/**
 * `release:prepare`: one command writes one release commit.
 *
 * It holds the version bump, the assembled changelog, the conformance
 * version, and the size tables — SIZES.md and README.md —
 * filled from a measurement of this tree. CI on the release pull request
 * measures the same tree again and fails when a committed value differs
 * (scripts/size-report.ts, release mode), so the tables are a pre-fill, not
 * the gate.
 *
 *   bun run release:prepare --version 3.16.11 --trailer "Agent: …"
 *   bun run release:prepare --version 3.16.11 --dry-run
 *
 * A dry run is plan-only: it prints the files it would write, the tables'
 * difference from the committed ones and the release-owned stylesheet
 * baseline difference from the build; it writes nothing and does not run the
 * size commands — those write scratch under the checkout. It needs the
 * analysis a previous `bun run size` and `bun run size:check` left in
 * `analysis/`, or `--analysis <dir>`. `--skip-measure` reuses size and heap
 * reports. Every real run reads the combined stylesheet pins from a fresh
 * build; release PR bodies compare the release baseline at the base sha
 * against HEAD when the body is written.
 */
import assert from "node:assert/strict";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { assemble, CHANGELOG_JSON, FRAGMENT_DIR, parseFragment, type Fragment } from "./changelog-fragments";
import { checkMatrixProvenance, provenanceFailure } from "./check-matrix-provenance";
import { hasSplitMatrix, legacyMatrixPath, matrixIndexPath } from "./conformance/matrix-store";
import { HEAP_JSON, HEAP_MARKDOWN, renderHeapMarkdown, type HeapBudgetReport } from "./heap-budget-report";
import { FILES, installSectionProblems } from "./readme-blocks";
import { buildReleaseTables, tableDiffs } from "./release-tables";
import { formatReleaseBaselinePrSection, RELEASE_BASELINE_NO_CHANGES, releaseBaseline, releaseBaselineDiff } from "./stylesheet-pins";
import { assertDistFromTree } from "./dist-stamp";

interface Options {
  version: string;
  date: string;
  dryRun: boolean;
  root: string;
  analysis: string;
  trailer?: string;
  measure: boolean;
}

const usage = (message: string): never => {
  throw new Error(`${message}\n\nusage: bun run release:prepare --version <x.y.z[-next.N]> [--date <YYYY-MM-DD>] [--dry-run] [--skip-measure] [--trailer "Agent: …"] [--root <dir>] [--analysis <dir>]`);
};

const parseArguments = (argv: readonly string[]): Options => {
  const values = new Map<string, string | true>();
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;
    if (!argument.startsWith("--")) usage(`unexpected argument ${JSON.stringify(argument)}`);
    const [name, inline] = argument.slice(2).split("=", 2);
    if (name === "dry-run" || name === "skip-measure") {
      values.set(name, true);
      continue;
    }
    const value = inline ?? argv[++index];
    if (value === undefined) usage(`--${name} needs a value`);
    values.set(name!, value);
  }
  const text = (name: string): string | undefined => {
    const value = values.get(name);
    return typeof value === "string" ? value : undefined;
  };
  const version = text("version") ?? usage("--version is required");
  const date = text("date") ?? new Date().toISOString().slice(0, 10);
  const root = resolve(text("root") ?? ".");
  const analysis = resolve(text("analysis") ?? join(root, "analysis"));
  const trailer = text("trailer");
  const dryRun = values.get("dry-run") === true;
  if (!dryRun && trailer === undefined) usage("a real run needs --trailer, the commit signature line");
  return {
    version,
    date,
    dryRun,
    root,
    analysis,
    trailer,
    measure: values.get("skip-measure") !== true,
  };
};

const run = async (command: string[], cwd: string, env: Record<string, string> = {}): Promise<void> => {
  const child = Bun.spawn(command, { cwd, stdout: "inherit", stderr: "inherit", env: { ...process.env, ...env } });
  const code = await child.exited;
  if (code !== 0) throw new Error(`${command.join(" ")} failed with exit code ${code}`);
};

/** The release commit subject release:prepare writes (and backport reuse strips). */
export const releaseCommitSubject = (version: string): string => `release: bump material to ${version}`;

/** The release PR body section for the release baseline diff between base and head, read from git when the body is written. */
export async function releaseBaselinePrSectionFromGit(cwd: string, base: string, head = "HEAD"): Promise<string> {
  const read = async (ref: string): Promise<string | null> => {
    const child = Bun.spawn(["git", "show", `${ref}:${releaseBaseline}`], { cwd, stdout: "pipe", stderr: "pipe" });
    const [stdout, , code] = await Promise.all([
      new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
    ]);
    return code === 0 ? stdout : null;
  };
  const [baseText, headText] = await Promise.all([read(base), read(head)]);
  if (baseText === null) return formatReleaseBaselinePrSection([], "absent-base");
  if (headText === null) return formatReleaseBaselinePrSection([], "absent-head");
  return formatReleaseBaselinePrSection(releaseBaselineDiff(JSON.parse(headText) as unknown, JSON.parse(baseText) as unknown));
}

/** Stages the prepared release files and commits them with the release subject and trailer. */
export async function commitPreparedRelease(
  root: string,
  staged: readonly string[],
  version: string,
  trailer: string,
): Promise<void> {
  await run(["git", "add", "--", ...staged], root);
  await run(["git", "commit", "-m", releaseCommitSubject(version), "-m", trailer], root);
}

/** The fragments of `root`, parsed, in the assembler's order. */
const readFragments = async (root: string): Promise<Fragment[]> => {
  const directory = join(root, FRAGMENT_DIR);
  const names = (await readdir(directory).catch(() => [] as string[])).filter((name) => name.endsWith(".md")).sort();
  return Promise.all(names.map(async (name) => {
    const path = join(FRAGMENT_DIR, name);
    return parseFragment(path, await readFile(join(directory, name), "utf8"));
  }));
};

async function warnIfStylesheetNightlyIsStale(): Promise<void> {
  const workflow = "combined-stylesheet-pins.yml";
  const history = `https://github.com/floor/material/actions/workflows/${workflow}`;
  const url = new URL(`https://api.github.com/repos/floor/material/actions/workflows/${workflow}/runs`);
  const cutoff = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString().slice(0, 19) + "Z";
  url.search = new URLSearchParams({
    branch: "main", event: "schedule", status: "success", created: `>=${cutoff}`, per_page: "1",
  }).toString();
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Workflow history is unavailable");
    const { total_count: count } = await response.json() as { total_count?: unknown };
    if (typeof count !== "number") throw new Error("Invalid workflow history");
    if (count === 0) {
      console.warn(`Warning — No successful scheduled combined stylesheet pin run on main in the last 36 hours. See ${history}`);
    }
  } catch {
    console.warn(`Warning — Could not verify the combined stylesheet nightly on main. See ${history}`);
  }
}

async function main(): Promise<void> {
  const options = parseArguments(process.argv.slice(2));
  if (!/^\d+\.\d+\.\d+(?:-next\.(?:0|[1-9]\d*))?$/.test(options.version)) usage(`not a release version: ${JSON.stringify(options.version)}`);

  const matrixFile = hasSplitMatrix(options.root) ? matrixIndexPath : legacyMatrixPath;
  const paths = {
    manifest: join(options.root, "package.json"),
    changelog: join(options.root, "CHANGELOG.md"),
    matrix: join(options.root, matrixFile),
  };
  // The release commit is `git add` + `git commit` over the files this command
  // writes. Anything else already staged or modified would ride along, so a
  // real run refuses a tree that is not clean.
  if (!options.dryRun) {
    const status = (await new Command("git", ["status", "--porcelain"], options.root).text()).trim();
    if (status) {
      throw new Error(`release:prepare needs a clean index and worktree; these are not clean:\n${status}\nCommit or stash them, then run it again.`);
    }
  }

  const manifest = JSON.parse(await readFile(paths.manifest, "utf8")) as { version?: string; scripts?: Record<string, string> };
  assert(manifest.version, "package.json has no version");
  const versionOrder = Bun.semver.order(options.version, manifest.version);
  if (versionOrder < 0 || (versionOrder === 0 && options.version.includes("-"))) {
    throw new Error(`the tree is at ${manifest.version}; ${options.version} is not newer`);
  }
  if (versionOrder === 0) {
    // next already declares its target release. The changelog assembler below
    // refuses a duplicate section, and a stable tag is independent proof of release.
    const tags = await new Command("git", ["tag", "--list", "v*"], options.root).text();
    const [latestStable] = tags.split("\n")
      .filter(tag => /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag))
      .map(tag => tag.slice(1))
      .sort((left, right) => Bun.semver.order(right, left));
    if (!latestStable) throw new Error("Cannot verify the declared release without a stable release tag");
    if (Bun.semver.order(options.version, latestStable) <= 0) {
      throw new Error(`the declared release ${options.version} must be newer than the latest stable tag v${latestStable}`);
    }
  }

  if (options.version.includes("-")) {
    const installProblems = (await Promise.all(FILES.map(async file =>
      installSectionProblems(file, await readFile(join(options.root, file), "utf8")),
    ))).flat();
    if (installProblems.length > 0) throw new Error(installProblems.join("\n"));
  }

  const fragments = await readFragments(options.root);
  if (fragments.length === 0) throw new Error(`${FRAGMENT_DIR}/ has no fragments to assemble`);
  const changelog = assemble(await readFile(paths.changelog, "utf8"), fragments, options.version, options.date);
  const matrix = JSON.parse(await readFile(paths.matrix, "utf8")) as { material?: string };
  assert(matrix.material, `${matrixFile} has no material version`);
  // Check the matrix structure and reference before planning a release.
  const provenance = await checkMatrixProvenance(options.root);
  if (provenance.ok === false) throw new Error(provenanceFailure(provenance.reason));

  // A dry run is plan-only: the size commands write scratch under the
  // checkout (tmp/size, analysis/), and a plan must not touch it. The analysis
  // has to be there already — from a previous `bun run size` and
  // `bun run size:check`, or the --analysis directory.
  if (options.dryRun) {
    for (const file of ["component-size.json", "package-size.json"]) {
      if (!(await Bun.file(join(options.analysis, file)).exists())) {
        throw new Error(`a dry run writes nothing, measurement included: ${join(options.analysis, file)} is missing. Run \`bun run size\` and \`bun run size:check\` first, or pass --analysis, then run the dry run again.`);
      }
    }
  } else if (options.measure) {
    // A dist built from another revision stamps this release from code it
    // does not contain; refuse before any measurement writes scratch.
    await assertDistFromTree(options.root);
    await run(["bun", "run", "size"], options.root);
    await run(["bun", "run", "size:check"], options.root);
  }
  const commit = await new Command("git", ["rev-parse", "--short", "HEAD"], options.root).text().catch(() => "local");
  const tables = await buildReleaseTables(options.root, options.analysis, { commit: commit.trim() || "local", date: options.date });
  const hasHeapCheck = Boolean(manifest.scripts?.["heap-budgets:check"]);
  const heapReports: Record<string, string> = {};
  if (hasHeapCheck && !options.dryRun) {
    if (options.measure) {
      await run(["bun", "run", "heap-budgets:check", "--write", `--version=${options.version}`, `--output-dir=${options.analysis}`], options.root);
    }
    const json = await readFile(join(options.analysis, HEAP_JSON), "utf8");
    const heap = JSON.parse(json) as HeapBudgetReport;
    assert.equal(heap.version, options.version, "Heap report must match the release version");
    assert(heap.components.length > 0 && heap.components.every(row => row.factory.pass && row.element.pass),
      "Release heap report must contain passing idle measurements");
    const markdown = await readFile(join(options.analysis, HEAP_MARKDOWN), "utf8");
    assert(markdown === renderHeapMarkdown(heap), "Heap reports differ");
    heapReports[HEAP_JSON] = json;
    heapReports[HEAP_MARKDOWN] = markdown;
  }

  const committed: Record<string, string | undefined> = {};
  for (const path of Object.keys(tables)) {
    committed[path] = await readFile(join(options.root, path), "utf8").catch(() => undefined);
  }
  const diffs = tableDiffs(tables, committed);

  await warnIfStylesheetNightlyIsStale();

  const baselinePlan = await Bun.file(join(options.root, releaseBaseline)).exists()
    ? await (await import("./pins-update")).planCombinedPins(options.root)
    : undefined;
  const baselineSummary = baselinePlan === undefined
    ? "no release-owned stylesheet baseline in this tree"
    : baselinePlan.diff.length === 0
      ? "no release-owned values change from the build"
      : `${baselinePlan.diff.length} release-owned value(s) change from the build`;
  const changes = [
    `package.json: version ${manifest.version} → ${options.version}`,
    `CHANGELOG.md: a ${options.version} section from ${fragments.length - changelog.skipped.length} fragment(s)${changelog.skipped.length ? ` (${changelog.skipped.length} already released and skipped: ${changelog.skipped.join(", ")})` : ""}, and ${fragments.map((fragment) => fragment.path).join(", ")} deleted`,
    ...(changelog.json === undefined ? [] : [`${CHANGELOG_JSON}: generated from the same release entries`]),
    `${matrixFile}: material ${matrix.material} → ${options.version}`,
    `${releaseBaseline}: ${baselineSummary}`,
    ...Object.keys(tables).map((path) => `${path}: ${committed[path] === undefined ? "created" : diffs.some((diff) => diff.startsWith(`${path}:`)) ? "changed" : "unchanged"} from the local measurement`),
    ...(hasHeapCheck ? [`${HEAP_MARKDOWN} and ${HEAP_JSON}: release heap measurements`] : []),
  ];
  console.log(`release:prepare ${options.version}${options.dryRun ? " (dry run)" : ""}\n`);
  for (const change of changes) console.log(`  ${change}`);
  if (baselinePlan && baselinePlan.diff.length > 0) {
    console.log("\nRelease-owned stylesheet baseline changes:");
    for (const line of baselinePlan.diff) console.log(`  ${line}`);
  } else if (baselinePlan) {
    console.log(`\n${RELEASE_BASELINE_NO_CHANGES}`);
  }
  for (const diff of diffs) console.log(`  measurement vs commit: ${diff}`);

  if (options.dryRun) {
    console.log("\ndry run: no file written, no fragment deleted, no commit made");
    return;
  }

  const { writeCombinedPins } = await import("./pins-update");
  const pinsChanged = baselinePlan === undefined ? false : await writeCombinedPins(options.root, baselinePlan);
  const nextManifest = `${JSON.stringify({ ...manifest, version: options.version }, null, 2)}\n`;
  await writeFile(paths.manifest, nextManifest);
  await writeFile(paths.changelog, changelog.changelog);
  if (changelog.json !== undefined) await writeFile(join(options.root, CHANGELOG_JSON), changelog.json);
  await writeFile(paths.matrix, `${JSON.stringify({ ...matrix, material: options.version }, null, 2)}\n`);
  for (const [path, text] of Object.entries(tables)) await writeFile(join(options.root, path), text);
  for (const [path, text] of Object.entries(heapReports)) await writeFile(join(options.root, path), text);
  for (const fragment of fragments) await rm(join(options.root, fragment.path));

  const staged = ["package.json", "CHANGELOG.md", matrixFile, ...Object.keys(tables), ...fragments.map((fragment) => fragment.path)];
  staged.push(...Object.keys(heapReports));
  if (pinsChanged) staged.push(releaseBaseline);
  if (changelog.json !== undefined) staged.push(CHANGELOG_JSON);
  await commitPreparedRelease(options.root, staged, options.version, options.trailer!);
  const head = (await new Command("git", ["log", "-1", "--oneline"], options.root).text()).trim();
  console.log(`\nrelease:prepare wrote ${head}`);
}

/** A git invocation in `root`, with a readable failure. */
class Command {
  constructor(private readonly command: string, private readonly args: string[], private readonly cwd: string) {}

  async text(): Promise<string> {
    const child = Bun.spawn([this.command, ...this.args], { cwd: this.cwd, stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code !== 0) throw new Error(`${this.command} ${this.args.join(" ")} failed: ${stderr.trim()}`);
    return stdout;
  }
}

if (import.meta.main) await main();
