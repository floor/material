import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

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
  } else {
    throw new Error("Expected versions or provenance");
  }
}
