#!/usr/bin/env bun
/**
 * Forward-merge `main` into `next` after a stable release publishes.
 *
 * Always produces a true two-parent merge commit (never a cherry-pick copy),
 * pushes `forward-merge/vX.Y.Z`, and opens a PR into `next` labelled `full-ci`.
 */
import assert from "node:assert/strict";
import { lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readmeSizeTable } from "../readme-sizes";
import { dispatchCiForReleaseBranch, prNumberFromUrl } from "./dispatch-ci";
import { latestReleaseTag, refreshReleaseSize } from "./release-size";
import { publishSignedBranchForWorkflow, type PublishSignedBranch } from "./signed-commits";
import { stylesheetBaseline } from "../stylesheet-pins";

const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseSemver(version: string): { core: [number, number, number]; pre: string[] } | null {
  const match = SEMVER_PATTERN.exec(version.trim());
  if (!match) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] ? match[4].split(".") : [],
  };
}

export function compareSemver(left: string, right: string): number {
  const a = parseSemver(left);
  const b = parseSemver(right);
  assert(a, `Invalid semver version: ${left}`);
  assert(b, `Invalid semver version: ${right}`);
  for (let i = 0; i < 3; i += 1) {
    if (a.core[i] !== b.core[i]) return a.core[i]! < b.core[i]! ? -1 : 1;
  }
  if (a.pre.length === 0) return b.pre.length === 0 ? 0 : 1;
  if (b.pre.length === 0) return -1;
  const numeric = /^\d+$/;
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i += 1) {
    const ai = a.pre[i]!;
    const bi = b.pre[i]!;
    if (numeric.test(ai) && numeric.test(bi)) {
      if (Number(ai) !== Number(bi)) return Number(ai) < Number(bi) ? -1 : 1;
    } else if (numeric.test(ai)) {
      return -1;
    } else if (numeric.test(bi)) {
      return 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }
  return a.pre.length === b.pre.length ? 0 : (a.pre.length < b.pre.length ? -1 : 1);
}

export interface VersionFloorInput {
  readonly mergedVersion: string;
  readonly mainVersion: string;
  readonly nextVersion?: string;
  readonly npmLatestVersion?: string;
}

export type NextVersionResult =
  | { readonly ok: true; readonly version: string }
  | { readonly ok: false; readonly reason: string };

/**
 * The version next must carry after a stable release is forward-merged.
 * A minor release X.Y.0 moves next to X.(Y+1).0 so the forward-merge PR also
 * declares the next minor (no separate declare PR); a patch keeps next's
 * version. Next's version must always end above the published main version.
 */
export function nextVersionAfterForwardMerge(mainVersion: string, nextVersion: string): NextVersionResult {
  const main = parseSemver(mainVersion);
  const next = parseSemver(nextVersion);
  if (!main) return { ok: false, reason: `Invalid main package.json version: ${mainVersion}` };
  if (!next) return { ok: false, reason: `Invalid next package.json version: ${nextVersion}` };
  let target = nextVersion;
  if (main.core[2] === 0) {
    const candidate = `${main.core[0]}.${main.core[1] + 1}.0`;
    if (compareSemver(target, candidate) < 0) target = candidate;
  }
  if (compareSemver(target, mainVersion) <= 0) {
    return {
      ok: false,
      reason: `next package.json version ${target} is not above the published main version ${mainVersion}`,
    };
  }
  return { ok: true, version: target };
}

export type VersionFloorResult =
  | { readonly ok: true; readonly reason?: undefined }
  | { readonly ok: false; readonly reason: string };

export function checkForwardMergeVersionFloor(input: VersionFloorInput): VersionFloorResult {
  const { mergedVersion, mainVersion, nextVersion, npmLatestVersion } = input;
  if (!parseSemver(mergedVersion)) {
    return { ok: false, reason: `Forward-merge produced an invalid package.json version: ${mergedVersion}` };
  }
  if (!parseSemver(mainVersion)) {
    return { ok: false, reason: `Invalid main package.json version: ${mainVersion}` };
  }
  if (compareSemver(mergedVersion, mainVersion) < 0) {
    return {
      ok: false,
      reason: `Forward-merge would set next package.json version to ${mergedVersion}, below main's ${mainVersion}.`,
    };
  }
  if (compareSemver(mergedVersion, mainVersion) === 0) {
    return {
      ok: false,
      reason: `Forward-merge would set next package.json version to ${mergedVersion}, not above main's ${mainVersion}.`,
    };
  }
  if (nextVersion !== undefined) {
    if (!parseSemver(nextVersion)) {
      return { ok: false, reason: `Invalid next package.json version: ${nextVersion}` };
    }
    if (compareSemver(mergedVersion, nextVersion) < 0) {
      return {
        ok: false,
        reason: `Forward-merge would lower next package.json version from ${nextVersion} to ${mergedVersion}.`,
      };
    }
  }
  if (npmLatestVersion !== undefined) {
    if (!parseSemver(npmLatestVersion)) {
      return { ok: false, reason: `Invalid npm latest version: ${npmLatestVersion}` };
    }
    if (compareSemver(mergedVersion, npmLatestVersion) < 0) {
      return {
        ok: false,
        reason: `Forward-merge would set next package.json version to ${mergedVersion}, below npm latest ${npmLatestVersion}.`,
      };
    }
  }
  return { ok: true };
}

export type MatrixProvenanceCheckResult =
  | { readonly ok: true; readonly reason?: undefined }
  | { readonly ok: false; readonly reason: string };

export type VerifyMatrixProvenance = (cwd: string) => Promise<MatrixProvenanceCheckResult>;

export interface ForwardMergeRepoOptions {
  readonly cwd: string;
  readonly remote: string;
  readonly mainRef: string;
  readonly nextRef: string;
  readonly version: string;
  readonly npmLatestVersion?: string;
  readonly openForwardMergeBranches?: readonly string[];
  readonly push: boolean;
  /** Measures the head against the published release and returns the Size line for the PR body. */
  readonly measureSize?: (
    cwd: string,
    context: { version: string; branch: string; baseTag: string | null },
  ) => Promise<{ sizeLine?: string }>;
  /** Runs matrix:provenance on the merged tree after resolving matrix record conflicts. */
  readonly verifyMatrixProvenance?: VerifyMatrixProvenance;
  /** Publishes the merge commit through GitHub's signing API instead of `git push`. */
  readonly publishSignedBranch?: PublishSignedBranch;
  /**
   * Lease for rebuilding an existing `forward-merge/vX.Y.Z` branch.
   * When omitted or null, publishing expects a brand-new branch.
   */
  readonly expectedRemoteHead?: string | null;
}

export type ForwardMergeResult =
  | {
      readonly status: "skipped";
      readonly ok: true;
      readonly skipped: true;
      readonly pushed?: false;
      readonly reason: string;
    }
  | {
      readonly status: "merged";
      readonly ok: true;
      readonly skipped: false;
      readonly branch: string;
      readonly pushed: boolean;
      readonly headSha: string;
      readonly parents: readonly string[];
      readonly prTitle: string;
      readonly prBody: string;
      readonly prLabels: readonly ["full-ci"];
    }
  | {
      readonly status: "conflict";
      readonly ok: false;
      readonly kind: "conflict";
      readonly branch: string;
      readonly pushed: false;
      readonly detail: string;
      readonly issue: {
        readonly title: string;
        readonly body: string;
        readonly labels: readonly ["bug"];
      };
    }
  | {
      readonly status: "version-regression";
      readonly ok: false;
      readonly kind: "version-regression";
      readonly branch: string;
      readonly pushed: false;
      readonly detail: string;
    };

async function execGit(cwd: string, args: readonly string[], trim = true): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout: trim ? stdout.trim() : stdout, stderr: stderr.trim() };
}

async function mustGit(cwd: string, args: readonly string[]): Promise<string> {
  const res = await execGit(cwd, args);
  if (res.code !== 0) {
    throw new Error(`git ${args.join(" ")} failed (${res.code}): ${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

const VERSION_CONFLICT_FIELDS: Readonly<Record<string, string>> = {
  "package.json": "version",
  "conformance/matrix/index.json": "material",
};

function replaceJsonVersionField(source: string, key: string, value: string): string | null {
  const pattern = new RegExp(`^([ \\t]*"${key}"[ \\t]*:[ \\t]*)"[^"]*"`, "m");
  if (!pattern.test(source)) return null;
  return source.replace(pattern, `$1"${value}"`);
}

function readJsonVersionField(source: string, key: string): string | null {
  try {
    const parsed = JSON.parse(source) as Record<string, unknown>;
    const val = parsed[key];
    return typeof val === "string" && parseSemver(val) ? val : null;
  } catch {
    return null;
  }
}

/** Read the merged changelog from the index, before the merge commit exists. */
async function removeShippedFragments(cwd: string, mainRef: string): Promise<void> {
  const { shippedFragments } = await import("../changelog-fragments");
  const paths = (await mustGit(cwd, ["ls-files", "-z", "--", ".changes"])).split("\0");
  const shipped = await shippedFragments("HEAD", mainRef, "", cwd, paths);
  for (const path of [...shipped].sort()) await mustGit(cwd, ["--literal-pathspecs", "rm", "--", path]);
}

export function formatVersionRegressionIssue(version: string, detail: string): { title: string; body: string; labels: readonly ["bug"] } {
  return {
    title: `Forward-merge version guard failed: main (v${version}) -> next`,
    body: [
      `Automatic forward-merge of \`main\` (\`v${version}\`) into \`next\` refused to publish; nothing was pushed.`,
      "",
      "```text",
      detail.trim(),
      "```",
      "",
      `Fix \`next\`'s \`package.json\` version (it must be above the published release) and re-run the release workflow.`,
    ].join("\n"),
    labels: ["bug"],
  };
}

// Only this block belongs to the release. Never guess which bytes to replace
// if the markers are absent, repeated or out of order.
function sizeBlock(text: string): string | undefined {
  const table = readmeSizeTable(text);
  if (table === undefined || text.match(/<!-- \/?sizes -->/g)?.length !== 2) return undefined;
  return `<!-- sizes -->${table}<!-- /sizes -->`;
}

async function mergeReadme(cwd: string, mainRef: string, conflict: boolean): Promise<boolean> {
  const show = (ref: string) => execGit(cwd, ["show", `${ref}:README.md`], false);
  const [ours, theirs] = await Promise.all([show(conflict ? ":2" : ":0"), show(conflict ? ":3" : mainRef)]);
  if (ours.code || theirs.code) return !conflict;
  if (!conflict && !/<!-- \/?sizes -->/.test(ours.stdout + theirs.stdout)) return true;
  const release = sizeBlock(theirs.stdout);
  const current = sizeBlock(ours.stdout);
  if (!release || !current) return false;
  let contents = ours.stdout.replace(current, () => release);
  if (conflict) {
    // Give all three index stages the same size block. Any remaining conflict
    // is in prose and must go through the ordinary manual resolution path.
    const ancestor = await show(":1");
    const baseBlock = sizeBlock(ancestor.stdout);
    if (ancestor.code || !baseBlock) return false;
    const scratch = await mkdtemp(join(tmpdir(), "mtrl-fm-readme-"));
    try {
      const paths = ["next", "base", "main"].map(name => join(scratch, name));
      const base = ancestor.stdout.replace(baseBlock, () => release);
      await Promise.all([contents, base, theirs.stdout].map((text, i) => writeFile(paths[i]!, text)));
      const merged = await execGit(cwd, ["merge-file", "-p", ...paths], false);
      if (merged.code !== 0 || sizeBlock(merged.stdout) !== release) return false;
      contents = merged.stdout;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  } else if (contents === ours.stdout) return true;

  const path = join(cwd, "README.md");
  if (!(await lstat(path)).isFile()) return false;
  await writeFile(path, contents);
  await mustGit(cwd, ["add", "--", "README.md"]);
  return true;
}

const MATRIX_RECORD_FILE = /^conformance\/matrix\/[^/]+\.json$/;

const isMatrixRecordConflictFile = (file: string): boolean =>
  MATRIX_RECORD_FILE.test(file) && file !== "conformance/matrix/index.json";

const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
};

/** The record as canonical JSON with only provenance.inputHash/measurementHash removed. */
function matrixRecordWithoutProvenanceHashes(source: string, options: { dropMeasured?: boolean } = {}): string | null {
  try {
    const parsed = JSON.parse(source) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as { provenance?: unknown; measured?: unknown };
    if (options.dropMeasured) delete record.measured;
    if (record.provenance !== null && typeof record.provenance === "object" && !Array.isArray(record.provenance)) {
      const { inputHash: _inputHash, measurementHash: _measurementHash, ...rest } = record.provenance as Record<string, unknown>;
      if (Object.keys(rest).length) record.provenance = rest;
      else delete record.provenance;
    }
    return canonicalJson(record);
  } catch {
    return null;
  }
}

/** Whether the record carries a top-level measured stamp, or null when it is not a JSON object. */
function matrixRecordHasMeasured(source: string): boolean | null {
  try {
    const parsed = JSON.parse(source) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return Object.prototype.hasOwnProperty.call(parsed, "measured");
  } catch {
    return null;
  }
}

async function runBunCheck(cwd: string, args: string[], env?: Record<string, string>): Promise<MatrixProvenanceCheckResult> {
  const command = `bun ${args.join(" ")}`;
  try {
    const proc = Bun.spawn([process.execPath, ...args], {
      cwd, stdout: "pipe", stderr: "pipe",
      // Avoid accidental token use. This is no security boundary: the checkout retains its write rights.
      env: { PATH: process.env.PATH, HOME: process.env.HOME, CI: process.env.CI, TMPDIR: tmpdir(), ...env },
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code === 0) return { ok: true };
    const output = [stdout.trim(), stderr.trim()].filter(Boolean).join("\n");
    return { ok: false, reason: `${command} exited ${code}${output ? `:\n${output}` : ""}` };
  } catch (error) {
    return { ok: false, reason: `Could not run ${command}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

const runMatrixProvenance: VerifyMatrixProvenance = cwd => runBunCheck(cwd, ["run", "matrix:provenance"]);

async function verifyForwardBaseline(cwd: string): Promise<MatrixProvenanceCheckResult> {
  const tree = await mustGit(cwd, ["write-tree"]);
  for (const command of [
    ["install", "--frozen-lockfile"],
    ["run", "build"],
    ["run", "pins:update", "--check"],
    ["run", "combined-stylesheet-pins:check"],
  ]) {
    const result = await runBunCheck(cwd, command);
    if (!result.ok) return result;
  }
  const mergeHead = await execGit(cwd, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]);
  const baseSha = mergeHead.code === 0
    ? await mustGit(cwd, ["rev-parse", "HEAD"])
    : await mustGit(cwd, ["rev-parse", "HEAD^1"]);
  const baseDir = await mkdtemp(join(tmpdir(), "forward-merge-base-"));
  try {
    await mustGit(cwd, ["worktree", "add", "--detach", baseDir, baseSha]);
    for (const command of [
      ["install", "--frozen-lockfile"],
      ["run", "build"],
    ]) {
      const built = await runBunCheck(baseDir, command);
      if (!built.ok) return built;
    }
    const packed = await runBunCheck(cwd, ["run", "styles-package:check"], {
      MTRL_SIZE_BASE: baseDir,
      MTRL_SIZE_BASE_SHA: baseSha,
    });
    if (!packed.ok) return packed;
  } finally {
    await rm(baseDir, { recursive: true, force: true });
    await execGit(cwd, ["worktree", "prune"]);
  }
  const clean = await execGit(cwd, ["diff", "--quiet"]);
  if (clean.code !== 0 || await mustGit(cwd, ["write-tree"]) !== tree) {
    return { ok: false, reason: "The baseline checks changed tracked files on the merged tree" };
  }
  return { ok: true };
}

/** Keep next when taking its record cannot discard a non-provenance edit from main. */
async function canKeepNextMatrixRecord(cwd: string, file: string): Promise<boolean> {
  const [base, next, main] = await Promise.all([
    execGit(cwd, ["show", `:1:${file}`]),
    execGit(cwd, ["show", `:2:${file}`]),
    execGit(cwd, ["show", `:3:${file}`]),
  ]);
  if (main.code !== 0) return false;
  const mainContent = matrixRecordWithoutProvenanceHashes(main.stdout);
  if (mainContent === null) return false;
  const mainHasMeasured = matrixRecordHasMeasured(main.stdout);
  if (mainHasMeasured === null) return false;
  const mainOnlyRefreshed = base.code === 0 && matrixRecordWithoutProvenanceHashes(base.stdout) === mainContent;
  if (next.code === 0) {
    // A record written before the provenance layout carries a top-level
    // measured stamp main never had. Leave next's stamp out only while main
    // has none; rows and every other field stay strict.
    const nextContent = matrixRecordWithoutProvenanceHashes(next.stdout, { dropMeasured: !mainHasMeasured });
    return nextContent !== null && (mainOnlyRefreshed || mainContent === nextContent);
  }

  // Keep the existing modify/delete rule: next deleted the record and main
  // only refreshed both hashes in the record it still has.
  if (!mainOnlyRefreshed || (await execGit(cwd, ["cat-file", "-e", `:2:${file}`])).code === 0) return false;
  const { provenance } = JSON.parse(main.stdout) as { provenance?: { inputHash?: unknown; measurementHash?: unknown } };
  return [provenance?.inputHash, provenance?.measurementHash]
    .every(value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value));
}

async function resolveForwardFiles(cwd: string, mainRef: string, plan: {
  remaining: string[];
  apply: () => Promise<{ file: string; args: string[] }[]>;
}): Promise<{ matrixRecords: string[]; checks: { file: string; args: string[] }[] } | null> {
  const unmerged = plan.remaining;
  const versionConflicts: string[] = [];
  const matrixConflicts: string[] = [];
  const baselineConflict = unmerged.includes(stylesheetBaseline);
  for (const file of unmerged) {
    if (file === "README.md" || file === "SIZES.md") continue;
    if (Object.prototype.hasOwnProperty.call(VERSION_CONFLICT_FIELDS, file)) versionConflicts.push(file);
    else if (isMatrixRecordConflictFile(file)) matrixConflicts.push(file);
    else if (file !== stylesheetBaseline) return null;
  }

  for (const file of matrixConflicts) {
    if (!(await canKeepNextMatrixRecord(cwd, file))) return null;
  }

  if (baselineConflict) {
    // Resolve only a content conflict among regular files, never a deletion
    // or type change. Keep the candidate staged for checks on the merged tree.
    const stages = await execGit(cwd, ["ls-files", "--unmerged", "--", stylesheetBaseline]);
    if (stages.code !== 0 ||
      stages.stdout.split("\n").map(line => /^100644 [0-9a-f]+ ([123])\t/.exec(line)?.[1]).join("") !== "123") {
      return null;
    }
  }

  const sizes = await execGit(cwd, ["cat-file", "-e", `${mainRef}:SIZES.md`]);
  if (sizes.code !== 0 && unmerged.includes("SIZES.md")) return null;

  const resolvedContents = new Map<string, string>();
  if (versionConflicts.length > 0) {
    const scratch = await mkdtemp(join(tmpdir(), "mtrl-fm-resolve-"));
    try {
      for (const file of versionConflicts) {
        const key = VERSION_CONFLICT_FIELDS[file]!;
        const [baseRes, oursRes, theirsRes] = await Promise.all([
          execGit(cwd, ["show", `:1:${file}`]),
          execGit(cwd, ["show", `:2:${file}`]),
          execGit(cwd, ["show", `:3:${file}`]),
        ]);
        if (baseRes.code !== 0 || oursRes.code !== 0 || theirsRes.code !== 0) return null;

        const oursVersion = readJsonVersionField(oursRes.stdout, key);
        const theirsVersion = readJsonVersionField(theirsRes.stdout, key);
        if (!oursVersion || !theirsVersion) return null;

        const higher = compareSemver(oursVersion, theirsVersion) >= 0 ? oursVersion : theirsVersion;
        const baseNorm = replaceJsonVersionField(baseRes.stdout + "\n", key, higher);
        const oursNorm = replaceJsonVersionField(oursRes.stdout + "\n", key, higher);
        const theirsNorm = replaceJsonVersionField(theirsRes.stdout + "\n", key, higher);
        if (!baseNorm || !oursNorm || !theirsNorm) return null;

        const safeName = file.replaceAll("/", "_");
        const basePath = join(scratch, `${safeName}.base`);
        const oursPath = join(scratch, `${safeName}.ours`);
        const theirsPath = join(scratch, `${safeName}.theirs`);
        await Promise.all([
          writeFile(basePath, baseNorm, "utf8"),
          writeFile(oursPath, oursNorm, "utf8"),
          writeFile(theirsPath, theirsNorm, "utf8"),
        ]);

        const merged = await execGit(cwd, ["merge-file", "-p", oursPath, basePath, theirsPath]);
        if (merged.code !== 0) return null;
        resolvedContents.set(file, merged.stdout + "\n");
      }

    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  // All conflicts have now been planned. Apply the result only as a unit.
  const checks = await plan.apply();
  if (baselineConflict) {
    await mustGit(cwd, ["checkout", "--ours", "--", stylesheetBaseline]);
    await mustGit(cwd, ["add", "--", stylesheetBaseline]);
  }
  if (!(await mergeReadme(cwd, mainRef, false))) return null;
  if (sizes.code === 0) await mustGit(cwd, ["checkout", mainRef, "--", "SIZES.md"]);
  for (const [file, content] of resolvedContents) await writeFile(join(cwd, file), content, "utf8");
  if (versionConflicts.length) await mustGit(cwd, ["add", ...versionConflicts]);

  if (matrixConflicts.length > 0) {
    // The records preserve main's measured content; keep next's bytes
    // or its deletion when next removed the component.
    for (const file of matrixConflicts) {
      const ours = await execGit(cwd, ["cat-file", "-e", `:2:${file}`]);
      if (ours.code === 0) {
        await mustGit(cwd, ["--literal-pathspecs", "checkout", "--ours", "--", file]);
        await mustGit(cwd, ["--literal-pathspecs", "add", "--", file]);
      } else {
        await mustGit(cwd, ["--literal-pathspecs", "rm", "-f", "--", file]);
      }
    }
  }

  return { matrixRecords: matrixConflicts, checks };
}

export async function runForwardMergeInRepo(options: ForwardMergeRepoOptions): Promise<ForwardMergeResult> {
  const { cwd, remote, mainRef, nextRef, version, npmLatestVersion, openForwardMergeBranches = [], push } = options;
  assert(/^\d+\.\d+\.\d+$/.test(version), `Expected stable semver version, got ${version}`);

  const branch = `forward-merge/v${version}`;
  if (openForwardMergeBranches.includes(branch)) {
    return {
      status: "skipped",
      ok: true,
      skipped: true,
      reason: `Forward-merge PR for ${branch} is already open; skipping without pushing.`,
    };
  }

  const ancestor = await execGit(cwd, ["merge-base", "--is-ancestor", mainRef, nextRef]);
  if (ancestor.code === 0) {
    return { status: "skipped", ok: true, skipped: true, reason: `${mainRef} is already an ancestor of ${nextRef}` };
  }

  const mainPkg = JSON.parse(await mustGit(cwd, ["show", `${mainRef}:package.json`])) as { version?: string };
  const nextPkg = JSON.parse(await mustGit(cwd, ["show", `${nextRef}:package.json`])) as { version?: string };
  assert(typeof mainPkg.version === "string", `package.json on ${mainRef} is missing version`);
  assert(typeof nextPkg.version === "string", `package.json on ${nextRef} is missing version`);
  const nextVersion = nextVersionAfterForwardMerge(mainPkg.version, nextPkg.version);
  if (nextVersion.ok === false) {
    return {
      status: "version-regression",
      ok: false,
      kind: "version-regression",
      branch,
      pushed: false,
      detail: nextVersion.reason,
    };
  }

  await mustGit(cwd, ["checkout", "-B", branch, nextRef]);
  await mustGit(cwd, ["update-index", "--clear-resolve-undo"]);

  const mergeMessage = `chore(release): forward-merge v${version} from main into next\n\nAgent: GitHub Actions · release-forward-merge`;
  const merge = await (await import("./forward-merge-overlap")).mergeWithOverlapResolutions(cwd, mainRef, version);
  let resolution;
  try {
    resolution = merge.plan ? await resolveForwardFiles(cwd, mainRef, merge.plan) : null;
  } catch (error) {
    merge.code = 1;
    merge.stderr = String(error);
    resolution = null;
  }
  if (!resolution) {
    const unmergedList = await execGit(cwd, ["diff", "--name-only", "--diff-filter=U"]);
    await execGit(cwd, ["merge", "--abort"]);
    const conflictFiles = unmergedList.stdout.trim();
    const rawDetail = merge.code === 0
      ? "README.md: cannot identify a unique release size block"
      : merge.stderr || merge.stdout || "merge failed with conflicts";
    const detail = conflictFiles ? `Conflicting files:\n${conflictFiles}\n\n${rawDetail}` : rawDetail;
    return {
      status: "conflict",
      ok: false,
      kind: "conflict",
      branch,
      pushed: false,
      detail,
      issue: {
        title: `Forward-merge conflict: main (v${version}) -> next`,
        body: [
          `Automatic forward-merge of \`main\` (\`v${version}\`) into \`next\` conflicted; nothing was pushed.`,
          "",
          "```text",
          detail.trim(),
          "```",
          "",
          `Resolve locally with \`git checkout -b ${branch} origin/next && git merge --no-ff origin/main\`.`,
        ].join("\n"),
        labels: ["bug"],
      },
    };
  }
  const { matrixRecords, checks } = resolution;

  await removeShippedFragments(cwd, mainRef);
  const versionFiles = ["package.json", "conformance/matrix/index.json"];
  const packagePath = join(cwd, "package.json");
  const packageRaw = await readFile(packagePath, "utf8");
  const updatedPackage = replaceJsonVersionField(packageRaw, "version", nextVersion.version);
  assert(updatedPackage, "Could not update package.json version for the forward-merge");
  await writeFile(packagePath, updatedPackage, "utf8");
  const matrixPath = join(cwd, "conformance/matrix/index.json");
  let matrixExists = true;
  try {
    await readFile(matrixPath, "utf8");
  } catch {
    matrixExists = false;
  }
  if (matrixExists) {
    const matrixRaw = await readFile(matrixPath, "utf8");
    const updatedMatrix = replaceJsonVersionField(matrixRaw, "material", nextVersion.version);
    assert(updatedMatrix, "Could not update conformance/matrix/index.json material version for the forward-merge");
    await writeFile(matrixPath, updatedMatrix, "utf8");
  }
  const stagedVersionFiles = matrixExists ? versionFiles : ["package.json"];
  await mustGit(cwd, ["add", "--", ...stagedVersionFiles]);

  const verification = [];
  if (matrixRecords.length > 0) {
    verification.push({
      description: `matrix:provenance after taking next's records (${matrixRecords.join(", ")})`,
      check: options.verifyMatrixProvenance ?? runMatrixProvenance,
    });
  }
  // Once a conflicted file is staged, Git keeps its original stages in the
  // index's resolve-undo entries. Check the baseline only when this merge
  // selected next's side of a conflict.
  if (await mustGit(cwd, ["ls-files", "--resolve-undo", "--", stylesheetBaseline])) {
    verification.push({ description: `pin checks after taking next's ${stylesheetBaseline}`, check: verifyForwardBaseline });
  }
  const testedTree = checks.length ? await mustGit(cwd, ["write-tree"]) : undefined;
  if (testedTree) {
    if ((await execGit(cwd, ["ls-files", "bun.lock"])).stdout) {
      verification.push({ description: "installing release test dependencies", check: (dir: string) => runBunCheck(dir, ["install", "--frozen-lockfile", "--ignore-scripts"]) });
    }
    const base = await mustGit(cwd, ["merge-base", "HEAD", mainRef]);
    for (const { file, args } of checks) {
      verification.push({
        description: `reviewed resolution: bun ${args.join(" ")}`,
        check: async (dir: string) => {
          const restore = (source: string) =>
            mustGit(dir, ["--literal-pathspecs", "restore", "--source", source, "--worktree", "--", file]);
          try {
            await restore(base);
            const original = await runBunCheck(dir, args);
            if (original.ok || !original.reason.includes(" exited 1:") || !original.reason.includes("(fail)")) {
              return { ok: false as const, reason: `Expected an assertion failure with ${file} at the merge base, not a load error` };
            }
          } finally {
            await restore(testedTree);
          }
          if ((await execGit(dir, ["diff", "--quiet"])).code !== 0 || await mustGit(dir, ["write-tree"]) !== testedTree) {
            return { ok: false as const, reason: "A reviewed check changed the merged tree" };
          }
          const result = await runBunCheck(dir, args);
          if (!result.ok) return result;
          if ((await execGit(dir, ["diff", "--quiet"])).code !== 0 || await mustGit(dir, ["write-tree"]) !== testedTree) {
            return { ok: false as const, reason: "A reviewed check changed the merged tree" };
          }
          return result;
        },
      });
    }
  }
  for (const { description, check } of verification) {
    const verified = await check(cwd).catch((error: unknown) => ({ ok: false as const, reason: String(error) }));
    if (verified.ok === false) {
      await execGit(cwd, ["merge", "--abort"]);
      const detail = `Failed ${description} on the merged tree:\n${verified.reason}`;
      return {
        status: "conflict",
        ok: false,
        kind: "conflict",
        branch,
        pushed: false,
        detail,
        issue: {
          title: `Forward-merge conflict: main (v${version}) -> next`,
          body: [
            `Automatic forward-merge of \`main\` (\`v${version}\`) into \`next\` failed verification; nothing was pushed.`,
            "",
            "```text",
            detail.trim(),
            "```",
            "",
            `Resolve locally with \`git checkout -b ${branch} origin/next && git merge --no-ff origin/main\`.`,
          ].join("\n"),
          labels: ["bug"],
        },
      };
    }
  }

  const baseTag = await latestReleaseTag(cwd, mainRef);
  let sizeLine: string | undefined;
  if (options.measureSize) {
    const measured = await options.measureSize(cwd, { version, branch, baseTag });
    sizeLine = measured?.sizeLine;
  }
  await mustGit(cwd, ["commit", "-m", mergeMessage]);

  const localHeadSha = await mustGit(cwd, ["rev-parse", "HEAD"]);
  if (testedTree) {
    assert.equal(await mustGit(cwd, ["rev-parse", `${localHeadSha}^{tree}`]), testedTree,
      "The committed tree differs from the tested tree");
  }
  const parentsLine = await mustGit(cwd, ["rev-list", "--parents", "-n", "1", localHeadSha]);
  const parents = parentsLine.split(" ").slice(1);
  assert.equal(parents.length, 2, "Forward-merge must produce a true two-parent merge commit");

  const mergedPkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8")) as { version?: string };
  assert(typeof mergedPkg.version === "string", "Forward-merged package.json is missing version");
  const floor = checkForwardMergeVersionFloor({
    mergedVersion: mergedPkg.version,
    mainVersion: mainPkg.version,
    nextVersion: nextPkg.version,
    npmLatestVersion,
  });
  if (!floor.ok) {
    return {
      status: "version-regression",
      ok: false,
      kind: "version-regression",
      branch,
      pushed: false,
      detail: floor.reason,
    };
  }

  let headSha = localHeadSha;
  if (push) {
    if (options.publishSignedBranch) {
      const nextSha = await mustGit(cwd, ["rev-parse", nextRef]);
      const mainSha = await mustGit(cwd, ["rev-parse", mainRef]);
      const expectedRemoteHead = options.expectedRemoteHead ?? null;
      if (expectedRemoteHead !== null) {
        assert(
          /^forward-merge\/v\d+\.\d+\.\d+$/.test(branch),
          `Refusing to replace non-forward-merge branch ${branch}`,
        );
      }
      const published = await options.publishSignedBranch({
        cwd,
        branch,
        commits: [localHeadSha],
        knownParentCommits: { [nextSha]: nextSha, [mainSha]: mainSha },
        expectedRemoteHead,
        ...(expectedRemoteHead !== null ? { force: true } : {}),
      });
      headSha = published.headSha;
    } else {
      await mustGit(cwd, ["push", remote, `HEAD:refs/heads/${branch}`]);
    }
  }

  return {
    status: "merged",
    ok: true,
    skipped: false,
    branch,
    pushed: push,
    headSha,
    parents,
    prTitle: `chore(release): forward-merge v${version} into next`,
    prBody: [
      `Merges \`main\` (\`v${version}\`) back into \`next\` as a true merge commit after the stable release published.`,
      ...(sizeLine ? ["", sizeLine] : []),
      "",
      "**Agent:** GitHub Actions · release-forward-merge",
      "",
    ].join("\n"),
    prLabels: ["full-ci"],
  };
}

export interface ReproduceForwardMergeTreeOptions {
  readonly cwd: string;
  readonly version: string;
  readonly baseParent: string;
  readonly mainParent: string;
  readonly npmLatestVersion?: string;
  readonly measureSize?: ForwardMergeRepoOptions["measureSize"];
}

export type ReproduceForwardMergeTreeResult =
  | { readonly ok: true; readonly tree: string }
  | { readonly ok: false; readonly reason: string };

/**
 * Re-run `runForwardMergeInRepo` in an isolated detached worktree on the exact
 * two parents `[baseParent, mainParent]` and return the resulting Git tree SHA.
 * Used by `merge-evidence` to prove a release-bot forward-merge commit carries
 * zero extra bytes beyond what the trusted release script produces.
 */
export async function reproduceForwardMergeTreeInRepo(
  options: ReproduceForwardMergeTreeOptions,
): Promise<ReproduceForwardMergeTreeResult> {
  const { cwd, version, baseParent, mainParent, npmLatestVersion, measureSize } = options;
  const scratch = await mkdtemp(join(tmpdir(), "mtrl-fm-repro-"));
  const cloneDir = join(scratch, "repo");
  try {
    await mustGit(cwd, ["clone", "--shared", "--no-checkout", cwd, cloneDir]);
    await mustGit(cloneDir, ["config", "user.name", "github-actions[bot]"]);
    await mustGit(cloneDir, ["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
    await mustGit(cloneDir, ["checkout", "--detach", baseParent]);
    const result = await runForwardMergeInRepo({
      cwd: cloneDir,
      remote: "origin",
      mainRef: mainParent,
      nextRef: baseParent,
      version,
      npmLatestVersion,
      push: false,
      measureSize,
    });
    if (result.status !== "merged") {
      const reason = result.status === "skipped" ? result.reason : result.detail;
      return { ok: false, reason: `reproducing forward-merge v${version} returned ${result.status}: ${reason}` };
    }
    const tree = await mustGit(cloneDir, ["rev-parse", `${result.headSha}^{tree}`]);
    return { ok: true, tree };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function execGh(args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["gh", ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`gh ${args.join(" ")} failed (${code}): ${stderr || stdout}`);
  return stdout.trim();
}

async function fetchNpmLatestVersion(packageName = "material"): Promise<string> {
  const override = process.env.NPM_LATEST_VERSION?.trim();
  if (override) return override;
  const response = await fetch(`https://registry.npmjs.org/-/package/${packageName}/dist-tags`);
  if (!response.ok) {
    throw new Error(`Could not read npm dist-tags for ${packageName} (HTTP ${response.status})`);
  }
  const tags = (await response.json()) as { latest?: unknown };
  assert(typeof tags.latest === "string" && tags.latest.trim().length > 0, `npm dist-tags for ${packageName} is missing latest`);
  return tags.latest.trim();
}

async function dispatchAutoMergeOrFail(version: string, prNumber: number): Promise<void> {
  try {
    await execGh([
      "workflow",
      "run",
      "forward-merge-auto-merge.yml",
      "--ref",
      "next",
      "-f",
      `version=${version}`,
      "-f",
      `pr_number=${prNumber}`,
    ]);
    console.log(`Dispatched forward-merge-auto-merge.yml on next for PR #${prNumber}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const title = `Forward-merge auto-merge dispatch failed: v${version} -> next (PR #${prNumber})`;
    const body = [
      `Could not start \`forward-merge-auto-merge.yml\` on \`next\` for forward-merge PR #${prNumber} (\`forward-merge/v${version}\`).`,
      "",
      "```text",
      detail.trim(),
      "```",
      "",
      "Start the workflow manually or review and merge the PR once resolved.",
    ].join("\n");
    try {
      await execGh(["issue", "create", "--title", title, "--body", body, "--label", "bug"]);
    } catch {
      // Still exit non-zero below.
    }
    console.error(`Forward-merge auto-merge dispatch failed: ${detail}`);
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const version = process.env.RELEASE_VERSION ?? "";
  assert(/^\d+\.\d+\.\d+$/.test(version), "RELEASE_VERSION must be X.Y.Z");
  const npmLatestVersion = await fetchNpmLatestVersion("material");
  const openPrs = JSON.parse(
    await execGh(["pr", "list", "--base", "next", "--state", "open", "--json", "number,headRefName"]),
  ) as { number: number; headRefName: string }[];
  const openForwardMergeBranches = openPrs.map((pr) => pr.headRefName);
  const expectedBranch = `forward-merge/v${version}`;

  const result = await runForwardMergeInRepo({
    cwd: process.cwd(),
    remote: "origin",
    mainRef: "origin/main",
    nextRef: "origin/next",
    version,
    npmLatestVersion,
    openForwardMergeBranches,
    push: true,
    publishSignedBranch: publishSignedBranchForWorkflow,
    measureSize: async (cwd, context) => {
      const baseRef = context.baseTag ?? "origin/main";
      const sizeLine = await refreshReleaseSize({
        root: cwd,
        mode: "measure-line",
        baseRef,
        baseLabel: context.baseTag ?? "previous release",
      });
      return { sizeLine };
    },
  });

  if (result.status === "conflict") {
    await execGh([
      "issue",
      "create",
      "--title",
      result.issue.title,
      "--body",
      result.issue.body,
      "--label",
      result.issue.labels.join(","),
    ]);
    console.error(`Forward-merge conflict: ${result.detail}`);
    process.exit(1);
  }
  if (result.status === "version-regression") {
    const issue = formatVersionRegressionIssue(version, result.detail);
    await execGh([
      "issue",
      "create",
      "--title",
      issue.title,
      "--body",
      issue.body,
      "--label",
      issue.labels.join(","),
    ]);
    console.error(`Forward-merge version guard failed: ${result.detail}`);
    process.exit(1);
  }
  if (result.status === "skipped") {
    console.log(result.reason);
    const existingPr = openPrs.find((pr) => pr.headRefName === expectedBranch);
    if (existingPr) {
      await dispatchAutoMergeOrFail(version, existingPr.number);
    }
    return;
  }

  const url = await execGh([
    "pr",
    "create",
    "--base",
    "next",
    "--head",
    result.branch,
    "--title",
    result.prTitle,
    "--body",
    result.prBody,
    "--label",
    result.prLabels.join(","),
  ]);
  console.log(`Opened forward-merge PR ${url} (${result.branch}) at ${result.headSha}`);
  const prNumber = prNumberFromUrl(url);
  if (prNumber === null) {
    const title = `Forward-merge PR number missing: v${version} -> next`;
    const body = `Opened forward-merge PR (${result.branch}) but could not parse a PR number from \`${url}\`; auto-merge was not started.`;
    try {
      await execGh(["issue", "create", "--title", title, "--body", body, "--label", "bug"]);
    } catch {
      // Still exit non-zero below.
    }
    console.error(body);
    process.exit(1);
  }
  await dispatchCiForReleaseBranch(result.branch, prNumber);
  console.log(`Dispatched ci.yml on ${result.branch}`);
  await dispatchAutoMergeOrFail(version, prNumber);
}

if (import.meta.main) await main();
