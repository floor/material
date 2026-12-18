// Download exactly the artifact emitted by this run's build job.
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { get } from "node:https";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { RetryableRunnerError, runnerRetryBudget, withRunnerRetry } from "./ci-retry";

interface ZipEntry {
  fileName: string;
  externalFileAttributes: number;
}

interface ZipFile {
  eachEntry(): AsyncIterable<ZipEntry>;
  openReadStreamPromise(entry: ZipEntry): Promise<NodeJS.ReadableStream>;
  close(): void;
}

// The pinned Playwright toolchain already ships this ZIP reader.
const require = createRequire(import.meta.url);
const { yauzl } = require(join(dirname(require.resolve("playwright-core/package.json")), "lib/utilsBundle.js")) as {
  yauzl: { fromBufferPromise(bytes: Buffer, options: { lazyEntries: boolean; strictFileNames: boolean }): Promise<ZipFile> };
};

export async function extractArtifact(bytes: Buffer, directory: string) {
  const zip = await yauzl.fromBufferPromise(bytes, { lazyEntries: true, strictFileNames: true });
  const seen = new Set<string>();
  try {
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      const path = resolve(directory, name);
      const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
      if (!relative(directory, path) || name.includes("\\") ||
        name.split("/").some(part => part === ".." || part === ".") ||
        relative(directory, path).startsWith("../") || seen.has(path) ||
        (mode && mode !== 0o100000 && mode !== 0o040000)) {
        throw new Error(`Invalid ZIP entry: ${name}`);
      }
      seen.add(path);
      if (name.endsWith("/")) {
        await mkdir(path, { recursive: true });
      } else {
        const stream = await zip.openReadStreamPromise(entry);
        const chunks = [];
        for await (const chunk of stream) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, Buffer.concat(chunks), { flag: "wx" });
      }
    }
    if (!seen.size) throw new Error("Empty artifact ZIP");
  } finally {
    zip.close();
  }
}

const ARTIFACT_HTTP_RETRY_BACKOFF_MS = 1_000;

export function artifactTransportError(error: unknown): unknown {
  if (error instanceof Error && (error as NodeJS.ErrnoException).code === "ECONNRESET") {
    return new RetryableRunnerError("artifact ECONNRESET", error);
  }
  if (error instanceof Error) {
    const status = /^Artifact request failed: HTTP (\d{3})$/.exec(error.message)?.[1];
    if (status !== undefined && Number(status) >= 500 && Number(status) <= 599) {
      return new RetryableRunnerError("artifact HTTP 5xx", error, ARTIFACT_HTTP_RETRY_BACKOFF_MS);
    }
  }
  return error;
}

export async function artifactRequest(url: URL, token?: string) {
  if (url.protocol !== "https:") throw new Error("Artifact requests require HTTPS");
  try {
    const response = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
      const request = get(url, { agent: false, headers: { "User-Agent": "material-ci-artifact", ...(token ? { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } : {}) } }, resolve);
      request.on("error", reject);
      request.setTimeout(60_000, () => request.destroy(new Error("Artifact request timed out")));
    });
    if (response.statusCode === 302 && token && response.headers.location) {
      response.resume();
      return { redirect: response.headers.location, body: Buffer.alloc(0) };
    }
    if (response.statusCode !== 200) {
      response.resume();
      throw new Error(`Artifact request failed: HTTP ${response.statusCode}`);
    }
    const chunks: Buffer[] = [];
    for await (const chunk of response) chunks.push(Buffer.from(chunk));
    return { body: Buffer.concat(chunks) };
  } catch (error) {
    throw artifactTransportError(error);
  }
}

async function download() {
  const { CI_ARTIFACT_ID: id, CI_ARTIFACT_DIGEST: digest, CI_ARTIFACT_TREE: tree, GITHUB_RUN_ID: run,
    GITHUB_API_URL: api, GITHUB_REPOSITORY: repo, CI_ARTIFACT_TOKEN: token } = process.env;
  const destination = process.argv[2];
  const artifactName = process.argv[3] ?? destination;
  if (!id || !/^\d+$/.test(id) || !digest || !/^[a-f0-9]{64}$/.test(digest) ||
    !tree || !run || !api || !repo || !token || !destination) {
    throw new Error("Missing or invalid build artifact receipt");
  }
  // Checkout's temporary safe-directory setting does not carry into this step.
  const workspace = realpathSync(process.env.GITHUB_WORKSPACE ?? process.cwd());
  const actualTree = Bun.spawnSync([
    "git", "-c", `safe.directory=${workspace}`, "-C", workspace, "rev-parse", "--verify", "HEAD^{tree}",
  ], { stderr: "pipe" });
  if (actualTree.exitCode !== 0) {
    throw new Error(`Could not resolve the consumer checkout tree: ${actualTree.stderr.toString().trim()}`);
  }
  if (actualTree.stdout.toString().trim() !== tree) {
    throw new Error("Build artifact tree does not match the consumer checkout");
  }
  const artifact = `${api}/repos/${repo}/actions/artifacts/${id}`;
  const target = resolve(destination);
  const temporary = await mkdtemp(join(dirname(target), ".ci-artifact-"));
  try {
    await withRunnerRetry(runnerRetryBudget, async () => {
      const metadata = JSON.parse((await artifactRequest(new URL(artifact), token)).body.toString()) as {
        id: number; name: string; expired: boolean; digest: string; workflow_run?: { id: number };
      };
      if (String(metadata.id) !== id || metadata.name !== artifactName || metadata.expired ||
        metadata.digest !== `sha256:${digest}` || String(metadata.workflow_run?.id) !== run) {
        throw new Error("Artifact metadata does not match the current build receipt");
      }
      const { redirect } = await artifactRequest(new URL(`${artifact}/zip`), token);
      if (!redirect) throw new Error("Artifact download did not provide a signed URL");
      const { body } = await artifactRequest(new URL(redirect));
      if (createHash("sha256").update(body).digest("hex") !== digest) {
        throw new Error("Build artifact archive digest mismatch");
      }
      await extractArtifact(body, temporary);
      await rename(temporary, target);
      console.log(`Verified ${destination} artifact ${id} from run ${run}, tree ${tree}`);
    });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

if (import.meta.main) await download();
