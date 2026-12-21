#!/usr/bin/env bun
/**
 * Release-workflow size tables and Size line.
 *
 * The forward-merge, declare and release PRs are opened by workflows without a
 * human editing them. Measure the head tree, rewrite SIZES.md and the README
 * size table from that measurement, measure the previous release tag in a
 * detached worktree, and return the `Size:` line for the PR body so CI's
 * size:report finds the tables and the explanation already in place.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { COMPONENT_GZIP_GROWTH, PACKED_GROWTH } from "../budgets";
import { buildReleaseTables } from "../release-tables";
import type { SizeRow } from "../size-policy";

export interface ReleaseSizePackage {
  size: number;
  unpackedSize: number;
  entryCount: number;
}

export interface ReleaseSizeMeasurement {
  package: ReleaseSizePackage;
  rows: SizeRow[];
}

export type ReleaseSizeRun = (command: readonly string[], cwd: string) => Promise<void>;

const runCommand: ReleaseSizeRun = async (command, cwd) => {
  const proc = Bun.spawn([...command], { cwd, stdout: "ignore", stderr: "inherit" });
  const code = await proc.exited;
  if (code !== 0) throw new Error(`${command.join(" ")} failed in ${cwd} (exit ${code})`);
};

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed (${code}): ${stderr.trim() || stdout.trim()}`);
  return stdout.trim();
}

export async function readReleaseSizeMeasurement(analysisDir: string): Promise<ReleaseSizeMeasurement> {
  const [pack, components] = await Promise.all([
    readFile(join(analysisDir, "package-size.json"), "utf8"),
    readFile(join(analysisDir, "component-size.json"), "utf8"),
  ]);
  const packJson = JSON.parse(pack) as { package?: ReleaseSizePackage; rows?: SizeRow[] };
  const componentJson = JSON.parse(components) as { rows?: SizeRow[] };
  if (!packJson.package || !packJson.rows?.length || !componentJson.rows?.length) {
    throw new Error(`Missing size measurements in ${analysisDir}`);
  }
  return { package: packJson.package, rows: [...packJson.rows, ...componentJson.rows] };
}

/** The Size line written into a release-workflow PR body. */
export function formatReleaseSizeLine(
  baseLabel: string,
  base: ReleaseSizeMeasurement,
  head: ReleaseSizeMeasurement,
): string {
  const fmt = (bytes: number): string => bytes.toLocaleString("en-US");
  const signed = (bytes: number, unit = " B"): string => `${bytes >= 0 ? "+" : "-"}${fmt(Math.abs(bytes))}${unit}`;
  const packedDelta = head.package.size - base.package.size;
  const unpackedDelta = head.package.unpackedSize - base.package.unpackedSize;
  const filesDelta = head.package.entryCount - base.package.entryCount;
  const before = new Map(base.rows.map((row) => [row.name, row.bytes]));
  const over: string[] = [];
  for (const row of head.rows) {
    const threshold = row.gate === "packed" ? PACKED_GROWTH : row.gate === "component-gzip" ? COMPONENT_GZIP_GROWTH : undefined;
    if (threshold === undefined) continue;
    const from = before.get(row.name) ?? 0;
    const delta = row.bytes - from;
    if (delta <= threshold) continue;
    over.push(`${row.name} ${fmt(row.bytes)} B vs ${fmt(from)} B (${signed(delta)})`);
  }
  return `Size: ${fmt(head.package.size)} B packed (${signed(packedDelta)} since ${baseLabel}), ${fmt(head.package.unpackedSize)} B unpacked (${signed(unpackedDelta)}), ${fmt(head.package.entryCount)} files (${signed(filesDelta, "")}); over-threshold rows vs ${baseLabel}: ${over.length ? over.join("; ") : "none"}; measured by the release workflow for this head against ${baseLabel}.`;
}

/** The newest stable v* tag reachable from ref, or null when none exists. */
export async function latestReleaseTag(cwd: string, ref: string): Promise<string | null> {
  try {
    const tag = await git(cwd, ["describe", "--tags", "--match", "v*", "--abbrev=0", ref]);
    return tag || null;
  } catch {
    return null;
  }
}

export async function measureReleaseSizeAt(cwd: string, ref: string, run: ReleaseSizeRun = runCommand): Promise<ReleaseSizeMeasurement> {
  const scratch = await mkdtemp(join(tmpdir(), "mtrl-release-size-base-"));
  try {
    await git(cwd, ["worktree", "add", "--detach", scratch, ref]);
    await run(["bun", "install", "--frozen-lockfile"], scratch);
    await run(["bun", "run", "build"], scratch);
    await run(["bun", "run", "size:check"], scratch);
    await run(["bun", "run", "size"], scratch);
    return await readReleaseSizeMeasurement(join(scratch, "analysis"));
  } finally {
    await git(cwd, ["worktree", "remove", "--force", scratch]).catch(() => "");
    await rm(scratch, { recursive: true, force: true });
  }
}

export interface RefreshReleaseSizeOptions {
  root: string;
  baseRef: string;
  baseLabel: string;
  /** `tables-and-line` measures the head and writes SIZES.md + README.md; `measure-line` measures the head but writes no tables; `line` reuses release:prepare's head analysis. */
  mode?: "tables-and-line" | "line" | "measure-line";
  analysisDir?: string;
  commit?: string;
  date?: string;
  run?: ReleaseSizeRun;
}

export async function refreshReleaseSize(options: RefreshReleaseSizeOptions): Promise<string> {
  const root = resolve(options.root);
  const analysis = resolve(options.analysisDir ?? join(root, "analysis"));
  const run = options.run ?? runCommand;
  const mode = options.mode ?? "tables-and-line";
  if (mode === "tables-and-line" || mode === "measure-line") {
    await run(["bun", "run", "build"], root);
    await run(["bun", "run", "size:check"], root);
    await run(["bun", "run", "size"], root);
  }
  if (mode === "tables-and-line") {
    const commit = options.commit ?? (await git(root, ["rev-parse", "--short=8", "HEAD"]));
    const date = options.date ?? new Date().toISOString().slice(0, 10);
    const tables = await buildReleaseTables(root, analysis, { commit, date });
    for (const [path, text] of Object.entries(tables)) await writeFile(join(root, path), text, "utf8");
  }
  const head = await readReleaseSizeMeasurement(analysis);
  const base = await measureReleaseSizeAt(root, options.baseRef, run);
  return formatReleaseSizeLine(options.baseLabel, base, head);
}

function parseCli(argv: readonly string[]): RefreshReleaseSizeOptions {
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index];
    const value = argv[index + 1];
    if (!name?.startsWith("--") || value === undefined) throw new Error("release-size: arguments are --key value pairs");
    values.set(name.slice(2), value);
  }
  const baseRef = values.get("base-ref");
  const baseLabel = values.get("base-label") ?? baseRef;
  if (!baseRef || !baseLabel) throw new Error("release-size: --base-ref is required");
  const rawMode = values.get("mode");
  const mode = rawMode === "line" || rawMode === "measure-line" ? rawMode : "tables-and-line";
  const root = values.get("root") ?? ".";
  const analysisDir = values.get("analysis");
  return { root, baseRef, baseLabel, mode, ...(analysisDir ? { analysisDir } : {}) };
}

if (import.meta.main) {
  const line = await refreshReleaseSize(parseCli(process.argv.slice(2)));
  console.log(line);
}
