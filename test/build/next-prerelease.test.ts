import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { previewVersions, verifyPreviewProvenance } from "../../scripts/next-prerelease";

interface Step { name?: string; run?: string; uses?: string }
interface Job { if?: string; permissions?: Record<string, string>; steps: Step[] }
const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
  on: { push: { branches: string[]; tags: string[] } };
  concurrency: Record<string, unknown>;
  jobs: Record<string, Job>;
};
const publish = workflow.jobs["preview-publish"].steps.find(step => step.name === "Publish only a verified next preview")!.run!;
const sha = "a".repeat(40);
const version = "3.18.0-next.0";
const nextVersion = "3.18.0-next.1";
const tags = '{"latest":"3.17.4","next":"3.17.4"}';

test("allocates successive previews for the declared release across gaps", () => {
  expect(previewVersions("3.18.0", "3.17.3", [])).toEqual([version, nextVersion, "3.18.0-next.2"]);
  const existing = [version, "3.18.0-next.10", "3.18.0-next.99.1", "3.17.4-next.99"];
  expect(previewVersions("3.18.0", "3.17.4", existing)[0]).toBe("3.18.0-next.11");
  expect(previewVersions("3.17.5", "3.17.4", existing)[0]).toBe("3.17.5-next.0");
  expect(previewVersions("3.19.0", "3.18.0", existing)[0]).toBe("3.19.0-next.0");
  expect(() => previewVersions(version, "3.17.4", [])).toThrow("package.json version must be a stable SemVer");
  expect(() => previewVersions("3.18.0", version, [])).toThrow("npm latest must be a stable SemVer");
});

test("rejects a declared release equal to or older than npm latest", () => {
  expect(() => previewVersions("3.17.4", "3.17.4", [])).toThrow("must be newer");
  expect(() => previewVersions("3.17.3", "3.17.4", [])).toThrow("must be newer");
  expect(() => previewVersions("3.18.0", "3.18.0", [])).toThrow("must be newer");
});

test("queues all npm writers and keeps the previous tag release job bodies intact", () => {
  expect(workflow.on.push).toEqual({ branches: ["next"], tags: ["v*"] });
  expect(workflow.concurrency).toEqual({ group: "material-npm-publish", queue: "max", "cancel-in-progress": false });
  const tagJobs = Object.fromEntries(["verify", "publish", "dist-tags", "github-release"].map(name => {
    const { if: condition, ...job } = workflow.jobs[name];
    expect(condition).toBe("github.ref_type == 'tag'");
    return [name, job];
  }));
  // Snapshot of the four tag jobs before adding branch publishing.
  const hash = createHash("sha256").update(JSON.stringify(tagJobs)).digest("hex");
  expect(hash).toBe("223694873b510a5fe874b3653223d5da931c5b09759d3255d044ac84ef5094b1");
  for (const name of ["preview-verify", "preview-publish", "preview-dist-tags"]) {
    const job = workflow.jobs[name];
    expect(job.if).toStartWith(
      "github.repository == 'floor/material' && github.event_name == 'push' && github.ref == 'refs/heads/next' && !github.event.deleted",
    );
    expect(job.permissions?.["id-token"]).toBe(name === "preview-publish" ? "write" : undefined);
  }
  expect(workflow.jobs["preview-publish"].steps.some(step => step.uses?.startsWith("actions/checkout@"))).toBe(false);
});

interface Fixture {
  version?: string;
  name?: string;
  source?: string;
  manifestVersion?: string;
  badDigest?: boolean;
  env?: Record<string, string>;
  mode?: "collision" | "lost-response" | "newer-next";
}

async function runPublish(fixture: Fixture = {}) {
  const dir = await mkdtemp(join(tmpdir(), "next-prerelease-"));
  const packageDir = join(dir, "package");
  try {
    await mkdir(packageDir);
    const candidates = fixture.mode === "collision" ? [version, nextVersion] : [fixture.version ?? version];
    const receipts = [];
    for (const candidate of candidates) {
      await writeFile(join(packageDir, "package.json"), JSON.stringify({
        name: fixture.name ?? "material",
        version: fixture.manifestVersion ?? candidate,
        materialPreviewSource: fixture.source ?? sha,
      }));
      const tarball = `material-${candidate}.tgz`;
      const tar = Bun.spawnSync(["tar", "-czf", tarball, "package"], { cwd: dir });
      expect(tar.exitCode).toBe(0);
      const digest = createHash("sha512").update(await readFile(join(dir, tarball))).digest("base64");
      receipts.push({ version: candidate, integrity: `sha512-${fixture.badDigest ? "wrong" : digest}` });
    }
    await writeFile(join(dir, "npm"), `#!/usr/bin/env bash
set -eu
if [[ "$1" == publish ]]; then
  printf '%s\\n' "$*" >> calls
  if [[ "$MODE" == collision && "$2" == "./material-3.18.0-next.0.tgz" ]]; then
    touch collision
    exit 1
  fi
  if [[ "$MODE" == lost-response ]]; then
    touch published
    exit 1
  fi
  exit 0
fi
[[ "$1" == view ]] || exit 99
if [[ "$2" == material && "$3" == dist-tags ]]; then
  if [[ -f published || "$MODE" == newer-next ]]; then
    printf '%s\\n' '{"latest":"3.17.4","next":"3.18.0-next.0"}'
  else
    printf '%s\\n' '${tags}'
  fi
elif [[ -f collision && "$2" == material@3.18.0-next.0 && "$4" == --json ]]; then
  printf '%s\\n' '"sha512-other"'
elif [[ -f published ]]; then
  jq -nc --arg sha "$GITHUB_SHA" --arg digest "$(jq -r '.[0].integrity' <<<"$VERIFIED_ARTIFACTS")" \\
    '{"dist.integrity":$digest,materialPreviewSource:$sha}'
else
  exit 1
fi
`);
    await writeFile(join(dir, "sleep"), "#!/bin/sh\nexit 0\n");
    await Promise.all(["npm", "sleep"].map(name => chmod(join(dir, name), 0o755)));
    const child = Bun.spawnSync(["bash", "-eo", "pipefail", "-c", publish], {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        EXPECTED_TAGS: tags,
        VERIFIED_ARTIFACTS: JSON.stringify(receipts),
        BASE_VERSION: "3.18.0",
        GITHUB_REPOSITORY: "floor/material",
        GITHUB_EVENT_NAME: "push",
        GITHUB_REF: "refs/heads/next",
        GITHUB_WORKFLOW_REF: "floor/material/.github/workflows/publish.yml@refs/heads/next",
        GITHUB_SHA: sha,
        PREVIEW_DIST_TAG: "next",
        GITHUB_OUTPUT: join(dir, "out"),
        GITHUB_STEP_SUMMARY: join(dir, "summary"),
        MODE: fixture.mode ?? "",
        ...fixture.env,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const read = async (name: string) => {
      const file = Bun.file(join(dir, name));
      return await file.exists() ? await file.text() : "";
    };
    return { exit: child.exitCode, calls: await read("calls"), outputs: await read("out"), stderr: child.stderr.toString() };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("publishes only the verified unscoped artifact, with next and provenance", async () => {
  const result = await runPublish();
  expect(result.exit).toBe(0);
  expect(result.calls.trim()).toBe(`publish ./material-${version}.tgz --access public --tag next --provenance --ignore-scripts`);
});

for (const [label, fixture] of Object.entries({
  "a stable version": { version: "3.18.0" },
  "a different prerelease suffix": { version: "3.18.0-rc.0" },
  "a prerelease for a different base": { version: "3.17.5-next.3" },
  "a base equal to latest": { version: "3.17.4-next.3", env: { BASE_VERSION: "3.17.4" } },
  "a base below latest": { version: "3.17.3-next.3", env: { BASE_VERSION: "3.17.3" } },
  "a different manifest version": { manifestVersion: "3.17.4" },
  "a scoped package": { name: "@floor/material" },
  "a different unscoped package": { name: "another" },
  "a wrong source": { source: "b".repeat(40) },
  "a wrong digest": { badDigest: true },
  "a tag other than next": { env: { PREVIEW_DIST_TAG: "latest" } },
  "a main push": { env: { GITHUB_REF: "refs/heads/main" } },
  "a tag push": { env: { GITHUB_REF: "refs/tags/v3.17.4" } },
  "a pull request": { env: { GITHUB_EVENT_NAME: "pull_request" } },
  "a fork": { env: { GITHUB_REPOSITORY: "fork/material" } },
  "another workflow": { env: { GITHUB_WORKFLOW_REF: "floor/material/.github/workflows/other.yml@refs/heads/next" } },
  "a newer next published while waiting": { mode: "newer-next" },
} satisfies Record<string, Fixture>)) {
  test(`refuses ${label} before any write`, async () => {
    const result = await runPublish(fixture);
    expect(result.exit).not.toBe(0);
    expect(result.calls).toBe("");
  });
}

test("retries a collision with the next verified tarball", async () => {
  const result = await runPublish({ mode: "collision" });
  expect(result.exit).toBe(0);
  expect(result.calls.split("\n").filter(Boolean).map(line => line.split(" ")[1]))
    .toEqual([`./material-${version}.tgz`, `./material-${nextVersion}.tgz`]);
  expect(result.outputs).toContain(`version=${nextVersion}\n`);
});

test("accepts a lost response only after verifying the existing version, without resending", async () => {
  const result = await runPublish({ mode: "lost-response" });
  expect(result.exit).toBe(0);
  expect(result.calls.trim().split("\n")).toHaveLength(1);
  expect(result.outputs).toContain(`version=${version}\n`);
});

test("binds npm provenance to the exact workflow, source and published package", async () => {
  const digest = createHash("sha512").update("pack").digest();
  const integrity = `sha512-${digest.toString("base64")}`;
  const predicateType = "https://slsa.dev/provenance/v1";
  const repository = "https://github.com/floor/material";
  const path = ".github/workflows/publish.yml";
  const ref = "refs/heads/next";
  const receipt = (overrides = {}) => {
    const claims = { predicateType, subject: [{ name: `pkg:npm/material@${version}`, digest: { sha512: digest.toString("hex") } }],
      predicate: { buildDefinition: {
        externalParameters: { workflow: { repository, path, ref, ...overrides } },
        resolvedDependencies: [{ uri: `git+${repository}@${ref}`, digest: { gitCommit: sha } }],
      } },
    };
    return { attestations: [{ predicateType, bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify(claims)).toString("base64") } } }] };
  };
  const verify: Parameters<typeof verifyPreviewProvenance>[4] = async (_bundle, options) => {
    expect(options.certificateIssuer).toBe("https://token.actions.githubusercontent.com");
    const pattern = new RegExp(options.certificateIdentityURI);
    expect(pattern.test(`${repository}/${path}@${ref}`)).toBe(true);
    expect(pattern.test(`${repository}/${path}@refs/heads/main`)).toBe(false);
    expect(pattern.test("https://github.com/fork/material/.github/workflows/publish.yml@refs/heads/next")).toBe(false);
  };
  await verifyPreviewProvenance(receipt(), version, sha, integrity, verify);
  for (const overrides of [{ repository: "https://github.com/fork/material" }, { path: ".github/workflows/other.yml" }, { ref: "refs/heads/main" }]) {
    await expect(verifyPreviewProvenance(receipt(overrides), version, sha, integrity, verify)).rejects.toThrow("workflow");
  }
  await expect(verifyPreviewProvenance(receipt(), nextVersion, sha, integrity, verify)).rejects.toThrow("workflow");
  await expect(verifyPreviewProvenance(receipt(), version, "b".repeat(40), integrity, verify)).rejects.toThrow("workflow");
  await expect(verifyPreviewProvenance(receipt(), version, sha, "sha512-wrong", verify)).rejects.toThrow("workflow");
});

test("the read-only follow-up proves latest stayed fixed and verifies the registry attestation", async () => {
  const followup = workflow.jobs["preview-dist-tags"].steps.at(-1)!.run!;
  const dir = await mkdtemp(join(tmpdir(), "next-prerelease-receipt-"));
  try {
    await writeFile(join(dir, "npm"), `#!/usr/bin/env bash
case "$*" in
  'view material dist-tags'*) printf '{"latest":"%s","next":"%s"}\\n' "$OBSERVED_LATEST" "$VERSION" ;;
  'view material@'*) printf '{"integrity":"%s","attestations":{"url":"https://registry.npmjs.org/-/npm/v1/attestations/material@%s"}}\\n' "$INTEGRITY" "$VERSION" ;;
  'root -g') echo /npm ;;
  *) exit 99 ;;
esac
`);
    await writeFile(join(dir, "curl"), "#!/bin/sh\njq -n '{}'\n");
    await writeFile(join(dir, "bun"), `#!/bin/sh
[ "$1" = scripts/next-prerelease.ts ] && [ "$2" = provenance ] && [ "$4" = "$VERSION" ] &&
  [ "$5" = "$GITHUB_SHA" ] && [ "$6" = "$INTEGRITY" ] && echo verified
`);
    await writeFile(join(dir, "sleep"), "#!/bin/sh\nexit 0\n");
    await Promise.all(["npm", "curl", "bun", "sleep"].map(name => chmod(join(dir, name), 0o755)));
    function run(latest: string) {
      return Bun.spawnSync(["bash", "-eo", "pipefail", "-c", followup], {
        cwd: dir,
        env: {
          ...process.env, PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, EXPECTED_TAGS: tags,
          VERSION: version, GITHUB_SHA: sha, INTEGRITY: "sha512-test", OBSERVED_LATEST: latest,
        },
        stdout: "pipe",
        stderr: "pipe",
      });
    }
    const current = run("3.17.4");
    expect(current.exitCode).toBe(0);
    expect(current.stdout.toString()).toContain("verified");
    const moved = run("3.17.5");
    expect(moved.exitCode).not.toBe(0);
    expect(moved.stdout.toString()).toContain("Expected latest=3.17.4");
    expect(moved.stdout.toString()).not.toContain("verified");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the read-only follow-up backs off for at least five minutes while waiting for the next tag to read back", async () => {
  const followup = workflow.jobs["preview-dist-tags"].steps.at(-1)!.run!;
  const dir = await mkdtemp(join(tmpdir(), "next-prerelease-backoff-"));
  const sleepsFile = join(dir, "sleeps.log");
  const callsFile = join(dir, "calls.log");
  try {
    await writeFile(join(dir, "npm"), `#!/usr/bin/env bash
case "$*" in
  'view material dist-tags'*)
    echo call >> "${callsFile}"
    count=$(wc -l < "${callsFile}" | tr -d ' ')
    if [ -n "$CATCHUP_AT" ] && [ "$count" -ge "$CATCHUP_AT" ]; then
      printf '{"latest":"3.17.4","next":"%s"}\\n' "$VERSION"
    else
      printf '{"latest":"3.17.4","next":"3.17.4"}\\n'
    fi
    ;;
  'view material@'*) printf '{"integrity":"%s","attestations":{"url":"https://registry.npmjs.org/-/npm/v1/attestations/material@%s"}}\\n' "$INTEGRITY" "$VERSION" ;;
  'root -g') echo /npm ;;
  *) exit 99 ;;
esac
`);
    await writeFile(join(dir, "curl"), "#!/bin/sh\njq -n '{}'\n");
    await writeFile(join(dir, "bun"), `#!/bin/sh
[ "$1" = scripts/next-prerelease.ts ] && [ "$2" = provenance ] && echo verified
`);
    await writeFile(join(dir, "sleep"), `#!/bin/sh\necho "$1" >> "${sleepsFile}"\nexit 0\n`);
    await Promise.all(["npm", "curl", "bun", "sleep"].map(name => chmod(join(dir, name), 0o755)));

    const exhausted = Bun.spawnSync(["bash", "-eo", "pipefail", "-c", followup], {
      cwd: dir,
      env: {
        ...process.env, PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, EXPECTED_TAGS: tags,
        VERSION: version, GITHUB_SHA: sha, INTEGRITY: "sha512-test", CATCHUP_AT: "",
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(exhausted.exitCode).not.toBe(0);
    const sleeps = (await readFile(sleepsFile, "utf8")).trim().split("\n").map(Number);
    const totalSeconds = sleeps.reduce((sum, s) => sum + s, 0);
    expect(totalSeconds).toBeGreaterThanOrEqual(300);
    for (let i = 1; i < sleeps.length; i += 1) {
      expect(sleeps[i]!).toBeGreaterThanOrEqual(sleeps[i - 1]!);
    }

    await writeFile(sleepsFile, "");
    await writeFile(callsFile, "");
    const recovered = Bun.spawnSync(["bash", "-eo", "pipefail", "-c", followup], {
      cwd: dir,
      env: {
        ...process.env, PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, EXPECTED_TAGS: tags,
        VERSION: version, GITHUB_SHA: sha, INTEGRITY: "sha512-test", CATCHUP_AT: "12",
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(recovered.exitCode).toBe(0);
    expect(recovered.stdout.toString()).toContain("verified");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the read-only follow-up retries a late attestation (404 then 200), fails if it never arrives, and never retries a provenance mismatch", async () => {
  const followup = workflow.jobs["preview-dist-tags"].steps.at(-1)!.run!;
  const dir = await mkdtemp(join(tmpdir(), "next-prerelease-attestation-"));
  const curlCallsFile = join(dir, "curl-calls.log");
  const bunCallsFile = join(dir, "bun-calls.log");
  try {
    await writeFile(join(dir, "npm"), `#!/usr/bin/env bash
case "$*" in
  'view material dist-tags'*) printf '{"latest":"3.17.4","next":"%s"}\\n' "$VERSION" ;;
  'view material@'*) printf '{"integrity":"%s","attestations":{"url":"https://registry.npmjs.org/-/npm/v1/attestations/material@%s"}}\\n' "$INTEGRITY" "$VERSION" ;;
  'root -g') echo /npm ;;
  *) exit 99 ;;
esac
`);
    await writeFile(join(dir, "curl"), `#!/usr/bin/env bash
echo call >> "${curlCallsFile}"
count=$(wc -l < "${curlCallsFile}" | tr -d ' ')
if [ -n "$ATTESTATION_AT" ] && [ "$count" -ge "$ATTESTATION_AT" ]; then
  jq -n '{}'
else
  echo "curl: (22) The requested URL returned error: 404" >&2
  exit 22
fi
`);
    await writeFile(join(dir, "bun"), `#!/usr/bin/env bash
echo call >> "${bunCallsFile}"
if [ "$PROVENANCE_OK" = "1" ]; then
  [ "$1" = scripts/next-prerelease.ts ] && [ "$2" = provenance ] && echo verified
else
  echo "provenance mismatch" >&2
  exit 1
fi
`);
    await writeFile(join(dir, "sleep"), "#!/bin/sh\nexit 0\n");
    await Promise.all(["npm", "curl", "bun", "sleep"].map(name => chmod(join(dir, name), 0o755)));

    const run = async (attestationAt: string, provenanceOk: string) => {
      await writeFile(curlCallsFile, "");
      await writeFile(bunCallsFile, "");
      return Bun.spawnSync(["bash", "-eo", "pipefail", "-c", followup], {
        cwd: dir,
        env: {
          ...process.env, PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, EXPECTED_TAGS: tags,
          VERSION: version, GITHUB_SHA: sha, INTEGRITY: "sha512-test",
          ATTESTATION_AT: attestationAt, PROVENANCE_OK: provenanceOk,
        },
        stdout: "pipe",
        stderr: "pipe",
      });
    };

    // Late attestation (404 twice, then 200 on attempt 3) passes.
    const late = await run("3", "1");
    expect(late.exitCode).toBe(0);
    expect(late.stdout.toString()).toContain("verified");
    expect((await readFile(curlCallsFile, "utf8")).trim().split("\n")).toHaveLength(3);

    // Attestation that never arrives fails after exhausting the loop.
    const missing = await run("", "1");
    expect(missing.exitCode).not.toBe(0);
    expect(missing.stdout.toString()).toContain("Expected latest=3.17.4");
    expect((await readFile(bunCallsFile, "utf8")).trim()).toBe("");

    // Provenance mismatch fails immediately without retrying.
    const mismatch = await run("1", "0");
    expect(mismatch.exitCode).not.toBe(0);
    expect((await readFile(bunCallsFile, "utf8")).trim().split("\n")).toHaveLength(1);
    expect((await readFile(curlCallsFile, "utf8")).trim().split("\n")).toHaveLength(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("packs and smoke-tests a staged preview without changing the checkout version", async () => {
  const pack = workflow.jobs["preview-verify"].steps.find(step => step.name === "Pack and smoke-test verified preview candidates")!.run!;
  const dir = await mkdtemp(join(tmpdir(), "next-prerelease-pack-"));
  const stage = join(dir, ".package-stage");
  const file = join(dir, "package.json");
  const manifest = JSON.stringify({
    name: "material",
    version: "3.18.0",
    type: "module",
    exports: { "./ssr": "./ssr.js" },
    scripts: { prepare: "exit 97" },
  });
  try {
    await mkdir(stage);
    await writeFile(file, manifest);
    await writeFile(join(stage, "package.json"), manifest);
    await writeFile(join(stage, "ssr.js"), "export const renderElement = () => '';\n");
    await writeFile(join(dir, "preview-candidates"), `${version}\n`);
    const result = Bun.spawnSync(["bash", "-eo", "pipefail", "-c", pack], {
      cwd: stage,
      env: { ...process.env, RUNNER_TEMP: dir, GITHUB_SHA: sha, GITHUB_OUTPUT: join(dir, "out") },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.stderr.toString()).toBe("");
    expect(result.exitCode).toBe(0);
    expect(await readFile(file, "utf8")).toBe(manifest);
    const archive = join(dir, "preview-artifacts", `material-${version}.tgz`);
    const tar = Bun.spawnSync(["tar", "-xzOf", archive, "package/package.json"]);
    expect(JSON.parse(tar.stdout.toString())).toMatchObject({ name: "material", version, materialPreviewSource: sha });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
