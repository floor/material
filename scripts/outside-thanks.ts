// scripts/outside-thanks.ts
//
// Messages to outside contributors when their work lands in the repository and
// when the first stable release containing it ships. Pull request and comment
// text is data: numeric references come from fixed commit-message and body
// patterns, and every posted message carries a hidden marker so a repeated run
// never posts twice.
import { isTeamLogin } from "./main-ci-proof";
import { carriedPullNumbers } from "./outside-claims";

const repository = "floor/material";
const botLogin = "github-actions[bot]";
const releaseNotes = "https://github.com/floor/material/releases/tag/";
const day = 24 * 3_600_000;
const loginPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** Automatic outside comments post only when the repository variable is exactly on. */
export function outsideCommentsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.OUTSIDE_COMMENTS === "on";
}

export type Request = (path: string, method?: string, data?: unknown) => Promise<Response>;

export interface ThankPull {
  number: number;
  body?: string | null;
  title?: string | null;
  state?: string;
  merged?: boolean;
  merged_at?: string | null;
  closed_at?: string | null;
  created_at?: string | null;
  merge_commit_sha?: string | null;
  user?: { login?: string; type?: string } | null;
  author_association?: string;
  base?: { ref?: string; repo?: { full_name?: string } | null } | null;
  head?: { sha?: string; ref?: string } | null;
}

export interface ThankComment {
  id?: number;
  user?: { login?: string; type?: string } | null;
  author_association?: string | null;
  body?: string | null;
  created_at?: string | null;
}

export const releaseKind = (baseRef: string | undefined): string => {
  if (baseRef === "next") return "the next release";
  if (baseRef === "main") return "the next stable release";
  if (baseRef && (/^\d+\.\d+\.x$/.test(baseRef) || baseRef.startsWith("release/"))) return "the next patch release";
  return "the next release";
};

export const landedMessage = (handle: string, baseRef: string | undefined): string =>
  `Thank you, @${handle.replace(/^@/, "")}! Your change is merged and ships in ${releaseKind(baseRef)}. Nothing more is needed from you. We will post here again when it is released.`;

export const shippedMessage = (handle: string, version: string, otherPullNumbers: readonly number[] = []): string => {
  const base = `Released today in material ${version}: ${releaseNotes}v${version}. Thank you, @${handle.replace(/^@/, "")}!`;
  const others = [...new Set(otherPullNumbers.filter(number => Number.isSafeInteger(number) && number > 0))]
    .sort((a, b) => a - b);
  if (others.length === 0) return base;
  const noun = others.length === 1 ? "pull request" : "pull requests";
  return `${base} This release also includes your ${noun} ${others.map(number => `#${number}`).join(", ")}.`;
};

export const landedMarker = (number: number): string => `<!-- outside-thanks:landed:${number} -->`;

export const shippedMarker = (number: number): string => `<!-- outside-thanks:shipped:${number} -->`;

export const waitingReminderMarker = (number: number): string => `<!-- outside-thanks:waiting-reminder:${number} -->`;

export const waitingReminderMessage = (handle: string): string =>
  `Hi @${handle.replace(/^@/, "")}! Whenever you have time, we would be glad to read your reply here. If we have not heard back by day 14, the issue becomes free for others. Your pull request stays open, so you can continue at any time. Thank you for your work so far!\n\n_This is an automatic message._`;

const markerPattern = (kind: "landed" | "shipped", number: number): RegExp =>
  new RegExp(`^<!-- outside-thanks:${kind}:${number} -->\\s*$`, "m");

export const validHandle = (login: string | null | undefined): string | null => {
  if (typeof login !== "string" || !loginPattern.test(login)) return null;
  const lower = login.toLowerCase();
  if (lower.endsWith("[bot]") || isTeamLogin(login)) return null;
  return login;
};

/**
 * Outside authors are keyed on the author account recorded on the pull
 * request/commits, not on the mutable author_association: a contributor who
 * later becomes a collaborator still keeps their credit, while an OWNER or
 * MEMBER pull request is treated as ours.
 */
export const isOutsideAuthor = (pull: ThankPull): boolean =>
  pull.user?.type !== "Bot"
  && validHandle(pull.user?.login) !== null
  && !["OWNER", "MEMBER"].includes(pull.author_association ?? "");

/** A pull request of ours that may carry an outside contributor's work. */
export const isOurCarrier = (pull: ThankPull): boolean =>
  pull.user?.type !== "Bot" && ["OWNER", "MEMBER"].includes(pull.author_association ?? "");

const timeOf = (value: string | null | undefined): number => {
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
};

const mergedAtOf = (pull: ThankPull): number => timeOf(pull.merged_at ?? pull.closed_at);
export const isMerged = (pull: ThankPull): boolean => pull.merged === true || Boolean(pull.merged_at);

const isTeamPerson = (comment: ThankComment): boolean => {
  if (comment.user?.type === "Bot") return false;
  if (isTeamLogin(comment.user?.login)) return true;
  return ["OWNER", "MEMBER", "COLLABORATOR"].includes(comment.author_association ?? "");
};

const isThanks = (body: string): boolean => /\bthank(?:s|\s+you)?\b|\bappreciate(?:d)?\b/i.test(body);

export function thankedByPersonAfter(comments: readonly ThankComment[], mergedAt: number): boolean {
  return comments.some(comment => isTeamPerson(comment) &&
    typeof comment.body === "string" && isThanks(comment.body) &&
    timeOf(comment.created_at) >= mergedAt);
}

export function hasMarker(body: string | null | undefined, kind: "landed" | "shipped", number: number): boolean {
  return typeof body === "string" && markerPattern(kind, number).test(body);
}


async function list<T>(api: Request, path: string): Promise<T[]> {
  const values: T[] = [];
  for (let page = 1; ; page++) {
    const response = await api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    if (!response.ok) throw new Error(`GET ${path} page ${page} returned ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error(`GET ${path} page ${page} did not return an array`);
    values.push(...(data as T[]));
    const link = response.headers.get("link") ?? "";
    if (!/rel="next"/.test(link)) return values;
  }
}

async function readPull(api: Request, number: number): Promise<ThankPull | null> {
  try {
    const response = await api(`pulls/${number}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`GET pulls/${number} returned ${response.status}`);
    return await response.json() as ThankPull;
  } catch (error) {
    if ((error as { status?: number })?.status === 404) return null;
    throw error;
  }
}

const botHasMarker = (comments: readonly ThankComment[], kind: "landed" | "shipped", number: number): boolean =>
  comments.some(comment => comment.user?.login === botLogin &&
    typeof comment.body === "string" && hasMarker(comment.body, kind, number));

const botMarkerComment = (
  comments: readonly ThankComment[],
  kind: "landed" | "shipped",
  number: number,
): ThankComment | undefined =>
  comments.find(comment => comment.user?.login === botLogin &&
    typeof comment.body === "string" && hasMarker(comment.body, kind, number));

/**
 * Thank an outside pull request once its commits are in the landing branch.
 * The caller checks the landing branch ancestry; this writes one hidden-marker
 * comment and skips if it, a shipped message, or a later human thank-you is
 * already there.
 */
export async function thankLandedPull(
  api: Request,
  pull: ThankPull,
  baseRef: string | undefined = pull.base?.ref,
  mergedAt: number = mergedAtOf(pull),
): Promise<boolean> {
  if (!outsideCommentsEnabled()) return false;
  if (!isOutsideAuthor(pull)) return false;
  const handle = validHandle(pull.user?.login);
  if (!handle) return false;
  const comments = await list<ThankComment>(api, `issues/${pull.number}/comments`);
  if (botHasMarker(comments, "landed", pull.number) || botHasMarker(comments, "shipped", pull.number)) return false;
  if (thankedByPersonAfter(comments, mergedAt)) return false;
  await api(`issues/${pull.number}/comments`, "POST", {
    body: `${landedMarker(pull.number)}\n\n${landedMessage(handle, baseRef)}`,
  });
  return true;
}

/** Friendly day-10 reminder while waiting on the author; one per pull request. */
export async function remindWaitingAuthor(
  api: Request,
  pull: ThankPull,
  waitedMs: number,
): Promise<boolean> {
  if (!outsideCommentsEnabled()) return false;
  if (waitedMs < 10 * day || waitedMs >= 14 * day) return false;
  if (!isOutsideAuthor(pull)) return false;
  const handle = validHandle(pull.user?.login);
  if (!handle) return false;
  const comments = await list<ThankComment>(api, `issues/${pull.number}/comments`);
  const marker = waitingReminderMarker(pull.number);
  if (comments.some(comment => comment.user?.login === botLogin &&
    typeof comment.body === "string" && comment.body.includes(marker))) return false;
  await api(`issues/${pull.number}/comments`, "POST", {
    body: `${marker}\n\n${waitingReminderMessage(handle)}`,
  });
  return true;
}

interface PullCommit {
  sha?: string;
  author?: { login?: string | null } | null;
  commit?: { author?: { name?: string | null; email?: string | null } | null } | null;
}

async function pullCommitAuthors(
  api: Request,
  number: number,
  cache: Map<number, Promise<Set<string>>>,
): Promise<Set<string>> {
  let pending = cache.get(number);
  if (!pending) {
    pending = (async () => {
      try {
        const commits = await list<PullCommit>(api, `pulls/${number}/commits`);
        const authors = new Set<string>();
        for (const commit of commits) {
          const login = commit.author?.login?.trim().toLowerCase();
          if (login) authors.add(`login:${login}`);
          const email = commit.commit?.author?.email?.trim().toLowerCase();
          if (email) authors.add(`email:${email}`);
        }
        return authors;
      } catch (error) {
        if ((error as { status?: number })?.status === 404) return new Set<string>();
        throw error;
      }
    })();
    cache.set(number, pending);
  }
  return pending;
}

/** True when the carrier contains a commit whose author matches a commit of the carried pull request. */
export async function commitsShareAuthor(
  api: Request,
  carrier: ThankPull,
  carried: ThankPull,
  cache: Map<number, Promise<Set<string>>> = new Map(),
): Promise<boolean> {
  const [carrierAuthors, carriedAuthors] = await Promise.all([
    pullCommitAuthors(api, carrier.number, cache),
    pullCommitAuthors(api, carried.number, cache),
  ]);
  if (carrierAuthors.size === 0 || carriedAuthors.size === 0) return false;
  for (const author of carrierAuthors) {
    if (carriedAuthors.has(author)) return true;
  }
  return false;
}

/** Thank the outside pull requests whose work landed through our merged pull request. */
export async function thankCarriedOutsidePulls(
  api: Request,
  mergedPull: ThankPull,
  branchCache: Map<string, Promise<string | null>> = new Map(),
): Promise<number[]> {
  if (!outsideCommentsEnabled()) return [];
  if (!isOurCarrier(mergedPull) || !isMerged(mergedPull)) return [];
  const branch = mergedPull.base?.ref ?? "next";
  if (!(await landedInBranch(api, mergedPull, branch, branchCache))) return [];
  const authorCache = new Map<number, Promise<Set<string>>>();
  const posted: number[] = [];
  for (const number of [...carriedPullNumbers(mergedPull.body)].sort((a, b) => a - b)) {
    const carried = await readPull(api, number);
    if (!carried || !isOutsideAuthor(carried) || isOurCarrier(carried)) continue;
    if (!(await commitsShareAuthor(api, mergedPull, carried, authorCache))) continue;
    if (await thankLandedPull(api, carried, branch, mergedAtOf(mergedPull))) {
      posted.push(number);
    }
  }
  return posted;
}

async function branchHead(api: Request, branch: string, cache: Map<string, Promise<string | null>>): Promise<string | null> {
  let pending = cache.get(branch);
  if (!pending) {
    pending = (async () => {
      try {
        const path = `git/ref/heads/${branch.split("/").map(encodeURIComponent).join("/")}`;
        const response = await api(path);
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`GET ${path} returned ${response.status}`);
        const data = await response.json() as { object?: { sha?: unknown } };
        const sha = data.object?.sha;
        return typeof sha === "string" && /^[0-9a-f]{40}$/i.test(sha) ? sha : null;
      } catch (error) {
        if ((error as { status?: number })?.status === 404) return null;
        throw error;
      }
    })();
    cache.set(branch, pending);
  }
  return pending;
}

/**
 * "Landed" means the pull request's merge (or its commits' merge) is reachable
 * from the target branch, not only that its merge button was pressed.
 */
export async function landedInBranch(
  api: Request,
  pull: ThankPull,
  branch: string = pull.base?.ref ?? "next",
  cache: Map<string, Promise<string | null>> = new Map(),
): Promise<boolean> {
  if (!isMerged(pull)) return false;
  const merge = typeof pull.merge_commit_sha === "string" && /^[0-9a-f]{40}$/i.test(pull.merge_commit_sha)
    ? pull.merge_commit_sha
    : (typeof pull.head?.sha === "string" && /^[0-9a-f]{40}$/i.test(pull.head.sha) ? pull.head.sha : null);
  if (!merge) return false;
  const head = await branchHead(api, branch, cache);
  if (!head) return false;
  if (head === merge) return true;
  try {
    const response = await api(`compare/${merge}...${head}`);
    if (response.status === 404) return false;
    if (!response.ok) throw new Error(`GET compare/${merge}...${head} returned ${response.status}`);
    const data = await response.json() as { status?: string };
    return data.status === "ahead" || data.status === "identical";
  } catch (error) {
    if ((error as { status?: number })?.status === 404) return false;
    throw error;
  }
}

/** Pull request numbers named by merge or squash commit subjects. */
export function pullNumbersFromCommitSubjects(subjects: readonly string[]): number[] {
  const numbers = new Set<number>();
  for (const raw of subjects) {
    const subject = raw.trim();
    for (const pattern of [
      /^Merge pull request #([1-9]\d*)\b/i,
      /^Merge PR #([1-9]\d*)\b/i,
      /^Merge #([1-9]\d*)\b/i,
      /^merge: #([1-9]\d*)\b/i,
      /\(#([1-9]\d*)\)\s*$/,
    ]) {
      const match = pattern.exec(subject);
      if (!match) continue;
      const number = Number(match[1]);
      if (Number.isSafeInteger(number)) numbers.add(number);
      break;
    }
  }
  return [...numbers].sort((a, b) => a - b);
}

/**
 * Candidate pull request numbers named by commit subjects. Commit prose and
 * Carries lines are not proof; callers must also verify the pull request's
 * merge commit lies in the published range (or that a proven carrier links it).
 */
export function pullNumbersFromCommitMessages(messages: readonly string[]): number[] {
  const numbers = new Set<number>();
  for (const message of messages) {
    const subject = message.split(/\r?\n/, 1)[0] ?? "";
    for (const number of pullNumbersFromCommitSubjects([subject])) numbers.add(number);
  }
  return [...numbers].sort((a, b) => a - b);
}

export function revertedPullNumbers(messages: readonly string[]): number[] {
  const reverted = new Set<number>();
  for (const message of messages) {
    const subject = (message.split(/\r?\n/, 1)[0] ?? "").trim();
    const match = /^Revert "(.+)"$/i.exec(subject);
    if (!match) continue;
    for (const number of pullNumbersFromCommitSubjects([match[1]!])) reverted.add(number);
  }
  return [...reverted].sort((a, b) => a - b);
}

export interface ReleaseCommit {
  sha: string;
  message: string;
}

export type ReleaseCommitInput = ReleaseCommit | string;

interface ReleaseCandidate {
  handle: string;
  pull: ThankPull;
  landedAt: number;
}

/**
 * Post the version comment once per person and release, on that person's
 * latest pull request in the release, naming their other pull requests by
 * number. Work reverted before the release gets no message. A release within a
 * day of the merge replaces the landed comment (or becomes the single message
 * with both markers) instead of adding a second comment. A pull request is
 * credited only when its merge commit lies in the published range, or when
 * our merged pull request in the range carries it with a matching commit author.
 */
export async function thankStableRelease(
  api: Request,
  version: string,
  commits: readonly ReleaseCommitInput[],
  now: number = Date.now(),
  revertedNumbers: ReadonlySet<number> = new Set(),
): Promise<number[]> {
  if (!outsideCommentsEnabled()) return [];
  if (!/^\d+\.\d+\.\d+$/.test(version)) return [];
  const records: ReleaseCommit[] = commits.map((item) =>
    typeof item === "string" ? { sha: "", message: item } : item);
  const messages = records.map(record => record.message);
  const rangeShas = new Set(records
    .map(record => record.sha.trim().toLowerCase())
    .filter(sha => /^[0-9a-f]{40}$/.test(sha)));
  const reverted = new Set<number>([...revertedPullNumbers(messages), ...revertedNumbers]);
  const candidateSet = new Set(pullNumbersFromCommitMessages(messages));
  const cherryPickOrigins = new Map<number, Set<string>>();
  for (const message of messages) {
    for (const match of message.matchAll(/\(cherry picked from commit ([0-9a-f]{40})\)/gi)) {
      const sha = match[1]!.toLowerCase();
      try {
        const response = await api(`commits/${sha}/pulls`);
        if (response.status === 404 || response.status === 422) continue;
        if (!response.ok) throw new Error(`GET commits/${sha}/pulls returned ${response.status}`);
        const data = await response.json();
        if (!Array.isArray(data)) continue;
        for (const item of data as { number?: unknown }[]) {
          if (typeof item.number === "number" && Number.isSafeInteger(item.number) && item.number > 0) {
            candidateSet.add(item.number);
            const origins = cherryPickOrigins.get(item.number) ?? new Set<string>();
            origins.add(sha);
            cherryPickOrigins.set(item.number, origins);
          }
        }
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status !== 404 && status !== 422) throw error;
      }
    }
  }
  const candidates = [...candidateSet].sort((a, b) => a - b);
  const pulls = new Map<number, ThankPull | null>();
  const read = async (number: number): Promise<ThankPull | null> => {
    if (!pulls.has(number)) pulls.set(number, await readPull(api, number));
    return pulls.get(number) ?? null;
  };
  const inPublishedRange = (pull: ThankPull, number: number): boolean => {
    if (!isMerged(pull)) return false;
    const merge = typeof pull.merge_commit_sha === "string" ? pull.merge_commit_sha.toLowerCase() : "";
    if (!/^[0-9a-f]{40}$/.test(merge)) return false;
    if (rangeShas.has(merge)) return true;
    return cherryPickOrigins.get(number)?.has(merge) === true;
  };
  const authorCache = new Map<number, Promise<Set<string>>>();
  const outside = new Map<number, ReleaseCandidate>();
  for (const number of candidates) {
    const pull = await read(number);
    if (!pull) continue;
    if (isOurCarrier(pull)) {
      if (reverted.has(number) || !inPublishedRange(pull, number)) continue;
      for (const carriedNumber of [...carriedPullNumbers(pull.body)].sort((a, b) => a - b)) {
        if (reverted.has(carriedNumber)) continue;
        const carried = await read(carriedNumber);
        if (!carried || !isOutsideAuthor(carried) || isOurCarrier(carried)) continue;
        if (!(await commitsShareAuthor(api, pull, carried, authorCache))) continue;
        const handle = validHandle(carried.user?.login);
        if (!handle) continue;
        const landedAt = mergedAtOf(pull) || mergedAtOf(carried);
        const prior = outside.get(carriedNumber);
        if (!prior) outside.set(carriedNumber, { handle, pull: carried, landedAt });
        else if (!prior.landedAt && landedAt) prior.landedAt = landedAt;
      }
      continue;
    }
    if (!isOutsideAuthor(pull)) continue;
    if (reverted.has(number) || !inPublishedRange(pull, number)) continue;
    const handle = validHandle(pull.user?.login);
    if (handle && !outside.has(number)) {
      outside.set(number, { handle, pull, landedAt: mergedAtOf(pull) });
    }
  }
  const byHandle = new Map<string, ReleaseCandidate[]>();
  for (const candidate of outside.values()) {
    const key = candidate.handle.toLowerCase();
    const group = byHandle.get(key) ?? [];
    group.push(candidate);
    byHandle.set(key, group);
  }
  const touched: number[] = [];
  for (const [, group] of [...byHandle.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const commentsByPull = new Map<number, ThankComment[]>();
    const commentsOf = async (number: number): Promise<ThankComment[]> => {
      if (!commentsByPull.has(number)) commentsByPull.set(number, await list<ThankComment>(api, `issues/${number}/comments`));
      return commentsByPull.get(number)!;
    };
    const groupNumbers = new Set(group.map(candidate => candidate.pull.number));
    const alreadyShipped = new Set<number>();
    for (const candidate of group) {
      for (const comment of await commentsOf(candidate.pull.number)) {
        if (comment.user?.login !== botLogin || typeof comment.body !== "string") continue;
        for (const match of comment.body.matchAll(/^<!-- outside-thanks:shipped:(\d+) -->\s*$/gm)) {
          const shipped = Number(match[1]);
          if (groupNumbers.has(shipped)) alreadyShipped.add(shipped);
        }
      }
    }
    const newlyShipping = group.filter(candidate => !alreadyShipped.has(candidate.pull.number));
    if (newlyShipping.length === 0) continue;
    const latest = [...newlyShipping].sort((a, b) => {
      const at = timeOf(a.pull.created_at);
      const bt = timeOf(b.pull.created_at);
      if (at > 0 && bt > 0 && at !== bt) return bt - at;
      return b.pull.number - a.pull.number;
    })[0]!;
    const latestNumber = latest.pull.number;
    const others = [...groupNumbers].filter(number => number !== latestNumber).sort((a, b) => a - b);
    const latestComments = await commentsOf(latestNumber);
    const landedComment = botMarkerComment(latestComments, "landed", latestNumber);
    const landedAt = latest.landedAt || timeOf(landedComment?.created_at);
    const withinDay = landedAt > 0 && now >= landedAt && now - landedAt <= day;
    const text = shippedMessage(latest.handle, version, others);
    const markers = [
      ...(withinDay ? [landedMarker(latestNumber)] : []),
      ...[...groupNumbers].sort((a, b) => a - b).map(shippedMarker),
    ];
    if (landedComment && withinDay && landedComment.id) {
      await api(`issues/comments/${landedComment.id}`, "PATCH", { body: `${markers.join("\n")}\n\n${text}` });
      touched.push(latestNumber);
      continue;
    }
    await api(`issues/${latestNumber}/comments`, "POST", { body: `${markers.join("\n")}\n\n${text}` });
    touched.push(latestNumber);
  }
  return touched;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function git(args: string[]): Promise<string> {
  const child = Bun.spawn(["git", ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args[0]} failed: ${stderr.trim()}`);
  return stdout;
}

export function previousStableVersion(changelog: string, version: string): string | undefined {
  const link = new RegExp(
    `^\\[${escapeRegExp(version)}\\]: https://github\\.com/floor/material/compare/v(\\d+\\.\\d+\\.\\d+)\\.\\.\\.v${escapeRegExp(version)}\\s*$`,
    "m",
  ).exec(changelog);
  return link?.[1];
}

interface ReleaseHistory {
  commits: ReleaseCommit[];
  reverted: Set<number>;
}

async function releaseHistorySince(version: string, headRef: string): Promise<ReleaseHistory | null> {
  const changelog = await Bun.file("CHANGELOG.md").text();
  const previous = previousStableVersion(changelog, version);
  if (!previous) return null;
  const raw = await git(["log", `v${previous}..${headRef}`, "--format=%H%x00%B%x1e"]);
  const records = raw.split("\x1e").map(record => record.trim()).filter(Boolean).map(record => {
    const separator = record.indexOf("\0");
    if (separator < 0) return { sha: "", message: record };
    return { sha: record.slice(0, separator).trim(), message: record.slice(separator + 1).trim() };
  });
  const bySha = new Map(records.filter(record => record.sha).map(record => [record.sha, record.message]));
  const messages = records.map(record => record.message).filter(Boolean);
  const commits: ReleaseCommit[] = records
    .filter(record => record.message)
    .map(record => ({ sha: record.sha, message: record.message }));
  const reverted = new Set<number>(revertedPullNumbers(messages));
  for (const record of records) {
    for (const match of record.message.matchAll(/This reverts commit ([0-9a-f]{40})/gi)) {
      const target = bySha.get(match[1]!);
      if (!target) continue;
      const subject = target.split(/\r?\n/, 1)[0] ?? "";
      for (const number of pullNumbersFromCommitSubjects([subject])) reverted.add(number);
      for (const number of carriedPullNumbers(target)) reverted.add(number);
    }
  }
  return { commits, reverted };
}

interface CliOptions {
  mode: string | undefined;
  version: string | undefined;
  head: string;
  dryRun: boolean;
  base?: string;
  mergedAt?: string;
}

function parseArguments(argv: string[]): CliOptions {
  const positional: string[] = [];
  const options: CliOptions = { mode: undefined, version: undefined, head: "HEAD", dryRun: false };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]!;
    if (argument === "--dry-run") options.dryRun = true;
    else if (argument === "--head" || argument === "--base" || argument === "--merged-at") {
      const value = argv[++index];
      if (value === undefined) throw new Error(`${argument} needs a value`);
      if (argument === "--head") options.head = value;
      else if (argument === "--base") options.base = value;
      else options.mergedAt = value;
    } else positional.push(argument);
  }
  [options.mode, options.version] = positional;
  return options;
}

if (import.meta.main) {
  const options = parseArguments(process.argv.slice(2));
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is required");
  const apiBase = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
  const rawApi: Request = async (path, method = "GET", data) => {
    const response = await fetch(`${apiBase}/repos/${process.env.GITHUB_REPOSITORY || repository}/${path}`, {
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
    if (!response.ok) {
      const error = new Error(`${method} ${path} returned ${response.status}`) as Error & { status?: number };
      error.status = response.status;
      throw error;
    }
    return response;
  };
  const dryRunWrites: { method: string; path: string; body: string }[] = [];
  const api: Request = async (path, method = "GET", data) => {
    if (options.dryRun && method !== "GET") {
      const body = (data as { body?: unknown } | undefined)?.body;
      dryRunWrites.push({ method, path, body: typeof body === "string" ? body : "" });
      console.log(`outside-thanks: dry-run ${method} ${path}\n${typeof body === "string" ? body : ""}`);
      return Response.json({ id: 0 });
    }
    return rawApi(path, method, data);
  };
  if (options.mode === "landed" && options.version) {
    const number = Number(options.version);
    if (!Number.isSafeInteger(number) || number < 1) throw new Error("Invalid pull request number");
    const pull = await readPull(api, number);
    if (!pull) throw new Error(`Pull request #${number} not found`);
    const mergedAt = options.mergedAt ? timeOf(options.mergedAt) : mergedAtOf(pull);
    const base = options.base ?? pull.base?.ref;
    const landed = await landedInBranch(api, pull, base ?? "next");
    const posted = landed ? await thankLandedPull(api, pull, base, mergedAt) : false;
    console.log(`outside-thanks: landed #${number}: ${posted ? "1 comment" : "nothing to post"}`);
  } else if (options.mode === "release" && options.version) {
    const version = options.version;
    if (!/^\d+\.\d+\.\d+$/.test(version)) {
      console.log(`outside-thanks: ${version} is not a stable release; no stable-release comments`);
    } else {
      const history = await releaseHistorySince(version, options.head);
      if (!history) {
        console.log(`outside-thanks: no previous stable version for ${version}; no stable-release comments`);
      } else {
        const touched = await thankStableRelease(api, version, history.commits, Date.now(), history.reverted);
        console.log(`outside-thanks: release ${version}: ${touched.length} comment(s)${touched.length ? ` on ${touched.map(n => "#" + n).join(", ")}` : ""}`);
      }
    }
  } else {
    throw new Error("usage: bun scripts/outside-thanks.ts release <version> [--head <ref>] [--dry-run] | landed <pull-number> [--base <ref>] [--merged-at <iso>] [--dry-run]");
  }
}
