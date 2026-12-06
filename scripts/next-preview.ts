import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { verifyPreviewEnvironment } from "./main-ci-proof";

export const commit = /^[0-9a-f]{40}$/;
const coreVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const previewVersion = /^(\d+\.\d+\.\d+)-next\.(0|[1-9]\d*)$/;
const hour = 60 * 60 * 1000;
const passLength = 55 * 60 * 1000;
const registry = "https://registry.npmjs.org";
const workflowPath = ".github/workflows/publish.yml";
const predicateType = "https://slsa.dev/provenance/v1";

type Tags = { latest: string; next?: string };
type Dist = { tarball: string; integrity: string; attestations?: { url: string } };
type Packument = { "dist-tags": Tags; versions: Record<string, { dist: Dist }>; time: Record<string, string> };
type Baseline = { version: string; sha?: string; integrity: string; fingerprint: string };
type Plan = { sha: string; name: string; base: string; fingerprint: string; baseline: Baseline };
type Receipt = { sha: string; version: string; integrity: string; fingerprint: string };

export function matchesDispatch(ref: string, expected: string, event: string, checkout: string): boolean {
  return ref === "refs/heads/next" && commit.test(expected) && expected === event && expected === checkout;
}

export function remainingTime(started: number, now = Date.now()): number {
  assert(Number.isSafeInteger(started) && started > 0 && started <= now, "Invalid preview dispatch time");
  return Math.max(0, started + passLength - now);
}

export function inferBase(stable: string, added: boolean): string {
  const match = coreVersion.exec(stable);
  assert(match, "A reachable stable release tag is required");
  const [major, minor, patch] = match.slice(1).map(BigInt);
  return added ? `${major}.${minor + 1n}.0` : `${major}.${minor}.${patch + 1n}`;
}

export function allocateVersion(base: string, tags: Tags, versions: string[], compare: (a: string, b: string) => number) {
  assert(coreVersion.test(base) && coreVersion.test(tags.latest), "Invalid stable base or latest tag");
  const floor = tags.next?.split(/[-+]/, 1)[0];
  if (floor && compare(floor, base) > 0) base = floor;
  let next = 0n;
  for (const version of versions) {
    const match = previewVersion.exec(version);
    if (match?.[1] !== base) continue;
    const number = BigInt(match[2]) + 1n;
    if (number > next) next = number;
  }
  const version = `${base}-next.${next}`;
  if (compare(version, tags.latest) <= 0 || (tags.next && compare(version, tags.next) <= 0)) {
    return { version, reason: "Version would not advance both npm tags" };
  }
  return { version };
}

function history(pack: Packument) {
  return Object.keys(pack.versions).filter(version => previewVersion.test(version)).map(version => {
    const time = Date.parse(pack.time[version]);
    assert(Number.isFinite(time), `Missing npm publication time for ${version}`);
    return { version, time };
  }).sort((a, b) => b.time - a.time);
}

export function baselineVersion(pack: Packument): string {
  const { latest, next } = pack["dist-tags"];
  return next && previewVersion.test(next) ? next : (history(pack)[0]?.version ?? latest);
}

export function cadence(pack: Packument, now: Date, force: boolean, compare: (a: string, b: string) => number): string | undefined {
  if (compare(pack["dist-tags"].latest, "3.17.3") < 0) return "Live previews start after 3.17.3 ships";
  if (now.getUTCHours() >= 2 && now.getUTCHours() < 5) return "Preview quiet hours are 02:00–05:00 UTC";
  const published = history(pack);
  const today = now.toISOString().slice(0, 10);
  if (published.filter(entry => new Date(entry.time).toISOString().startsWith(today)).length >= 3) {
    return "Three previews already shipped today (UTC)";
  }
  if (published[0] && !force && now.getTime() - published[0].time < 4 * hour) {
    return "The last preview shipped less than four hours ago";
  }
}

const cataloguePath = "dist/tokens/catalogue.json";
const styleBanner = /^\/\*! ([\w@/-]+) v\d+\.\d+\.\d+(?:-[\w.-]+)? \| MIT \*\//;

export function stampPreviewFile(path: string, text: string, version?: string): string {
  if (path === cataloguePath && version !== undefined) {
    return text.replace(/^( +"packageVersion": )"[^"]+"/m, `$1"${version}"`);
  }
  if (path.startsWith("dist/") && path.endsWith(".css")) {
    return text.replace(styleBanner, version ? `/*! $1 v${version} | MIT */` : "/*! $1 | MIT */");
  }
  return text;
}

export function payloadFingerprint(files: Iterable<readonly [string, Uint8Array]>): string {
  const entries = Array.from(files, ([path, data]) => {
    let content = Buffer.from(data);
    if (path === "package.json" || path === cataloguePath) {
      const json = JSON.parse(content.toString()) as Record<string, unknown>;
      if (path === "package.json") {
        delete json.version;
        delete json.gitHead;
      } else {
        delete json.packageVersion;
        delete json.sourceCommit;
      }
      content = Buffer.from(JSON.stringify(json));
    } else if (path.startsWith("dist/") && path.endsWith(".css")) {
      content = Buffer.from(stampPreviewFile(path, content.toString()));
    }
    return [path, createHash("sha256").update(content).digest("hex")];
  }).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return createHash("sha256").update(JSON.stringify(entries)).digest("hex");
}

type Bundle = { dsseEnvelope: { payload: string; payloadType: string } };
type VerifyBundle = (bundle: Bundle, identity: string) => Promise<void>;
export async function provenanceCommit(
  bundle: Bundle, name: string, version: string, digest: string, repository: string, verify: VerifyBundle,
): Promise<string> {
  const ref = `refs/tags/v${version}`;
  const repo = `https://github.com/${repository}`;
  assert(bundle.dsseEnvelope.payloadType === "application/vnd.in-toto+json", "Unexpected npm provenance envelope");
  const statement = JSON.parse(Buffer.from(bundle.dsseEnvelope.payload, "base64").toString()) as {
    _type: string;
    predicateType: string;
    subject: { name: string; digest: { sha512?: string } }[];
    predicate: { buildDefinition: {
      buildType: string;
      externalParameters: { workflow: { path: string; repository: string; ref: string } };
      resolvedDependencies: { uri: string; digest: { gitCommit?: string } }[];
    } };
  };
  assert(statement._type === "https://in-toto.io/Statement/v1" && statement.predicateType === predicateType,
    "Unexpected npm provenance statement");
  assert(statement.subject.length === 1 && statement.subject[0].name === `pkg:npm/${name}@${version}` &&
    statement.subject[0].digest.sha512 === digest, "Provenance does not identify this package tarball");
  const definition = statement.predicate.buildDefinition;
  const workflow = definition.externalParameters.workflow;
  assert(definition.buildType === "https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1" &&
    workflow.repository === repo && workflow.path === workflowPath &&
    (workflow.ref === ref || workflow.ref === "refs/heads/next"), "Unexpected npm provenance workflow identity");
  await verify(bundle, `${repo}/${workflowPath}@${workflow.ref}`);
  const dependencies = definition.resolvedDependencies.filter(entry => entry.uri === `git+${repo}@${workflow.ref}`);
  const sha = dependencies[0]?.digest.gitCommit;
  assert(dependencies.length === 1 && sha && commit.test(sha), "No unique source SHA in npm provenance");
  return sha;
}

export const sameAttempt = (attempt: Receipt, previous: Baseline): boolean =>
  attempt.version === previous.version && attempt.sha === previous.sha && attempt.integrity === previous.integrity &&
  attempt.fingerprint === previous.fingerprint;

type TarEntry = NodeJS.ReadableStream & { path: string; type: string };
type NpmTools = {
  compare: (a: string, b: string) => number;
  verify: VerifyBundle;
  list: (options: { file: string; strict: true; onReadEntry: (entry: TarEntry) => void }) => Promise<void>;
  extract: (options: { file: string; cwd: string; strip: number; strict: true }) => Promise<void>;
};

async function tarFingerprint(path: string, npm: NpmTools): Promise<string> {
  const files = new Map<string, Buffer>();
  const entries: Promise<void>[] = [];
  let problem: string | undefined;
  await npm.list({ file: path, strict: true, onReadEntry(entry) {
    const name = entry.path.slice("package/".length);
    if (entry.type !== "File" || !entry.path.startsWith("package/") ||
      name.split("/").some(part => !part || part === "." || part === "..") || name.includes("\\")) {
      problem = `Unexpected npm archive member ${entry.path}`;
      entry.resume();
      return;
    }
    if (files.has(name)) problem = `Duplicate npm archive member ${entry.path}`;
    files.set(name, Buffer.alloc(0));
    entries.push(new Promise((done, reject) => {
      const chunks: Buffer[] = [];
      entry.on("data", (chunk: Buffer) => chunks.push(chunk));
      entry.on("error", reject);
      entry.on("end", () => { files.set(name, Buffer.concat(chunks)); done(); });
    }));
  } });
  await Promise.all(entries);
  assert(!problem && files.has("package.json"), problem ?? "No package.json in npm tarball");
  return payloadFingerprint(files);
}

async function run(args: string[], timeout: () => number, cwd?: string) {
  const ms = timeout();
  assert(ms > 0, "Preview pass expired");
  const child = Bun.spawn(args, { cwd, stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(ms) });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  return { stdout: stdout.trim(), stderr: stderr.trim(), code };
}

async function checked(args: string[], timeout: () => number, cwd?: string): Promise<string> {
  const result = await run(args, timeout, cwd);
  assert.equal(result.code, 0, `${args[0]} failed: ${result.stderr}`);
  return result.stdout;
}

async function npmTools(timeout: () => number): Promise<NpmTools> {
  const root = await checked(["npm", "root", "-g"], timeout);
  const requireNpm = createRequire(join(root, "npm/package.json"));
  const semver = requireNpm("semver") as { compare: NpmTools["compare"] };
  const tar = requireNpm("tar") as { t: NpmTools["list"]; x: NpmTools["extract"] };
  const sigstore = requireNpm("sigstore") as {
    verify(bundle: Bundle, policy: {
      certificateIssuer: string; certificateIdentityURI: string; timeout: number; retry: number;
    }): Promise<void>;
  };
  return {
    compare: semver.compare, list: tar.t, extract: tar.x,
    verify: (bundle, identity) => sigstore.verify(bundle, {
      certificateIssuer: "https://token.actions.githubusercontent.com", certificateIdentityURI: identity,
      timeout: Math.max(1, Math.min(20_000, timeout())), retry: 0,
    }),
  };
}

function registryReader(timeout: () => number) {
  return async (url: string) => {
    assert.equal(new URL(url).origin, registry, "Unexpected npm registry origin");
    const ms = timeout();
    assert(ms > 0, "Preview pass expired");
    const response = await fetch(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(Math.min(ms, 30_000)) });
    assert(response.ok, `npm registry returned HTTP ${response.status} for ${url}`);
    return response;
  };
}

export async function registryBaseline(
  pack: Packument, version: string, name: string, repository: string, path: string,
  read: ReturnType<typeof registryReader>, npm: NpmTools,
): Promise<Baseline> {
  const dist = pack.versions[version]?.dist;
  assert(dist && dist.integrity && dist.tarball, `No tarball metadata for ${name}@${version}`);
  const archive = await (await read(dist.tarball)).arrayBuffer();
  const sha512 = createHash("sha512").update(Buffer.from(archive)).digest();
  assert.equal(dist.integrity, `sha512-${sha512.toString("base64")}`, "npm tarball integrity mismatch");
  let sha: string | undefined;
  if (previewVersion.test(version)) {
    assert(dist.attestations?.url, `Missing npm provenance for ${name}@${version}`);
    const data = await (await read(dist.attestations.url)).json() as {
      attestations: { predicateType: string; bundle: Bundle }[];
    };
    const attestations = data.attestations.filter(entry => entry.predicateType === predicateType);
    assert(attestations.length === 1, `No unique SLSA attestation for ${name}@${version}`);
    sha = await provenanceCommit(attestations[0].bundle, name, version, sha512.toString("hex"), repository, npm.verify);
  }
  await Bun.write(path, archive);
  return { version, sha, integrity: dist.integrity, fingerprint: await tarFingerprint(path, npm) };
}

export function supersession(sha: string, fingerprint: string, baseline: Baseline, isAncestor: (a: string, b: string) => boolean) {
  if (sha === baseline.sha) return "This revision is already on npm";
  if (baseline.sha && isAncestor(sha, baseline.sha)) return "A descendant of this revision is already on npm";
  if (fingerprint === baseline.fingerprint) return "The packed payload has not changed";
}

function git(args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe" });
  assert.equal(result.exitCode, 0, result.stderr.toString().trim());
  return result.stdout.toString().trim();
}

function isAncestor(older: string, newer: string): boolean {
  const result = Bun.spawnSync(["git", "merge-base", "--is-ancestor", older, newer], { stderr: "pipe" });
  assert(result.exitCode === 0 || result.exitCode === 1, result.stderr.toString().trim());
  return result.exitCode === 0;
}

function sourceBase(sha: string): string {
  const stable = git(["describe", "--tags", "--match", "v[0-9]*", "--exclude", "*-*", "--abbrev=0", sha]);
  const fragments = git(["diff", "--diff-filter=AM", "--name-only", "-z", stable, sha, "--", ".changes"])
    .split("\0").filter(path => path.endsWith(".md"));
  const added = fragments.some(path => /^Section: Added\r?\n/.test(git(["show", `${sha}:${path}`])));
  return inferBase(stable.slice(1), added);
}

async function outputs(fields: Record<string, string>) {
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, Object.entries(fields).map(([key, value]) => `${key}=${value}\n`).join(""));
  }
}

async function manifestName(path: string): Promise<string> {
  const { name } = await Bun.file(path).json() as { name?: string };
  assert(name && /^[a-z0-9][a-z0-9._-]*$/.test(name), "Expected an unscoped npm package name");
  return name;
}

async function checkTarball(archive: string, expected: Receipt, npm: NpmTools) {
  const integrity = createHash("sha512").update(await readFile(archive)).digest("base64");
  assert.equal(`sha512-${integrity}`, expected.integrity, "Prepared tarball differs from the attempt receipt");
  assert.equal(await tarFingerprint(archive, npm), expected.fingerprint, "Prepared tarball differs from the verified payload");
}

async function packAttempt(
  tarball: string, staging: string, prepared: string, plan: Plan, version: string, timeout: () => number, npm: NpmTools,
): Promise<Receipt> {
  await npm.extract({ file: tarball, cwd: staging, strip: 1, strict: true });
  await checked(["npm", "version", version, "--no-git-tag-version", "--ignore-scripts"], timeout, staging);
  const files = [cataloguePath];
  for await (const path of new Bun.Glob("dist/**/*.css").scan(staging)) files.push(path);
  for (const path of files) {
    const file = Bun.file(join(staging, path));
    const document = await file.text();
    const stamped = stampPreviewFile(path, document, version);
    if (stamped !== document) await Bun.write(file, stamped);
  }
  const catalogue = await Bun.file(join(staging, cataloguePath)).json() as { packageVersion: string; sourceCommit: string };
  assert(catalogue.packageVersion === version && catalogue.sourceCommit === plan.sha,
    "The staged token catalogue does not identify this preview");
  const [packed] = JSON.parse(await checked(["npm", "pack", "--ignore-scripts", "--json"], timeout, staging)) as {
    filename: string; integrity: string;
  }[];
  assert.equal(packed.filename, `${plan.name}-${version}.tgz`);
  const receipt: Receipt = { sha: plan.sha, version, integrity: packed.integrity, fingerprint: plan.fingerprint };
  await Bun.write(prepared, Bun.file(join(staging, packed.filename)));
  await checkTarball(prepared, receipt, npm);
  return receipt;
}

export function npmVersionList(raw: unknown): string[] {
  const versions = typeof raw === "string" ? [raw] : raw;
  assert(Array.isArray(versions) && versions.every(version => typeof version === "string"), "Invalid npm versions response");
  return versions;
}

async function main(mode: string, directory: string) {
  const env = process.env;
  const sha = env.PREVIEW_SHA ?? "";
  const repository = env.GITHUB_REPOSITORY ?? "";
  const timeout = () => remainingTime(Number(env.PREVIEW_STARTED));
  assert(commit.test(sha) && /^[\w.-]+\/[\w.-]+$/.test(repository) && timeout() > 0, "Invalid or expired preview pass");
  const checkout = git(["rev-parse", "HEAD"]);
  if (env.GITHUB_ACTIONS === "true") {
    assert(matchesDispatch(env.GITHUB_REF ?? "", sha, env.GITHUB_SHA ?? "", checkout), "Preview checkout does not match dispatch");
  } else {
    assert.equal(checkout, sha, "Preview checkout does not match the candidate");
  }
  const work = resolve(directory);
  const npm = await npmTools(timeout);
  const read = registryReader(timeout);
  const temporary = await mkdtemp(join(tmpdir(), "material-preview-"));
  const tarball = join(work, "candidate.tgz");
  const planPath = join(work, "plan.json");
  const attemptPath = join(work, "attempt.json");
  const prepared = join(work, "publish.tgz");
  const storedPlan = mode === "plan" ? undefined : await Bun.file(planPath).json() as Plan;
  const name = await manifestName("package.json");
  const packument = async () => await (await read(`${registry}/${name}`)).json() as Packument;
  const baseline = (pack: Packument, version = baselineVersion(pack)) =>
    registryBaseline(pack, version, name, repository, join(temporary, "baseline.tgz"), read, npm);
  const versions = async (): Promise<string[]> => {
    const raw: unknown = JSON.parse(await checked(["npm", "view", name, "versions", "--json", "--prefer-online", "--fetch-retries=0", "--registry", registry], timeout));
    return npmVersionList(raw);
  };
  const emitPublished = (version: string) => outputs({ version });
  try {
    const pack = await packument();
    if (mode === "plan") {
      const previous = await baseline(pack);
      const base = sourceBase(sha);
      const fingerprint = await tarFingerprint(tarball, npm);
      const version = allocateVersion(base, pack["dist-tags"], await versions(), npm.compare);
      const reason = supersession(sha, fingerprint, previous, isAncestor) ?? version.reason
        ?? cadence(pack, new Date(), env.PREVIEW_FORCE === "true", npm.compare);
      const plan: Plan = { sha, name, base, fingerprint, baseline: previous };
      await Bun.write(planPath, JSON.stringify(plan, null, 2));
      console.log(`Baseline ${name}@${previous.version} (${previous.sha ?? "stable release"}, ${previous.integrity})`);
      console.log(`Version considered: ${name}@${version.version}. ${reason ?? "The packed payload changed; full CI is required."}`);
      if (env.PREVIEW_NPM_DRY_RUN === "true" && !version.reason) {
        const archive = join(temporary, "dry-run.tgz");
        await packAttempt(tarball, temporary, archive, plan, version.version, timeout, npm);
        const result = await checked(["npm", "publish", archive, "--dry-run", "--ignore-scripts",
          "--tag", "next", "--fetch-retries=0", "--registry", registry], timeout, temporary);
        console.log(`npm publish --dry-run: ${result}`);
      }
      await outputs({ changed: String(!reason) });
      return;
    }
    assert(storedPlan && storedPlan.sha === sha && storedPlan.name === name, "Preview plan is not for this candidate");
    assert(isAncestor(sha, "refs/remotes/origin/next"), "Preview commit is no longer on next");
    if (mode === "prepare") {
      assert.equal(await tarFingerprint(tarball, npm), storedPlan.fingerprint, "Candidate archive differs from the plan");
      const receipts = join(work, "previous");
      const past = await readdir(receipts, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return [];
      });
      for (const entry of past.filter(entry => entry.isDirectory())) {
        const previousAttempt = await Bun.file(join(receipts, entry.name, "attempt.json")).json() as Receipt;
        if (previousAttempt.sha !== sha || previousAttempt.fingerprint !== storedPlan.fingerprint ||
          !previewVersion.test(previousAttempt.version) || !pack.versions[previousAttempt.version]) continue;
        const published = await baseline(pack, previousAttempt.version);
        if (sameAttempt(previousAttempt, published)) {
          console.log(`Prior attempt already published ${name}@${published.version}.`);
          await outputs({ recovered: published.version });
          return;
        }
      }
      const previous = await baseline(pack);
      const reason = supersession(sha, storedPlan.fingerprint, previous, isAncestor)
        ?? cadence(pack, new Date(), env.PREVIEW_FORCE === "true", npm.compare);
      const allocation = allocateVersion(storedPlan.base, pack["dist-tags"], await versions(), npm.compare);
      if (reason || allocation.reason) {
        console.log(reason ?? allocation.reason);
        return;
      }
      const { version } = allocation;
      const receipt = await packAttempt(tarball, temporary, prepared, storedPlan, version, timeout, npm);
      await Bun.write(attemptPath, JSON.stringify(receipt, null, 2));
      console.log(`Prepared ${name}@${version} from ${sha} (${receipt.integrity})`);
      await outputs({ ready: "true" });
      return;
    }
    assert.equal(mode, "publish", "Expected plan, prepare or publish");
    const receipt = await Bun.file(attemptPath).json() as Receipt;
    assert(receipt.sha === sha && receipt.fingerprint === storedPlan.fingerprint && previewVersion.test(receipt.version),
      "Attempt is not for the verified candidate");
    await checkTarball(prepared, receipt, npm);
    const previous = await baseline(pack);
    const reason = supersession(sha, receipt.fingerprint, previous, isAncestor)
      ?? cadence(pack, new Date(), env.PREVIEW_FORCE === "true", npm.compare);
    if (reason) {
      console.log(reason);
      if (sameAttempt(receipt, previous)) await emitPublished(receipt.version);
      return;
    }
    const allocation = allocateVersion(storedPlan.base, pack["dist-tags"], await versions(), npm.compare);
    assert(!allocation.reason && allocation.version === receipt.version, "Registry advanced after allocation; retry to allocate from fresh state");
    await verifyPreviewEnvironment();
    const tags = await (await read(`${registry}/-/package/${name}/dist-tags`)).json() as Tags;
    assert(npm.compare(receipt.version, tags.latest) > 0 && (!tags.next || npm.compare(receipt.version, tags.next) > 0),
      "Registry tags advanced after preparation; retry against fresh state");
    const result = await run(["npm", "publish", prepared, "--ignore-scripts", "--provenance", "--access", "public",
      "--tag", "next", "--fetch-retries=0", "--registry", registry], timeout);
    if (result.code !== 0) {
      if (/\bEPUBLISHCONFLICT\b/.test(result.stderr) && /\b403\b/.test(result.stderr)) {
        const updated = await packument();
        if (updated.versions[receipt.version] && sameAttempt(receipt, await baseline(updated, receipt.version))) {
          await emitPublished(receipt.version);
          return;
        }
      }
      throw new Error(`npm publish failed: ${result.stderr}`);
    }
    console.log(result.stdout);
    await emitPublished(receipt.version);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [mode, directory] = process.argv.slice(2);
  assert(mode && directory, "Expected plan, prepare or publish plus a receipt directory");
  await main(mode, directory);
}
