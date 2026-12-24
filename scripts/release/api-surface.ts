#!/usr/bin/env bun
// scripts/release/api-surface.ts
/**
 * API surface check for pull requests into `next`.
 *
 * A pull request carrying the `backport` label may not change the public API
 * surface: the export and type-shape fixtures, or package.json's `exports`
 * map. Other pull requests, and backport pull requests with no surface change,
 * pass. The result is published as the `api-surface` commit status at the PR
 * head.
 */
import {
  apiSurfaceChanges,
  apiSurfaceFailureMessage,
  apiSurfaceStatusDescription,
} from "../api-surface";
import { listOpenPulls, otherOpenPullsAtHead } from "../main-ci-proof";
import { BACKPORT_LABEL } from "./backport-label";
import {
  prPolicyRequest,
  resolvePrPolicyTargets,
  type PrSignalRequest,
  type SignalPull,
} from "../pr-policy-signal";

const CONTEXT = "api-surface";

interface ApiSurfacePull extends SignalPull {
  title?: string;
  labels?: { name?: string }[];
  base: SignalPull["base"] & { sha?: string };
}

async function listPullFiles(request: PrSignalRequest, number: number): Promise<string[]> {
  const files: string[] = [];
  for (let page = 1; page <= 10; page++) {
    const response = await request(`pulls/${number}/files?per_page=100&page=${page}`);
    if (!response.ok) throw new Error(`Could not read files for PR #${number}: HTTP ${response.status}`);
    const batch = await response.json() as { filename?: unknown }[];
    if (!Array.isArray(batch)) throw new Error(`Could not read files for PR #${number}: invalid response`);
    for (const file of batch) {
      if (typeof file.filename === "string") files.push(file.filename);
    }
    if (batch.length < 100) break;
  }
  return files;
}

async function readPackageJsonAt(request: PrSignalRequest, sha: string): Promise<string> {
  const response = await request(`contents/package.json?ref=${sha}`);
  if (!response.ok) throw new Error(`Could not read package.json at ${sha}: HTTP ${response.status}`);
  const data = await response.json() as { content?: unknown; encoding?: unknown };
  if (data.encoding !== "base64" || typeof data.content !== "string") {
    throw new Error(`Could not read package.json at ${sha}: unexpected contents response`);
  }
  return Buffer.from(data.content, "base64").toString("utf8");
}

async function readMergeBase(request: PrSignalRequest, baseSha: string, headSha: string): Promise<string> {
  const response = await request(`compare/${baseSha}...${headSha}?per_page=1`);
  if (!response.ok) throw new Error(`Could not read the compare merge base: HTTP ${response.status}`);
  const data = await response.json() as { merge_base_commit?: { sha?: unknown } };
  const sha = data.merge_base_commit?.sha;
  if (typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha)) {
    throw new Error("Could not read the compare merge base commit");
  }
  return sha;
}

export async function publishApiSurface(
  request: PrSignalRequest,
  payload: unknown,
  repository: string,
  runUrl?: string,
): Promise<number> {
  const targets = await resolvePrPolicyTargets<ApiSurfacePull>(request, payload, repository, { base: "next" });
  if (!targets.length) {
    console.log("API surface gate: no current pull request into next.");
    return 0;
  }
  const inventory = await listOpenPulls<ApiSurfacePull>(request);
  for (const pull of targets) {
    const current = inventory.find((entry) => entry.number === pull.number);
    if (!current || current.state !== "open" || current.head.sha !== pull.head.sha || current.base.ref !== "next") {
      console.log("API surface gate: pull request changed after signal resolution.");
      continue;
    }
    const others = otherOpenPullsAtHead(inventory, pull.head.sha, pull.number);
    let state: "success" | "failure";
    let description: string;
    if (others.length) {
      const sharedHead = [pull.number, ...others].map((number) => `#${number}`).join(", ");
      state = "failure";
      description = `Commit status is shared by open PRs ${sharedHead}; use distinct PR heads.`;
      console.log(description);
    } else {
      const files = await listPullFiles(request, pull.number);
      const baseSha = pull.base.sha ?? "";
      if (!/^[0-9a-f]{40}$/.test(baseSha)) throw new Error(`Could not read the base commit for PR #${pull.number}`);
      const [mergeBaseSha, headPackage] = await Promise.all([
        readMergeBase(request, baseSha, pull.head.sha),
        readPackageJsonAt(request, pull.head.sha),
      ]);
      const basePackage = await readPackageJsonAt(request, mergeBaseSha);
      const changed = apiSurfaceChanges(files, basePackage, headPackage);
      const labels = (current.labels ?? []).map((label) => label.name ?? "").filter(Boolean);
      const violation = labels.includes(BACKPORT_LABEL) && changed.length > 0;
      state = violation ? "failure" : "success";
      description = violation ? apiSurfaceStatusDescription(changed) : "No public API surface change";
      if (violation) console.log(`${apiSurfaceFailureMessage(changed)} (#${pull.number})`);
    }
    const response = await request(`statuses/${pull.head.sha}`, "POST", {
      state,
      context: CONTEXT,
      description,
      ...(runUrl ? { target_url: runUrl } : {}),
    });
    if (!response.ok) throw new Error(`Could not publish API surface status: HTTP ${response.status}`);
  }
  return 0;
}

if (import.meta.main) {
  const {
    GITHUB_TOKEN: token,
    GITHUB_REPOSITORY: repository,
    GITHUB_API_URL: base = "https://api.github.com",
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_SERVER_URL: server,
    GITHUB_RUN_ID: id,
  } = process.env;
  if (!token || !repository || !eventPath) throw new Error("Missing GitHub workflow credentials or event");
  const runUrl = server && id ? `${server}/${repository}/actions/runs/${id}` : undefined;
  process.exitCode = await publishApiSurface(
    prPolicyRequest(repository, token, base),
    await Bun.file(eventPath).json(),
    repository,
    runUrl,
  );
}
