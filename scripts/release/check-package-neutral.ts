#!/usr/bin/env bun
// Check OD-20261228-07 / OD-20261228-08: two commits produce the same npm
// package, except that a change in package/README.md alone is allowed.
// Results: "identical", "README.md only" (passes and prints the README
// difference for release notes), or anything else is red.
// Each commit is checked out in a clean worktree, built, staged/manifested and
// packed through scripts/package-fixture.ts (the exact publish.yml steps).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createPackageFixture, run } from "../package-fixture";

interface BuiltPackage {
  commit: string;
  bytes: Buffer;
  sha512: string;
}

const sha512 = (bytes: Uint8Array): string => createHash("sha512").update(bytes).digest("hex");

// The token catalogue records the commit it was built from (`sourceCommit`),
// so two different commits always differ there when each builds its own HEAD.
// Package neutrality compares package content: pin the same normalized commit
// for both builds, as package-fixture does for reproducible size measurements.
const NORMALIZED_CATALOGUE_COMMIT = "0".repeat(40);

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
    if (nodeModules) {
      try { symlinkSync(realpathSync(nodeModules), join(worktree, "node_modules"), "dir"); } catch { /* build must report any failure */ }
    }
    try {
      // env(1) sets the variable for the build; Bun.spawn does not inherit
      // process.env mutations made after startup.
      await run(["env", "-u", "MTRL_PACKAGE_TARBALL", `MTRL_CATALOGUE_COMMIT=${NORMALIZED_CATALOGUE_COMMIT}`, "bun", "run", "build"], worktree);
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

const README_FILE = "package/README.md";

function compareTarballs(without: BuiltPackage, withTooling: BuiltPackage): Difference[] {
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
      const a = readFileSync(leftPath);
      const b = readFileSync(rightPath);
      if (!a.equals(b)) {
        add({ file, kind: "changed", detail: `${file}: ${firstDifference(a, b)}` });
      }
    }
    return differences;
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
  if (without.sha512 === withTooling.sha512) {
    console.log(`package neutral: identical (${withoutCommit.slice(0, 12)} and ${withCommit.slice(0, 12)} have the same tarball sha512 ${without.sha512})`);
    return;
  }
  const differences = compareTarballs(without, withTooling);
  if (differences.length === 1 && differences[0]!.kind === "changed" && differences[0]!.file === README_FILE) {
    console.log(`package neutral: README.md only (${withoutCommit.slice(0, 12)} vs ${withCommit.slice(0, 12)})`);
    console.log(`without-tooling sha512: ${without.sha512}`);
    console.log(`with-tooling sha512:    ${withTooling.sha512}`);
    console.log(differences[0]!.detail);
    return;
  }
  console.error(`package neutral: FAILED (${withoutCommit.slice(0, 12)} vs ${withCommit.slice(0, 12)})`);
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
