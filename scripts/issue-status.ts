// Event data supplies issue numbers and release metadata, never executable code.
const repository = "floor/material";
const teamLogins = new Set(["floor", "drjonze"]);
const pullActions = new Set(["opened", "reopened", "edited", "ready_for_review", "converted_to_draft", "closed"]);
type Status = "In progress" | "In review" | "Todo" | "Done";

interface Issue {
  number: number;
  state: string;
  state_reason?: string | null;
  pull_request?: unknown;
  status?: { name: string } | null;
}

interface Pull {
  number: number;
  body: string | null;
  state: string;
  base: { ref: string; repo: { full_name: string } };
  head: { ref: string; sha: string; repo: { id: number } | null };
  labels?: { name?: string }[];
  draft?: boolean;
  merged?: boolean;
  merge_commit_sha?: string | null;
}

interface PullDelivery {
  number: number;
  action: string;
  head: string;
}

interface RecorderRun {
  path: string;
  event: string;
  conclusion: string;
  head_sha: string;
  head_branch: string;
  head_repository: { id: number; owner: { login: string } } | null;
  pull_requests?: { number: number }[];
}

interface Event {
  action: string;
  repository: { full_name: string };
  workflow_run?: RecorderRun;
  issue?: Issue;
  comment?: { body: string; user: { login: string } };
}

type Request = (url: string, init: RequestInit) => Promise<Response>;

export function linkedIssues(body: string | null): Set<number> {
  const issues = new Set<number>();
  // Ignore template instructions, quoted replies and examples.
  const text = (body ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*\r?$/gm, " ")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/`[^`\n]*`/g, " ");
  const links = /\b(?:fixes|closes|resolves):?\s+((?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b(?:\s*,\s*#[1-9]\d*\b)*)/gi;
  for (const match of text.matchAll(links)) {
    for (const ref of match[1].matchAll(/(?:#|\/)(\d+)\b/g)) {
      const number = Number(ref[1]);
      if (Number.isSafeInteger(number)) issues.add(number);
    }
  }
  return issues;
}

function hasBackportLabel(pull: Pull): boolean {
  const names = new Set((pull.labels ?? []).map(label => label?.name).filter((name): name is string => typeof name === "string"));
  return names.has("backport") && !names.has("no-backport");
}

async function readPackageVersion(
  ref: string, request: Request, label: string,
): Promise<{ version: string; minor: string; patch: number }> {
  const response = await request(`https://raw.githubusercontent.com/${repository}/${ref}/package.json`, {
    redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Cannot read ${label} package.json (HTTP ${response.status})`);
  const { version } = await response.json() as { version: string };
  const parts = /^(\d+\.\d+)\.(\d+)$/.exec(version);
  if (!parts) throw new Error(`Expected a stable version in the ${label} package.json`);
  return { version, minor: parts[1], patch: Number(parts[2]) };
}

// Read only JSON at the merged revision (or main for a backport-labelled PR into next).
async function releaseFor(pull: Pull, sha: string, request: Request): Promise<string> {
  const base = pull.base.ref;
  if (base !== "next" && !/^\d+\.\d+\.x$/.test(base)) return "a future release";
  if (base === "next" && hasBackportLabel(pull)) {
    const { minor } = await readPackageVersion("main", request, "main");
    return `one of the next \`${minor}\` patches`;
  }
  const { version, minor, patch } = await readPackageVersion(sha, request, "merged");
  if (base === "next") return `the next \`${version}-next.N\` preview and \`${version}\``;
  if (pull.head.ref.startsWith("release/")) return `\`${version}\``;
  return `\`${minor}.${patch + 1}\``;
}

export async function updateIssueStatus(
  eventName: string, event: Event, token: string, request: Request = fetch, delivery?: PullDelivery,
) {
  if (event.repository.full_name !== repository) return;

  async function api<T>(path: string, method = "GET", data?: object): Promise<T> {
    const response = await request(`https://api.github.com/repos/${repository}/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: data && JSON.stringify(data),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`${method} ${path} failed (HTTP ${response.status})`);
    return await response.json() as T;
  }

  const { action, comment, issue, workflow_run: run } = event;
  let pull: Pull | undefined;
  let status: Status;
  let targets: Set<number>;
  if (eventName === "issue_comment") {
    if (action !== "created" || !issue || issue.pull_request || !comment?.body.startsWith("Claim")
      || !teamLogins.has(comment.user.login.toLowerCase())) return;
    targets = new Set([issue.number]);
    status = "In progress";
  } else if (eventName === "workflow_run" && run?.path === ".github/workflows/issue-status-pr.yml"
    && run.event === "pull_request" && run.conclusion === "success") {
    if (!delivery || !Number.isSafeInteger(delivery.number) || delivery.number < 1
      || !pullActions.has(delivery.action) || typeof delivery.head !== "string"
      || !/^[0-9a-f]{40}$/.test(delivery.head) || delivery.head !== run.head_sha
      || !run.head_repository || !Number.isSafeInteger(run.head_repository.id) || !run.head_branch) return;

    const matchesHead = (candidate: Pull): boolean => candidate.base.repo.full_name === repository
      && candidate.head.sha === run.head_sha && candidate.head.ref === run.head_branch
      && candidate.head.repo?.id === run.head_repository?.id;

    if (run.pull_requests?.length) {
      if (!run.pull_requests.some(({ number }) => number === delivery.number)) return;
    } else {
      // Fork runs can omit pull_requests. Accept a unique live PR for this
      // exact source, so an artifact cannot select another PR from that head.
      const source = encodeURIComponent(`${run.head_repository.owner.login}:${run.head_branch}`);
      const candidates = await api<Pull[]>(`pulls?state=all&head=${source}&per_page=100`);
      if (candidates.length === 100) return;
      const matching = candidates.filter(matchesHead);
      if (matching.length !== 1 || matching[0].number !== delivery.number) return;
    }

    pull = await api<Pull>(`pulls/${delivery.number}`);
    if (pull.number !== delivery.number || !matchesHead(pull)) return;
    targets = linkedIssues(pull.body);
    if (!targets.size) return;
    if (pull.state === "open" && delivery.action !== "closed") status = pull.draft ? "In progress" : "In review";
    else if (pull.state === "closed" && delivery.action === "closed" && pull.merged === true) status = "Done";
    else if (pull.state === "closed" && delivery.action === "closed" && pull.merged === false) {
      status = "Todo";
      // One paginated snapshot per close event, across all base branches.
      for (let page = 1; targets.size; page++) {
        const open = await api<Pull[]>(`pulls?state=open&per_page=100&page=${page}`);
        for (const other of open) {
          if (other.number === pull.number) continue;
          for (const number of linkedIssues(other.body)) targets.delete(number);
        }
        if (open.length < 100) break;
      }
    } else return;
  } else return;

  let mergeComment: string | undefined;
  const failures: Error[] = [];
  for (const number of targets) {
    if (!Number.isSafeInteger(number) || number < 1) continue;
    const path = `issues/${number}`;
    try {
      // The issues endpoint also returns PRs. Never reopen an issue on a late delivery.
      const current = await api<Issue>(path);
      if (current.pull_request || current.status?.name === status) continue;
      const completedOnMain = status === "Done" && pull?.base.ref === "main" && current.state_reason === "completed";
      if (current.state !== "open" && !completedOnMain) continue;
      const closingPull = status === "Done" && pull?.base.ref !== "main" ? pull : undefined;
      if (closingPull) {
        const sha = closingPull.merge_commit_sha;
        if (!sha || !/^[0-9a-f]{40}$/.test(sha)) throw new Error("Missing merge SHA");
        const base = closingPull.base.ref;
        if (!mergeComment) {
          const release = await releaseFor(closingPull, sha, request);
          mergeComment = `Merged into \`${base}\` in #${closingPull.number} (${sha}). It ships in ${release}.`;
        }
      }
      const updated = await api<Issue>(path, "PATCH", closingPull
        ? { status, state: "closed", state_reason: "completed" }
        : { status });
      if (updated.status?.name !== status) throw new Error(`API did not confirm ${status} on #${number}`);
      // A failed close can be retried without posting the release note twice.
      if (closingPull) await api(`${path}/comments`, "POST", { body: mergeComment });
      console.log(`#${number} → ${status}`);
    } catch (error) {
      // A broken reference should not prevent updates to the other linked issues.
      failures.push(error instanceof Error ? error : new Error(String(error)));
    }
  }
  if (failures.length) throw new AggregateError(failures, failures.map(error => error.message).join("\n"));
}

if (import.meta.main) {
  const { GITHUB_TOKEN, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH } = process.env;
  if (!GITHUB_TOKEN || !GITHUB_EVENT_NAME || !GITHUB_EVENT_PATH) throw new Error("Missing workflow inputs");
  const delivery = GITHUB_EVENT_NAME === "workflow_run" ? await Bun.file(process.argv[2]).json() : undefined;
  await updateIssueStatus(GITHUB_EVENT_NAME, await Bun.file(GITHUB_EVENT_PATH).json(), GITHUB_TOKEN, fetch, delivery);
}
