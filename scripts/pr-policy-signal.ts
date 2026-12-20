import { listOpenPulls } from "./main-ci-proof";

// Resolve a signal through GitHub metadata. Workflow names and run titles
// identify no pull request and carry no authority.
export type PrSignalRequest = (path: string, method?: string, data?: unknown) => Promise<Response>;

const PR_SIGNAL = { event: "pull_request", path: ".github/workflows/pr-policy-signal.yml" };
const REVIEW_SIGNAL = { event: "pull_request_review", path: ".github/workflows/merge-evidence-review-signal.yml" };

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
  { allowReview = false, base }: { allowReview?: boolean; base?: string } = {},
): Promise<T | null> {
  const run = (payload as { workflow_run?: WorkflowRun } | null)?.workflow_run;
  if (!run || run.repository?.full_name !== repository || run.conclusion !== "success") return null;
  const acceptedSignal = [PR_SIGNAL, ...(allowReview ? [REVIEW_SIGNAL] : [])]
    .some((signal) => run.event === signal.event && run.path === signal.path);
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
