// Event data supplies issue numbers and release metadata, never executable code.
const repository = "floor/material";
const teamLogins = new Set(["floor", "drjonze"]);
const draftAwareActions = new Set(["opened", "reopened", "edited"]);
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
  base: { ref: string; repo: { full_name: string } };
  head: { ref: string };
  draft?: boolean;
  merged?: boolean;
  merge_commit_sha?: string | null;
}

interface Event {
  action: string;
  repository: { full_name: string };
  pull_request?: Pull;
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

// Read only JSON at the merged revision. A later push must not change the release note.
async function releaseFor(pull: Pull, sha: string, request: Request): Promise<string> {
  const base = pull.base.ref;
  if (base !== "next" && !/^\d+\.\d+\.x$/.test(base)) return "a future release";
  const response = await request(`https://raw.githubusercontent.com/${repository}/${sha}/package.json`, {
    redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Cannot read merged package.json (HTTP ${response.status})`);
  const { version } = await response.json() as { version: string };
  const parts = /^(\d+\.\d+)\.(\d+)$/.exec(version);
  if (!parts) throw new Error("Expected a stable version in the merged package.json");
  if (base === "next") return `the next \`${version}-next.N\` preview and \`${version}\``;
  if (pull.head.ref.startsWith("release/")) return `\`${version}\``;
  return `\`${parts[1]}.${Number(parts[2]) + 1}\``;
}

export async function updateIssueStatus(eventName: string, event: Event, token: string, request: Request = fetch) {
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

  const { action, pull_request: pull, comment, issue } = event;
  let status: Status;
  let targets: Set<number>;
  if (eventName === "issue_comment") {
    if (action !== "created" || !issue || issue.pull_request || !comment?.body.startsWith("Claim")
      || !teamLogins.has(comment.user.login.toLowerCase())) return;
    targets = new Set([issue.number]);
    status = "In progress";
  } else if (eventName === "pull_request_target" && pull && pull.base.repo.full_name === repository) {
    targets = linkedIssues(pull.body);
    if (!targets.size) return;
    if (draftAwareActions.has(action)) status = pull.draft ? "In progress" : "In review";
    else if (action === "ready_for_review") status = "In review";
    else if (action === "converted_to_draft") status = "In progress";
    else if (action === "closed" && pull.merged === true) status = "Done";
    else if (action === "closed" && pull.merged === false) {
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
      const close = status === "Done" && pull && pull.base.ref !== "main";
      if (close) {
        const sha = pull.merge_commit_sha;
        if (!sha || !/^[0-9a-f]{40}$/.test(sha)) throw new Error("Missing merge SHA");
        const base = pull.base.ref;
        if (!mergeComment) {
          const release = await releaseFor(pull, sha, request);
          mergeComment = `Merged into \`${base}\` in #${pull.number} (${sha}). It ships in ${release}.`;
        }
      }
      const updated = await api<Issue>(path, "PATCH", close
        ? { status, state: "closed", state_reason: "completed" }
        : { status });
      if (updated.status?.name !== status) throw new Error(`API did not confirm ${status} on #${number}`);
      // A failed close can be retried without posting the release note twice.
      if (close) await api(`${path}/comments`, "POST", { body: mergeComment });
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
  await updateIssueStatus(GITHUB_EVENT_NAME, await Bun.file(GITHUB_EVENT_PATH).json(), GITHUB_TOKEN);
}
