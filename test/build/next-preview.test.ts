import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { allocateVersion, baselineVersion, cadence, inferBase, matchesDispatch, npmVersionList, payloadFingerprint,
  provenanceCommit, registryBaseline, remainingTime, sameAttempt, stampPreviewFile, supersession } from "../../scripts/next-preview";

const sha = "a".repeat(40);
const newer = "b".repeat(40);
const compare = Bun.semver.order;

test("dispatch races and expired candidates cannot advance", () => {
  expect(matchesDispatch("refs/heads/next", sha, sha, sha)).toBe(true);
  expect(matchesDispatch("refs/heads/next", sha, newer, newer)).toBe(false);
  expect(matchesDispatch("refs/heads/next", sha, sha, newer)).toBe(false);
  expect(matchesDispatch("refs/heads/main", sha, sha, sha)).toBe(false);
  expect(remainingTime(1, 3_300_000)).toBe(1);
  expect(remainingTime(1, 3_300_001)).toBe(0);
  expect(() => remainingTime(2, 1)).toThrow("Invalid preview dispatch time");
});

test("infers patch or minor and floors the base at npm next, advancing both tags", () => {
  expect(inferBase("3.17.3", false)).toBe("3.17.4");
  expect(inferBase("3.17.3", true)).toBe("3.18.0");
  expect(inferBase("3.17.9", true)).toBe("3.18.0");
  const tags = { latest: "3.17.3", next: "3.18.0-next.9" };
  const versions = ["3.18.0-next.2", "3.18.0-next.9", "3.18.0-next.12", "3.18.0-next.010", "3.19.0-next.90"];
  expect(allocateVersion("3.17.4", tags, versions, compare)).toEqual({ version: "3.18.0-next.13" });
  versions.push("3.18.0-next.13");
  expect(allocateVersion("3.17.4", tags, versions, compare)).toEqual({ version: "3.18.0-next.14" });
  expect(allocateVersion("3.19.0", tags, [], compare)).toEqual({ version: "3.19.0-next.0" });
  expect(allocateVersion("3.18.0", { ...tags, latest: "3.18.0" }, versions, compare).reason).toContain("advance both");
  expect(allocateVersion("3.17.4", { ...tags, next: "3.18.0" }, versions, compare).reason).toContain("advance both");
});

test("npm metadata accepts a single published version", () => {
  expect(npmVersionList("3.17.3")).toEqual(["3.17.3"]);
  expect(npmVersionList(["3.17.3", "3.18.0-next.0"])).toEqual(["3.17.3", "3.18.0-next.0"]);
  expect(() => npmVersionList({ versions: [] })).toThrow("Invalid npm versions response");
});

test("historical fallback and cadence keep the manual force exception limited to spacing", () => {
  const dist = { tarball: "https://registry.npmjs.org/pkg.tgz", integrity: "sha512-test" };
  const pack = {
    "dist-tags": { latest: "3.17.3", next: "3.17.3" },
    versions: { "3.18.0-next.0": { dist }, "3.18.0-next.2": { dist }, "3.18.0-next.10": { dist } },
    time: {
      "3.18.0-next.0": "2026-12-04T20:00:00Z",
      "3.18.0-next.2": "2026-12-05T07:00:00Z",
      "3.18.0-next.10": "2026-12-05T15:00:00Z",
    },
  };
  expect(baselineVersion(pack)).toBe("3.18.0-next.10");
  expect(baselineVersion({ ...pack, versions: {} })).toBe("3.17.3");
  expect(baselineVersion({ ...pack, "dist-tags": { ...pack["dist-tags"], next: "3.18.0-next.2" } })).toBe("3.18.0-next.2");
  const now = new Date("2026-12-05T15:30:00Z");
  expect(cadence(pack, now, false, compare)).toContain("four hours");
  expect(cadence(pack, now, true, compare)).toBeUndefined();
  expect(cadence(pack, new Date("2026-12-06T02:00:00Z"), true, compare)).toContain("quiet hours");
  const cap = { ...pack, time: { ...pack.time, "3.18.0-next.0": "2026-12-05T10:00:00Z" } };
  expect(cadence(cap, now, true, compare)).toContain("Three previews");
  expect(cadence({ ...pack, "dist-tags": { latest: "3.17.2" } }, now, true, compare)).toContain("3.17.3 ships");
});

test("fingerprints ignore generated stamps and archive order but include packed content and paths", () => {
  const files = (version: string, commit: string, readme: string) => [
    ["package.json", JSON.stringify({ name: "material", version, gitHead: commit })],
    ["dist/tokens/catalogue.json", JSON.stringify({ packageVersion: version, sourceCommit: commit, tokens: [] })],
    ["dist/styles.css", `/*! material v${version} | MIT */ body {}`],
    ["README.md", readme],
  ].map(([path, text]) => [path, Buffer.from(text)] as const);
  const a = files("3.17.3", sha, "documentation");
  const b = files("3.18.0-next.9", newer, "documentation");
  expect(payloadFingerprint(a)).toBe(payloadFingerprint(b.reverse()));
  expect(payloadFingerprint(a)).not.toBe(payloadFingerprint(files("3.17.3", sha, "changed documentation")));
  expect(payloadFingerprint(a)).not.toBe(payloadFingerprint(a.slice(1)));
});

test("the staged preview ships its allocated version in the generated metadata", () => {
  const version = "3.18.0-next.14";
  const stylesheet = "/*! material v3.17.3 | MIT */\nbody{}";
  const catalogue = JSON.stringify({ packageVersion: "3.17.3", sourceCommit: sha }, null, 2);
  expect(stampPreviewFile("dist/styles.css", stylesheet, version)).toBe(`/*! material v${version} | MIT */\nbody{}`);
  expect(stampPreviewFile("src/styles.css", stylesheet, version)).toBe(stylesheet);
  expect(JSON.parse(stampPreviewFile("dist/tokens/catalogue.json", catalogue, version))).toEqual({ packageVersion: version, sourceCommit: sha });
});

test("provenance binds the verified builder, registry tarball and exact repository dependency", async () => {
  const repository = "owner/library";
  const repo = `https://github.com/${repository}`;
  const version = "3.18.0-next.0";
  const ref = "refs/heads/next";
  const workflow = { repository: repo, path: ".github/workflows/publish.yml", ref };
  const statement = {
    _type: "https://in-toto.io/Statement/v1", predicateType: "https://slsa.dev/provenance/v1",
    subject: [{ name: `pkg:npm/material@${version}`, digest: { sha512: "digest" } }],
    predicate: { buildDefinition: {
      buildType: "https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1",
      externalParameters: { workflow },
      resolvedDependencies: [{ uri: `git+${repo}@${ref}`, digest: { gitCommit: sha } }],
    } },
  };
  const bundle = () => ({ dsseEnvelope: { payloadType: "application/vnd.in-toto+json", payload: Buffer.from(JSON.stringify(statement)).toString("base64") } });
  const observeIdentity = async (_bundle: unknown, identity: string) => {
    expect(identity).toBe(`${repo}/.github/workflows/publish.yml@${ref}`);
  };
  const verify = (digest: string, check = observeIdentity) => provenanceCommit(bundle(), "material", version, digest, repository, check);
  expect(await verify("digest")).toBe(sha);
  await expect(verify("other")).rejects.toThrow("does not identify this package tarball");
  await expect(verify("digest", async () => { throw new Error("untrusted certificate"); })).rejects.toThrow("untrusted certificate");
  statement.predicate.buildDefinition.resolvedDependencies[0].uri = `git+${repo}/fork@${ref}`;
  await expect(verify("digest")).rejects.toThrow("No unique source SHA");
  workflow.repository += "/fork";
  await expect(verify("digest")).rejects.toThrow("Unexpected npm provenance workflow identity");
});

test("a missing attestation cannot fall back to an unsigned preview", async () => {
  const version = "3.17.3-next.0";
  const bytes = Buffer.from("archive");
  const archive = "https://registry.npmjs.org/archive";
  const read = async (url: string) => {
    expect(url).toBe(archive);
    return new Response(bytes);
  };
  const dist = { tarball: archive, integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}` };
  const never = async () => { throw new Error("an unsigned preview must be refused first"); };
  await expect(registryBaseline({ "dist-tags": { latest: "3.17.2", next: version }, versions: { [version]: { dist } }, time: {} },
    version, "material", "owner/library", "/unused", read, { compare, verify: never, list: never, extract: never },
  )).rejects.toThrow("Missing npm provenance");
});

test("a late green ancestor skips and a competing writer must match source and integrity", () => {
  const previous = { version: "3.18.0-next.2", sha: newer, integrity: "sha512-verified", fingerprint: "payload" };
  const ancestor = (a: string, b: string) => a === sha && b === newer;
  expect(supersession(sha, "old payload", previous, ancestor)).toContain("descendant");
  expect(supersession("c".repeat(40), "payload", previous, ancestor)).toContain("has not changed");
  expect(sameAttempt(previous, previous)).toBe(true);
  expect(sameAttempt({ ...previous, sha }, previous)).toBe(false);
  expect(sameAttempt({ ...previous, integrity: "sha512-other" }, previous)).toBe(false);
});
