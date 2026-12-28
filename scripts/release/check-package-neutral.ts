#!/usr/bin/env bun
// Check OD-20261228-07 / OD-20261228-08 / OD-20261228-14 / the strict sourceCommit
// rule: two commits produce the same npm package, except that
//   - package/dist/tokens/catalogue.json may differ ONLY in its sourceCommit
//     field, and in each build that field MUST equal the commit being packed;
//   - package/README.md content may differ (alone or with that sourceCommit),
//     and only its size may follow the content; its mode/type/rest still match;
//   - package/package.json may differ ONLY inside the top-level scripts object
//     (strict JSON, no duplicate keys, same outer bytes, type and mode), and
//     lifecycle/dependency script changes are refused; changed, added and
//     removed script names are printed for the release notes.
// Results: "identical", "sourceCommit only", "README.md only",
// "package.json scripts only" (or "README.md and package.json scripts only"),
// or anything else is red. Each commit is checked out in a clean worktree,
// installed from its own frozen lockfile, built with its REAL commit id, and
// staged, manifested and packed by its OWN publish.yml steps. Given-tarball
// mode compares two supplied .tgz files with their two commits without
// building.
//
// Static chain differences (changed or unknown jobs, local actions or reusable
// workflows, and changed chain scripts) are warnings: they are listed as
// "a person must read these" and the packed comparison alone decides pass or
// fail. Only a missing or unresolvable chain still refuses.
//
// Known gaps (this check is an early warning; the real comparison of the two
// CI-built packages is the proof):
//   - Alias bodies: package.json script bodies are expanded only from literal
//     `bun run <name>` mentions in the scanned workflow, action and package
//     script text; alias bodies reached any other way, or that invoke a script
//     indirectly, are not followed into the chain script list.
//   - Imports of workflow-only scripts: relative imports are followed only for
//     the build and staging closure. A script called by another workflow job
//     is hashed directly, without following the scripts it imports.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, relative, resolve } from "node:path";
import { PUBLISH_STEP, publishStepCommands, run } from "../package-fixture";
import { PACKAGE_STAGE } from "../package-stage";

export interface BuiltPackage {
  commit: string;
  bytes: Buffer;
  sha512: string;
  chainScripts: ChainScripts;
  chainWarnings: string[];
}

const sha512 = (bytes: Uint8Array): string => createHash("sha512").update(bytes).digest("hex");

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };

interface WorkflowStep {
  name?: string;
  id?: string;
  if?: string;
  run?: string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
  "working-directory"?: string;
}

interface WorkflowJob {
  needs?: string | string[];
  if?: string;
  uses?: string;
  steps?: WorkflowStep[];
  outputs?: Record<string, string>;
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

export interface PackageChainPins {
  jobs: Readonly<Record<string, readonly string[]>>;
  localActions: Readonly<Record<string, readonly string[]>>;
  reusableWorkflows: Readonly<Record<string, readonly string[]>>;
}

export interface PackageChain {
  jobs: string[];
  localActions: string[];
  reusableWorkflows: string[];
  warnings: string[];
}

interface ChainJobRef {
  file: string;
  job: string;
}

interface ChainScripts {
  hashes: Record<string, string>;
  covered: string[];
}

interface PackageJobPins {
  jobs: Readonly<Record<string, readonly string[]>>;
  localActions: Readonly<Record<string, readonly string[]>>;
  reusableWorkflows: Readonly<Record<string, readonly string[]>>;
}

const PACKAGE_JOB_CHANGED = "the package job changed: update this check first";

// Closed list of complete canonical definitions for every job in the package
// chain: package-producing jobs, their transitive needs, and artifact producer
// jobs they download from. Each entry is complete workflow env/defaults + job
// (all steps, env, conditions, commands); next's and main's (83ba1b2bf)
// reviewed versions are both allowed.
const PACKAGE_CHAIN_PINS: PackageJobPins = {
  jobs: {
    ".github/workflows/publish.yml#verify": [
      "2068f2dceb7521aaf5c0980edf4fb07afe0e76d142298be7750d734d75b31fc7",
    ],
    ".github/workflows/publish.yml#release-verify": [
      "a834fdcbd37bd68b62a403aefe16cca76bf6998442386260ffdf4567c7796481",
    ],
    ".github/workflows/publish.yml#preview-verify": [
      "9e4f16eb6df5bba45173a9de119da435fed0cb198ba5beb43389d7bc7e1e371b",
      "7e95178ec86409de51eac17b06ab03e3bae9f7bfc61e8434b21826d4a708a1df",
    ],
    ".github/workflows/ci.yml#package": [
      "11d888a692df3648212637e4119e1c64a043a9eb7507475b7d9816fe1a4323ad",
      "79c32b793a07361acb1d450006291820e1a76beb718c14f08ba2b47977c8cbfe",
    ],
    ".github/workflows/ci.yml#identity": [
      "149e930713a65dd8171ce23f9dafbf5cbeec50949642460a8aef8690e50d1a52",
    ],
    ".github/workflows/ci.yml#build": [
      "c3ab515e775941fc1fd1a276791bcf334e7556952d7928e208acdada7517b3c1",
    ],
    ".github/workflows/ci.yml#changes": [
      "74c0c0c6e70c10ced64c5e6b49f6ae9c0da1a75e621f9d13b602e35bf74e483f",
      "9162856131db408f68e7a21e96a930bf12b62ba40ee7cbb1fff603fd42b4cb07",
    ],
  },
  localActions: {
    // next and main versions of the repository's only local action; complete directory definition.
    ".github/actions/browsers": [
      "0a287592dce04cfbb42c18ee94915eb813ed9bdf6396fae57525080775d1be55",
      "e4bf18f4a060cd8fab09ad3718368148bfebac7c7e1634b47f2529b7497e5f9a",
    ],
  },
  reusableWorkflows: {},
};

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

function workflowFilesIn(worktree: string): string[] {
  const directory = join(worktree, ".github/workflows");
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter(name => /\.ya?ml$/.test(name))
    .sort()
    .map(name => `.github/workflows/${name}`);
}

function jobIsPackageProducer(job: WorkflowJob): boolean {
  return (job.steps ?? []).some(step =>
    (step.run ?? "").split(/\r?\n/).some(line => {
      const trimmed = line.trim();
      return !trimmed.startsWith("#") && /\bnpm\s+pack\b|\bstage-package(?:\.ts)?\b/.test(trimmed);
    }),
  );
}

function normalizeLocalPath(path: string): string {
  return path.replace(/^\.\//, "").replace(/\/+$/, "");
}

function walkRelativeFiles(directory: string, base = directory): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkRelativeFiles(full, base));
    else files.push(relative(base, full).split("\\").join("/"));
  }
  return files.sort();
}

export function localActionSha256(worktree: string, actionPath: string): string {
  const directory = join(worktree, actionPath);
  if (!existsSync(directory) || !lstatSync(directory).isDirectory()) throw new Error(`local action ${actionPath} is missing`);
  const actionFile = join(directory, "action.yml");
  const alternate = join(directory, "action.yaml");
  if (!existsSync(actionFile) && !existsSync(alternate)) throw new Error(`local action ${actionPath} has no action.yml`);
  const hash = createHash("sha256");
  for (const file of walkRelativeFiles(directory)) {
    hash.update(`${actionPath}/${file}\0`);
    hash.update(readFileSync(join(directory, file)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function reusableWorkflowSha256(worktree: string, workflowPath: string): string {
  const file = join(worktree, workflowPath);
  if (!existsSync(file) || !lstatSync(file).isFile()) throw new Error(`reusable workflow ${workflowPath} is missing`);
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

export function workflowJobSha256(worktree: string, workflowPath: string, jobName: string): string {
  return hashPackageJob(readWorkflow(worktree, workflowPath), jobName);
}

function workflowMap(worktree: string): Map<string, WorkflowFile> {
  const out = new Map<string, WorkflowFile>();
  for (const file of workflowFilesIn(worktree)) out.set(file, readWorkflow(worktree, file));
  return out;
}

interface ArtifactUploaders {
  global: Map<string, ChainJobRef[]>;
  byFile: Map<string, Map<string, ChainJobRef[]>>;
}

function addArtifactUploaders(workflows: Map<string, WorkflowFile>): ArtifactUploaders {
  const global = new Map<string, ChainJobRef[]>();
  const byFile = new Map<string, Map<string, ChainJobRef[]>>();
  for (const [file, workflow] of workflows) {
    const local = new Map<string, ChainJobRef[]>();
    byFile.set(file, local);
    for (const [jobName, job] of Object.entries(workflow.jobs ?? {})) {
      for (const step of job.steps ?? []) {
        if (!String(step.uses ?? "").startsWith("actions/upload-artifact")) continue;
        const name = step.with?.name;
        if (typeof name !== "string" || !name || name.includes("${{")) continue;
        const ref = { file, job: jobName };
        global.set(name, [...(global.get(name) ?? []), ref]);
        local.set(name, [...(local.get(name) ?? []), ref]);
      }
    }
  }
  return { global, byFile };
}

function resolveArtifact(name: string, uploaders: ArtifactUploaders, where: string, sameWorkflowFile?: string): ChainJobRef[] {
  if (!name || name.includes("${{") || name.startsWith("$")) {
    throw new Error(`${where}: artifact name ${JSON.stringify(name)} cannot be resolved`);
  }
  // download-artifact and ci-artifact.ts read artifacts from the same workflow
  // run; gh run download may read another workflow's run by id.
  const producers = sameWorkflowFile
    ? uploaders.byFile.get(sameWorkflowFile)?.get(name)
    : uploaders.global.get(name);
  if (!producers || producers.length === 0) {
    throw new Error(`${where}: artifact name ${JSON.stringify(name)} cannot be resolved`);
  }
  return producers;
}

function extractDownloadedArtifacts(run: string, where: string, uploaders: ArtifactUploaders, workflowFile: string): ChainJobRef[] {
  const producers: ChainJobRef[] = [];
  for (const match of run.matchAll(/\bgh\s+run\s+download\b([^\n]*)/g)) {
    const rest = match[1] ?? "";
    const named = /\s(?:-n|--name)(?:=|\s+)(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(rest);
    const name = named?.[1] ?? named?.[2] ?? named?.[3] ?? "";
    if (!name) throw new Error(`${where}: gh run download artifact name cannot be resolved`);
    producers.push(...resolveArtifact(name, uploaders, where));
  }
  for (const match of run.matchAll(/(?:^|[\s;&|])bun\s+(?:\.\.\/)*scripts\/ci-artifact\.ts(?:\s+([^\s;&|]+))?(?:\s+([^\s;&|]+))?/g)) {
    const first = (match[1] ?? "").replace(/^["']|["']$/g, "");
    const second = (match[2] ?? "").replace(/^["']|["']$/g, "");
    const artifactName = second || first;
    if (!artifactName) throw new Error(`${where}: ci-artifact.ts artifact name cannot be resolved`);
    producers.push(...resolveArtifact(artifactName, uploaders, where, workflowFile));
  }
  return producers;
}

const REPO_SCRIPT_RE = /(?:\$GITHUB_WORKSPACE\/|(?:\.\.?\/)+)*([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:[cm]?[jt]sx?|sh|py))/g;
const BUN_RUN_NAME_RE = /\bbun\s+run\s+([A-Za-z0-9:_-]+)/g;

function directScriptPaths(text: string): string[] {
  return [...text.matchAll(REPO_SCRIPT_RE)].map(match => match[1]!.split("\\").join("/"));
}

function collectScriptReferences(
  text: string,
  packageScripts: Record<string, string>,
  out: Set<string>,
  seenScriptNames = new Set<string>(),
): void {
  for (const path of directScriptPaths(text)) out.add(path);
  for (const match of text.matchAll(BUN_RUN_NAME_RE)) {
    const name = match[1]!;
    if (seenScriptNames.has(name)) continue;
    seenScriptNames.add(name);
    const command = packageScripts[name];
    if (command) collectScriptReferences(command, packageScripts, out, seenScriptNames);
  }
}

function packageScriptsOf(worktree: string): Record<string, string> {
  const pkgPath = join(worktree, "package.json");
  if (!existsSync(pkgPath)) return {};
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { scripts?: Record<string, unknown> };
    const out: Record<string, string> = {};
    for (const [name, command] of Object.entries(pkg.scripts ?? {})) {
      if (typeof command === "string") out[name] = command;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Collect every job in the package chain: package-producing jobs, all jobs
 * they need transitively, all artifact producer jobs they download from, and
 * local actions and reusable workflows those jobs use. Any unresolved needs
 * or artifact name is an error.
 */
export function collectPackageChain(worktree: string): PackageChain {
  const workflows = workflowMap(worktree);
  const uploaders = addArtifactUploaders(workflows);
  const queue: ChainJobRef[] = [];
  for (const [file, workflow] of workflows) {
    for (const [jobName, job] of Object.entries(workflow.jobs ?? {})) {
      if (jobIsPackageProducer(job)) queue.push({ file, job: jobName });
    }
  }
  const jobs: string[] = [];
  const visited = new Set<string>();
  const localActions = new Set<string>();
  const reusableWorkflows = new Set<string>();
  const queued = new Set(queue.map(ref => `${ref.file}#${ref.job}`));
  const enqueue = (ref: ChainJobRef) => {
    const key = `${ref.file}#${ref.job}`;
    if (!queued.has(key)) {
      queued.add(key);
      queue.push(ref);
    }
  };
  const addLocalAction = (path: string): void => {
    if (localActions.has(path)) return;
    localActionSha256(worktree, path);
    localActions.add(path);
    const actionFiles = walkRelativeFiles(join(worktree, path));
    for (const relativeFile of actionFiles) {
      if (!/\.(?:ya?ml|json|sh|[cm]?[jt]sx?)$/.test(relativeFile)) continue;
      const actionPath = join(worktree, path, relativeFile);
      const text = readFileSync(actionPath, "utf8");
      for (const match of text.matchAll(/uses:\s*["']?(\.\/\.github\/actions\/[^\s"']+)/g)) {
        addLocalAction(normalizeLocalPath(match[1]!));
      }
    }
  };
  const addReusableWorkflow = (path: string): void => {
    if (reusableWorkflows.has(path)) return;
    reusableWorkflowSha256(worktree, path);
    reusableWorkflows.add(path);
  };
  while (queue.length > 0) {
    const ref = queue.shift()!;
    const key = `${ref.file}#${ref.job}`;
    if (visited.has(key)) continue;
    visited.add(key);
    const workflow = workflows.get(ref.file);
    const job = workflow?.jobs?.[ref.job];
    if (!workflow || !job) throw new Error(`package chain job ${ref.file} ${ref.job} cannot be resolved`);
    jobs.push(key);
    const where = `${ref.file} ${ref.job}`;
    for (const need of Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : []) {
      if (!workflow.jobs?.[need]) throw new Error(`${where}: needs ${JSON.stringify(need)} cannot be resolved`);
      enqueue({ file: ref.file, job: need });
    }
    if (job.uses?.startsWith("./.github/workflows/")) addReusableWorkflow(normalizeLocalPath(job.uses));
    for (const step of job.steps ?? []) {
      const uses = String(step.uses ?? "").trim();
      if (uses.startsWith("./.github/actions/")) addLocalAction(normalizeLocalPath(uses));
      else if (uses.startsWith("./.github/workflows/")) addReusableWorkflow(normalizeLocalPath(uses));
      else if (uses.startsWith("actions/download-artifact")) {
        const name = step.with?.name;
        if (typeof name !== "string") throw new Error(`${where}: download-artifact name cannot be resolved`);
        for (const producer of resolveArtifact(name, uploaders, where, ref.file)) enqueue(producer);
      }
      const run = step.run ?? "";
      for (const producer of extractDownloadedArtifacts(run, where, uploaders, ref.file)) enqueue(producer);
      const text = JSON.stringify({ env: step.env, with: step.with, run });
      for (const match of text.matchAll(/needs\.([A-Za-z0-9_-]+)\.outputs\b/g)) {
        const target = match[1]!;
        if (!workflow.jobs?.[target]) throw new Error(`${where}: needs.${target}.outputs cannot be resolved`);
        enqueue({ file: ref.file, job: target });
      }
    }
  }
  return {
    jobs: jobs.sort(),
    localActions: [...localActions].sort(),
    reusableWorkflows: [...reusableWorkflows].sort(),
    warnings: [],
  };
}

export function validatePackageChain(worktree: string, pins: PackageChainPins = PACKAGE_CHAIN_PINS): PackageChain {
  const chain = collectPackageChain(worktree);
  const workflows = workflowMap(worktree);
  const warnings: string[] = [];
  for (const key of Object.keys(pins.jobs)) {
    const hash = key.indexOf("#");
    const file = key.slice(0, hash);
    const job = key.slice(hash + 1);
    if (!workflows.has(file)) continue;
    if (!workflows.get(file)?.jobs?.[job]) {
      warnings.push(`${file.replace(/^\.github\/workflows\//, "")} ${job}: ${PACKAGE_JOB_CHANGED} (job missing)`);
    }
  }
  for (const key of chain.jobs) {
    if (!pins.jobs[key]) warnings.push(`unknown job in package chain: ${key}`);
  }
  for (const action of chain.localActions) {
    const allowed = pins.localActions[action];
    if (!allowed) {
      warnings.push(`unknown local action in package chain: ${action}`);
      continue;
    }
    const actual = localActionSha256(worktree, action);
    if (!allowed.includes(actual)) {
      warnings.push(`local action ${action} changed: ${PACKAGE_JOB_CHANGED} (allowed sha256 ${allowed.join(" | ")}, found ${actual})`);
    }
  }
  for (const reusable of chain.reusableWorkflows) {
    const allowed = pins.reusableWorkflows[reusable];
    if (!allowed) {
      warnings.push(`unknown reusable workflow in package chain: ${reusable}`);
      continue;
    }
    const actual = reusableWorkflowSha256(worktree, reusable);
    if (!allowed.includes(actual)) {
      warnings.push(`reusable workflow ${reusable} changed: ${PACKAGE_JOB_CHANGED} (allowed sha256 ${allowed.join(" | ")}, found ${actual})`);
    }
  }
  for (const key of chain.jobs) {
    const allowed = pins.jobs[key];
    if (!allowed) continue;
    const hash = key.indexOf("#");
    const file = key.slice(0, hash);
    const job = key.slice(hash + 1);
    const actual = hashPackageJob(workflows.get(file)!, job);
    if (!allowed.includes(actual)) {
      warnings.push(`${file.replace(/^\.github\/workflows\//, "")} ${job}: ${PACKAGE_JOB_CHANGED} (allowed sha256 ${allowed.join(" | ")}, found ${actual})`);
    }
  }
  return { ...chain, warnings };
}

function resolveRelativeImport(from: string, specifier: string, worktree: string): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = posix.normalize(posix.join(posix.dirname(from), specifier));
  if (base.startsWith("..")) return null;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}.cjs`, `${base}/index.ts`, `${base}/index.js`];
  for (const candidate of candidates) {
    const full = join(worktree, candidate);
    if (existsSync(full) && lstatSync(full).isFile()) return candidate;
  }
  return null;
}

function buildCoveredScripts(worktree: string, packageScripts: Record<string, string>): { covered: Set<string>; entries: Set<string> } {
  const entries = new Set<string>();
  if (packageScripts.build) collectScriptReferences(packageScripts.build, packageScripts, entries);
  entries.add("scripts/stage-package.ts");
  entries.add("scripts/package-stage.ts");
  entries.add("scripts/package-styles.ts");
  const covered = new Set<string>();
  const queue = [...entries];
  const importPattern = /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["'](\.[^"']+)["']/g;
  while (queue.length > 0) {
    const path = queue.shift()!;
    if (covered.has(path)) continue;
    const full = join(worktree, path);
    if (!existsSync(full) || !lstatSync(full).isFile()) continue;
    covered.add(path);
    if (!/\.(?:[cm]?[jt]sx?)$/.test(path)) continue;
    const text = readFileSync(full, "utf8");
    for (const match of text.matchAll(importPattern)) {
      const resolved = resolveRelativeImport(path, match[1]!, worktree);
      if (resolved && !covered.has(resolved)) queue.push(resolved);
    }
  }
  return { covered, entries };
}

export function collectChainScripts(worktree: string, chain: PackageChain): ChainScripts {
  const packageScripts = packageScriptsOf(worktree);
  const referenced = new Set<string>();
  const workflows = workflowMap(worktree);
  for (const key of chain.jobs) {
    const hash = key.indexOf("#");
    const file = key.slice(0, hash);
    const jobName = key.slice(hash + 1);
    const job = workflows.get(file)?.jobs?.[jobName];
    for (const step of job?.steps ?? []) {
      collectScriptReferences(step.run ?? "", packageScripts, referenced);
    }
  }
  for (const action of chain.localActions) {
    const directory = join(worktree, action);
    for (const file of walkRelativeFiles(directory)) {
      if (!/\.(?:ya?ml|json|sh|[cm]?[jt]sx?)$/.test(file)) continue;
      collectScriptReferences(readFileSync(join(directory, file), "utf8"), packageScripts, referenced);
    }
  }
  for (const reusable of chain.reusableWorkflows) {
    const file = join(worktree, reusable);
    if (existsSync(file)) collectScriptReferences(readFileSync(file, "utf8"), packageScripts, referenced);
  }
  const { covered: coveredAll, entries } = buildCoveredScripts(worktree, packageScripts);
  // Scripts under scripts/ touched by build/stage, plus build/stage entry
  // points wherever they live, are covered by the packed comparison. Other
  // repository scripts called by chain jobs must match between commits.
  const covered = [...coveredAll].filter(path => path.startsWith("scripts/") || entries.has(path)).sort();
  const hashes: Record<string, string> = {};
  for (const path of [...new Set([...referenced, ...covered])].sort()) {
    const full = join(worktree, path);
    if (!existsSync(full) || !lstatSync(full).isFile()) continue;
    hashes[path] = createHash("sha256").update(readFileSync(full)).digest("hex");
  }
  return { hashes, covered };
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
async function assertPublishPackingContract(worktree: string): Promise<{ pipeline: PublishPipeline; chain: PackageChain }> {
  // Chain resolution happens from the workflow files in this worktree:
  // package-producing jobs, transitive needs, artifact producers they download
  // from, local actions and reusable workflows. Missing or unresolvable chain
  // references fail here; static differences come back as warnings.
  const chain = validatePackageChain(worktree);
  const workflow = readWorkflow(worktree, ".github/workflows/publish.yml");
  const tagPipeline = validatePackagingJob(workflow, "verify", false);
  const stablePipeline = validatePackagingJob(workflow, "release-verify", true);
  if (tagPipeline.stageRun !== stablePipeline.stageRun ||
      tagPipeline.manifestRun.trim() !== stablePipeline.manifestRun.trim() ||
      tagPipeline.packCommand !== stablePipeline.packCommand) {
    throw new Error(`publish.yml verify and release-verify packaging steps differ: ${PACKAGE_JOB_CHANGED}`);
  }
  const ciWorkflow = readWorkflow(worktree, ".github/workflows/ci.yml");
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
  return { pipeline: tagPipeline, chain };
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
    const { pipeline, chain } = await assertPublishPackingContract(worktree);
    const chainWarnings = chain.warnings.map(warning => `${commit.slice(0, 12)}: ${warning}`);
    const chainScripts = collectChainScripts(worktree, chain);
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
    return { commit, bytes: Buffer.from(bytes), sha512: sha512(bytes), chainScripts, chainWarnings };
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

type ScriptChanges = { changed: string[]; added: string[]; removed: string[] };

interface Comparison {
  differences: Difference[];
  catalogueSourceCommit: { without: string; withTooling: string } | null;
  packageJsonScripts: ScriptChanges | null;
}

const README_FILE = "package/README.md";
const PACKAGE_JSON_FILE = "package/package.json";
const CATALOGUE_FILE = "package/dist/tokens/catalogue.json";
const SOURCE_COMMIT_PLACEHOLDER = "0".repeat(40);
const UTF8 = new TextDecoder("utf-8", { fatal: true });
const REFUSED_SCRIPT_NAMES = new Set([
  "preinstall",
  "install",
  "postinstall",
  "preprepare",
  "prepare",
  "postprepare",
  "prepublish",
  "prepublishOnly",
  "prepack",
  "postpack",
  "publish",
  "postpublish",
  "dependencies",
]);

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

class StrictJsonError extends Error {}

interface TopLevelSpan {
  start: number;
  end: number;
}

function parseStrictJson(text: string): { value: unknown; topLevelSpans: Map<string, TopLevelSpan> } {
  let index = 0;
  const topLevelSpans = new Map<string, TopLevelSpan>();
  const fail = (message: string): never => {
    throw new StrictJsonError(`${message} at offset ${index}`);
  };
  const skipWhitespace = (): void => {
    while (index < text.length) {
      const code = text.charCodeAt(index);
      if (code === 0x20 || code === 0x0a || code === 0x0d || code === 0x09) index++;
      else break;
    }
  };
  const parseString = (): string => {
    if (text[index] !== '"') fail("expected string");
    const start = index;
    index++;
    while (index < text.length) {
      const code = text.charCodeAt(index);
      if (code === 0x22) {
        index++;
        const raw = text.slice(start, index);
        try {
          return JSON.parse(raw) as string;
        } catch {
          return fail("invalid string");
        }
      }
      if (code === 0x5c) {
        index++;
        if (index >= text.length) fail("unterminated string");
        index++;
        continue;
      }
      if (code < 0x20) fail("control character in string");
      index++;
    }
    return fail("unterminated string");
  };
  const parseNumber = (): number => {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(index));
    if (!match) fail("invalid number");
    index += match![0].length;
    try {
      return JSON.parse(match![0]) as number;
    } catch {
      return fail("invalid number");
    }
  };
  function parseObject(depth: number): Record<string, unknown> {
    if (text[index] !== "{") fail("expected object");
    index++;
    skipWhitespace();
    const object = Object.create(null) as Record<string, unknown>;
    if (text[index] === "}") {
      index++;
      return object;
    }
    const keys = new Set<string>();
    for (;;) {
      skipWhitespace();
      if (text[index] !== '"') fail("expected object key");
      const key = parseString();
      if (keys.has(key)) throw new StrictJsonError(`duplicate JSON key ${JSON.stringify(key)} at offset ${index}`);
      keys.add(key);
      skipWhitespace();
      if (text[index] !== ":") fail("expected ':'");
      index++;
      skipWhitespace();
      const start = index;
      const value = parseValue(depth + 1);
      if (depth === 0) topLevelSpans.set(key, { start, end: index });
      object[key] = value;
      skipWhitespace();
      if (text[index] === ",") {
        index++;
        continue;
      }
      if (text[index] === "}") {
        index++;
        return object;
      }
      fail("expected ',' or '}'");
    }
  }
  function parseArray(depth: number): unknown[] {
    if (text[index] !== "[") fail("expected array");
    index++;
    skipWhitespace();
    const array: unknown[] = [];
    if (text[index] === "]") {
      index++;
      return array;
    }
    for (;;) {
      array.push(parseValue(depth + 1));
      skipWhitespace();
      if (text[index] === ",") {
        index++;
        continue;
      }
      if (text[index] === "]") {
        index++;
        return array;
      }
      fail("expected ',' or ']'");
    }
  }
  function parseValue(depth: number): unknown {
    skipWhitespace();
    if (index >= text.length) fail("unexpected end of JSON");
    const character = text[index]!;
    if (character === '"') return parseString();
    if (character === "{") return parseObject(depth);
    if (character === "[") return parseArray(depth);
    if (character === "-" || (character >= "0" && character <= "9")) return parseNumber();
    if (text.startsWith("true", index)) {
      index += 4;
      return true;
    }
    if (text.startsWith("false", index)) {
      index += 5;
      return false;
    }
    if (text.startsWith("null", index)) {
      index += 4;
      return null;
    }
    return fail(`unexpected token ${JSON.stringify(character)}`);
  }
  const value = parseValue(0);
  skipWhitespace();
  if (index !== text.length) fail("trailing data");
  return { value, topLevelSpans };
}

function jsonCanonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(jsonCanonical).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${jsonCanonical(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parsePackageJson(bytes: Buffer, side: string):
  | { ok: true; text: string; value: Record<string, unknown>; scripts: { value: unknown; start: number; end: number } | null }
  | { ok: false; detail: string } {
  let text: string;
  try {
    text = UTF8.decode(bytes);
  } catch {
    return { ok: false, detail: `${side} is not valid UTF-8` };
  }
  let parsed: { value: unknown; topLevelSpans: Map<string, TopLevelSpan> };
  try {
    parsed = parseStrictJson(text);
  } catch (error) {
    return { ok: false, detail: `${side} ${errorMessage(error)}` };
  }
  if (!isJsonObject(parsed.value)) return { ok: false, detail: `${side} is not a JSON object` };
  const span = parsed.topLevelSpans.get("scripts");
  return {
    ok: true,
    text,
    value: parsed.value,
    scripts: span ? { value: parsed.value.scripts, start: span.start, end: span.end } : null,
  };
}

function analyzePackageJson(leftBytes: Buffer, rightBytes: Buffer):
  | { ok: true; scripts: ScriptChanges }
  | { ok: false; detail: string } {
  const left = parsePackageJson(leftBytes, "without-tooling");
  if (left.ok === false) return { ok: false, detail: left.detail };
  const right = parsePackageJson(rightBytes, "with-tooling");
  if (right.ok === false) return { ok: false, detail: right.detail };
  const keys = [...new Set([...Object.keys(left.value), ...Object.keys(right.value)])]
    .filter(key => key !== "scripts")
    .sort();
  const differingFields = keys.filter(key =>
    !Object.prototype.hasOwnProperty.call(left.value, key) ||
    !Object.prototype.hasOwnProperty.call(right.value, key) ||
    jsonCanonical(left.value[key]) !== jsonCanonical(right.value[key]));
  if (differingFields.length > 0) {
    return { ok: false, detail: `top-level fields other than scripts differ (${differingFields.join(", ")})` };
  }
  if (!left.scripts || !right.scripts) {
    if (left.scripts || right.scripts) return { ok: false, detail: "the top-level scripts object is missing on one side" };
    if (!leftBytes.equals(rightBytes)) {
      return { ok: false, detail: `bytes differ outside the top-level scripts object (${firstDifference(leftBytes, rightBytes)})` };
    }
    return { ok: true, scripts: { changed: [], added: [], removed: [] } };
  }
  const normalizeOuter = (bytes: Buffer, text: string, scripts: { start: number; end: number }): Buffer => Buffer.concat([
    bytes.subarray(0, Buffer.byteLength(text.slice(0, scripts.start), "utf8")),
    Buffer.from("<scripts>", "ascii"),
    bytes.subarray(Buffer.byteLength(text.slice(0, scripts.end), "utf8")),
  ]);
  const leftOuter = normalizeOuter(leftBytes, left.text, left.scripts);
  const rightOuter = normalizeOuter(rightBytes, right.text, right.scripts);
  if (!leftOuter.equals(rightOuter)) {
    return {
      ok: false,
      detail: `bytes outside the top-level scripts object differ (${firstDifference(leftOuter, rightOuter)})`,
    };
  }
  if (!isJsonObject(left.scripts.value) || !isJsonObject(right.scripts.value)) {
    return { ok: false, detail: "the top-level scripts value is not an object on one side" };
  }
  const leftScripts = left.scripts.value;
  const rightScripts = right.scripts.value;
  const leftNames = new Set(Object.keys(leftScripts));
  const rightNames = new Set(Object.keys(rightScripts));
  const added = [...rightNames].filter(name => !leftNames.has(name)).sort();
  const removed = [...leftNames].filter(name => !rightNames.has(name)).sort();
  const changed = [...leftNames].filter(name => rightNames.has(name) && jsonCanonical(leftScripts[name]) !== jsonCanonical(rightScripts[name])).sort();
  for (const name of REFUSED_SCRIPT_NAMES) {
    const action = added.includes(name) ? "added" : removed.includes(name) ? "removed" : changed.includes(name) ? "changed" : null;
    if (action) return { ok: false, detail: `refused lifecycle/dependency script ${JSON.stringify(name)} ${action}` };
  }
  return { ok: true, scripts: { changed, added, removed } };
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
      if (path === README_FILE || path === PACKAGE_JSON_FILE) {
        // README and package.json content (and the size that follows) may
        // differ; type, mode, owner, mtime and every other header field still
        // compare, and the recorded size must match the extracted content.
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
    let packageJsonScripts: ScriptChanges | null = null;
    let catalogueSourceCommit: { without: string; withTooling: string } | null = null;
    const leftCatalogue = join(left, CATALOGUE_FILE);
    const rightCatalogue = join(right, CATALOGUE_FILE);
    if (existsSync(leftCatalogue) && existsSync(rightCatalogue)) {
      const leftBytes = readFileSync(leftCatalogue);
      const rightBytes = readFileSync(rightCatalogue);
      const leftCheck = checkCatalogueSourceCommit(leftBytes, without.commit);
      const rightCheck = checkCatalogueSourceCommit(rightBytes, withTooling.commit);
      if (leftCheck.ok === false || rightCheck.ok === false) {
        const reasons: string[] = [];
        if (leftCheck.ok === false) reasons.push(`without-tooling ${leftCheck.detail}`);
        if (rightCheck.ok === false) reasons.push(`with-tooling ${rightCheck.detail}`);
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
      if (file === PACKAGE_JSON_FILE) {
        const analysis = analyzePackageJson(a, b);
        if (analysis.ok === false) {
          add({ file, kind: "changed", detail: `${file}: ${analysis.detail}` });
        } else if (!a.equals(b)) {
          packageJsonScripts = analysis.scripts;
        }
        continue;
      }
      if (!a.equals(b)) {
        add({ file, kind: "changed", detail: `${file}: ${firstDifference(a, b)}` });
      }
    }
    return { differences, catalogueSourceCommit, packageJsonScripts };
  } finally {
    rmSync(left, { recursive: true, force: true });
    rmSync(right, { recursive: true, force: true });
  }
}

function auditChainScripts(without: BuiltPackage, withTooling: BuiltPackage): {
  changed: { path: string; covered: boolean }[];
  summary: string;
} {
  const paths = [...new Set([
    ...Object.keys(without.chainScripts.hashes),
    ...Object.keys(withTooling.chainScripts.hashes),
    ...without.chainScripts.covered,
    ...withTooling.chainScripts.covered,
  ])].sort();
  const covered = new Set([...without.chainScripts.covered, ...withTooling.chainScripts.covered]);
  const changed: { path: string; covered: boolean }[] = [];
  const descriptions: string[] = [];
  for (const path of paths) {
    const isChanged = (without.chainScripts.hashes[path] ?? null) !== (withTooling.chainScripts.hashes[path] ?? null);
    const isCovered = covered.has(path);
    if (isChanged) changed.push({ path, covered: isCovered });
    descriptions.push(`${path} [${isCovered ? "covered by packed comparison" : "must match between commits"}]`);
  }
  return { changed, summary: descriptions.join(", ") };
}

type CliMode =
  | { kind: "build"; withoutArg: string; withArg: string }
  | { kind: "given"; withoutArg: string; withArg: string; withoutTgz: string; withTgz: string };

function usage(): never {
  console.error(
    "usage: bun scripts/release/check-package-neutral.ts <without-commit> <with-tooling-commit>\n" +
    "       bun scripts/release/check-package-neutral.ts --tgz <without.tgz> <with.tgz> --commits <without-commit> <with-commit>\n" +
    "       bun scripts/release/check-package-neutral.ts --without-tgz <path> --with-tgz <path> --without-commit <rev> --with-commit <rev>",
  );
  process.exit(1);
}

function parseCli(argv: readonly string[]): CliMode {
  if (argv.length === 2 && !argv.some(arg => arg.startsWith("--"))) {
    return { kind: "build", withoutArg: argv[0]!, withArg: argv[1]! };
  }
  let withoutTgz: string | undefined;
  let withTgz: string | undefined;
  let withoutCommit: string | undefined;
  let withCommit: string | undefined;
  const takeValue = (index: number, inline: string | undefined): [string, number] => {
    if (inline !== undefined) {
      if (!inline) usage();
      return [inline, index];
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) usage();
    return [value, index + 1];
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    const equal = arg.indexOf("=");
    const name = equal >= 0 ? arg.slice(0, equal) : arg;
    const inline = equal >= 0 ? arg.slice(equal + 1) : undefined;
    switch (name) {
      case "--without-tgz":
      case "--tgz-without":
      case "--without": {
        [withoutTgz, index] = takeValue(index, inline);
        break;
      }
      case "--with-tgz":
      case "--tgz-with":
      case "--with": {
        [withTgz, index] = takeValue(index, inline);
        break;
      }
      case "--without-commit": {
        [withoutCommit, index] = takeValue(index, inline);
        break;
      }
      case "--with-commit": {
        [withCommit, index] = takeValue(index, inline);
        break;
      }
      case "--tgz": {
        if (inline !== undefined) usage();
        const first = argv[index + 1];
        const second = argv[index + 2];
        if (!first || !second || first.startsWith("--") || second.startsWith("--")) usage();
        withoutTgz = first;
        withTgz = second;
        const third = argv[index + 3];
        const fourth = argv[index + 4];
        if (third && fourth && !third.startsWith("--") && !fourth.startsWith("--") && !withoutCommit && !withCommit) {
          withoutCommit = third;
          withCommit = fourth;
          index += 4;
        } else {
          index += 2;
        }
        break;
      }
      case "--commits": {
        if (inline !== undefined) usage();
        const first = argv[index + 1];
        const second = argv[index + 2];
        if (!first || !second || first.startsWith("--") || second.startsWith("--")) usage();
        withoutCommit = first;
        withCommit = second;
        index += 2;
        break;
      }
      default:
        usage();
    }
  }
  if (!withoutTgz || !withTgz || !withoutCommit || !withCommit) usage();
  return { kind: "given", withoutArg: withoutCommit, withArg: withCommit, withoutTgz, withTgz };
}

function givenPackage(commit: string, filePath: string): BuiltPackage {
  const full = resolve(process.cwd(), filePath);
  if (!existsSync(full) || !lstatSync(full).isFile()) throw new Error(`tarball ${filePath} is missing or not a file`);
  const bytes = readFileSync(full);
  if (bytes.length === 0) throw new Error(`empty tarball ${filePath}`);
  return {
    commit,
    bytes,
    sha512: sha512(bytes),
    chainScripts: { hashes: {}, covered: [] },
    chainWarnings: [],
  };
}

function printScriptChanges(changes: ScriptChanges): void {
  const list = (names: readonly string[]): string => names.length > 0 ? names.join(", ") : "(none)";
  console.log(
    `package.json scripts: changed [${list(changes.changed)}]; added [${list(changes.added)}]; removed [${list(changes.removed)}]`,
  );
}

async function main(): Promise<void> {
  const cli = parseCli(process.argv.slice(2));
  const repo = git(["rev-parse", "--show-toplevel"], process.cwd());
  const withoutCommit = resolveCommit(repo, cli.withoutArg);
  const withCommit = resolveCommit(repo, cli.withArg);
  if (withoutCommit === withCommit) throw new Error(`identical input commits: ${withoutCommit}`);
  let without: BuiltPackage;
  let withTooling: BuiltPackage;
  let scriptSummary: string | null = null;
  if (cli.kind === "build") {
    without = await buildPackage(withoutCommit, repo);
    withTooling = await buildPackage(withCommit, repo);
    const scriptAudit = auditChainScripts(without, withTooling);
    scriptSummary = `package neutral: chain scripts: ${scriptAudit.summary || "none"}`;
    const staticWarnings = [...new Set([...without.chainWarnings, ...withTooling.chainWarnings])];
    const scriptWarnings = scriptAudit.changed.map(entry =>
      `changed script ${entry.path} [${entry.covered ? "covered by packed comparison" : "must match between commits"}]`);
    const warnings = [...staticWarnings, ...scriptWarnings];
    if (warnings.length > 0) {
      console.error(`package neutral: warning: a person must read these: ${warnings.join("; ")}`);
    }
  } else {
    without = givenPackage(withoutCommit, cli.withoutTgz);
    withTooling = givenPackage(withCommit, cli.withTgz);
  }
  const emitScriptSummary = (): void => {
    if (scriptSummary !== null) console.log(scriptSummary);
  };
  const { differences, catalogueSourceCommit, packageJsonScripts } = compareTarballs(without, withTooling);
  const sameTarball = without.sha512 === withTooling.sha512;
  const suffix = catalogueSourceCommit
    ? `; dist/tokens/catalogue.json sourceCommit differs (${catalogueSourceCommit.without} -> ${catalogueSourceCommit.withTooling})`
    : "";
  const readmeDifference = differences.length === 1 &&
    differences[0]!.kind === "changed" &&
    differences[0]!.file === README_FILE &&
    differences[0]!.detail.startsWith(`${README_FILE}: byte `)
    ? differences[0]!
    : null;
  const scriptsChanged = packageJsonScripts !== null;
  if (differences.length === 0 && !scriptsChanged && sameTarball) {
    console.log(`package neutral: identical (${withoutCommit.slice(0, 12)} and ${withCommit.slice(0, 12)} have the same tarball sha512 ${without.sha512})`);
    emitScriptSummary();
    return;
  }
  if (differences.length === 0 && !scriptsChanged && catalogueSourceCommit) {
    console.log(`package neutral: sourceCommit only (${withoutCommit.slice(0, 12)} vs ${withCommit.slice(0, 12)})${suffix}`);
    console.log(`without-tooling sha512: ${without.sha512}`);
    console.log(`with-tooling sha512:    ${withTooling.sha512}`);
    emitScriptSummary();
    return;
  }
  if (differences.length === 0 || readmeDifference !== null) {
    const labels: string[] = [];
    if (readmeDifference) labels.push("README.md");
    if (scriptsChanged) labels.push("package.json scripts");
    if (labels.length > 0) {
      console.log(`package neutral: ${labels.join(" and ")} only (${withoutCommit.slice(0, 12)} vs ${withCommit.slice(0, 12)})${suffix}`);
      console.log(`without-tooling sha512: ${without.sha512}`);
      console.log(`with-tooling sha512:    ${withTooling.sha512}`);
      if (readmeDifference) console.log(readmeDifference.detail);
      if (packageJsonScripts) printScriptChanges(packageJsonScripts);
      emitScriptSummary();
      return;
    }
  }
  console.error(`package neutral: FAILED (${withoutCommit.slice(0, 12)} vs ${withCommit.slice(0, 12)})${suffix}`);
  console.error(`without-tooling sha512: ${without.sha512}`);
  console.error(`with-tooling sha512:    ${withTooling.sha512}`);
  if (differences.length === 0) console.error("tarball bytes differ, but every unpacked file is identical (archive metadata differs)");
  else for (const difference of differences) console.error(difference.detail);
  if (scriptSummary !== null) console.error(scriptSummary);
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
