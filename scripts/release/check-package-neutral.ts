#!/usr/bin/env bun
// Check OD-20261228-07 / OD-20261228-08 / the strict sourceCommit rule: two
// commits produce the same npm package, except that
//   - package/dist/tokens/catalogue.json may differ ONLY in its sourceCommit
//     field, and in each build that field MUST equal the commit being packed;
//   - package/README.md content may differ (alone or with that sourceCommit),
//     and only its size may follow the content; its mode/type/rest still match.
// Results: "identical", "sourceCommit only", "README.md only", or anything
// else is red. Each commit is checked out in a clean worktree, installed from
// its own frozen lockfile, built with its REAL commit id, and staged, manifested
// and packed by its OWN publish.yml steps.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { PUBLISH_STEP, publishStepCommands, run } from "../package-fixture";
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
  id?: string;
  if?: string;
  run?: string;
  "working-directory"?: string;
}

interface WorkflowJob {
  steps?: WorkflowStep[];
}

interface WorkflowFile {
  env?: Record<string, unknown>;
  defaults?: Record<string, unknown>;
  jobs?: Record<string, WorkflowJob>;
}

interface PublishPipeline {
  stageRun: string;
  manifestRun: string;
  packCommand: string;
}

const PACKAGE_JOB_CHANGED = "the package job changed: update this check first";

// Complete canonical SHA-256 of each package-producing job (workflow env,
// workflow defaults, and the entire job definition: all steps, env, working
// directories, conditions and commands in order). Closed list per job: today's
// definition on next and today's on main (83ba1b2bf); any other definition is
// refused until reviewed and added here.
const PUBLISH_JOB_SHA256: Record<"verify" | "release-verify" | "preview-verify", readonly string[]> = {
  verify: [
    // next and main (83ba1b2bf): identical tag-release verification and packing job.
    "2068f2dceb7521aaf5c0980edf4fb07afe0e76d142298be7750d734d75b31fc7",
  ],
  "release-verify": [
    // next and main (83ba1b2bf): identical merge-release verification and packing job.
    "a834fdcbd37bd68b62a403aefe16cca76bf6998442386260ffdf4567c7796481",
  ],
  "preview-verify": [
    // next: post-pack consumer check wraps Playwright Chromium install in a retry loop.
    "9e4f16eb6df5bba45173a9de119da435fed0cb198ba5beb43389d7bc7e1e371b",
    // main (83ba1b2bf): post-pack consumer check runs Playwright Chromium install once without retry; runs after packing and cannot affect package contents.
    "7e95178ec86409de51eac17b06ab03e3bae9f7bfc61e8434b21826d4a708a1df",
  ],
};

const CI_PACKAGE_JOB_SHA256: readonly string[] = [
  // next: size-report PR-body lookup also handles bot forward-merge/v* PRs on workflow_dispatch.
  "11d888a692df3648212637e4119e1c64a043a9eb7507475b7d9816fe1a4323ad",
  // main (83ba1b2bf): size-report PR-body lookup checks merged PRs only; writes analysis/size-push-pr-body.txt only and cannot affect package contents.
  "79c32b793a07361acb1d450006291820e1a76beb718c14f08ba2b47977c8cbfe",
];

function canonicalValue(value: unknown): unknown {
  if (typeof value === "string") return value.replace(/\r\n/g, "\n");
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) out[key] = canonicalValue(entry);
    }
    return out;
  }
  return value;
}

function hashPackageJob(workflow: WorkflowFile, jobName: string): string {
  const job = workflow.jobs?.[jobName];
  if (!job) throw new Error(`${jobName}: ${PACKAGE_JOB_CHANGED} (job missing)`);
  const payload = JSON.stringify(canonicalValue({
    env: workflow.env ?? null,
    defaults: workflow.defaults ?? null,
    job,
  }));
  return createHash("sha256").update(payload).digest("hex");
}

function assertPackageJobUnchanged(workflow: WorkflowFile, jobName: string, allowedSha256s: readonly string[], label: string): void {
  const actual = hashPackageJob(workflow, jobName);
  if (!allowedSha256s.includes(actual)) {
    throw new Error(`${label}: ${PACKAGE_JOB_CHANGED} (allowed sha256 ${allowedSha256s.join(" | ")}, found ${actual})`);
  }
}

function assertNoUnexpectedPackagingJobs(workflow: WorkflowFile, file: string, allowed: ReadonlySet<string>): void {
  for (const [name, job] of Object.entries(workflow.jobs ?? {})) {
    if (allowed.has(name)) continue;
    const text = JSON.stringify(job);
    if (text.includes("npm pack") || text.includes("stage-package")) {
      throw new Error(`${file} ${name}: ${PACKAGE_JOB_CHANGED} (unexpected packaging job)`);
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readWorkflow(worktree: string, file: string): WorkflowFile {
  const path = join(worktree, file);
  if (!existsSync(path)) throw new Error(`${file} is missing`);
  try {
    return YAML.parse(readFileSync(path, "utf8")) as WorkflowFile;
  } catch (error) {
    throw new Error(`${file} is not valid YAML: ${errorMessage(error)}`);
  }
}

const STAGE_RUN = "bun scripts/stage-package.ts";
const PACK_COMMAND = "npm pack --pack-destination ..";

const VERIFY_PACK_RUN = String.raw`npm pack --pack-destination ..
set -- ../material-*.tgz
if [ "$#" -ne 1 ] || [ ! -f "$1" ]; then
  echo "expected exactly one tarball, found $#" >&2
  exit 1
fi
sha512="$(node -e 'const fs=require("fs"),crypto=require("crypto");process.stdout.write(crypto.createHash("sha512").update(fs.readFileSync(process.argv[1])).digest("hex"))' "$1")"
name="$(node -p 'require("./package.json").name')"
version="$(node -p 'require("./package.json").version')"
printf 'name=%s\nversion=%s\nsha512=%s\n' "$name" "$version" "$sha512" >> "$GITHUB_OUTPUT"`;

const RELEASE_VERIFY_PACK_RUN = String.raw`npm pack --pack-destination ..
set -- ../material-*.tgz
if [ "$#" -ne 1 ] || [ ! -f "$1" ]; then
  echo "expected exactly one tarball, found $#" >&2
  exit 1
fi
sha512="$(node -e 'const fs=require("fs"),crypto=require("crypto");process.stdout.write(crypto.createHash("sha512").update(fs.readFileSync(process.argv[1])).digest("hex"))' "$1")"
integrity="sha512-$(node -e 'const fs=require("fs"),crypto=require("crypto");process.stdout.write(crypto.createHash("sha512").update(fs.readFileSync(process.argv[1])).digest("base64"))' "$1")"
printf 'sha512=%s\nintegrity=%s\n' "$sha512" "$integrity" >> "$GITHUB_OUTPUT"`;

const CI_CANDIDATE_PACK_HEAD = String.raw`mkdir -p analysis/release-candidate
bun scripts/stage-package.ts
(
  cd .package-stage`;

const CI_CANDIDATE_PACK_TAIL = String.raw`  npm pack --pack-destination ../analysis/release-candidate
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
  fs.writeFileSync("analysis/release-candidate/release-tarball.json", JSON.stringify(meta, null, 2) + "\n");
' "$tgz"`;

function normalizeRun(runText: string): string {
  return runText.replace(/\r\n/g, "\n").trim();
}

function validateStepRun(actual: string, expected: string, label: string): void {
  const actualNorm = normalizeRun(actual);
  const expectedNorm = normalizeRun(expected);
  if (actualNorm === expectedNorm) return;
  const actualLines = actualNorm.split("\n");
  const expectedLines = expectedNorm.split("\n");
  const max = Math.max(actualLines.length, expectedLines.length);
  for (let i = 0; i < max; i++) {
    if (actualLines[i] !== expectedLines[i]) {
      throw new Error(
        `${label} drifted at line ${i + 1}: expected ${JSON.stringify(expectedLines[i] ?? "<EOF>")}, found ${JSON.stringify(actualLines[i] ?? "<EOF>")}`,
      );
    }
  }
  throw new Error(`${label} drifted`);
}

function ciCandidatePackRun(manifestRun: string): string {
  const indentedManifest = normalizeRun(manifestRun)
    .split("\n")
    .map(line => `  ${line}`)
    .join("\n");
  return `${CI_CANDIDATE_PACK_HEAD}\n${indentedManifest}\n${CI_CANDIDATE_PACK_TAIL}`;
}

function validatePackagingJob(workflow: WorkflowFile, jobName: string, requireReleaseConditions: boolean): PublishPipeline {
  const where = jobName === "verify" ? "publish.yml" : `publish.yml ${jobName}`;
  const steps = workflow.jobs?.[jobName]?.steps;
  if (!Array.isArray(steps)) throw new Error(`${where} job has no steps to mirror`);
  const stageIndex = steps.findIndex(step => step.name === "Stage the published tree");
  const stage = stageIndex >= 0 ? steps[stageIndex] : undefined;
  if (!stage || normalizeRun(stage.run ?? "") !== STAGE_RUN || stage["working-directory"] !== undefined) {
    throw new Error(`${where} "Stage the published tree" step drifted from ${PACKAGE_STAGE} staging (expected ${STAGE_RUN})`);
  }
  if (PACKAGE_STAGE !== ".package-stage") throw new Error(`PACKAGE_STAGE drifted from publish.yml (${PACKAGE_STAGE})`);
  const manifestIndex = steps.findIndex(step => step.name === PUBLISH_STEP);
  const manifest = manifestIndex >= 0 ? steps[manifestIndex] : undefined;
  if (!manifest || !normalizeRun(manifest.run ?? "")) throw new Error(`${where} has no run for "${PUBLISH_STEP}"`);
  if (manifest["working-directory"] !== PACKAGE_STAGE) {
    throw new Error(`${where} "${PUBLISH_STEP}" step no longer runs in ${PACKAGE_STAGE}`);
  }
  const packIndex = steps.findIndex(step => step.name === "Pack the tarball");
  const pack = packIndex >= 0 ? steps[packIndex] : undefined;
  if (!pack) throw new Error(`${where} "Pack the tarball" step is missing`);
  if (pack["working-directory"] !== PACKAGE_STAGE) {
    throw new Error(`${where} "Pack the tarball" step no longer runs in ${PACKAGE_STAGE}`);
  }
  if (!(stageIndex < manifestIndex && manifestIndex < packIndex)) {
    throw new Error(`${where} packaging steps drifted out of order (expected Stage -> ${PUBLISH_STEP} -> Pack the tarball)`);
  }
  const expectedPackRun = jobName === "release-verify" ? RELEASE_VERIFY_PACK_RUN : VERIFY_PACK_RUN;
  validateStepRun(pack.run ?? "", expectedPackRun, `${where} "Pack the tarball" step`);
  if (requireReleaseConditions) {
    for (const step of [stage, manifest, pack]) {
      const condition = step.if ?? "";
      if (!condition.includes("steps.gate.outputs.release == 'true'") ||
          !condition.includes("steps.candidate.outputs.reused != 'true'")) {
        throw new Error(`${where} "${step.name}" step condition drifted from the verified-candidate gate`);
      }
    }
  }
  const inStage = steps.filter(step => step["working-directory"] === PACKAGE_STAGE);
  if (inStage.some(step => step !== manifest && step !== pack)) {
    throw new Error(`${where} has another step running in ${PACKAGE_STAGE} that the packaging check does not mirror`);
  }
  return { stageRun: STAGE_RUN, manifestRun: manifest.run!, packCommand: PACK_COMMAND };
}

function validateReleaseCandidate(workflow: WorkflowFile, ciWorkflow: WorkflowFile | null, manifestRun: string): void {
  const releaseSteps = workflow.jobs?.["release-verify"]?.steps ?? [];
  const candidate = releaseSteps.find(step => step.id === "candidate");
  if (!candidate || !(candidate.run ?? "").trim()) {
    throw new Error('publish.yml release-verify has no "candidate" reuse step');
  }
  for (const check of ["meta.name !== pkg.name", "meta.version !== pkg.version", "meta.sha512 !== sha512", "meta.integrity !== integrity"]) {
    if (!(candidate.run ?? "").includes(check)) {
      throw new Error(`publish.yml release-verify candidate verification drifted (missing ${check})`);
    }
  }
  if (!ciWorkflow) return;
  const packSteps: WorkflowStep[] = [];
  for (const job of Object.values(ciWorkflow.jobs ?? {})) {
    for (const step of job.steps ?? []) if (step.name === "Pack release candidate tarball") packSteps.push(step);
  }
  if (packSteps.length !== 1) {
    throw new Error(`ci.yml has ${packSteps.length} "Pack release candidate tarball" steps, expected 1`);
  }
  const step = packSteps[0]!;
  if (step["working-directory"] !== undefined) {
    throw new Error('ci.yml "Pack release candidate tarball" step drifted: unexpected working-directory');
  }
  validateStepRun(
    step.run ?? "",
    ciCandidatePackRun(manifestRun),
    'ci.yml "Pack release candidate tarball" step',
  );
}

/**
 * Assert both publish release paths still run the staging, manifest and pack
 * contract this check mirrors, and return the commands to execute from each
 * commit's own worktree. Manifest commands are also read through the existing
 * package-fixture helper, so the deleted manifest fields stay the workflow's.
 */
async function assertPublishPackingContract(worktree: string): Promise<PublishPipeline> {
  const workflow = readWorkflow(worktree, ".github/workflows/publish.yml");
  assertNoUnexpectedPackagingJobs(workflow, "publish.yml", new Set(Object.keys(PUBLISH_JOB_SHA256)));
  assertPackageJobUnchanged(workflow, "verify", PUBLISH_JOB_SHA256.verify, "publish.yml verify");
  assertPackageJobUnchanged(workflow, "release-verify", PUBLISH_JOB_SHA256["release-verify"], "publish.yml release-verify");
  assertPackageJobUnchanged(workflow, "preview-verify", PUBLISH_JOB_SHA256["preview-verify"], "publish.yml preview-verify");
  const tagPipeline = validatePackagingJob(workflow, "verify", false);
  const stablePipeline = validatePackagingJob(workflow, "release-verify", true);
  if (tagPipeline.stageRun !== stablePipeline.stageRun ||
      tagPipeline.manifestRun.trim() !== stablePipeline.manifestRun.trim() ||
      tagPipeline.packCommand !== stablePipeline.packCommand) {
    throw new Error(`publish.yml verify and release-verify packaging steps differ: ${PACKAGE_JOB_CHANGED}`);
  }
  const ciWorkflow = readWorkflow(worktree, ".github/workflows/ci.yml");
  assertNoUnexpectedPackagingJobs(ciWorkflow, "ci.yml", new Set(["package", "identity"]));
  assertPackageJobUnchanged(ciWorkflow, "package", CI_PACKAGE_JOB_SHA256, "ci.yml package");
  validateReleaseCandidate(workflow, ciWorkflow, stablePipeline.manifestRun);
  const original = process.cwd();
  process.chdir(worktree);
  try {
    const helperManifest = (await publishStepCommands()).trim();
    if (helperManifest !== tagPipeline.manifestRun.trim()) {
      throw new Error("publish.yml manifest step drifted from package-fixture's publishStepCommands()");
    }
  } finally {
    process.chdir(original);
  }
  return tagPipeline;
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

async function buildPackage(commit: string, repo: string): Promise<BuiltPackage> {
  const parent = mkdtempSync(join(tmpdir(), "package-neutral-worktree-"));
  const worktree = join(parent, "wt");
  try {
    git(["worktree", "add", "--detach", worktree, commit], repo);
    const pipeline = await assertPublishPackingContract(worktree);
    if (["bun.lock", "bun.lockb"].some(lockfile => existsSync(join(worktree, lockfile)))) {
      try {
        await run(["bun", "install", "--frozen-lockfile"], worktree);
      } catch (error) {
        throw new Error(`install failed at ${commit.slice(0, 12)}: ${errorMessage(error)}`);
      }
    }
    try {
      // Both builds keep their REAL commit id: unset caller overrides so the
      // token catalogue records the commit checked out in this worktree.
      await run(["env", "-u", "MTRL_PACKAGE_TARBALL", "-u", "MTRL_CATALOGUE_COMMIT", "bun", "run", "build"], worktree);
    } catch (error) {
      throw new Error(`build failed at ${commit.slice(0, 12)}: ${errorMessage(error)}`);
    }
    if (!directoryHasFiles(join(worktree, "dist"))) {
      throw new Error(`missing build output at ${commit.slice(0, 12)}: dist is absent or empty`);
    }
    // Run this commit's own staging entry point and workflow steps, from its
    // own checkout: stage-package.ts -> package-stage.ts -> package-styles.ts
    // build .package-stage, then the workflow's manifest step edits that copy
    // and npm packs it exactly as publish.yml does.
    await run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", pipeline.stageRun], worktree);
    const stage = join(worktree, PACKAGE_STAGE);
    if (!existsSync(stage)) throw new Error(`staging produced no ${PACKAGE_STAGE} at ${commit.slice(0, 12)}`);
    await run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", pipeline.manifestRun], stage);
    const beforeTarballs = new Set(readdirSync(worktree).filter(name => name.endsWith(".tgz")));
    await run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", pipeline.packCommand], stage);
    const created = readdirSync(worktree).filter(name => name.endsWith(".tgz") && !beforeTarballs.has(name));
    if (created.length !== 1) throw new Error(`npm pack produced ${created.length} tarballs at ${commit.slice(0, 12)}`);
    const tarballPath = join(worktree, created[0]!);
    const bytes = readFileSync(tarballPath);
    if (bytes.length === 0) throw new Error(`empty tarball at ${commit.slice(0, 12)}`);
    const entries = execFileSync("tar", ["-tzf", tarballPath], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
    if (entries.length === 0 || !entries.some(entry => entry.startsWith("package/") && !entry.endsWith("/"))) {
      throw new Error(`empty tarball at ${commit.slice(0, 12)}: no packaged files`);
    }
    return { commit, bytes: Buffer.from(bytes), sha512: sha512(bytes) };
  } finally {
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
  const verbose = execFileSync(
    "tar",
    ["--full-time", "--numeric-owner", "--quoting-style=literal", "-tvzf", archive],
    { encoding: "utf8" },
  ).trim().split("\n").filter(Boolean);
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
const UTF8 = new TextDecoder("utf-8", { fatal: true });

function headerSize(header: string): number | null {
  const match = /^\S+\s+\S+\s+(\d+)(?:\s|$)/.exec(header);
  return match ? Number(match[1]) : null;
}

function headerWithoutSize(header: string): string {
  return header.replace(/^(\S+\s+\S+\s+)\d+(?=\s|$)/, "$1<size>");
}

function checkCatalogueSourceCommit(bytes: Buffer, commit: string):
  | { ok: true; value: string; normalized: Buffer }
  | { ok: false; detail: string } {
  let text: string;
  try {
    text = UTF8.decode(bytes);
  } catch {
    return { ok: false, detail: "is not valid UTF-8" };
  }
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
  const valueStart = Buffer.byteLength(text.slice(0, start + match[1]!.length), "utf8");
  const valueEnd = valueStart + 40;
  if (bytes.subarray(valueStart, valueEnd).toString("latin1") !== value) {
    return { ok: false, detail: "sourceCommit bytes do not match its JSON field" };
  }
  const normalized = Buffer.concat([
    bytes.subarray(0, valueStart),
    Buffer.from(SOURCE_COMMIT_PLACEHOLDER, "ascii"),
    bytes.subarray(valueEnd),
  ]);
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
      const leftHeader = leftHeaders.get(path)!;
      const rightHeader = rightHeaders.get(path)!;
      if (path === README_FILE) {
        // README content (and the size that follows) may differ; type, mode,
        // owner, mtime and every other header field still compare, and the
        // recorded size must match the extracted content on each side.
        const leftBytes = readFileSync(join(left, path));
        const rightBytes = readFileSync(join(right, path));
        if (!leftHeader.startsWith("-") || !rightHeader.startsWith("-") ||
            headerWithoutSize(leftHeader) !== headerWithoutSize(rightHeader) ||
            headerSize(leftHeader) !== leftBytes.length ||
            headerSize(rightHeader) !== rightBytes.length) {
          add({ file: path, kind: "changed", detail: `${path}: archive metadata differs` });
        }
      } else if (leftHeader !== rightHeader) {
        add({ file: path, kind: "changed", detail: `${path}: archive metadata differs` });
      }
    }
    let catalogueSourceCommit: { without: string; withTooling: string } | null = null;
    const leftCatalogue = join(left, CATALOGUE_FILE);
    const rightCatalogue = join(right, CATALOGUE_FILE);
    if (existsSync(leftCatalogue) && existsSync(rightCatalogue)) {
      const leftBytes = readFileSync(leftCatalogue);
      const rightBytes = readFileSync(rightCatalogue);
      const leftCheck = checkCatalogueSourceCommit(leftBytes, without.commit);
      const rightCheck = checkCatalogueSourceCommit(rightBytes, withTooling.commit);
      if (!leftCheck.ok || !rightCheck.ok) {
        const reasons: string[] = [];
        if (!leftCheck.ok) reasons.push(`without-tooling ${leftCheck.detail}`);
        if (!rightCheck.ok) reasons.push(`with-tooling ${rightCheck.detail}`);
        add({ file: CATALOGUE_FILE, kind: "changed", detail: `${CATALOGUE_FILE}: ${reasons.join("; ")}` });
      } else if (!leftBytes.equals(rightBytes)) {
        if (leftCheck.normalized.equals(rightCheck.normalized)) {
          catalogueSourceCommit = { without: leftCheck.value, withTooling: rightCheck.value };
        } else {
          add({
            file: CATALOGUE_FILE,
            kind: "changed",
            detail: `${CATALOGUE_FILE}: ${firstDifference(leftCheck.normalized, rightCheck.normalized)} (a field other than sourceCommit differs)`,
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
  const without = await buildPackage(withoutCommit, repo);
  const withTooling = await buildPackage(withCommit, repo);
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
  if (differences.length === 1 && differences[0]!.kind === "changed" && differences[0]!.file === README_FILE &&
      differences[0]!.detail.startsWith(`${README_FILE}: byte `)) {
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
    console.error(`package neutral: ERROR: ${errorMessage(error)}`);
    process.exit(1);
  }
}
