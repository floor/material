// Overlap resolution before the main forward-merge resolver runs.
//
// next can carry check entries, contributor prose and package scripts that a
// patch release does not ship. Resolve only those exact overlaps when next
// already holds every release change; every other conflict stays for
// forward-merge.ts or stops the merge.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readmeSizeTable } from "../readme-sizes";
import { stylesheetBaseline } from "../stylesheet-pins";
import { resolutionPath, reviewedChecks, reviewedResolutions } from "./forward-merge-resolutions";

interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
  plan?: { remaining: string[]; apply: () => Promise<string[][]> };
}

async function git(cwd: string, args: readonly string[], trim = true): Promise<GitResult> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout: trim ? stdout.trim() : stdout, stderr: stderr.trim() };
}

const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
};

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** True when every place main changed base is already the same in next. */
export function changesIncludedInNext(base: unknown, next: unknown, main: unknown): boolean {
  if (canonicalJson(base) === canonicalJson(main)) return true;
  if (isJsonObject(base) && isJsonObject(next) && isJsonObject(main)) {
    const keys = new Set([...Object.keys(base), ...Object.keys(next), ...Object.keys(main)]);
    for (const key of keys) {
      const inBase = Object.prototype.hasOwnProperty.call(base, key);
      const inNext = Object.prototype.hasOwnProperty.call(next, key);
      const inMain = Object.prototype.hasOwnProperty.call(main, key);
      if (!inMain) {
        if (inBase && inNext) return false;
        continue;
      }
      if (!changesIncludedInNext(inBase ? base[key] : undefined, inNext ? next[key] : undefined, main[key])) {
        return false;
      }
    }
    return true;
  }
  return canonicalJson(next) === canonicalJson(main);
}

interface CiCheckGroup {
  browsers: string;
  checks: Set<string>;
}

function ciCheckGroups(text: string): { rest: string; groups: Map<string, CiCheckGroup> } | null {
  const groups = new Map<string, CiCheckGroup>();
  const rest: string[] = [];
  for (const line of text.split("\n")) {
    const match = /^\s*\{ group: ("(?:[^"\\]|\\.)*"), browsers: ("(?:[^"\\]|\\.)*"), checks: \[(.*)\] \},?\s*$/.exec(line);
    if (!match) {
      rest.push(line);
      continue;
    }
    try {
      const group = JSON.parse(match[1]!) as unknown;
      const browsers = JSON.parse(match[2]!) as unknown;
      const checks = JSON.parse(`[${match[3]}]`) as unknown;
      if (typeof group !== "string" || typeof browsers !== "string" || !Array.isArray(checks) ||
        checks.some(check => typeof check !== "string") || groups.has(group)) return null;
      groups.set(group, { browsers, checks: new Set(checks as string[]) });
    } catch {
      return null;
    }
  }
  return { rest: rest.join("\n"), groups };
}

/** True when next's check matrix contains every main change and drops nothing main dropped. */
export function nextCoversMainCiChecks(base: string, next: string, main: string): boolean {
  const baseMatrix = ciCheckGroups(base);
  const nextMatrix = ciCheckGroups(next);
  const mainMatrix = ciCheckGroups(main);
  if (!baseMatrix || !nextMatrix || !mainMatrix) return false;
  if (nextMatrix.rest !== mainMatrix.rest) return false;
  for (const [group, mainGroup] of mainMatrix.groups) {
    const nextGroup = nextMatrix.groups.get(group);
    if (!nextGroup || nextGroup.browsers !== mainGroup.browsers) return false;
    for (const check of mainGroup.checks) if (!nextGroup.checks.has(check)) return false;
  }
  for (const [group, baseGroup] of baseMatrix.groups) {
    const mainGroup = mainMatrix.groups.get(group);
    const nextGroup = nextMatrix.groups.get(group);
    if (!mainGroup) {
      if (nextGroup) return false;
      continue;
    }
    if (!nextGroup) continue;
    for (const check of baseGroup.checks) {
      if (!mainGroup.checks.has(check) && nextGroup.checks.has(check)) return false;
    }
  }
  return true;
}

function sizeBlock(text: string): string | undefined {
  const table = readmeSizeTable(text);
  if (table === undefined || text.match(/<!-- \/?sizes -->/g)?.length !== 2) return undefined;
  return `<!-- sizes -->${table}<!-- /sizes -->`;
}

const MATRIX_RECORD_FILE = /^conformance\/matrix\/[^/]+\.json$/;

function staysForForwardMerge(file: string): boolean {
  return file === "SIZES.md" ||
    file === "conformance/matrix/index.json" ||
    file === stylesheetBaseline ||
    (MATRIX_RECORD_FILE.test(file) && file !== "conformance/matrix/index.json");
}

async function readStages(cwd: string, file: string): Promise<[string, string, string] | null> {
  const [base, next, main] = await Promise.all([
    git(cwd, ["show", `:1:${file}`], false),
    git(cwd, ["show", `:2:${file}`], false),
    git(cwd, ["show", `:3:${file}`], false),
  ]);
  if (base.code !== 0 || next.code !== 0 || main.code !== 0) return null;
  return [base.stdout, next.stdout, main.stdout];
}

/** The merged README text, or null when a prose conflict must stop the merge. */
async function planReadme(cwd: string): Promise<string | null> {
  const stages = await readStages(cwd, "README.md");
  if (!stages) return null;
  const [base, next, main] = stages;
  const release = sizeBlock(main);
  const current = sizeBlock(next);
  const baseBlock = sizeBlock(base);
  if (!release || !current || !baseBlock) return null;
  const contents = next.replace(current, () => release);
  const scratch = await mkdtemp(join(tmpdir(), "mtrl-fm-overlap-"));
  try {
    const paths = ["next", "base", "main"].map(name => join(scratch, name));
    const baseText = base.replace(baseBlock, () => release);
    await Promise.all([contents, baseText, main].map((text, index) => writeFile(paths[index]!, text)));
    const merged = await git(cwd, ["merge-file", "-p", ...paths], false);
    if (merged.code !== 0 || sizeBlock(merged.stdout) !== release) return null;
    return merged.stdout;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function planPackage(cwd: string): Promise<string | null> {
  const stages = await readStages(cwd, "package.json");
  if (!stages) return null;
  const [baseRaw, nextRaw, mainRaw] = stages;
  try {
    const base = JSON.parse(baseRaw) as unknown;
    const next = JSON.parse(nextRaw) as unknown;
    const main = JSON.parse(mainRaw) as unknown;
    if (!isJsonObject(base) || !isJsonObject(next) || !isJsonObject(main)) return null;
    delete base.version;
    delete next.version;
    delete main.version;
    if (!changesIncludedInNext(base, next, main)) return null;
  } catch {
    return null;
  }
  return `${nextRaw.trimEnd()}\n`;
}

async function planCiChecks(cwd: string): Promise<boolean> {
  const stages = await readStages(cwd, "scripts/ci-checks.ts");
  if (!stages) return false;
  const [base, next, main] = stages;
  return nextCoversMainCiChecks(base.trimEnd(), next.trimEnd(), main.trimEnd());
}

export async function mergeWithOverlapResolutions(cwd: string, mainRef: string, version: string): Promise<GitResult> {
  const merge = await git(cwd, ["merge", "--no-ff", "--no-commit", mainRef]);
  const unmerged = await git(cwd, ["diff", "--name-only", "--diff-filter=U", "-z"]);
  if (unmerged.code !== 0) return merge;
  const files = unmerged.stdout.split("\0").filter(Boolean);
  if (merge.code !== 0 && !files.length) return merge;
  const overlaps = new Set(["README.md", "package.json", "scripts/ci-checks.ts"]);
  const unknown = files.filter(file => !overlaps.has(file) && !staysForForwardMerge(file));
  const refusal = (error: unknown) => ({ ...merge, code: 1, stderr: String(error) });
  let reviewed;
  try {
    reviewed = reviewedResolutions(cwd, mainRef, version, unknown);
  } catch (error) {
    return refusal(error);
  }
  if (unknown.length !== reviewed.length) return merge;

  const readme = files.includes("README.md") ? await planReadme(cwd) : undefined;
  if (readme === null) return merge;
  const packageText = files.includes("package.json") ? await planPackage(cwd) : undefined;
  if (packageText === null) return merge;
  const ciChecks = files.includes("scripts/ci-checks.ts") ? await planCiChecks(cwd) : true;
  if (!ciChecks) return merge;

  const apply = async () => {
    const stage = async (...args: string[]) => {
      const result = await git(cwd, args);
      if (result.code !== 0) throw new Error(result.stderr || result.stdout);
    };
    for (const { path, mode, next } of reviewed) {
      await stage("checkout", "--ours", "--", path);
      await stage("add", "--", path);
      if ((await git(cwd, ["ls-files", "--stage", "--", path])).stdout !== `${mode} ${next} 0\t${path}`) {
        throw new Error("Could not preserve next's blob at " + path);
      }
    }
    if (reviewed.length) await stage("restore", "--source=HEAD", "--staged", "--worktree", "--", resolutionPath);
    if (readme !== undefined) {
      await writeFile(join(cwd, "README.md"), readme);
      await stage("add", "--", "README.md");
    }
    if (packageText !== undefined) {
      await writeFile(join(cwd, "package.json"), packageText);
      await stage("add", "--", "package.json");
    }
    if (files.includes("scripts/ci-checks.ts")) {
      await stage("checkout", "--ours", "--", "scripts/ci-checks.ts");
      await stage("add", "--", "scripts/ci-checks.ts");
    }
    return reviewedChecks(cwd, mainRef, reviewed);
  };
  return { ...merge, plan: { remaining: files.filter(staysForForwardMerge), apply } };
}
