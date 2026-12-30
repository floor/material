import { listOpenPulls } from "./main-ci-proof";

// Resolve a signal through GitHub metadata. Workflow names and run titles
// identify no pull request and carry no authority.
export type PrSignalRequest = (path: string, method?: string, data?: unknown) => Promise<Response>;

const PR_SIGNAL = { event: "pull_request", path: ".github/workflows/pr-policy-signal.yml" };
const REVIEW_SIGNAL = { event: "pull_request_review", path: ".github/workflows/merge-evidence-review-signal.yml" };
const CI_SIGNAL = { event: "pull_request", path: ".github/workflows/ci.yml" };

const isAcceptedSignal = (
  run: WorkflowRun,
  options: { allowReview?: boolean; allowCi?: boolean },
): boolean => {
  if (options.allowCi && run.event === CI_SIGNAL.event && run.path === CI_SIGNAL.path) return true;
  if (run.conclusion !== "success") return false;
  return [PR_SIGNAL, ...(options.allowReview ? [REVIEW_SIGNAL] : [])]
    .some((signal) => run.event === signal.event && run.path === signal.path);
};

interface WorkflowRun {
  event?: string;
  path?: string;
  conclusion?: string;
  repository?: { full_name?: string };
  head_repository?: { full_name?: string };
  head_branch?: string;
  head_sha?: string;
  pull_requests?: { number?: number }[];
}

export interface SignalPull {
  number: number;
  state: string;
  head: { sha: string; ref: string; repo?: { full_name: string } | null };
  base: { ref: string; repo: { full_name: string } };
}

export const prPolicyRequest = (repository: string, token: string, base: string): PrSignalRequest =>
  (path, method = "GET", data) => fetch(`${base}/repos/${repository}/${path}`, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });

export async function resolvePrPolicySignal<T extends SignalPull>(
  request: PrSignalRequest,
  payload: unknown,
  repository: string,
  { allowReview = false, allowCi = false, base }: { allowReview?: boolean; allowCi?: boolean; base?: string } = {},
): Promise<T | null> {
  const run = (payload as { workflow_run?: WorkflowRun } | null)?.workflow_run;
  if (!run || run.repository?.full_name !== repository) return null;
  const acceptedSignal = isAcceptedSignal(run, { allowReview, allowCi });
  const headRepo = run.head_repository?.full_name;
  const headBranch = run.head_branch;
  if (!acceptedSignal || !headRepo || !headBranch || !/^[0-9a-f]{40}$/.test(run.head_sha ?? "")) return null;

  const matches = (pull: T): boolean =>
    Number.isSafeInteger(pull.number) && pull.number > 0 && pull.state === "open" &&
    pull.head.sha === run.head_sha && pull.head.ref === headBranch && pull.head.repo?.full_name === headRepo &&
    pull.base.repo.full_name === repository;

  const linked = [...new Set((run.pull_requests ?? []).map(({ number }) => number))];
  if (linked.length > 1) return null;
  let number = linked[0];
  if (!linked.length) {
    // Fork runs omit the PR association. Only one open PR may match
    // the head repository, branch and SHA that GitHub attached to the run.
    const candidates = (await listOpenPulls<T>(request)).filter(matches);
    if (candidates.length !== 1) return null;
    number = candidates[0]?.number;
  }
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1) return null;

  // Fetch current PR metadata regardless of how its number was resolved.
  const response = await request(`pulls/${number}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Could not read PR #${number}: HTTP ${response.status}`);
  const pull: T = await response.json();
  return pull.number === number && matches(pull) && (base === undefined || pull.base.ref === base) ? pull : null;
}

const listCommitPulls = async <T>(request: PrSignalRequest, sha: string): Promise<T[] | null> => {
  const values: T[] = [];
  for (let page = 1; ; page++) {
    const response = await request(`commits/${sha}/pulls?per_page=100&page=${page}`);
    if (!response.ok) return null;
    const data: unknown = await response.json();
    if (!Array.isArray(data)) return null;
    values.push(...data as T[]);
    if (!/rel="next"/.test(response.headers.get("link") ?? "")) return values;
  }
};

/**
 * Resolve the closed pull request a policy signal belongs to. GitHub sends
 * `workflow_run.pull_requests` empty once the pull request is closed, so the
 * match is the commit's pull requests: exactly one closed match on head sha,
 * head branch, head repository and base repository. Another open pull request
 * on the same head leaves the shared status alone.
 */
export async function resolveClosedPrPolicySignal<T extends SignalPull>(
  request: PrSignalRequest,
  payload: unknown,
  repository: string,
  { allowReview = false, allowCi = false, base }: { allowReview?: boolean; allowCi?: boolean; base?: string } = {},
): Promise<T | null> {
  const run = (payload as { workflow_run?: WorkflowRun } | null)?.workflow_run;
  if (!run || run.repository?.full_name !== repository) return null;
  if (!isAcceptedSignal(run, { allowReview, allowCi })) return null;
  const headRepo = run.head_repository?.full_name;
  const headBranch = run.head_branch;
  const headSha = run.head_sha;
  if (!headRepo || !headBranch || !/^[0-9a-f]{40}$/.test(headSha ?? "")) return null;

  const candidates = await listCommitPulls<T>(request, headSha!);
  if (!candidates) return null;
  const matches = candidates.filter((pull) =>
    Number.isSafeInteger(pull.number) && pull.number > 0 && pull.state === "closed" &&
    pull.head?.sha === headSha && pull.head?.ref === headBranch && pull.head?.repo?.full_name === headRepo &&
    pull.base?.repo?.full_name === repository && (base === undefined || pull.base.ref === base));
  if (matches.length !== 1) return null;

  const open = await listOpenPulls<T>(request);
  if (open.some((entry) => entry.state === "open" && entry.head.sha === headSha)) return null;

  const response = await request(`pulls/${matches[0]!.number}`);
  if (!response.ok) return null;
  const pull: T = await response.json();
  return pull.number === matches[0]!.number && pull.state === "closed" &&
    pull.head.sha === headSha && pull.head.ref === headBranch && pull.head.repo?.full_name === headRepo &&
    pull.base.repo.full_name === repository && (base === undefined || pull.base.ref === base)
    ? pull
    : null;
}

/**
 * Resolve every open PR whose policy status must be recomputed for a signal:
 * the signaling PR itself (when still open at the signal head) plus any open PR
 * left behind on a shared SHA when the signaling PR closed or moved away.
 */
export async function resolvePrPolicyTargets<T extends SignalPull>(
  request: PrSignalRequest,
  payload: unknown,
  repository: string,
  options: { allowReview?: boolean; allowCi?: boolean; base?: string } = {},
): Promise<T[]> {
  const { base } = options;
  const run = (payload as { workflow_run?: WorkflowRun } | null)?.workflow_run;
  if (!run || run.repository?.full_name !== repository) return [];
  const acceptedSignal = isAcceptedSignal(run, options);
  const headRepo = run.head_repository?.full_name;
  const headBranch = run.head_branch;
  if (!acceptedSignal || !headRepo || !headBranch || !/^[0-9a-f]{40}$/.test(run.head_sha ?? "")) return [];

  const primary = await resolvePrPolicySignal<T>(request, payload, repository, options);
  const targets = new Map<number, T>();
  if (primary) targets.set(primary.number, primary);

  // Only PR policy signals can represent a PR closing or moving off a shared SHA.
  if (run.event !== PR_SIGNAL.event || run.path !== PR_SIGNAL.path) {
    return [...targets.values()];
  }

  const inventory = await listOpenPulls<T>(request);
  const eligible = (entry: T): boolean =>
    entry.state === "open" &&
    entry.base.repo.full_name === repository &&
    (base === undefined || entry.base.ref === base);

  // If the signaling PR closed or moved before resolution, recompute any open PR still at run.head_sha.
  if (!primary) {
    for (const entry of inventory) {
      if (eligible(entry) && entry.head.sha === run.head_sha) targets.set(entry.number, entry);
    }
    return [...targets.values()];
  }

  // If the signaling PR moved off a previously shared SHA, check the immediately preceding
  // PR policy signal run for this branch and recompute any open PR still at that prior SHA.
  const otherShas = inventory.some((entry) => eligible(entry) && entry.number !== primary.number && entry.head.sha !== run.head_sha);
  if (otherShas) {
    const query = `actions/workflows/pr-policy-signal.yml/runs?branch=${encodeURIComponent(headBranch)}&event=pull_request&per_page=10`;
    const response = await request(query);
    if (response.ok) {
      const data = await response.json() as { workflow_runs?: WorkflowRun[] };
      const prior = (Array.isArray(data.workflow_runs) ? data.workflow_runs : []).find(
        (candidate) =>
          candidate.head_repository?.full_name === headRepo &&
          candidate.head_branch === headBranch &&
          /^[0-9a-f]{40}$/.test(candidate.head_sha ?? "") &&
          candidate.head_sha !== run.head_sha,
      );
      if (prior?.head_sha) {
        for (const entry of inventory) {
          if (eligible(entry) && entry.number !== primary.number && entry.head.sha === prior.head_sha) {
            targets.set(entry.number, entry);
          }
        }
      }
    }
  }

  return [...targets.values()];
}
