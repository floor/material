#!/usr/bin/env bun
/**
 * Dispatches a `material-published` repository_dispatch event to `floor/md3.io`
 * after a verified stable or preview npm publish.
 *
 * When `MD3IO_DISPATCH_TOKEN` is absent, logs one notice and exits 0 so an
 * unconfigured token never fails a release. Never prints or probes secrets.
 */
import { createHash } from "node:crypto";
import { appendFile } from "node:fs/promises";

export type DistTag = "latest" | "next";

export interface DispatchInput {
  version: string;
  distTag: DistTag;
  integrity: string;
  commit: string;
  runId: string | number;
  heapReport?: string;
}

export interface DispatchClientPayload {
  version: string;
  distTag: DistTag;
  integrity: string;
  commit: string;
  runId: string;
  heapReport?: string;
}

export interface DispatchPayload {
  event_type: "material-published";
  client_payload: DispatchClientPayload;
}

export interface DispatchOptions {
  token?: string;
  repository?: string;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
}

export interface DispatchResult {
  dispatched: boolean;
  skipped?: boolean;
  status?: number;
  payload: DispatchPayload;
}

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SRI_SHA512 = /^sha512-[A-Za-z0-9+/]+={0,2}$/;
const HEX_SHA = /^[a-f0-9]{40}$/;
const RUN_ID = /^\d+$/;

export function computeTarballIntegrity(bytes: Uint8Array): { sha512Hex: string; integrity: string } {
  const sha512Hex = createHash("sha512").update(bytes).digest("hex");
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  return { sha512Hex, integrity };
}

export function buildDispatchPayload(input: DispatchInput): DispatchPayload {
  const version = input.version.trim();
  const integrity = input.integrity.trim();
  const commit = input.commit.trim();
  const runId = String(input.runId).trim();
  const heapReport = input.heapReport?.trim() || undefined;

  if (!SEMVER.test(version)) {
    throw new Error(`invalid version "${version}"`);
  }
  if (input.distTag !== "latest" && input.distTag !== "next") {
    throw new Error(`invalid distTag "${String(input.distTag)}" (expected "latest" or "next")`);
  }
  if (!SRI_SHA512.test(integrity)) {
    throw new Error(`invalid SRI sha512 integrity "${integrity}"`);
  }
  if (!HEX_SHA.test(commit)) {
    throw new Error(`invalid 40-hex commit "${commit}"`);
  }
  if (!RUN_ID.test(runId) || Number(runId) <= 0) {
    throw new Error(`invalid runId "${runId}"`);
  }

  const client_payload: DispatchClientPayload = {
    version,
    distTag: input.distTag,
    integrity,
    commit,
    runId,
    ...(heapReport ? { heapReport } : {}),
  };
  return {
    event_type: "material-published",
    client_payload,
  };
}

export async function dispatchToMd3io(
  input: DispatchInput,
  options: DispatchOptions = {},
): Promise<DispatchResult> {
  const payload = buildDispatchPayload(input);
  const log = options.log ?? ((line: string) => console.log(line));
  const token = options.token?.trim() ?? "";

  if (!token) {
    log("::notice::MD3IO_DISPATCH_TOKEN is not configured; skipping floor/md3.io repository_dispatch");
    return { dispatched: false, skipped: true, payload };
  }

  const repository = options.repository ?? "floor/md3.io";
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(`https://api.github.com/repos/${repository}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`repository_dispatch to ${repository} failed (HTTP ${response.status})`);
  }

  log(
    `Dispatched material-published to ${repository}: ${payload.client_payload.version} (${payload.client_payload.distTag})`,
  );
  return { dispatched: true, status: response.status, payload };
}

if (import.meta.main) {
  const {
    DISPATCH_VERSION = "",
    DISPATCH_DIST_TAG = "",
    DISPATCH_INTEGRITY = "",
    DISPATCH_COMMIT = "",
    DISPATCH_RUN_ID = "",
    DISPATCH_HEAP_REPORT = "",
    MD3IO_DISPATCH_TOKEN = "",
    MD3IO_REPOSITORY = "floor/md3.io",
    GITHUB_STEP_SUMMARY,
  } = process.env;

  try {
    const result = await dispatchToMd3io(
      {
        version: DISPATCH_VERSION,
        distTag: DISPATCH_DIST_TAG as DistTag,
        integrity: DISPATCH_INTEGRITY,
        commit: DISPATCH_COMMIT,
        runId: DISPATCH_RUN_ID,
        heapReport: DISPATCH_HEAP_REPORT || undefined,
      },
      {
        token: MD3IO_DISPATCH_TOKEN,
        repository: MD3IO_REPOSITORY,
      },
    );
    if (GITHUB_STEP_SUMMARY) {
      const summary = result.skipped
        ? "md3.io dispatch skipped: MD3IO_DISPATCH_TOKEN is not configured.\n"
        : `Dispatched \`material-published\` to \`${MD3IO_REPOSITORY}\` for \`${result.payload.client_payload.version}\` (\`${result.payload.client_payload.distTag}\`).\n`;
      await appendFile(GITHUB_STEP_SUMMARY, summary);
    }
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : "notify-md3io failed"}`);
    process.exitCode = 1;
  }
}
