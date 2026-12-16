import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { artifactTransportError, extractArtifact } from "../../scripts/ci-artifact";
import { RetryableRunnerError, screenshotError, withRunnerRetry } from "../../scripts/ci-retry";

let directory: string;
let budget: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "material-ci-retry-"));
  budget = join(directory, "budget");
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const reset = () => artifactTransportError(Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }));
const capture = () => screenshotError(new Error("page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot\nCall log:"));

async function attempt(failures: unknown[], waits: number[] = []) {
  const calls: number[] = [];
  const result = await withRunnerRetry(budget, async number => {
    calls.push(number);
    if (number <= failures.length) throw failures[number - 1];
    return "ok";
  }, async ms => { waits.push(ms); }).catch(error => error);
  return { calls, result };
}

test("retries an artifact reset exactly once", async () => {
  expect(await attempt([reset()])).toEqual({ calls: [1, 2], result: "ok" });
});

test("raises the second reset", async () => {
  const second = reset();
  expect(await attempt([reset(), second])).toEqual({ calls: [1, 2], result: second });
});

test("retries the screenshot protocol diagnostic only", async () => {
  expect(capture()).toBeInstanceOf(RetryableRunnerError);
  expect(await attempt([capture()])).toEqual({ calls: [1, 2], result: "ok" });
});

test("other API errors, corrupt archives and screenshot failures never qualify", async () => {
  const errors = [
    artifactTransportError(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })),
    artifactTransportError(new Error("HTTP 403")),
    screenshotError(new Error("page.screenshot: Target page, context or browser has been closed")),
    screenshotError(new Error("Protocol error (Page.enable): Unable to capture screenshot")),
    screenshotError(new Error("AssertionError: screenshot pixels differ")),
  ];
  try {
    await extractArtifact(Buffer.from("not a ZIP"), directory);
    throw new Error("The corrupt ZIP was accepted");
  } catch (error) {
    expect((error as Error).message.toLowerCase()).toContain("end of central directory");
    errors.push(error);
  }
  for (const error of errors) {
    expect(error).not.toBeInstanceOf(RetryableRunnerError);
    expect(await attempt([error])).toEqual({ calls: [1], result: error });
  }
});

test("the artifact and screenshot share one budget", async () => {
  expect((await attempt([reset()])).calls).toEqual([1, 2]);
  expect((await attempt([capture()])).calls).toEqual([1]);
});

test("retries a transient artifact HTTP 5xx once after a backoff", async () => {
  const waits: number[] = [];
  const transient = artifactTransportError(new Error("Artifact request failed: HTTP 503"));
  expect(transient).toBeInstanceOf(RetryableRunnerError);
  expect(await attempt([transient], waits)).toEqual({ calls: [1, 2], result: "ok" });
  expect(waits).toEqual([1000]);
});

test("raises a second artifact HTTP 5xx and never retries an HTTP 4xx", async () => {
  const waits: number[] = [];
  const first = artifactTransportError(new Error("Artifact request failed: HTTP 503"));
  const second = artifactTransportError(new Error("Artifact request failed: HTTP 502"));
  expect(await attempt([first, second], waits)).toEqual({ calls: [1, 2], result: second });
  expect(waits).toEqual([1000]);
  for (const status of [400, 401, 403, 404, 429]) {
    await rm(budget, { force: true });
    const error = artifactTransportError(new Error(`Artifact request failed: HTTP ${status}`));
    expect(error).not.toBeInstanceOf(RetryableRunnerError);
    const statusWaits: number[] = [];
    expect(await attempt([error], statusWaits)).toEqual({ calls: [1], result: error });
    expect(statusWaits).toEqual([]);
  }
});

const require = createRequire(import.meta.url);
const { yazl } = require(join(dirname(require.resolve("playwright-core/package.json")), "lib/utilsBundle.js")) as {
  yazl: { ZipFile: new () => {
    addBuffer(bytes: Buffer, path: string, options?: { mode: number }): void;
    end(): void;
    outputStream: AsyncIterable<Buffer>;
  } };
};
async function zipWith(mode: number): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  zip.addBuffer(Buffer.from("candidate"), "entry/data.txt", { mode });
  zip.end();
  const chunks = [];
  for await (const chunk of zip.outputStream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

test("reads a valid build ZIP and rejects a symlink entry", async () => {
  await extractArtifact(await zipWith(0o100644), directory);
  expect(await readFile(join(directory, "entry/data.txt"), "utf8")).toBe("candidate");
  await expect(extractArtifact(await zipWith(0o120777), directory)).rejects.toThrow("Invalid ZIP entry");
});

test("the shard runner retries a labelled command and preserves both attempts", async () => {
  await writeFile(join(directory, "package.json"), JSON.stringify({
    scripts: { "tooltip:check": "bun fixture.ts", "other:check": "bun other.ts" },
  }));
  await writeFile(join(directory, "fixture.ts"), `
    if (await Bun.file(".cache/ci-retry-used").exists()) {
      await Bun.write("analysis/tooltip-colours/after.txt", process.argv[2]);
    } else {
      await Bun.write("analysis/tooltip-colours/before.txt", "first");
      process.exit(86);
    }
  `);
  await writeFile(join(directory, "other.ts"), 'await Bun.write("analysis/other.txt", "second group");\n');
  const groups = [
    { group: "tooltip-hide-delay", browsers: "chromium webkit", checks: ["tooltip:check"], args: "--fixture-arg" },
    { group: "other", browsers: "chromium", checks: ["other:check"] },
  ];
  const result = await Bun.spawn([process.execPath, resolve("scripts/ci-browser-shard.ts"), JSON.stringify(groups)], {
    cwd: directory, stdout: "pipe", stderr: "pipe",
  }).exited;
  expect(result).toBe(0);
  const evidence = join(directory, "build/ci-browser-evidence");
  expect(await readFile(join(evidence, "tooltip-hide-delay/first-attempt/tooltip-colours/before.txt"), "utf8")).toBe("first");
  expect(await readFile(join(evidence, "tooltip-hide-delay/analysis/tooltip-colours/after.txt"), "utf8")).toBe("--fixture-arg");
  expect(await readFile(join(evidence, "other/analysis/other.txt"), "utf8")).toBe("second group");
});

test("verifies the exact build tree even when Git sees a different workspace owner", async () => {
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(["git", ...args], { cwd: directory, stderr: "pipe" });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    return result.stdout.toString().trim();
  };
  git("init", "--quiet");
  git("-c", "user.name=CI fixture", "-c", "user.email=ci@example.invalid", "commit", "--quiet", "--allow-empty", "-m", "Build");
  const tree = git("rev-parse", "HEAD^{tree}");
  const env = {
    ...process.env,
    GITHUB_WORKSPACE: directory,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TEST_ASSUME_DIFFERENT_OWNER: "1",
    CI_ARTIFACT_ID: "1",
    CI_ARTIFACT_DIGEST: "a".repeat(64),
    GITHUB_RUN_ID: "2",
    GITHUB_API_URL: "http://example.invalid",
    GITHUB_REPOSITORY: "test/material",
    CI_ARTIFACT_TOKEN: "offline-test",
  };
  const untrusted = Bun.spawnSync(["git", "rev-parse", "HEAD^{tree}"], { cwd: directory, env, stderr: "pipe" });
  expect(untrusted.exitCode).not.toBe(0);
  expect(untrusted.stderr.toString()).toContain("detected dubious ownership");

  const download = (receipt: string) => Bun.spawnSync(
    [process.execPath, resolve("scripts/ci-artifact.ts"), "dist"],
    { cwd: directory, env: { ...env, CI_ARTIFACT_TREE: receipt }, stderr: "pipe" },
  );
  // The HTTP URL acts as an offline sentinel that is reached only after tree verification.
  expect(download(tree).stderr.toString()).toContain("Artifact requests require HTTPS");
  expect(download("0".repeat(40)).stderr.toString()).toContain("Build artifact tree does not match the consumer checkout");
  await rm(join(directory, ".git"), { recursive: true, force: true });
  const missing = download(tree).stderr.toString();
  expect(missing).toContain("Could not resolve the consumer checkout tree");
  expect(missing).toContain("not a git repository");
});
