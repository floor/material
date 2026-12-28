import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { copyFile, mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { stagePackage } from "./package-stage";

export interface PackagePackFile {
  path: string;
  size?: number;
  mode?: number;
}

export interface PackagePackMetadata {
  id?: string;
  name?: string;
  version: string;
  size: number;
  unpackedSize: number;
  shasum?: string;
  integrity: string;
  filename: string;
  files: PackagePackFile[];
  entryCount: number;
  bundled?: unknown[];
}

interface PackedTarballMeta {
  root: string;
  gitHead: string | null;
  gitTree: string | null;
  fingerprint: string;
  pack: PackagePackMetadata;
}

export async function run(command: string[], cwd = process.cwd()) {
  const child = Bun.spawn(command, { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  assert.equal(code, 0, `${command.join(" ")} failed:\n${stdout}\n${stderr}`);
  return stdout;
}

/** The step of publish.yml that turns the checkout into what npm packs. */
export const PUBLISH_STEP = "The published manifest and README";

// Bun parses YAML; the installed @types/bun does not declare it yet.
const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };

/** The commands of that step, as the workflow file has them. The step lives in `verify`,
 *  the job that packs the tarball (and holds no id-token). */
export async function publishStepCommands(): Promise<string> {
  const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
    jobs: { verify: { steps: { name?: string; run?: string }[] } };
  };
  const step = workflow.jobs.verify.steps.find(candidate => candidate.name === PUBLISH_STEP);
  assert(step?.run, `publish.yml has no step named "${PUBLISH_STEP}" with a run script`);
  return step.run;
}

/** Keep the catalogue layout and field width while removing checkout-specific provenance. */
export function catalogueForSize(document: string): string {
  const stamp = /^( +"sourceCommit": ")[0-9a-f]{40}(",)$/m;
  assert.match(document, stamp, "Missing source commit in the built token catalogue");
  return document.replace(stamp, (_line, before, after) => before + "0".repeat(40) + after);
}

const gitValue = (cwd: string, args: string[]): string | null => {
  const res = Bun.spawnSync(["git", "-C", cwd, ...args], { stdout: "pipe", stderr: "pipe" });
  if (res.exitCode !== 0) return null;
  const text = res.stdout.toString().trim();
  return text || null;
};

/**
 * Deterministic SHA-256 over every packable input of a checkout (`package.json`,
 * root docs/notices, built `dist/`, and shipped `src/styles/`). Changes on any
 * rebuild, manifest edit, or switch to another worktree/baseline.
 */
export function computePackageBuildFingerprint(cwd = process.cwd()): string {
  const root = realpathSync(cwd);
  const hash = createHash("sha256");
  const addFile = (rel: string): void => {
    const full = join(root, rel);
    if (!existsSync(full)) return;
    const st = statSync(full);
    if (!st.isFile()) return;
    hash.update(`F:${rel}:${st.size}\0`);
    hash.update(readFileSync(full));
    hash.update("\0");
  };
  const walkPath = (rel: string): void => {
    const full = join(root, rel);
    if (!existsSync(full)) return;
    const st = statSync(full);
    if (st.isFile()) {
      addFile(rel);
      return;
    }
    if (!st.isDirectory()) return;
    const entries = readdirSync(full, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      walkPath(`${rel}/${entry.name}`);
    }
  };
  const manifestPath = join(root, "package.json");
  const manifest = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, "utf8")) as { files?: string[] })
    : {};
  const inputs = [...new Set([
    ...(manifest.files ?? []).filter((entry) => !entry.startsWith("!")),
    "package.json",
    "README.md",
    "LICENSE",
    "npm-readme.md",
  ])].sort();
  for (const rel of inputs) walkPath(rel);
  return hash.digest("hex");
}

const metaPathFor = (tarballPath: string): string => `${tarballPath}.meta.json`;

/**
 * Stage and pack the published npm tarball once, recording its exact checkout
 * root, git revision/tree, build fingerprint, and `npm pack --json` metadata in
 * a sibling `<tarball>.meta.json` sidecar.
 */
export async function packPackageTarball(outputPath?: string): Promise<{ tarball: string; cleanup: () => Promise<void> }> {
  const cwd = process.cwd();
  const root = realpathSync(cwd);
  const gitHead = gitValue(root, ["rev-parse", "HEAD"]);
  const gitTree = gitValue(root, ["rev-parse", "HEAD^{tree}"]);
  const fingerprint = computePackageBuildFingerprint(root);
  const directory = await realpath(await mkdtemp(join(tmpdir(), "mtrl-tarball-")));
  const cleanupDir = () => rm(directory, { recursive: true, force: true });
  try {
    const stage = join(directory, "stage");
    await stagePackage(stage);
    await run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", await publishStepCommands()], stage);
    const [pack] = JSON.parse(await run([
      "npm", "pack", "--ignore-scripts", "--json", "--pack-destination", directory,
      "--cache", join(directory, "npm-cache"),
    ], stage)) as [PackagePackMetadata];
    const packed = join(directory, pack.filename);
    const meta: PackedTarballMeta = { root, gitHead, gitTree, fingerprint, pack };
    if (outputPath) {
      const target = resolve(outputPath);
      const targetMeta = metaPathFor(target);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(packed, target);
      await writeFile(targetMeta, `${JSON.stringify(meta, null, 2)}\n`);
      await cleanupDir();
      return {
        tarball: target,
        cleanup: async () => {
          await rm(target, { force: true });
          await rm(targetMeta, { force: true });
        },
      };
    }
    await writeFile(metaPathFor(packed), `${JSON.stringify(meta, null, 2)}\n`);
    await rm(stage, { recursive: true, force: true });
    await rm(join(directory, "npm-cache"), { recursive: true, force: true });
    return { tarball: packed, cleanup: cleanupDir };
  } catch (error) {
    await cleanupDir();
    throw error;
  }
}

/** Synthesize full `PackagePackMetadata` when an external tarball (e.g. publish.yml) has no sidecar. */
function buildPackMetadataFromArchive(archive: string, installed: string, files: PackagePackFile[]): PackagePackMetadata {
  const bytes = readFileSync(archive);
  const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8")) as { name?: string; version?: string };
  let unpackedSize = 0;
  const detailedFiles = files.map((file) => {
    const full = join(installed, file.path);
    const size = existsSync(full) && statSync(full).isFile() ? statSync(full).size : 0;
    unpackedSize += size;
    return { path: file.path, size };
  });
  return {
    name: manifest.name,
    version: manifest.version ?? "0.0.0",
    filename: basename(archive),
    size: bytes.length,
    unpackedSize,
    entryCount: detailedFiles.length,
    shasum: createHash("sha1").update(bytes).digest("hex"),
    integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
    files: detailedFiles,
  };
}

/**
 * Install the npm tarball without dependencies or network access.
 *
 * The tarball is the one a release publishes, not the working tree's: the
 * packable files are staged exactly as publish.yml stages them, with the
 * shipped Sass normalized (scripts/package-stage.ts), publish.yml's own step
 * strips repository-only fields from the manifest, and npm packs the result.
 * Size measurements use a fixed source
 * commit in the staged token catalogue. The built catalogue and the
 * publishing workflow keep the actual source commit.
 */
export async function createPackageFixture({ forSize = false, ignoreSharedTarball = false } = {}) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "mtrl-consumer-")));
  const cleanup = () => rm(directory, { recursive: true, force: true });
  try {
    const verifiedTarball = process.env.MTRL_PACKAGE_TARBALL;
    // Size measurements always pack their own normalized staging copy (zeroed
    // sourceCommit), ignoring any shared gate tarball in MTRL_PACKAGE_TARBALL.
    if (verifiedTarball && !forSize && !ignoreSharedTarball) {
      const archive = resolve(verifiedTarball);
      assert(existsSync(archive), `MTRL_PACKAGE_TARBALL does not exist: ${archive}`);
      const sidecarPath = metaPathFor(archive);
      let reusableMeta: PackedTarballMeta | null = null;
      let canReuse = true;
      if (existsSync(sidecarPath)) {
        reusableMeta = JSON.parse(readFileSync(sidecarPath, "utf8")) as PackedTarballMeta;
        const currentRoot = realpathSync(process.cwd());
        const currentHead = gitValue(currentRoot, ["rev-parse", "HEAD"]);
        const currentTree = gitValue(currentRoot, ["rev-parse", "HEAD^{tree}"]);
        const currentFingerprint = computePackageBuildFingerprint(currentRoot);
        canReuse =
          reusableMeta.root === currentRoot
          && reusableMeta.gitHead === currentHead
          && reusableMeta.gitTree === currentTree
          && reusableMeta.fingerprint === currentFingerprint;
      }
      if (canReuse) {
        const installed = join(directory, "node_modules/material");
        await mkdir(installed, { recursive: true });
        await run(["tar", "-xzf", archive, "-C", installed, "--strip-components=1"]);
        let pack: PackagePackMetadata;
        if (reusableMeta) {
          pack = reusableMeta.pack;
        } else {
          const entries = (await run(["tar", "-tzf", archive])).trim().split("\n");
          const files = entries.filter(path => path.startsWith("package/") && !path.endsWith("/"))
            .map(path => ({ path: path.slice("package/".length) }));
          pack = buildPackMetadataFromArchive(archive, installed, files);
        }
        await copyFile(archive, join(directory, pack.filename));
        await writeFile(join(directory, "package.json"), '{"type":"module"}');
        return { directory, installed, pack, cleanup };
      }
    }
    const stage = join(directory, "stage");
    await stagePackage(stage);
    const catalogue = Bun.file(join(stage, "dist/tokens/catalogue.json"));
    if (forSize && await catalogue.exists()) {
      await Bun.write(catalogue, catalogueForSize(await catalogue.text()));
    }
    // As GitHub runs a step: bash, stopping at the first failing command.
    await run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", await publishStepCommands()], stage);
    const [pack] = JSON.parse(await run([
      "npm", "pack", "--ignore-scripts", "--json", "--pack-destination", directory,
      "--cache", join(directory, "npm-cache"),
    ], stage)) as [PackagePackMetadata];
    const installed = join(directory, "node_modules/material");
    await mkdir(installed, { recursive: true });
    await run(["tar", "-xzf", join(directory, pack.filename), "-C", installed, "--strip-components=1"]);
    await writeFile(join(directory, "package.json"), '{"type":"module"}');
    return { directory, installed, pack, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

if (import.meta.main) {
  const packIndex = process.argv.indexOf("--pack");
  const out = packIndex >= 0 ? process.argv[packIndex + 1] : undefined;
  if (!out) {
    console.error("Usage: bun scripts/package-fixture.ts --pack <output.tgz>");
    process.exit(2);
  }
  const { tarball } = await packPackageTarball(out);
  console.log(tarball);
}
