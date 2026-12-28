#!/usr/bin/env bun
// Check OD-20261228-07 / OD-20261228-08 / the strict sourceCommit rule: two
// commits produce the same npm package, except that
//   - package/dist/tokens/catalogue.json may differ ONLY in its sourceCommit
//     field, and in each build that field MUST equal the commit being packed;
//   - package/README.md content may differ (alone or with that sourceCommit).
// Results: "identical", "sourceCommit only", "README.md only", or anything
// else is red. Each commit is checked out in a clean worktree, built with its
// real commit id, staged/manifested and packed through scripts/package-fixture.ts.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createPackageFixture, PUBLISH_STEP, publishStepCommands, run } from "../package-fixture";
import { PACKAGE_STAGE } from "../package-stage";

export interface BuiltPackage {
  commit: string;
  bytes: Buffer;
  sha512: string;
}

const sha512 = (bytes: Uint8Array): string => createHash("sha512").update(bytes).digest("hex");

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };

interface WorkflowStep {
  name?: string;
  run?: string;
  "working-directory"?: string;
}

/**
 * Assert the publish workflow still stages, strips and packs what
 * package-fixture.ts does, so the check cannot silently drift from a release.
 * The manifest step's commands are read directly from publish.yml by
 * publishStepCommands() and executed by createPackageFixture(), so a change to
 * the deleted manifest fields is followed automatically; this guard catches
 * changes to the surrounding staging/pack contract.
 */
async function assertPublishPackingContract(worktree: string): Promise<void> {
  const workflow = YAML.parse(readFileSync(join(worktree, ".github/workflows/publish.yml"), "utf8")) as {
    jobs?: { verify?: { steps?: WorkflowStep[] } };
  };
  const steps = workflow.jobs?.verify?.steps;
  if (!Array.isArray(steps)) throw new Error("publish.yml verify job has no steps to mirror");
  const stage = steps.find(step => step.name === "Stage the published tree");
  if (!stage || (stage.run ?? "").trim() !== "bun scripts/stage-package.ts" || stage["working-directory"] !== undefined) {
    throw new Error(`publish.yml "Stage the published tree" step drifted from ${PACKAGE_STAGE} staging (expected bun scripts/stage-package.ts)`);
  }
  if (PACKAGE_STAGE !== ".package-stage") throw new Error(`PACKAGE_STAGE drifted from publish.yml (${PACKAGE_STAGE})`);
  const manifest = steps.find(step => step.name === PUBLISH_STEP);
  if (!manifest || !(manifest.run ?? "").trim()) throw new Error(`publish.yml has no run for "${PUBLISH_STEP}"`);
  if (manifest["working-directory"] !== PACKAGE_STAGE) {
    throw new Error(`publish.yml "${PUBLISH_STEP}" step no longer runs in ${PACKAGE_STAGE}`);
  }
  const pack = steps.find(step => step.name === "Pack the tarball");
  if (!pack || !(pack.run ?? "").trim().startsWith("npm pack --pack-destination ..")) {
    throw new Error(`publish.yml "Pack the tarball" step drifted from npm pack in ${PACKAGE_STAGE}`);
  }
  if (pack["working-directory"] !== PACKAGE_STAGE) {
    throw new Error(`publish.yml "Pack the tarball" step no longer runs in ${PACKAGE_STAGE}`);
  }
  const inStage = steps.filter(step => step["working-directory"] === PACKAGE_STAGE);
  if (inStage.some(step => step !== manifest && step !== pack)) {
    throw new Error(`publish.yml has another step running in ${PACKAGE_STAGE} that package-fixture does not mirror`);
  }
  const original = process.cwd();
  process.chdir(worktree);
  try {
    await publishStepCommands();
  } finally {
    process.chdir(original);
  }
}

function git(args: string[], cwd: string): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function resolveCommit(cwd: string, value: string): string {
  try {
    return git(["rev-parse", "--verify", `${value}^{commit}`], cwd);
  } catch {
    throw new Error(`cannot resolve commit ${JSON.stringify(value)}`);
  }
}

function directoryHasFiles(directory: string): boolean {
  if (!existsSync(directory) || !lstatSync(directory).isDirectory()) return false;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (directoryHasFiles(path)) return true;
    } else {
      return true;
    }
  }
  return false;
}

async function buildPackage(commit: string, repo: string, nodeModules: string | null): Promise<BuiltPackage> {
  const parent = mkdtempSync(join(tmpdir(), "package-neutral-worktree-"));
  const worktree = join(parent, "wt");
  const previousPackageTarball = process.env.MTRL_PACKAGE_TARBALL;
  // Never reuse a caller-supplied tarball: this check must build, stage and
  // pack each commit itself, and must never see MTRL_PACKAGE_TARBALL.
  delete process.env.MTRL_PACKAGE_TARBALL;
  try {
    git(["worktree", "add", "--detach", worktree, commit], repo);
    await assertPublishPackingContract(worktree);
    if (nodeModules) {
      try { symlinkSync(realpathSync(nodeModules), join(worktree, "node_modules"), "dir"); } catch { /* build must report any failure */ }
    }
    try {
      // Both builds keep their REAL commit id: unset any caller override so
      // the token catalogue records the commit checked out in this worktree.
      await run(["env", "-u", "MTRL_PACKAGE_TARBALL", "-u", "MTRL_CATALOGUE_COMMIT", "bun", "run", "build"], worktree);
    } catch (error) {
      throw new Error(`build failed at ${commit.slice(0, 12)}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!directoryHasFiles(join(worktree, "dist"))) {
      throw new Error(`missing build output at ${commit.slice(0, 12)}: dist is absent or empty`);
    }
    const original = process.cwd();
    process.chdir(worktree);
    let cleanup: (() => Promise<void>) | undefined;
    try {
      // Packing is delegated to existing scripts/package-fixture.ts, not
      // copied: createPackageFixture() calls stagePackage() from
      // scripts/package-stage.ts -- the same function publish.yml's step "Stage
      // the published tree" runs via `bun scripts/stage-package.ts` to produce
      // .package-stage -- then runs publish.yml's verify step "The published
      // manifest and README" read from .github/workflows/publish.yml by its
      // step name (publishStepCommands(), so the deleted manifest fields are
      // the workflow's), and npm-packs that staged tree.
      // assertPublishPackingContract() fails above if those workflow steps drift.
      const fixture = await createPackageFixture();
      cleanup = fixture.cleanup;
      const filename = (fixture.pack as { filename?: unknown }).filename;
      if (typeof filename !== "string" || !filename) throw new Error(`npm pack returned no filename at ${commit.slice(0, 12)}`);
      const tarballPath = join(fixture.directory, filename);
      if (!existsSync(tarballPath)) throw new Error(`npm pack produced no tarball at ${commit.slice(0, 12)}`);
      const bytes = readFileSync(tarballPath);
      if (bytes.length === 0) throw new Error(`empty tarball at ${commit.slice(0, 12)}`);
      const entries = execFileSync("tar", ["-tzf", tarballPath], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
      if (entries.length === 0 || !entries.some(entry => entry.startsWith("package/") && !entry.endsWith("/"))) {
        throw new Error(`empty tarball at ${commit.slice(0, 12)}: no packaged files`);
      }
      return { commit, bytes: Buffer.from(bytes), sha512: sha512(bytes) };
    } finally {
      if (cleanup) await cleanup();
      process.chdir(original);
    }
  } finally {
    if (previousPackageTarball === undefined) delete process.env.MTRL_PACKAGE_TARBALL;
    else process.env.MTRL_PACKAGE_TARBALL = previousPackageTarball;
    try { git(["worktree", "remove", "--force", worktree], repo); }
    catch { rmSync(parent, { recursive: true, force: true }); }
    rmSync(parent, { recursive: true, force: true });
  }
}

const ARCHIVE_NAME = "package.tgz";

function unpack(pkg: BuiltPackage, destination: string): string {
  const archive = join(destination, ARCHIVE_NAME);
  writeFileSync(archive, pkg.bytes);
  execFileSync("tar", ["-xzf", archive, "-C", destination]);
  return archive;
}

interface ArchiveEntry {
  path: string;
  header: string;
}

function archiveEntries(archive: string): ArchiveEntry[] {
  const paths = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
  const verbose = execFileSync("tar", ["--full-time", "--numeric-owner", "--quoting-style=literal", "-tvzf", archive], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
  return paths.map((path, index) => {
    const line = verbose[index] ?? "";
    const at = line.lastIndexOf(` ${path}`);
    return { path, header: at >= 0 ? line.slice(0, at) : line };
  });
}

function walkFiles(directory: string, base = directory): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(path, base));
    else files.push(relative(base, path));
  }
  return files.sort();
}

function firstDifference(left: Buffer, right: Buffer): string {
  const length = Math.min(left.length, right.length);
  for (let offset = 0; offset < length; offset++) {
    if (left[offset] !== right[offset]) {
      return `byte ${offset}: 0x${left[offset]!.toString(16).padStart(2, "0")} != 0x${right[offset]!.toString(16).padStart(2, "0")}`;
    }
  }
  if (left.length !== right.length) {
    return left.length < right.length
      ? `byte ${length}: EOF != 0x${right[length]!.toString(16).padStart(2, "0")}`
      : `byte ${length}: 0x${left[length]!.toString(16).padStart(2, "0")} != EOF`;
  }
  return "identical";
}

interface Difference {
  file: string;
  kind: "changed" | "only-in-with-tooling" | "only-in-without-tooling";
  detail: string;
}

interface Comparison {
  differences: Difference[];
  catalogueSourceCommit: { without: string; withTooling: string } | null;
}

const README_FILE = "package/README.md";
const CATALOGUE_FILE = "package/dist/tokens/catalogue.json";
const SOURCE_COMMIT_PLACEHOLDER = "0".repeat(40);

function checkCatalogueSourceCommit(text: string, commit: string):
  | { ok: true; value: string; normalized: string }
  | { ok: false; detail: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, detail: "is not valid JSON" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, detail: "is not a JSON object" };
  const value = (parsed as Record<string, unknown>).sourceCommit;
  if (typeof value !== "string") return { ok: false, detail: "has no string sourceCommit field" };
  const matches = [...text.matchAll(/("sourceCommit"\s*:\s*")([0-9a-f]{40})(")/g)];
  if (matches.length !== 1) return { ok: false, detail: `has ${matches.length} sourceCommit fields, expected 1` };
  const match = matches[0]!;
  if (match[2] !== value) return { ok: false, detail: "sourceCommit field does not match its parsed JSON value" };
  if (value !== commit) return { ok: false, detail: `sourceCommit ${value} does not equal packaged commit ${commit}` };
  const start = match.index!;
  const normalized = text.slice(0, start) + match[1] + SOURCE_COMMIT_PLACEHOLDER + match[3] + text.slice(start + match[0].length);
  return { ok: true, value, normalized };
}

function compareTarballs(without: BuiltPackage, withTooling: BuiltPackage): Comparison {
  const left = mkdtempSync(join(tmpdir(), "package-neutral-without-"));
  const right = mkdtempSync(join(tmpdir(), "package-neutral-with-"));
  try {
    const leftArchive = unpack(without, left);
    const rightArchive = unpack(withTooling, right);
    const differences: Difference[] = [];
    const seen = new Set<string>();
    const add = (difference: Difference) => {
      const key = `${difference.kind}:${difference.file}:${difference.detail}`;
      if (seen.has(key)) return;
      seen.add(key);
      differences.push(difference);
    };
    const leftEntries = archiveEntries(leftArchive);
    const rightEntries = archiveEntries(rightArchive);
    const leftHeaders = new Map(leftEntries.map(entry => [entry.path, entry.header]));
    const rightHeaders = new Map(rightEntries.map(entry => [entry.path, entry.header]));
    for (const path of [...new Set([...leftHeaders.keys(), ...rightHeaders.keys()])].sort()) {
      if (!leftHeaders.has(path)) {
        add({ file: path, kind: "only-in-with-tooling", detail: `${path}: only in with-tooling` });
        continue;
      }
      if (!rightHeaders.has(path)) {
        add({ file: path, kind: "only-in-without-tooling", detail: `${path}: only in without-tooling` });
        continue;
      }
      // A changed README may change its size; all other archive entries must
      // keep their exact metadata (mode, owner, size, mtime, type).
      if (path !== README_FILE && leftHeaders.get(path) !== rightHeaders.get(path)) {
        add({ file: path, kind: "changed", detail: `${path}: archive metadata differs` });
      }
    }
    let catalogueSourceCommit: { without: string; withTooling: string } | null = null;
    const leftCatalogue = join(left, CATALOGUE_FILE);
    const rightCatalogue = join(right, CATALOGUE_FILE);
    if (existsSync(leftCatalogue) && existsSync(rightCatalogue)) {
      const leftBytes = readFileSync(leftCatalogue);
      const rightBytes = readFileSync(rightCatalogue);
      const leftCheck = checkCatalogueSourceCommit(leftBytes.toString("utf8"), without.commit);
      const rightCheck = checkCatalogueSourceCommit(rightBytes.toString("utf8"), withTooling.commit);
      if (!leftCheck.ok || !rightCheck.ok) {
        const reasons: string[] = [];
        if (!leftCheck.ok) reasons.push(`without-tooling ${leftCheck.detail}`);
        if (!rightCheck.ok) reasons.push(`with-tooling ${rightCheck.detail}`);
        add({ file: CATALOGUE_FILE, kind: "changed", detail: `${CATALOGUE_FILE}: ${reasons.join("; ")}` });
      } else if (!leftBytes.equals(rightBytes)) {
        if (leftCheck.normalized === rightCheck.normalized) {
          catalogueSourceCommit = { without: leftCheck.value, withTooling: rightCheck.value };
        } else {
          add({
            file: CATALOGUE_FILE,
            kind: "changed",
            detail: `${CATALOGUE_FILE}: ${firstDifference(Buffer.from(leftCheck.normalized), Buffer.from(rightCheck.normalized))} (a field other than sourceCommit differs)`,
          });
        }
      }
    }
    const leftFiles = walkFiles(left).filter(file => file !== ARCHIVE_NAME);
    const rightFiles = walkFiles(right).filter(file => file !== ARCHIVE_NAME);
    const all = [...new Set([...leftFiles, ...rightFiles])].sort();
    for (const file of all) {
      const leftPath = join(left, file);
      const rightPath = join(right, file);
      if (!existsSync(leftPath)) {
        add({ file, kind: "only-in-with-tooling", detail: `${file}: only in with-tooling` });
        continue;
      }
      if (!existsSync(rightPath)) {
        add({ file, kind: "only-in-without-tooling", detail: `${file}: only in without-tooling` });
        continue;
      }
      if (file === CATALOGUE_FILE) continue;
      const a = readFileSync(leftPath);
      const b = readFileSync(rightPath);
      if (!a.equals(b)) {
        add({ file, kind: "changed", detail: `${file}: ${firstDifference(a, b)}` });
      }
    }
    return { differences, catalogueSourceCommit };
  } finally {
    rmSync(left, { recursive: true, force: true });
    rmSync(right, { recursive: true, force: true });
  }
}

function usage(): never {
  console.error("usage: bun scripts/release/check-package-neutral.ts <without-commit> <with-tooling-commit>");
  process.exit(1);
}

async function main(): Promise<void> {
  const [withoutArg, withArg, ...extra] = process.argv.slice(2);
  if (!withoutArg || !withArg || extra.length > 0) usage();
  const repo = git(["rev-parse", "--show-toplevel"], process.cwd());
  const withoutCommit = resolveCommit(repo, withoutArg);
  const withCommit = resolveCommit(repo, withArg);
  if (withoutCommit === withCommit) throw new Error(`identical input commits: ${withoutCommit}`);
  const nodeModules = existsSync(join(repo, "node_modules")) ? join(repo, "node_modules") : null;
  const without = await buildPackage(withoutCommit, repo, nodeModules);
  const withTooling = await buildPackage(withCommit, repo, nodeModules);
  const { differences, catalogueSourceCommit } = compareTarballs(without, withTooling);
  const sameTarball = without.sha512 === withTooling.sha512;
  const suffix = catalogueSourceCommit
    ? `; dist/tokens/catalogue.json sourceCommit differs (${catalogueSourceCommit.without} -> ${catalogueSourceCommit.withTooling})`
    : "";
  if (differences.length === 0 && sameTarball) {
    console.log(`package neutral: identical (${withoutCommit.slice(0, 12)} and ${withCommit.slice(0, 12)} have the same tarball sha512 ${without.sha512})`);
    return;
  }
  if (differences.length === 0 && catalogueSourceCommit) {
    console.log(`package neutral: sourceCommit only (${withoutCommit.slice(0, 12)} vs ${withCommit.slice(0, 12)})${suffix}`);
    console.log(`without-tooling sha512: ${without.sha512}`);
    console.log(`with-tooling sha512:    ${withTooling.sha512}`);
    return;
  }
  if (differences.length === 1 && differences[0]!.kind === "changed" && differences[0]!.file === README_FILE) {
    console.log(`package neutral: README.md only (${withoutCommit.slice(0, 12)} vs ${withCommit.slice(0, 12)})${suffix}`);
    console.log(`without-tooling sha512: ${without.sha512}`);
    console.log(`with-tooling sha512:    ${withTooling.sha512}`);
    console.log(differences[0]!.detail);
    return;
  }
  console.error(`package neutral: FAILED (${withoutCommit.slice(0, 12)} vs ${withCommit.slice(0, 12)})${suffix}`);
  console.error(`without-tooling sha512: ${without.sha512}`);
  console.error(`with-tooling sha512:    ${withTooling.sha512}`);
  if (differences.length === 0) console.error("tarball bytes differ, but every unpacked file is identical (archive metadata differs)");
  else for (const difference of differences) console.error(difference.detail);
  process.exit(1);
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(`package neutral: ERROR: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
