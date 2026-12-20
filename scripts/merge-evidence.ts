// Read the merge evidence for one pull request from GitHub and post the
// `merge-evidence` commit status on its head. It never checks out or runs the
// pull request's code: every input comes from the GitHub API.
import { readFileSync } from "node:fs";

export interface MergeEvidenceRules {
  source: { repository: string; path: string; commit: string };
  repository: string;
  bases: string[];
  lanes: Record<string, { reviewers: number; distinctLabs?: boolean; [key: string]: unknown }>;
  labs: Record<string, { models: string[]; continent?: string }>;
  labMatch: string;
  reviewers: { address: string; lab: string; note?: string }[];
  gateLog: Record<string, unknown>;
}

export interface Pull {
  number: number;
  state: string;
  draft: boolean;
  base: { ref: string; sha: string };
  head: { sha: string };
  user?: { login?: string; type?: string };
}

export interface Commit {
  sha: string;
  parents?: { sha: string }[];
  commit: { message: string };
}

export interface Comment {
  id?: number;
  user?: { login?: string; type?: string };
  created_at: string;
  body: string | null;
}

export interface Review extends Comment {
  state: string;
  commit_id?: string;
  submitted_at?: string;
}

export interface CompareInfo {
  status: string;
  ahead_by?: number;
  behind_by?: number;
}

export interface RunInfo {
  id: number | string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  html_url?: string;
}

export interface GateLogRow {
  gate: string;
  command: string;
  result: string;
  seconds: number;
}

export interface ParsedGateLog {
  rows: GateLogRow[];
  head?: string;
  next?: string;
  lane?: string;
  engines?: string;
  size?: string;
  fullCi: string[];
  result?: string;
  total?: number;
  signatureLab: string | null;
  gaps: string[];
}

export interface EvidenceInput {
  rules: MergeEvidenceRules;
  head: string;
  pull: Pull;
  branchTip: string;
  commits: Commit[];
  comments: Comment[];
  reviews: Review[];
  compare: (base: string, head: string) => CompareInfo | null | Promise<CompareInfo | null>;
  run: (id: string) => RunInfo | null | Promise<RunInfo | null>;
}

export interface EvidenceResult {
  ok: boolean;
  gaps: string[];
  lane?: string;
  reviewerLabs: string[];
  authorLabs: string[];
  fullCi: string[];
  behindBy: number;
}

type GateLogRules = {
  marker?: string;
  header?: string;
  head?: string;
  next?: string;
  lane?: string;
  row?: string;
  engines?: string;
  size?: string;
  fullCi?: string;
  result?: string;
  total?: string;
  signature?: string;
};

const AGENT_LINE = /^\s*(?:\*\*)?Agent:\s*(?:\*\*)?\s*(.+?)\s*$/mi;
const APPROVE_LINE = /^\s*(?:[*_`~]+)?(?:approve[ds]?|sign(?:ed)?|lgtm)\b/i;
const CHANGES_LINE = /^\s*(?:[*_`~]+)?(?:changes\s+(?:needed|requested)|request(?:ed)?\s+changes|blocking|blocked|do\s+not\s+merge|not\s+approved)\b/i;

/** The first Agent line's text (model · role) in a comment, review or commit message. */
export const agentLineOf = (body: string | null | undefined): string | null => {
  const match = (body ?? "").match(AGENT_LINE);
  return match ? match[1]!.trim() : null;
};

/** Map an Agent line to its lab: the first lab whose model prefixes the model text before " · ". */
export const labOf = (agentText: string, rules: MergeEvidenceRules): string | null => {
  const model = agentText.split("·", 1)[0]!.trim().toLowerCase();
  if (!model) return null;
  for (const [lab, entry] of Object.entries(rules.labs)) {
    if ((entry.models ?? []).some(prefix => model.startsWith(prefix.toLowerCase()))) return lab;
  }
  return null;
};

/** Labs named by non-merge commits' Agent trailers, in commit order. */
export const authorLabs = (commits: Commit[], rules: MergeEvidenceRules): string[] => {
  const labs: string[] = [];
  for (const commit of commits) {
    if ((commit.parents?.length ?? 0) > 1) continue;
    const line = agentLineOf(commit.commit?.message);
    if (!line) continue;
    const lab = labOf(line, rules);
    if (lab && !labs.includes(lab)) labs.push(lab);
  }
  return labs;
};

const lineMatches = (pattern: string | undefined, lines: string[]): RegExpMatchArray[] => {
  if (!pattern) return [];
  let regex: RegExp;
  try {
    regex = new RegExp(pattern);
  } catch {
    return [];
  }
  const matches: RegExpMatchArray[] = [];
  for (const line of lines) {
    const match = line.match(regex);
    if (match) matches.push(match);
  }
  return matches;
};

/** Parse one gate log v1 comment against the vendored rules. */
export const parseGateLog = (body: string, rules: MergeEvidenceRules): ParsedGateLog => {
  const spec = rules.gateLog as GateLogRules;
  const lines = body.split(/\r?\n/);
  const gaps: string[] = [];
  const parsed: ParsedGateLog = { rows: [], fullCi: [], signatureLab: null, gaps };

  if (!spec.marker || !body.includes(spec.marker)) gaps.push("marker missing");
  if (lineMatches(spec.header, lines).length !== 1) gaps.push("Gate log v1 header missing or repeated");

  const one = (pattern: string | undefined, label: string): string | undefined => {
    const matches = lineMatches(pattern, lines);
    if (matches.length === 0) {
      gaps.push(`${label} missing`);
      return undefined;
    }
    if (matches.length > 1) gaps.push(`${label} appears ${matches.length} times`);
    return (matches[0]![1] ?? matches[0]![0]).trim();
  };
  parsed.head = one(spec.head, "Head");
  parsed.next = one(spec.next, "Next");
  parsed.lane = one(spec.lane, "Lane");
  parsed.engines = one(spec.engines, "Engines");
  parsed.size = one(spec.size, "Size");
  parsed.result = one(spec.result, "Result");
  const total = one(spec.total, "Total");
  if (total !== undefined) {
    const value = Number.parseInt(total, 10);
    if (Number.isFinite(value)) parsed.total = value;
    else gaps.push("Total is not a number");
  }

  const rowPattern = spec.row;
  let rowRegex: RegExp | null = null;
  if (rowPattern) {
    try {
      rowRegex = new RegExp(rowPattern);
    } catch {
      gaps.push("row pattern cannot be read");
    }
  }
  for (const line of lines) {
    if (!line.trimStart().startsWith("|")) continue;
    const rowMatch = rowRegex?.exec(line);
    if (rowMatch) {
      const [, gate, command, result, seconds] = rowMatch;
      parsed.rows.push({ gate: gate!, command: command!.trim(), result: result!, seconds: Number(seconds) });
      if (result === "fail") gaps.push(`row failed: ${gate} ${command!.trim()}`);
      continue;
    }
    const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim());
    const header = cells[0]?.toLowerCase() === "gate" && cells.some(cell => /^command$/i.test(cell));
    const separator = cells.length > 0 && cells.every(cell => /^:?-+:?$/.test(cell));
    if (!header && !separator) gaps.push(`malformed row: ${line.trim()}`);
  }
  if (parsed.rows.length === 0) gaps.push("no rows");

  if (parsed.engines !== undefined) {
    const hasBrowserRow = parsed.rows.some(row => row.gate === "browser");
    if (hasBrowserRow && parsed.engines === "none") gaps.push("Engines: none with a browser row");
    if (!hasBrowserRow && parsed.engines !== "none") gaps.push("Engines must be none when there is no browser row");
  }

  if (parsed.result !== undefined && parsed.result !== "pass") gaps.push(`Result is ${parsed.result}`);

  const signaturePattern = spec.signature ?? "^\\*\\*Agent:\\*\\* (.+?) · (.+)$";
  const signatures = lineMatches(signaturePattern, lines);
  if (signatures.length === 0) gaps.push("Agent signature missing");
  for (const match of signatures) {
    const agent = `${match[1]!.trim()} · ${match[2]!.trim()}`;
    parsed.signatureLab = labOf(agent, rules);
    if (!parsed.signatureLab) gaps.push(`signature model ${JSON.stringify(match[1]!.trim())} has no known lab`);
  }

  const fullCi: string[] = [];
  const addFullCi = (id: string): void => {
    if (!fullCi.includes(id)) fullCi.push(id);
  };
  for (const match of lineMatches(spec.fullCi, lines)) addFullCi(match[1]!.trim());
  for (const match of body.matchAll(/\bCI run\s+(\d{8,})\b/gi)) addFullCi(match[1]!);
  parsed.fullCi = fullCi;

  return parsed;
};

const commentVerdict = (body: string): "approve" | "changes" | null => {
  let verdict: "approve" | "changes" | null = null;
  for (const line of body.split(/\r?\n/)) {
    if (APPROVE_LINE.test(line)) verdict = "approve";
    else if (CHANGES_LINE.test(line)) verdict = "changes";
  }
  return verdict;
};

const fullHead = (body: string, head: string): boolean =>
  body.toLowerCase().includes(head.toLowerCase());

interface SignatureEvent {
  lab: string;
  verdict: "approve" | "changes";
  at: string;
  seq: number;
}

const signatureEvents = (comments: Comment[], reviews: Review[], rules: MergeEvidenceRules, head: string): SignatureEvent[] => {
  const events: SignatureEvent[] = [];
  let seq = 0;
  for (const comment of comments) {
    const body = comment.body ?? "";
    const line = agentLineOf(body);
    const lab = line ? labOf(line, rules) : null;
    if (!lab || !fullHead(body, head)) continue;
    const verdict = commentVerdict(body);
    if (!verdict) continue;
    events.push({ lab, verdict, at: comment.created_at ?? "", seq: seq++ });
  }
  for (const review of reviews) {
    if (review.commit_id !== head) continue;
    if (!["APPROVED", "CHANGES_REQUESTED", "COMMENTED"].includes(review.state)) continue;
    const line = agentLineOf(review.body);
    const lab = line ? labOf(line, rules) : null;
    if (!lab) continue;
    let verdict: "approve" | "changes" | null = null;
    if (review.state === "APPROVED") verdict = "approve";
    else if (review.state === "CHANGES_REQUESTED") verdict = "changes";
    else verdict = commentVerdict(review.body ?? "");
    if (!verdict) continue;
    events.push({ lab, verdict, at: review.submitted_at ?? review.created_at ?? "", seq: seq++ });
  }
  return events;
};

const statusOf = async (compare: EvidenceInput["compare"], base: string, head: string): Promise<CompareInfo | null> => {
  try {
    return await compare(base, head);
  } catch {
    return null;
  }
};

/** The complete evidence check; returns every gap instead of stopping at the first. */
export const verifyEvidence = async (input: EvidenceInput): Promise<EvidenceResult> => {
  const { rules, head, pull, branchTip, commits, comments, reviews } = input;
  const gaps: string[] = [];

  if (pull.state !== "open") gaps.push(`PR is ${pull.state}, not open`);
  if (pull.draft) gaps.push("PR is a draft");
  if (!rules.bases.includes(pull.base.ref)) gaps.push(`base ${pull.base.ref} is not a gated base`);
  if (pull.head.sha !== head) gaps.push(`PR head ${pull.head.sha.slice(0, 12)} is not the checked head ${head.slice(0, 12)}`);

  const authors = authorLabs(commits, rules);
  if (authors.length === 0) gaps.push("author lab unknown: no non-merge commit has a recognized Agent trailer");

  const marker = String(rules.gateLog.marker ?? "");
  const gateComments = comments.filter(comment => typeof comment.body === "string" && comment.body.includes(marker));
  const atHead = gateComments
    .map(comment => ({ comment, parsed: parseGateLog(comment.body ?? "", rules) }))
    .filter(entry => entry.parsed.head === head);

  let lane: string | undefined;
  let next: string | undefined;
  let fullCi: string[] = [];
  if (gateComments.length === 0) {
    gaps.push("no gate log v1 comment on the PR");
  } else if (atHead.length === 0) {
    gaps.push(`no gate log v1 comment at head ${head}`);
  } else if (atHead.length > 1) {
    gaps.push(`${atHead.length} gate log v1 comments at head ${head}; one per head`);
  } else {
    const { parsed } = atHead[0]!;
    gaps.push(...parsed.gaps.map(gap => `gate log: ${gap}`));
    lane = parsed.lane;
    next = parsed.next;
    fullCi = parsed.fullCi;
    if (parsed.result !== undefined && parsed.result !== "pass") {
      // parseGateLog already adds the Result gap; keep the wording.
    }
    if (parsed.signatureLab && !authors.includes(parsed.signatureLab)) {
      gaps.push(`gate log signature lab ${parsed.signatureLab} is not the author's lab (${authors.join(", ") || "unknown"})`);
    }
    if (next) {
      const headContains = await statusOf(input.compare, next, head);
      if (!headContains || !["ahead", "identical"].includes(headContains.status)) {
        gaps.push(`head ${head.slice(0, 12)} does not contain gate log Next ${next.slice(0, 12)}`);
      }
      const baseContains = await statusOf(input.compare, next, branchTip);
      if (!baseContains || !["ahead", "identical"].includes(baseContains.status)) {
        gaps.push(`gate log Next ${next.slice(0, 12)} is not an ancestor of ${pull.base.ref} tip ${branchTip.slice(0, 12)}`);
      }
    }
    for (const id of fullCi) {
      const run = await input.run(id);
      if (!run) {
        gaps.push(`named full CI run ${id} could not be read`);
      } else if (run.head_sha !== head) {
        gaps.push(`named full CI run ${id} is for ${run.head_sha.slice(0, 12)}, not head ${head.slice(0, 12)}`);
      } else if (run.status !== "completed") {
        gaps.push(`named full CI run ${id} is ${run.status}, not completed`);
      } else if (run.conclusion !== "success") {
        gaps.push(`named full CI run ${id} conclusion is ${run.conclusion ?? "none"}, not success`);
      }
    }
  }

  const events = signatureEvents(comments, reviews, rules, head);
  const latest = new Map<string, SignatureEvent>();
  for (const event of events.slice().sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq)) latest.set(event.lab, event);
  const reviewerLabs = [...latest.values()]
    .filter(event => event.verdict === "approve" && !authors.includes(event.lab))
    .map(event => event.lab)
    .sort();

  if (lane !== undefined) {
    const laneRule = rules.lanes[lane];
    if (!laneRule) {
      gaps.push(`rules have no lane ${lane}`);
    } else if (reviewerLabs.length < laneRule.reviewers) {
      gaps.push(`cross-lab signatures at head: need ${laneRule.reviewers} distinct lab(s), have ${reviewerLabs.length} (${reviewerLabs.join(", ") || "none"})`);
    }
  }

  const behindCompare = await statusOf(input.compare, branchTip, head);
  const behindBy = Math.max(0, Number(behindCompare?.behind_by ?? 0));

  return { ok: gaps.length === 0, gaps, lane, reviewerLabs, authorLabs: authors, fullCi, behindBy };
};

export const statusDescription = (ok: boolean, gaps: string[]): string => {
  const text = ok ? "Merge evidence passes at this head" : (gaps.join("; ") || "Merge evidence missing");
  return text.length <= 140 ? text : `${text.slice(0, 137).trimEnd()}...`;
};

export const prNumberFromEvent = (eventName: string, payload: unknown): number | null => {
  const data = payload as { pull_request?: { number?: unknown }; issue?: { number?: unknown; pull_request?: unknown } } | null;
  if (!data) return null;
  if (eventName === "issue_comment") {
    if (!data.issue?.pull_request) return null;
    const number = Number(data.issue.number);
    return Number.isInteger(number) && number > 0 ? number : null;
  }
  const number = Number(data.pull_request?.number);
  return Number.isInteger(number) && number > 0 ? number : null;
};

type Request = (path: string, method?: string, data?: unknown) => Promise<Response>;

const list = async <T>(api: Request, path: string): Promise<T[]> => {
  const values: T[] = [];
  for (let page = 1; ; page++) {
    const response = await api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    const data = await response.json();
    values.push(...(Array.isArray(data) ? data : []));
    if (!/rel="next"/.test(response.headers.get("link") ?? "")) return values;
  }
};

const branchPath = (branch: string): string => branch.split("/").map(encodeURIComponent).join("/");

const api = (repository: string, token: string, base = process.env.GITHUB_API_URL ?? "https://api.github.com"): Request =>
  async (path, method = "GET", data) => {
    const response = await fetch(`${base}/repos/${repository}/${path}`, {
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
    return response;
  };

const readJson = async <T>(response: Response, label: string): Promise<T> => {
  if (!response.ok) throw new Error(`${label} returned ${response.status}`);
  return await response.json() as T;
};

export async function main(env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const args = process.argv.slice(2);
  const argValue = (name: string): string | undefined => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const rulesPath = argValue("--rules") ?? env.MERGE_EVIDENCE_RULES ?? ".github/merge-evidence-rules.json";
  const rules = JSON.parse(readFileSync(rulesPath, "utf8")) as MergeEvidenceRules;
  const token = env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is required");
  const repository = env.GITHUB_REPOSITORY || rules.repository;
  if (repository !== rules.repository) throw new Error(`repository ${repository} does not match vendored rules ${rules.repository}`);

  let pr = Number(argValue("--pr"));
  if (!Number.isInteger(pr) || pr < 1) {
    const eventName = env.GITHUB_EVENT_NAME ?? "";
    const payload = env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")) : null;
    const fromEvent = prNumberFromEvent(eventName, payload);
    if (fromEvent === null) {
      console.error(`merge-evidence: no pull request in ${eventName || "the event"}`);
      return 2;
    }
    pr = fromEvent;
  }

  const request = api(repository, token);
  const pullResponse = await request(`pulls/${pr}`);
  if (pullResponse.status === 404) throw new Error(`PR #${pr} not found in ${repository}`);
  const pull = await readJson<Pull>(pullResponse, `pull #${pr}`);
  const head = pull.head.sha;
  const [commits, comments, reviews, branch] = await Promise.all([
    list<Commit>(request, `pulls/${pr}/commits`),
    list<Comment>(request, `issues/${pr}/comments`),
    list<Review>(request, `pulls/${pr}/reviews`),
    readJson<{ commit: { sha: string } }>(await request(`branches/${branchPath(pull.base.ref)}`), `branch ${pull.base.ref}`),
  ]);

  const result = await verifyEvidence({
    rules,
    head,
    pull,
    branchTip: branch.commit.sha,
    commits,
    comments,
    reviews,
    compare: async (base, h) => {
      const response = await request(`compare/${base}...${h}`);
      if (response.status === 404) return null;
      return await readJson<CompareInfo>(response, `compare ${base.slice(0, 8)}...${h.slice(0, 8)}`);
    },
    run: async id => {
      const response = await request(`actions/runs/${id}`);
      if (response.status === 404) return null;
      return await readJson<RunInfo>(response, `run ${id}`);
    },
  });

  if (result.ok) {
    console.log(`merge-evidence: pass PR #${pr} head ${head} lane ${result.lane} signatures ${result.reviewerLabs.join(", ")}${result.fullCi.length ? ` full-ci ${result.fullCi.join(", ")}` : ""} (behind base ${result.behindBy}, information only)`);
  } else {
    console.log(`merge-evidence: fail PR #${pr} head ${head}`);
    for (const gap of result.gaps) console.log(`- ${gap}`);
  }

  if (env.GITHUB_STEP_SUMMARY) {
    const lines = [
      "## Merge evidence",
      "",
      `- **Result:** ${result.ok ? "pass" : "fail"}`,
      `- **PR:** #${pr}`,
      `- **Head:** ${head}`,
      `- **Lane:** ${result.lane ?? "unknown"}`,
      `- **Author lab(s):** ${result.authorLabs.join(", ") || "unknown"}`,
      `- **Reviewer labs:** ${result.reviewerLabs.join(", ") || "none"}`,
      `- **Named full CI:** ${result.fullCi.join(", ") || "none"}`,
      `- **Behind base:** ${result.behindBy} commit(s) (information only)`,
      "",
      result.ok ? "Every merge evidence check passed." : "### Gaps\n",
      ...(result.ok ? [] : result.gaps.map(gap => `- ${gap}`)),
      "",
    ];
    await Bun.write(env.GITHUB_STEP_SUMMARY, lines.join("\n"));
  }

  const runUrl = env.GITHUB_SERVER_URL && env.GITHUB_RUN_ID
    ? `${env.GITHUB_SERVER_URL}/${repository}/actions/runs/${env.GITHUB_RUN_ID}`
    : undefined;
  const statusResponse = await request(`statuses/${head}`, "POST", {
    state: result.ok ? "success" : "failure",
    context: "merge-evidence",
    description: statusDescription(result.ok, result.gaps),
    ...(runUrl ? { target_url: runUrl } : {}),
  });
  if (!statusResponse.ok) {
    const body = await statusResponse.text();
    if (statusResponse.status === 403 || statusResponse.status === 404) {
      console.log(`merge-evidence: status not posted (HTTP ${statusResponse.status}); a fork pull_request token is read-only and the issue_comment event posts it`);
      return 0;
    }
    throw new Error(`POST statuses/${head} returned ${statusResponse.status}: ${body.slice(0, 200)}`);
  }
  return result.ok ? 0 : 1;
}

if (import.meta.main) {
  main().then(code => process.exit(code)).catch(error => {
    console.error(`merge-evidence: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  });
}
