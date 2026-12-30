// Shared greeting for outside pull requests in material.
//
// outside-intake.yml uses it when it answers a new pull request, and
// outside-pr-state.ts uses it in the periodic sweep for pull requests whose
// first run waited for approval. The hidden marker, its check and the issue
// reservation parser live here so both paths agree and nobody is greeted
// twice. Pull request text is data: only fixed wording and bounded issue
// numbers from closing words and GitHub sidebar links are used.

export const GREETING_BOT_LOGIN = "github-actions[bot]";
export const MAX_RESERVED_ISSUES = 5;

const CLOSING_WORDS = ["fix", "fixes", "fixed", "close", "closes", "closed", "resolve", "resolves", "resolved"];

const CLOSING_LINKS = new RegExp(
  `\\b(?:${CLOSING_WORDS.join("|")}):?\\s+((?:(?:floor\\/material)?#|https:\\/\\/github\\.com\\/floor\\/material\\/issues\\/)[1-9]\\d*\\b(?:\\s*,\\s*(?:(?:floor\\/material)?#|https:\\/\\/github\\.com\\/floor\\/material\\/issues\\/)[1-9]\\d*\\b)*)`,
  "gi",
);

export const CLOSING_ISSUES_QUERY = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      closingIssuesReferences(first: 10) {
        nodes {
          number
          repository { nameWithOwner }
        }
      }
    }
  }
}`;

function bodyText(body) {
  // Ignore template instructions, quoted lines and code examples, as the
  // outside-claims parser does.
  return (body ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*\r?$/gm, " ")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/`[^`\n]*`/g, " ");
}

/**
 * Issues reserved by an outside pull request: closing words in the body plus
 * GitHub sidebar closing links, at most five or none. Kept in step with
 * linkedIssueResult in scripts/outside-claims.ts by test/build/outside-greeting.test.ts.
 */
export function reservedIssues(body, closingIssuesReferences = []) {
  const numbers = new Set();
  const clean = bodyText(body);
  for (const match of clean.matchAll(new RegExp(CLOSING_LINKS.source, CLOSING_LINKS.flags))) {
    for (const ref of match[1].matchAll(/(?:#|\/)([1-9]\d*)\b/g)) {
      const number = Number(ref[1]);
      if (!Number.isSafeInteger(number)) continue;
      numbers.add(number);
      if (numbers.size > MAX_RESERVED_ISSUES) return { issues: [], overLimit: true };
    }
  }
  for (const value of closingIssuesReferences ?? []) {
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number <= 0) continue;
    numbers.add(number);
    if (numbers.size > MAX_RESERVED_ISSUES) return { issues: [], overLimit: true };
  }
  return { issues: [...numbers], overLimit: false };
}

export function parseClosingIssuesReferencesResponse(data, number, repository = "floor/material") {
  const record = data;
  const prData = record?.repository?.pullRequest;
  if (prData === null) return [];
  const nodes = prData?.closingIssuesReferences?.nodes;
  if (!Array.isArray(nodes)) {
    throw new Error(`Could not read closingIssuesReferences for PR #${number}`);
  }
  return nodes
    .filter(node => typeof node?.number === "number" && (!node.repository?.nameWithOwner || node.repository.nameWithOwner === repository))
    .map(node => node.number);
}

/** Read GitHub sidebar closing links through a repo-relative API adapter. */
export async function readClosingIssuesReferences(api, number, repository = "floor/material") {
  const [owner, name] = repository.split("/");
  const response = await api("graphql", "POST", {
    query: CLOSING_ISSUES_QUERY,
    variables: { owner, name, number },
  });
  if (!response?.ok) throw new Error(`POST graphql closingIssuesReferences PR #${number} returned ${response?.status ?? "no response"}`);
  const payload = await response.json();
  if (payload?.errors?.length) {
    throw new Error(`Could not read closingIssuesReferences for PR #${number}`);
  }
  return parseClosingIssuesReferencesResponse(payload?.data, number, repository);
}

export function greetingMarker(number) {
  if (!Number.isSafeInteger(number) || number < 1) throw new Error("Invalid pull request number");
  return `<!-- outside-intake:pull_request:${number} -->`;
}

export function priorGreetingMarkers(number) {
  return [greetingMarker(number), `<!-- outside-intake:pull_request_target:${number} -->`];
}

function otherPullFor(otherReservations, issue) {
  if (!otherReservations) return 0;
  if (otherReservations instanceof Map) return Number(otherReservations.get(issue) ?? 0) || 0;
  return Number(otherReservations[issue] ?? 0) || 0;
}

/** The greeting text, without its hidden marker. */
export function greetingText(body, options = {}) {
  const {
    closingIssuesReferences = [],
    alreadyReserved = null,
    movedToNext = false,
    freeGoodFirstIssue = null,
  } = options;
  const reserved = reservedIssues(body, closingIssuesReferences).issues;
  const lines = ["Thank you for this pull request. **Nothing is needed from you right now.**"];
  if (movedToNext) {
    lines.push("", "We moved it to `next`, where the coming release is built. If that causes any conflicts, we will fix them for you.");
  }
  lines.push(
    "",
    "- A maintainer usually replies here within one hour.",
    "- We take care of generated files, the changelog and other routine work.",
  );
  if (reserved.length) {
    let conflict = false;
    for (const number of reserved) {
      const other = otherPullFor(alreadyReserved, number);
      if (other) conflict = true;
      lines.push(other
        ? `- #${number} is already being worked on in #${other}. A maintainer will reply here with the next step.`
        : `- #${number} is reserved for you while you work on it.`);
    }
    if (conflict && Number.isSafeInteger(freeGoodFirstIssue) && freeGoodFirstIssue > 0) {
      lines.push(`- #${freeGoodFirstIssue} is a free good first issue you could work on instead.`);
    }
  } else {
    lines.push("- If this solves an issue, add `Fixes #123` to the description and we will reserve it for you.");
  }
  lines.push("", "_This is an automatic message._");
  return lines.join("\n");
}

/** The complete comment body, hidden marker first. */
export function greetingCommentBody(number, body, options = {}) {
  return `${greetingMarker(number)}\n\n${greetingText(body, options)}`;
}

/** One free good-first-issue number for an already-reserved greeting, if any. */
export async function pickFreeGoodFirstIssue(api, reserved, repository = "floor/material") {
  const candidates = [];
  for (let page = 1; page <= 10; page++) {
    const response = await api(
      `issues?state=open&labels=${encodeURIComponent("good first issue")}&per_page=100&page=${page}`,
    );
    if (!response?.ok) throw new Error(`GET good first issue candidates page ${page} returned ${response?.status ?? "no response"}`);
    const batch = await response.json();
    if (!Array.isArray(batch)) throw new Error(`GET good first issue candidates page ${page} did not return an array`);
    candidates.push(...batch);
    if (!/\brel="next"/.test(response.headers.get("link") ?? "") || batch.length < 100) break;
  }
  const free = candidates.filter((issue) => {
    if (!Number.isSafeInteger(issue?.number) || issue.number < 1) return false;
    if (issue.pull_request) return false;
    if (issue.state && issue.state !== "open") return false;
    if (reserved.has(issue.number)) return false;
    const names = (issue.labels ?? []).map(label => typeof label === "string" ? label : label?.name).filter(Boolean);
    if (names.includes("outside/claimed")) return false;
    if (Array.isArray(issue.assignees) && issue.assignees.length > 0) return false;
    return true;
  }).sort((a, b) => a.number - b.number);
  return free[0]?.number ?? null;
}

/**
 * Open pull requests other than this one that link the same issues. Every open
 * pull request counts; sidebar links are read through the same API adapter.
 */
export async function collectReservations(api, pull, openPulls, repository = "floor/material") {
  const closingIssuesReferences = Array.isArray(pull.closingIssuesReferences)
    ? pull.closingIssuesReferences
    : await readClosingIssuesReferences(api, pull.number, repository);
  const own = reservedIssues(pull.body, closingIssuesReferences);
  const alreadyReserved = new Map();
  if (own.overLimit || own.issues.length === 0) {
    return { closingIssuesReferences, alreadyReserved, freeGoodFirstIssue: null };
  }
  const linkedNumbers = new Set(own.issues);
  for (const other of openPulls ?? []) {
    if (!other || other.number === pull.number) continue;
    if (other.state && other.state !== "open") continue;
    const otherRefs = Array.isArray(other.closingIssuesReferences)
      ? other.closingIssuesReferences
      : await readClosingIssuesReferences(api, other.number, repository);
    const linked = reservedIssues(other.body, otherRefs);
    if (linked.overLimit) continue;
    for (const issue of linked.issues) linkedNumbers.add(issue);
    for (const issue of own.issues) {
      if (!linked.issues.includes(issue)) continue;
      const existing = alreadyReserved.get(issue);
      if (existing === undefined || other.number < existing) alreadyReserved.set(issue, other.number);
    }
  }
  const freeGoodFirstIssue = alreadyReserved.size > 0
    ? await pickFreeGoodFirstIssue(api, linkedNumbers, repository)
    : null;
  return { closingIssuesReferences, alreadyReserved, freeGoodFirstIssue };
}

/** True when this is an outside account's open pull request based on main. */
export function shouldMoveToNext(pull, repository = "floor/material") {
  if (!pull || !Number.isSafeInteger(pull.number) || pull.number < 1) return false;
  if (pull.state && pull.state !== "open") return false;
  if (pull.base?.ref !== "main") return false;
  if (pull.base?.repo?.full_name && pull.base.repo.full_name !== repository) return false;
  const login = typeof pull.user?.login === "string" ? pull.user.login.toLowerCase() : "";
  if (!login || pull.user?.type !== "User" || login.endsWith("[bot]") || login === "floor" || login === "drjonze" || login === "github-actions[bot]") {
    return false;
  }
  if (typeof pull.author_association === "string" && ["OWNER", "MEMBER", "COLLABORATOR"].includes(pull.author_association)) {
    return false;
  }
  return true;
}

/** Move an outside pull request based on main to next through the trusted API. */
export async function moveToNext(api, pull, repository = "floor/material") {
  if (!shouldMoveToNext(pull, repository)) return false;
  const response = await api(`pulls/${pull.number}`, "PATCH", { base: "next" });
  if (!response?.ok) throw new Error(`PATCH pulls/${pull.number} base next returned ${response?.status ?? "no response"}`);
  return true;
}

export function hasGreetingMarker(comments, number, botLogin = GREETING_BOT_LOGIN) {
  const markers = new Set(priorGreetingMarkers(number));
  return comments.some((comment) =>
    comment?.user?.type === "Bot"
    && comment.user.login === botLogin
    && typeof comment.body === "string"
    && comment.body.split(/\r?\n/).some((line) => markers.has(line.trim())));
}

async function listComments(api, number) {
  const comments = [];
  for (let page = 1; page <= 25; page++) {
    const response = await api(`issues/${number}/comments?per_page=100&page=${page}`);
    if (!response.ok) throw new Error(`GET issues/${number}/comments page ${page} returned ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error(`GET issues/${number}/comments page ${page} did not return an array`);
    comments.push(...data);
    if (!/\brel="next"/.test(response.headers.get("link") ?? "")) return comments;
  }
  throw new Error("Could not verify the greeting marker within the pagination limit");
}

/**
 * Greet one open outside pull request if it has no greeting marker yet.
 * Returns true only when a comment was posted.
 */
export async function greetPull(api, pull, options = {}) {
  if (process.env.OUTSIDE_COMMENTS !== "on") return false;
  const number = pull?.number;
  if (!Number.isSafeInteger(number) || number < 1) throw new Error("Invalid pull request number");
  const comments = Array.isArray(options?.comments) ? options.comments : await listComments(api, number);
  if (hasGreetingMarker(comments, number, GREETING_BOT_LOGIN)) return false;
  const resolved = typeof options === "function" ? await options() : options;
  const response = await api(`issues/${number}/comments`, "POST", {
    body: greetingCommentBody(number, pull.body, resolved),
  });
  if (!response.ok) throw new Error(`POST issues/${number}/comments returned ${response.status}`);
  return true;
}
