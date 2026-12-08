import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const stablePattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const repository = "https://github.com/floor/material";
const workflowPath = ".github/workflows/publish.yml";
const ref = "refs/heads/next";

export function previewVersions(base: string, latest: string, versions: string[]): string[] {
  const planned = stablePattern.exec(base);
  if (!planned) throw new Error("package.json version must be a stable SemVer");
  const stable = stablePattern.exec(latest);
  if (!stable) throw new Error("npm latest must be a stable SemVer");
  const firstDifference = planned.slice(1).map((part, index) => BigInt(part) - BigInt(stable[index + 1]))
    .find(difference => difference !== 0n) ?? 0n;
  if (firstDifference <= 0n) throw new Error(`package.json version ${base} must be newer than npm latest ${latest}`);
  const prefix = `${base}-next.`;
  let highest = -1n;
  for (const version of versions) {
    if (!version.startsWith(prefix)) continue;
    const suffix = version.slice(prefix.length);
    if (!/^(0|[1-9]\d*)$/.test(suffix)) continue;
    const number = BigInt(suffix);
    if (number > highest) highest = number;
  }
  // Prepare bounded collision retries in the build job, where OIDC is absent.
  return [1n, 2n, 3n].map(offset => `${prefix}${highest + offset}`);
}

interface ProvenanceBundle {
  dsseEnvelope: { payload: string };
}

interface RegistryAttestations {
  attestations: Array<{ predicateType: string; bundle: ProvenanceBundle }>;
}

type VerifyBundle = (
  bundle: ProvenanceBundle,
  options: { certificateIssuer: string; certificateIdentityURI: string },
) => Promise<unknown>;

export async function verifyPreviewProvenance(
  response: RegistryAttestations,
  version: string,
  sha: string,
  integrity: string,
  verify: VerifyBundle,
) {
  const predicateType = "https://slsa.dev/provenance/v1";
  const evidence = response.attestations.find(item => item.predicateType === predicateType);
  if (!evidence || !integrity.startsWith("sha512-")) throw new Error("Missing npm preview provenance");
  await verify(evidence.bundle, {
    certificateIssuer: "https://token.actions.githubusercontent.com",
    certificateIdentityURI: "^https://github\\.com/floor/material/\\.github/workflows/publish\\.yml@refs/heads/next$",
  });
  const statement = JSON.parse(Buffer.from(evidence.bundle.dsseEnvelope.payload, "base64").toString("utf8"));
  const definition = statement.predicate?.buildDefinition;
  const workflow = definition?.externalParameters?.workflow;
  if (statement.predicateType !== predicateType || workflow?.repository !== repository ||
    workflow?.path !== workflowPath || workflow?.ref !== ref ||
    !definition.resolvedDependencies?.some((source: { digest?: { gitCommit?: string }; uri?: string }) =>
      source.uri === `git+${repository}@${ref}` && source.digest?.gitCommit === sha) ||
    statement.subject?.length !== 1 || statement.subject[0].name !== `pkg:npm/material@${version}` ||
    statement.subject[0].digest?.sha512 !== Buffer.from(integrity.slice(7), "base64").toString("hex")) {
    throw new Error("Provenance does not identify this material preview and workflow");
  }
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

async function listFiles(dir: string, base = dir): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listFiles(full, base));
    } else {
      files.push(relative(base, full).replaceAll("\\", "/"));
    }
  }
  return files.sort();
}

async function fingerprintTarball(tgzPath: string): Promise<Map<string, string>> {
  const dir = await mkdtemp(join(tmpdir(), "next-prerelease-cmp-"));
  try {
    const extract = Bun.spawnSync(["tar", "-xzf", tgzPath, "-C", dir], { stdout: "pipe", stderr: "pipe" });
    if (extract.exitCode !== 0) {
      throw new Error(`Failed to extract ${tgzPath}: ${extract.stderr.toString().trim()}`);
    }
    const files = await listFiles(dir);
    const digests = new Map<string, string>();
    for (const file of files) {
      const full = join(dir, file);
      let payload: Buffer | string = await readFile(full);
      if (file === "package/package.json") {
        const manifest = JSON.parse(payload.toString("utf8")) as Record<string, unknown>;
        delete manifest.version;
        delete manifest.materialPreviewSource;
        delete manifest.gitHead;
        payload = canonicalJson(manifest);
      }
      digests.set(file, createHash("sha256").update(payload).digest("hex"));
    }
    return digests;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function packagesEqual(leftTgz: string, rightTgz: string): Promise<boolean> {
  const [left, right] = await Promise.all([fingerprintTarball(leftTgz), fingerprintTarball(rightTgz)]);
  if (left.size !== right.size) return false;
  for (const [file, digest] of left) {
    if (right.get(file) !== digest) return false;
  }
  return true;
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "versions") {
    const [base, latest, path] = args;
    const versions = JSON.parse(await readFile(path, "utf8")) as string[];
    if (!Array.isArray(versions) || !versions.every(value => typeof value === "string")) {
      throw new Error("Expected npm's full versions list");
    }
    console.log(previewVersions(base, latest, versions).join("\n"));
  } else if (command === "provenance") {
    const [path, version, sha, integrity, npmRoot] = args;
    const require = createRequire(import.meta.url);
    const { verify } = require(join(npmRoot, "npm", "node_modules", "sigstore")) as { verify: VerifyBundle };
    await verifyPreviewProvenance(JSON.parse(await readFile(path, "utf8")), version, sha, integrity, verify);
  } else if (command === "equal") {
    const [leftTgz, rightTgz] = args;
    if (!leftTgz || !rightTgz) throw new Error("Expected two tarball paths");
    process.exitCode = (await packagesEqual(leftTgz, rightTgz)) ? 0 : 1;
  } else {
    throw new Error("Expected versions, provenance, or equal");
  }
}
