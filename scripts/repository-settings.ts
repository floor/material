import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const repository = "floor/material";
const configPath = ".github/repository-settings.json";
const repositoryUrl = `https://api.github.com/repos/${repository}`;
const approvalUrl = `${repositoryUrl}/actions/permissions/fork-pr-contributor-approval`;

const mergeKeys = ["allow_merge_commit", "allow_squash_merge", "allow_rebase_merge", "allow_auto_merge"] as const;
const approvalPolicies = ["first_time_contributors_new_to_github", "first_time_contributors", "all_external_contributors"] as const;
const settingKeys = ["approval_policy", ...mergeKeys] as const;

type MergeKey = typeof mergeKeys[number];
type ApprovalPolicy = typeof approvalPolicies[number];
type Settings = Record<MergeKey, boolean> & { approval_policy: ApprovalPolicy };
type Log = (message: string) => void;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Expected a repository settings object.");
  }
  return value as Record<string, unknown>;
}

function mergeSettings(value: Record<string, unknown>): Record<MergeKey, boolean> {
  const { allow_merge_commit, allow_squash_merge, allow_rebase_merge, allow_auto_merge } = value;
  if (typeof allow_merge_commit !== "boolean" || typeof allow_squash_merge !== "boolean" ||
      typeof allow_rebase_merge !== "boolean" || typeof allow_auto_merge !== "boolean") {
    throw new Error("Expected a boolean for each repository merge setting.");
  }
  return { allow_merge_commit, allow_squash_merge, allow_rebase_merge, allow_auto_merge };
}

function approvalPolicy(value: unknown): ApprovalPolicy {
  const policy = approvalPolicies.find(policy => policy === value);
  if (!policy) throw new Error("Unexpected fork contributor approval policy.");
  return policy;
}

function readConfig(value: unknown): Settings {
  const config = record(value);
  for (const key of Object.keys(config)) {
    if (!settingKeys.some(setting => setting === key)) {
      throw new Error(`Unknown repository setting ${JSON.stringify(key)}.`);
    }
  }
  return { approval_policy: approvalPolicy(config.approval_policy), ...mergeSettings(config) };
}

async function githubRequest(
  request: typeof fetch,
  token: string,
  url: string,
  method: "GET" | "PATCH" | "PUT",
  body?: Partial<Settings>,
): Promise<Response> {
  const endpoint = url === repositoryUrl ? "repository" : "fork contributor approval";
  let response: Response;
  try {
    response = await request(url, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(`${method} ${endpoint} request failed.`);
  }
  if (!response.ok) throw new Error(`${method} ${endpoint} returned HTTP ${response.status}.`);
  return response;
}

async function readCurrent(request: typeof fetch, token: string): Promise<Settings> {
  const [approvals, repo] = await Promise.all([
    githubRequest(request, token, approvalUrl, "GET"),
    githubRequest(request, token, repositoryUrl, "GET"),
  ]);
  let approvalData: unknown;
  let repoData: unknown;
  try {
    [approvalData, repoData] = await Promise.all([approvals.json(), repo.json()]);
  } catch {
    throw new Error("GitHub returned invalid repository settings JSON.");
  }
  return {
    approval_policy: approvalPolicy(record(approvalData).approval_policy),
    ...mergeSettings(record(repoData)),
  };
}

export async function reconcileSettings(
  config: unknown,
  mode: "apply" | "drift",
  token?: string,
  request: typeof fetch = fetch,
  log: Log = console.log,
): Promise<void> {
  const desired = readConfig(config);
  if (!token?.trim()) throw new Error("SETTINGS_TOKEN is required to read or apply repository settings.");

  const before = await readCurrent(request, token);
  log(`Before: ${JSON.stringify(before)}`);
  const changed = settingKeys.filter(key => before[key] !== desired[key]);
  for (const key of changed) {
    log(`${key}: ${JSON.stringify(before[key])} → ${JSON.stringify(desired[key])}`);
  }
  if (changed.length === 0) {
    log(`After: ${JSON.stringify(before)}`);
    log("Repository settings match.");
    return;
  }
  if (mode === "drift") throw new Error("Repository settings drift detected.");

  const mergePatch: Partial<Record<MergeKey, boolean>> = {};
  for (const key of mergeKeys) {
    if (before[key] !== desired[key]) mergePatch[key] = desired[key];
  }
  if (Object.keys(mergePatch).length) await githubRequest(request, token, repositoryUrl, "PATCH", mergePatch);
  if (before.approval_policy !== desired.approval_policy) {
    await githubRequest(request, token, approvalUrl, "PUT", { approval_policy: desired.approval_policy });
  }

  const after = await readCurrent(request, token);
  log(`After: ${JSON.stringify(after)}`);
  if (settingKeys.some(key => after[key] !== desired[key])) {
    throw new Error("Repository settings differ after the update.");
  }
  log("Repository settings applied and verified.");
}

async function readConfigFile(): Promise<unknown> {
  const text = await readFile(configPath, "utf8").catch(() => {
    throw new Error(`Could not read ${configPath}.`);
  });
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${configPath} contains invalid JSON.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    const dryRun = args.length === 1 && args[0] === "--dry-run";
    if (args.length && !dryRun) throw new Error("Usage: node --experimental-strip-types scripts/repository-settings.ts [--dry-run]");
    if (dryRun) {
      if (process.env.GITHUB_ACTIONS === "true") throw new Error("--dry-run is for local use only.");
      const desired = readConfig(await readConfigFile());
      console.log("Dry run: live settings were not checked.");
      console.log(`Desired settings: ${JSON.stringify(desired)}`);
    } else {
      const { GITHUB_REPOSITORY, GITHUB_REF, GITHUB_EVENT_NAME, SETTINGS_TOKEN } = process.env;
      if (GITHUB_REPOSITORY !== repository || GITHUB_REF !== "refs/heads/main" ||
          (GITHUB_EVENT_NAME !== "push" && GITHUB_EVENT_NAME !== "workflow_dispatch" && GITHUB_EVENT_NAME !== "schedule")) {
        throw new Error("Repository settings require a trusted main workflow run.");
      }
      const config: unknown = await readConfigFile();
      await reconcileSettings(config, GITHUB_EVENT_NAME === "schedule" ? "drift" : "apply", SETTINGS_TOKEN);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Repository settings failed.");
    process.exitCode = 1;
  }
}
