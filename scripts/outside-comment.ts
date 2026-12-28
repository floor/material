// scripts/outside-comment.ts
//
// One command for the team's public comments on outside pull requests:
// dry-run validates and prints the comment by default; --post posts it after
// the same validation and proof checks. Valid comments carry a leading hidden
// marker (moment, head, text hash), stay within five lines and sixty words,
// never promise a date or time, and use none of the internal words or names.
import { createHash } from "node:crypto";

export const MOMENTS = [
  "first-look",
  "changed",
  "act",
  "problem",
  "landed",
  "released",
  "closed",
  "answer",
  "taken",
] as const;

export const ISSUE_MOMENTS = ["taken", "answer", "closed"] as const;

export type MomentName = typeof MOMENTS[number];

export const OUR_COMMENT_LOGINS: readonly string[] = ["floor", "drjonze", "github-actions[bot]"];
const OUR_LOGIN_SET = new Set(OUR_COMMENT_LOGINS.map(login => login.toLowerCase()));

const PR_MARKER_LINE_RE = /^<!-- outside-comment:v1 moment=([a-z-]+) head=([0-9a-f]{40}) hash=([0-9a-f]{16}) -->$/;
const ISSUE_MARKER_LINE_RE = /^<!-- outside-comment:v1 moment=([a-z-]+) issue=([1-9]\d*) hash=([0-9a-f]{16}) -->$/;
const MARKER_PREFIX = "<!-- outside-comment";

export type MarkerStatus = "valid" | "missing" | "malformed" | "non-leading" | "forged";

export interface ParsedCommentMarker {
  moment: string;
  head: string | null;
  issue: number | null;
  hash: string;
  raw: string;
}

export interface MarkerInspection {
  status: MarkerStatus;
  marker: ParsedCommentMarker | null;
}

// Date and time words/promises are refused with context so ordinary prose
// ("within the button", "works now", "until focus leaves") still passes.
const TIME_WORD_NAMES = [
  "today", "tomorrow", "tonight", "yesterday", "soon", "shortly", "asap",
  "later", "eventually", "currently", "recently", "immediately", "moment", "moments",
  "morning", "afternoon", "evening", "night", "midnight", "noon",
];
const WEEKDAY_NAMES = [
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun",
];
const MONTH_NAMES = [
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
];
const capitalize = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);
const CAPITALIZED_CALENDAR = [...new Set([...MONTH_NAMES, ...WEEKDAY_NAMES].map(capitalize))];
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const DURATION_UNIT = "(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)";
const MONTH_ALT = `(?:${MONTH_NAMES.join("|")})`;
const CAPITALIZED_CALENDAR_ALT = `(?:${CAPITALIZED_CALENDAR.map(escapeRegExp).join("|")})`;
const TIME_PATTERNS: readonly RegExp[] = [
  new RegExp(`\\b(?:${TIME_WORD_NAMES.join("|")})\\b`, "i"),
  new RegExp(`\\b(?:next|this|last)\\s+(?:week|month|year|morning|afternoon|evening|night|${WEEKDAY_NAMES.join("|")})\\b`, "i"),
  /\bnext\s+release\b/i,
  /\bin\s+20\d{2}\b/i,
  /\bin\s+a\s+(?:bit|while)\b/i,
  /\bright\s+now\b/i,
  new RegExp(`\\b${CAPITALIZED_CALENDAR_ALT}\\b`),
  /\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/,
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/,
  /\b\d{1,2}\.\d{1,2}\.(?:19|20)\d{2}\b/,
  new RegExp(`\\b\\d{1,2}\\s+${MONTH_ALT}(?:\\s+\\d{4})?\\b|\\b${MONTH_ALT}\\s+\\d{1,2}\\b`, "i"),
  /\b\d{1,2}:\d{2}(?::\d{2})?\b|\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i,
  new RegExp(`\\b\\d+\\s*${DURATION_UNIT}\\b`, "i"),
  /\b\d+\s*(?:h|hr|hrs|d)\b/i,
  new RegExp(`\\b(?:(?:a|an)\\s+)?(?:couple(?:\\s+of)?|few)\\s+${DURATION_UNIT}\\b|\\b(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten)\\s+${DURATION_UNIT}\\b`, "i"),
  new RegExp(`\\bwithin\\s+(?:(?:a|an|one|two|three|four|five|few|couple(?:\\s+of)?|\\d+)\\s+)*${DURATION_UNIT}\\b`, "i"),
  new RegExp(`\\buntil\\s+(?:(?:a|an|one|two|three|four|five|few|couple(?:\\s+of)?|\\d+)\\s+)*${DURATION_UNIT}\\b`, "i"),
  /\bheld\s+until\b/i,
  /\buntil\s+(?:today|tomorrow|tonight|yesterday|soon|shortly|asap|later|eventually|now)\b/i,
  /\buntil\s+\d/,
  new RegExp(`\\buntil\\s+${CAPITALIZED_CALENDAR_ALT}\\b`),
  new RegExp(`\\buntil\\s+(?:next|this|last)\\s+(?:week|month|year|morning|afternoon|evening|night|${WEEKDAY_NAMES.join("|")})\\b`, "i"),
];

const BANNED_PHRASE_PATTERNS: readonly RegExp[] = [
  /nothing for you to do/i,
  /\bcorrection\b/i,
  /\bfollow[- ]?up\b/i,
  /\bupdate(?:s|d|ing)?\b/i,
];

const insideName = (...parts: string[]): string => parts.join("");
const PERSONA_NAME_FRAGMENTS: readonly (readonly string[])[] = [
  ["Pri", "am"],
  ["At", "las"],
  ["Ar", "gus"],
  ["Hel", "en"],
  ["Hel", "en", "us"],
  ["Teu", "cer"],
  ["Ori", "on"],
  ["Her", "mes"],
  ["Cir", "ce"],
  ["Hya", "cinth"],
  ["Mer", "ope"],
  ["Phae", "thon"],
  ["Poly", "damas"],
  ["Lao", "dice"],
];
const PERSONA_NAMES = PERSONA_NAME_FRAGMENTS.map(parts => insideName(...parts));
const MODEL_NAME_FRAGMENTS: readonly (readonly string[])[] = [
  ["Gem", "ini"],
  ["G", "rok"],
  ["Deep", "Seek"],
  ["G", "LM"],
  ["Clau", "de"],
  ["G", "PT"],
  ["Op", "us"],
  ["Son", "net"],
  ["Hai", "ku"],
  ["Cod", "ex"],
  ["Mis", "tral"],
  ["Qw", "en"],
  ["Lla", "ma"],
  ["Ki", "mi"],
  ["Open", "AI"],
  ["Anthro", "pic"],
  ["Chat", "GPT"],
];
const MODEL_NAMES = MODEL_NAME_FRAGMENTS.map(parts => insideName(...parts));
const ROLE_INSIDE_WORDS = [
  "lane", "lanes", "carry", "carries", "carried", "carrying",
  "gate", "gates", "gated", "gating", "seat", "seats",
  "reviewer", "reviewers", "pins", "pin", "chain", "chains", "chained",
  "lab", "labs", "builder", "builders", "tester", "testers", "implementer", "implementers",
  "operator", "operators", "orchestrator", "orchestrators",
];
const INSIDE_WORD_RE = new RegExp(
  `\\b(?:${[...ROLE_INSIDE_WORDS, ...MODEL_NAMES, ...PERSONA_NAMES].map(escapeRegExp).join("|")})\\b`,
  "i",
);
const ROUTE_LABEL_RE = /\broute\s+[ABC]\b/;
const THANKS_RE = /\bthank(?:s|ed|ing|ful)?\b|\bthank\s+you\b|\bgrateful\b|\bappreciat(?:e|es|ed|ing|ion)\b|\bcheers\b/i;

const MAX_CONTENT_LINES = 5;
const MAX_CONTENT_WORDS = 60;

export interface CommentContentValidation {
  ok: boolean;
  errors: string[];
  codes: string[];
  lineCount: number;
  wordCount: number;
}

export interface ContentValidationOptions {
  moment?: string;
}

interface SplitCommentBody {
  contentLines: string[];
  contentText: string;
  signatureLine: string | null;
  lines: string[];
}

const normalizeNewlines = (body: string): string => body.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

const splitCommentBody = (body: string): SplitCommentBody => {
  const lines = normalizeNewlines(body).split("\n");
  if (lines[0]?.startsWith(MARKER_PREFIX)) lines.shift();
  while (lines.length > 0 && !lines[lines.length - 1]!.trim()) lines.pop();
  let signatureLine: string | null = null;
  if (lines.length > 0 && lines[lines.length - 1]!.trim().startsWith("**Agent:**")) {
    signatureLine = lines.pop()!;
    while (lines.length > 0 && !lines[lines.length - 1]!.trim()) lines.pop();
  }
  const contentLines = lines.map(line => line.trim()).filter(line => line.length > 0);
  return { contentLines, contentText: contentLines.join("\n"), signatureLine, lines };
};

// Backticked code and file paths are references, not wording to police for inside words/dates.
const stripCodeAndPaths = (text: string): string =>
  text
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*$/gm, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/(^|[\s("'=:])((?:https?:\/\/|www\.)\S+|(?:\.{0,2}\/)?(?:[A-Za-z0-9_.@-]+\/)+[A-Za-z0-9_.@-]+\.[A-Za-z0-9]+|[A-Za-z0-9_.@-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|scss|css|html|yml|yaml|svelte|vue))\b/g, "$1 ");

/** Canonical visible text hash: excludes the leading marker, blank lines and Agent footer. */
export function hashCommentText(body: string): string {
  return createHash("sha256").update(splitCommentBody(body).contentText).digest("hex").slice(0, 16);
}

export function validateCommentContent(body: string, options: ContentValidationOptions = {}): CommentContentValidation {
  const { contentLines, contentText } = splitCommentBody(body);
  const errors: string[] = [];
  const codes: string[] = [];
  const lineCount = contentLines.length;
  const wordCount = contentText.match(/\S+/g)?.length ?? 0;
  if (lineCount > MAX_CONTENT_LINES) {
    errors.push(`line limit: ${lineCount} content lines (max ${MAX_CONTENT_LINES})`);
    codes.push("line-limit");
  }
  if (wordCount > MAX_CONTENT_WORDS) {
    errors.push(`word limit: ${wordCount} words (max ${MAX_CONTENT_WORDS})`);
    codes.push("word-limit");
  }
  const sanitizedText = stripCodeAndPaths(contentText);
  for (const pattern of TIME_PATTERNS) {
    const match = pattern.exec(sanitizedText);
    if (match) {
      errors.push(`date/time is not allowed: ${JSON.stringify(match[0])}`);
      codes.push("date-time");
      break;
    }
  }
  for (const pattern of BANNED_PHRASE_PATTERNS) {
    const match = pattern.exec(contentText);
    if (match) {
      errors.push(`banned phrase: ${JSON.stringify(match[0])}`);
      codes.push("banned-phrase");
      break;
    }
  }
  const inside = INSIDE_WORD_RE.exec(sanitizedText) ?? ROUTE_LABEL_RE.exec(sanitizedText);
  if (inside) {
    errors.push(`inside word outside the Agent signature: ${JSON.stringify(inside[0])}`);
    codes.push("inside-word");
  }
  if (options.moment !== "landed") {
    const thanks = THANKS_RE.exec(contentText);
    if (thanks) {
      errors.push(`thank-you is only allowed for landed comments: ${JSON.stringify(thanks[0])}`);
      codes.push("thanks");
    }
  }
  return { ok: errors.length === 0, errors, codes, lineCount, wordCount };
}

export function createCommentMarker(moment: string, head: string, contentOrBody: string): string {
  const hash = hashCommentText(contentOrBody);
  return `<!-- outside-comment:v1 moment=${moment} head=${head} hash=${hash} -->`;
}

export function createIssueCommentMarker(moment: string, issue: number, contentOrBody: string): string {
  const hash = hashCommentText(contentOrBody);
  return `<!-- outside-comment:v1 moment=${moment} issue=${issue} hash=${hash} -->`;
}

export function renderOutsideComment(moment: string, head: string, content: string): string {
  const marker = createCommentMarker(moment, head, content);
  const body = content.trim();
  return `${marker}\n${body}\n**Agent:** ...`;
}

export function renderIssueComment(moment: string, issue: number, content: string): string {
  const marker = createIssueCommentMarker(moment, issue, content);
  const body = content.trim();
  return `${marker}\n${body}\n**Agent:** ...`;
}

const parseLeadingMarkersLoose = (body: string): ParsedCommentMarker | null => {
  const first = normalizeNewlines(body).split("\n")[0] ?? "";
  const prMatch = PR_MARKER_LINE_RE.exec(first);
  if (prMatch) {
    return { moment: prMatch[1]!, head: prMatch[2]!, issue: null, hash: prMatch[3]!, raw: first };
  }
  const issueMatch = ISSUE_MARKER_LINE_RE.exec(first);
  if (issueMatch) {
    return { moment: issueMatch[1]!, head: null, issue: Number(issueMatch[2]), hash: issueMatch[3]!, raw: first };
  }
  return null;
};

export function inspectCommentMarker(body: string): MarkerInspection {
  const normalized = normalizeNewlines(body);
  const first = normalized.split("\n")[0] ?? "";
  const marker = parseLeadingMarkersLoose(normalized);
  if (marker) {
    if (!(MOMENTS as readonly string[]).includes(marker.moment)) {
      return { status: "malformed", marker };
    }
    if (marker.hash !== hashCommentText(normalized)) {
      return { status: "forged", marker };
    }
    return { status: "valid", marker };
  }
  if (first.startsWith(MARKER_PREFIX)) return { status: "malformed", marker: null };
  if (normalized.includes(MARKER_PREFIX) || normalized.split("\n").some(line => line.trim().startsWith(MARKER_PREFIX))) {
    return { status: "non-leading", marker: null };
  }
  return { status: "missing", marker: null };
}

export interface OutsideCommentRecord {
  id?: number | string;
  author?: string | null;
  authorType?: string | null;
  user?: { login?: string | null; type?: string | null } | null;
  body?: string | null;
  isMinimized?: boolean;
  created_at?: string;
}

export interface OutsideCommentValidation {
  ok: boolean;
  errors: string[];
  codes: string[];
  lineCount: number;
  wordCount: number;
  marker: ParsedCommentMarker | null;
  markerStatus: MarkerStatus;
}

export interface ValidateOutsideCommentOptions {
  moment: string;
  head?: string;
  issue?: number;
  existingComments?: readonly OutsideCommentRecord[];
}

const recordAuthor = (comment: OutsideCommentRecord): string | null => {
  if (typeof comment.author === "string") return comment.author;
  if (typeof comment.user?.login === "string") return comment.user.login;
  return null;
};

const isOurComment = (comment: OutsideCommentRecord): boolean => {
  const author = recordAuthor(comment);
  return typeof author === "string" && OUR_LOGIN_SET.has(author.toLowerCase());
};

export function validateOutsideComment(body: string, options: ValidateOutsideCommentOptions): OutsideCommentValidation {
  const content = validateCommentContent(body, { moment: options.moment });
  const errors = [...content.errors];
  const codes = [...content.codes];
  const inspection = inspectCommentMarker(body);
  if (inspection.status === "missing") {
    errors.push("leading outside-comment marker is missing");
    codes.push("missing-marker");
  } else if (inspection.status === "malformed") {
    errors.push("leading outside-comment marker is malformed");
    codes.push("malformed-marker");
  } else if (inspection.status === "non-leading") {
    errors.push("outside-comment marker must be the leading line");
    codes.push("non-leading-marker");
  } else if (inspection.status === "forged") {
    errors.push("outside-comment marker hash does not match its text");
    codes.push("forged-marker");
  } else if (inspection.marker) {
    if (inspection.marker.moment !== options.moment) {
      errors.push(`outside-comment marker moment ${inspection.marker.moment} does not match ${options.moment}`);
      codes.push("marker-mismatch");
    }
    if (options.head !== undefined && (inspection.marker.head !== options.head || inspection.marker.issue !== null)) {
      errors.push(`outside-comment marker head ${inspection.marker.head ?? "missing"} does not match ${options.head}`);
      codes.push("marker-head");
    }
    if (options.issue !== undefined && (inspection.marker.issue !== options.issue || inspection.marker.head !== null)) {
      errors.push(`outside-comment marker issue ${inspection.marker.issue ?? "missing"} does not match ${options.issue}`);
      codes.push("marker-issue");
    }
    const duplicate = (options.existingComments ?? []).some((comment) => {
      if (!isOurComment(comment) || comment.isMinimized === true || typeof comment.body !== "string") return false;
      const existing = parseLeadingMarkersLoose(comment.body);
      if (!existing || existing.moment !== options.moment) return false;
      if (options.issue !== undefined) return existing.issue === options.issue && existing.head === null;
      if (options.head !== undefined) return existing.head === options.head && existing.issue === null;
      return false;
    });
    if (duplicate) {
      const state = options.issue !== undefined ? `issue #${options.issue}` : `head ${options.head ?? "unknown"}`;
      errors.push(`duplicate ${options.moment} comment for ${state}`);
      codes.push("duplicate");
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    codes,
    lineCount: content.lineCount,
    wordCount: content.wordCount,
    marker: inspection.marker,
    markerStatus: inspection.status,
  };
}

export interface PullFacts {
  headSha: string;
  kind?: "pull" | "issue";
  title?: string | null;
  body?: string | null;
  files?: readonly string[];
  authorLogin?: string | null;
}

export interface IssueFacts {
  kind?: "issue" | "pull";
  title?: string | null;
  body?: string | null;
  state?: string | null;
  authorLogin?: string | null;
}

export interface CiFacts {
  status: string;
  redJobs?: readonly (string | { name?: string })[];
  read?: boolean;
}

export interface OutsideCommentAdapters {
  readPull?: (pr: number) => Promise<PullFacts | null>;
  readIssue?: (issue: number) => Promise<IssueFacts | null>;
  readTargetKind?: (number: number) => Promise<"pull" | "issue" | null>;
  listComments?: (target: number, targetKind?: "pull" | "issue") => Promise<OutsideCommentRecord[]>;
  readCi?: (pr: number, head: string) => Promise<CiFacts | null>;
  isCommitInNext?: (sha: string) => Promise<boolean | null>;
  isVersionOnNpm?: (version: string) => Promise<boolean | null>;
  postComment?: (target: number, body: string) => Promise<{ id?: number | string } | void>;
}

export interface OutsideCommentOptions {
  pr?: number;
  issue?: number;
  moment: MomentName;
  what?: string;
  reason?: string;
  commit?: string;
  releaseKind?: string;
  version?: string;
  testResult?: string;
  reviewResult?: string;
  changedFiles?: string[];
  linkedIssues?: number[];
  post?: boolean;
}

type CiStatus = "queued" | "in progress" | "passed" | "red";

const normalizeCiStatus = (status: string | null | undefined): CiStatus | null => {
  if (typeof status !== "string" || !status.trim()) return null;
  const key = status.trim().toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ");
  if (["queued", "pending", "waiting"].includes(key)) return "queued";
  if (["in progress", "in-progress", "running"].includes(key)) return "in progress";
  if (["passed", "pass", "green", "success", "successful", "ok"].includes(key)) return "passed";
  if (["red", "failed", "failure", "error"].includes(key)) return "red";
  return null;
};

const KNOWN_RED_JOB_REASONS: Readonly<Record<string, string>> = {
  tests: "missing changelog fragment",
  package: "frozen baseline records",
};

const knownRedJobReason = (job: string): string | null => {
  const key = job.trim().toLowerCase();
  return Object.hasOwn(KNOWN_RED_JOB_REASONS, key) ? KNOWN_RED_JOB_REASONS[key]! : null;
};

const trimText = (value: unknown): string => typeof value === "string" ? value.trim() : "";
const flatten = (value: string): string => value.replace(/\s*\r?\n\s*/g, " ").trim();
const withPeriod = (value: string): string => /[.!?]$/.test(value) ? value : `${value}.`;

const classifyFiles = (files: readonly string[]): { source: string[]; tests: string[]; other: string[] } => {
  const source: string[] = [];
  const tests: string[] = [];
  const other: string[] = [];
  for (const raw of files) {
    if (typeof raw !== "string") continue;
    const file = raw.trim().replace(/^\.\//, "").replace(/\\/g, "/");
    if (!file) continue;
    const isTest = file.startsWith("test/") || file.startsWith("tests/") || file.startsWith("browser-checks/")
      || /(?:^|\/)__tests__\//.test(file) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file);
    if (isTest) tests.push(file);
    else if (file.startsWith("src/")) source.push(file);
    else other.push(file);
  }
  const sort = (items: string[]) => [...new Set(items)].sort((a, b) => a.localeCompare(b));
  return { source: sort(source), tests: sort(tests), other: sort(other) };
};

const issuesFromFacts = (pull: PullFacts, linked: readonly number[] | undefined): number[] => {
  const issues = new Set<number>();
  for (const number of linked ?? []) if (Number.isSafeInteger(number) && number > 0) issues.add(number);
  const body = (pull.body ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*\r?$/gm, " ")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/`[^`\n]*`/g, " ");
  const link = /\b(?:fix|fixes|fixed|close|closes|closed|resolve|resolves|resolved|ref|refs)\b:?\s+((?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b(?:\s*,\s*(?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b)*)/gi;
  for (const match of body.matchAll(link)) {
    for (const ref of match[1]!.matchAll(/(?:#|\/)([1-9]\d*)\b/g)) {
      const number = Number(ref[1]);
      if (Number.isSafeInteger(number)) issues.add(number);
    }
  }
  for (const match of (pull.title ?? "").matchAll(/(?<![A-Za-z0-9_])#([1-9]\d*)\b/g)) {
    const number = Number(match[1]);
    if (Number.isSafeInteger(number)) issues.add(number);
  }
  return [...issues].sort((a, b) => a - b);
};

const ciLine = (ci: CiFacts): string => {
  const status = normalizeCiStatus(ci.status);
  if (!status) throw new Error(`CI status is unavailable or invalid: ${JSON.stringify(ci.status)}`);
  const jobs = (ci.redJobs ?? [])
    .map(job => typeof job === "string" ? job.trim() : trimText(job?.name))
    .filter(Boolean);
  let line = `CI: ${status}`;
  if (jobs.length > 0) {
    const known = jobs.filter(job => knownRedJobReason(job) !== null);
    const unknown = jobs.filter(job => knownRedJobReason(job) === null);
    const details: string[] = [];
    if (known.length > 0) {
      details.push(`we are fixing: ${known.map(job => `${job} (${knownRedJobReason(job)})`).join(", ")}`);
    }
    if (unknown.length > 0) {
      details.push(`unexplained (not claimed as ours): ${unknown.join(", ")}`);
    }
    line += `; ${details.join("; ")}`;
  } else if (status === "red") {
    line += "; red jobs not reported";
  }
  return `${line}.`;
};

const renderFirstLook = (options: OutsideCommentOptions, pull: PullFacts, ci: CiFacts): string => {
  const issues = issuesFromFacts(pull, options.linkedIssues);
  const files = classifyFiles(options.changedFiles?.length ? options.changedFiles : pull.files ?? []);
  const parts: string[] = [];
  if (issues.length > 0) parts.push(`Fixes ${issues.map(number => `#${number}`).join(", ")}.`);
  const what = trimText(options.what);
  if (what) parts.push(withPeriod(flatten(what)));
  if (files.source.length > 0 || files.tests.length > 0 || files.other.length > 0) {
    const summary = [
      `source: ${files.source.length ? files.source.join(", ") : "none"}`,
      `tests: ${files.tests.length ? files.tests.join(", ") : "none"}`,
      ...(files.other.length ? [`other: ${files.other.join(", ")}`] : []),
    ].join("; ");
    parts.push(`Changes — ${summary}.`);
  }
  if (parts.length === 0) parts.push("Opened a pull request with the proposed change.");
  const lines = [parts.join(" "), ciLine(ci)];
  const testResult = trimText(options.testResult);
  const reviewResult = trimText(options.reviewResult);
  if (testResult) lines.push(`Test result: ${withPeriod(flatten(testResult))}`);
  if (reviewResult) lines.push(`Review result: ${withPeriod(flatten(reviewResult))}`);
  return lines.join("\n");
};

const renderMomentContent = (
  options: OutsideCommentOptions,
  pull: PullFacts,
  ci: CiFacts | null | undefined,
  targetKind: "pull" | "issue",
): string => {
  const what = trimText(options.what);
  const reason = trimText(options.reason);
  switch (options.moment) {
    case "first-look":
      if (!ci) throw new Error("first-look requires CI to have been read");
      return renderFirstLook(options, pull, ci);
    case "changed":
      if (!what) throw new Error("changed requires --what");
      if (!reason) throw new Error("changed requires --reason");
      return [
        `We changed the code beyond formatting: ${withPeriod(flatten(what))}`,
        `Reason: ${withPeriod(flatten(reason))}`,
      ].join("\n");
    case "act": {
      const action = what || reason;
      if (!action) throw new Error("act requires --what");
      return `Please do the following: ${withPeriod(flatten(action))}`;
    }
    case "problem": {
      const problem = what || reason;
      if (!problem) throw new Error("problem requires --what");
      return what && reason
        ? `Problem: ${withPeriod(flatten(problem))}\nReason: ${withPeriod(flatten(reason))}`
        : `Problem: ${withPeriod(flatten(problem))}`;
    }
    case "landed": {
      const commit = trimText(options.commit) || pull.headSha;
      const kind = trimText(options.releaseKind);
      return [
        `Your change is in next as commit ${commit}${kind ? ` (${kind} release)` : ""}.`,
        "Thank you for the contribution.",
      ].join("\n");
    }
    case "released": {
      const version = trimText(options.version);
      if (!version) throw new Error("released requires --version verified on npm");
      return `Version ${version} is published on npm.`;
    }
    case "closed":
      if (!reason) throw new Error("closed requires --reason");
      return `Closing this ${targetKind === "issue" ? "issue" : "pull request"}: ${withPeriod(flatten(reason))}`;
    case "answer": {
      const answer = what || reason;
      if (!answer) throw new Error("answer requires --what");
      return `Answer: ${withPeriod(flatten(answer))}`;
    }
    case "taken": {
      if (targetKind !== "issue") throw new Error("moment taken is only allowed on issues");
      const taken = what || reason;
      if (!taken) throw new Error("taken requires --what");
      return withPeriod(flatten(taken));
    }
  }
};

const parseList = (value: string): string[] => value.split(/[\n,]/).map(part => part.trim()).filter(Boolean);

const parseIssues = (value: string): number[] => value.split(/[\s,]+/).filter(Boolean).map((part) => {
  if (!/^#?[1-9]\d*$/.test(part)) throw new Error(`invalid linked issue ${JSON.stringify(part)}`);
  const number = Number(part.replace(/^#/, ""));
  if (!Number.isSafeInteger(number)) throw new Error(`invalid linked issue ${JSON.stringify(part)}`);
  return number;
});

export function parseArgs(argv: readonly string[]): OutsideCommentOptions {
  const values: {
    pr?: number;
    issue?: number;
    moment?: string;
    what?: string;
    reason?: string;
    commit?: string;
    releaseKind?: string;
    version?: string;
    testResult?: string;
    reviewResult?: string;
    changedFiles: string[];
    linkedIssues: number[];
    post: boolean;
  } = { changedFiles: [], linkedIssues: [], post: false };
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i]!;
    let inline: string | undefined;
    const equals = arg.indexOf("=");
    if (arg.startsWith("--") && equals > 2) {
      inline = arg.slice(equals + 1);
      arg = arg.slice(0, equals);
    }
    const value = (): string => {
      if (inline !== undefined) return inline;
      const next = argv[++i];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };
    switch (arg) {
      case "--pr": {
        const raw = value();
        if (!/^[1-9]\d*$/.test(raw)) throw new Error(`invalid PR number ${JSON.stringify(raw)}`);
        values.pr = Number(raw);
        break;
      }
      case "--issue": {
        const raw = value();
        if (!/^[1-9]\d*$/.test(raw)) throw new Error(`invalid issue number ${JSON.stringify(raw)}`);
        values.issue = Number(raw);
        break;
      }
      case "--moment":
        values.moment = value();
        break;
      case "--what":
        values.what = value();
        break;
      case "--reason":
        values.reason = value();
        break;
      case "--commit":
        values.commit = value();
        break;
      case "--release-kind":
      case "--kind":
        values.releaseKind = value();
        break;
      case "--version":
        values.version = value();
        break;
      case "--test-result":
        values.testResult = value();
        break;
      case "--review-result":
        values.reviewResult = value();
        break;
      case "--file":
      case "--changed-file":
        values.changedFiles.push(value());
        break;
      case "--files":
      case "--changed-files":
        values.changedFiles.push(...parseList(value()));
        break;
      case "--linked-issue":
      case "--linked-issues":
        values.linkedIssues.push(...parseIssues(value()));
        break;
      case "--post":
        values.post = true;
        break;
      default:
        throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (values.pr !== undefined && values.issue !== undefined) {
    throw new Error("use either --pr or --issue, not both");
  }
  if (values.pr === undefined && values.issue === undefined) {
    throw new Error("one of --pr or --issue is required");
  }
  if (!values.moment) throw new Error("--moment is required");
  if (!(MOMENTS as readonly string[]).includes(values.moment)) {
    throw new Error(`unknown moment ${JSON.stringify(values.moment)}; expected one of ${MOMENTS.join(", ")}`);
  }
  return { ...values, moment: values.moment as MomentName };
}

export interface MainDeps {
  adapters: OutsideCommentAdapters;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
}

const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error);

export async function main(argv: readonly string[], deps: MainDeps): Promise<number> {
  const stdout = deps.stdout ?? ((line: string) => console.log(line));
  const stderr = deps.stderr ?? ((line: string) => console.error(line));
  try {
    const options = parseArgs(argv);
    const adapters = deps.adapters;
    const isIssue = options.issue !== undefined;
    const targetKind: "pull" | "issue" = isIssue ? "issue" : "pull";
    const targetNumber = isIssue ? options.issue! : options.pr!;

    if (isIssue && !(ISSUE_MOMENTS as readonly string[]).includes(options.moment)) {
      throw new Error(`moment ${options.moment} is not allowed on issues; issue moments are ${ISSUE_MOMENTS.join(", ")}`);
    }
    if (!isIssue && options.moment === "taken") {
      throw new Error("moment taken is only allowed on issues, not pull requests");
    }

    if (typeof adapters.readTargetKind === "function") {
      let kind: "pull" | "issue" | null = null;
      try {
        kind = await adapters.readTargetKind(targetNumber);
      } catch (error) {
        throw new Error(`#${targetNumber} kind could not be read: ${errorMessage(error)}`);
      }
      if (kind === null || kind === undefined) throw new Error(`#${targetNumber} kind could not be read`);
      if (kind !== targetKind) {
        const actual = kind === "pull" ? "pull request" : kind;
        throw new Error(isIssue
          ? `#${targetNumber} is a ${actual}, not an issue`
          : `#${targetNumber} is an ${actual}, not a pull request`);
      }
    }

    let pull: PullFacts | null = null;
    let head: string | null = null;
    if (isIssue) {
      if (typeof adapters.readIssue === "function") {
        const facts = await adapters.readIssue(targetNumber);
        if (!facts) throw new Error(`Issue #${targetNumber} could not be read`);
        if (facts.kind === "pull") throw new Error(`#${targetNumber} is a pull request, not an issue`);
      } else if (typeof adapters.readTargetKind !== "function") {
        throw new Error("issue reader is unavailable");
      }
    } else {
      if (typeof adapters.readPull !== "function") throw new Error("PR reader is unavailable");
      pull = await adapters.readPull(targetNumber);
      if (!pull || typeof pull.headSha !== "string" || !/^[0-9a-f]{40}$/.test(pull.headSha)) {
        throw new Error(`PR #${targetNumber} head could not be read`);
      }
      if (pull.kind === "issue") throw new Error(`#${targetNumber} is an issue, not a pull request`);
      head = pull.headSha;
    }

    let ci: CiFacts | null = null;
    if (options.moment === "first-look") {
      if (!head) throw new Error("first-look requires CI to have been read");
      if (typeof adapters.readCi !== "function") throw new Error("first-look requires CI to have been read");
      try {
        ci = await adapters.readCi(targetNumber, head);
      } catch (error) {
        throw new Error(`first-look requires CI to have been read: ${errorMessage(error)}`);
      }
      if (!ci || ci.read === false) throw new Error("first-look requires CI to have been read");
    }

    if (options.moment === "landed") {
      const commit = trimText(options.commit) || head || "";
      if (typeof adapters.isCommitInNext !== "function") throw new Error(`landed requires commit ${commit} in next`);
      let inNext: boolean | null = null;
      try {
        inNext = await adapters.isCommitInNext(commit);
      } catch {
        inNext = null;
      }
      if (inNext !== true) throw new Error(`landed requires commit ${commit} to be in next`);
    }

    if (options.moment === "released") {
      const version = trimText(options.version);
      if (!version) throw new Error("released requires --version verified on npm");
      if (typeof adapters.isVersionOnNpm !== "function") {
        throw new Error(`released requires version ${version} to be verified on npm`);
      }
      let onNpm: boolean | null = null;
      try {
        onNpm = await adapters.isVersionOnNpm(version);
      } catch {
        onNpm = null;
      }
      if (onNpm !== true) throw new Error(`released requires version ${version} to be verified on npm`);
    }

    const content = renderMomentContent(options, pull ?? { headSha: "" }, ci, targetKind);
    const body = isIssue
      ? renderIssueComment(options.moment, targetNumber, content)
      : renderOutsideComment(options.moment, head!, content);
    if (typeof adapters.listComments !== "function") throw new Error("comment reader is unavailable");
    const existingComments = await adapters.listComments(targetNumber, targetKind);
    if (!Array.isArray(existingComments)) throw new Error("comments could not be read");
    const validation = validateOutsideComment(body, isIssue
      ? { moment: options.moment, issue: targetNumber, existingComments }
      : { moment: options.moment, head: head!, existingComments });
    if (!validation.ok) throw new Error(validation.errors.join("; "));

    if (options.post) {
      if (typeof adapters.postComment !== "function") throw new Error("comment writer is unavailable");
      try {
        await adapters.postComment(targetNumber, body);
      } catch (error) {
        throw new Error(`comment could not be posted: ${errorMessage(error)}`);
      }
    } else {
      stdout(body);
    }
    return 0;
  } catch (error) {
    stderr(errorMessage(error));
    return 1;
  }
}

const githubBase = (env: NodeJS.ProcessEnv): string => (env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
const repositoryOf = (env: NodeJS.ProcessEnv): string => env.GITHUB_REPOSITORY || "floor/material";

const githubHeaders = (token: string): Record<string, string> => ({
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  Authorization: `Bearer ${token}`,
});

/** Live adapters for the CLI; only postComment writes, and only when --post passes validation. */
export function createLiveAdapters(env: NodeJS.ProcessEnv = process.env): OutsideCommentAdapters {
  const repository = repositoryOf(env);
  const base = githubBase(env);
  const token = env.GITHUB_TOKEN ?? "";
  const request = async (path: string, init: RequestInit = {}): Promise<Response> => fetch(`${base}/repos/${repository}/${path}`, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
    headers: { ...githubHeaders(token), ...(init.headers ?? {}) },
  });
  return {
    async readTargetKind(number) {
      const response = await request(`issues/${number}`);
      if (!response.ok) return null;
      const data = await response.json() as { pull_request?: unknown } | null;
      if (!data || typeof data !== "object") return null;
      return data.pull_request !== undefined && data.pull_request !== null ? "pull" : "issue";
    },
    async readIssue(issue) {
      const response = await request(`issues/${issue}`);
      if (!response.ok) return null;
      const data = await response.json() as {
        title?: string | null;
        body?: string | null;
        state?: string | null;
        user?: { login?: string | null } | null;
        pull_request?: unknown;
      };
      return {
        kind: data.pull_request !== undefined && data.pull_request !== null ? "pull" : "issue",
        title: data.title ?? "",
        body: data.body ?? "",
        state: data.state ?? "",
        authorLogin: data.user?.login ?? null,
      };
    },
    async readPull(pr) {
      const response = await request(`pulls/${pr}`);
      if (!response.ok) return null;
      const data = await response.json() as {
        head?: { sha?: string };
        title?: string | null;
        body?: string | null;
        user?: { login?: string | null } | null;
      };
      let files: string[] = [];
      try {
        const filesResponse = await request(`pulls/${pr}/files?per_page=100`);
        if (filesResponse.ok) {
          const list = await filesResponse.json() as { filename?: string }[];
          if (Array.isArray(list)) files = list.map(item => item.filename ?? "").filter(Boolean);
        }
      } catch {
        files = [];
      }
      return {
        headSha: data.head?.sha ?? "",
        kind: "pull",
        title: data.title ?? "",
        body: data.body ?? "",
        files,
        authorLogin: data.user?.login ?? null,
      };
    },
    async listComments(target, targetKind = "pull") {
      const field = targetKind === "issue" ? "issue" : "pullRequest";
      const query = `
query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    ${field}(number: $number) {
      comments(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          databaseId
          author { login __typename }
          body
          isMinimized
        }
      }
    }
  }
}`;
      const [owner, name] = repository.split("/");
      if (!owner || !name) throw new Error(`invalid repository ${repository}`);
      const comments: OutsideCommentRecord[] = [];
      let after: string | null = null;
      for (;;) {
        const response = await fetch(`${env.GITHUB_GRAPHQL_URL || "https://api.github.com/graphql"}`, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(20_000),
          headers: {
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ query, variables: { owner, name, number: target, after } }),
        });
        if (!response.ok) throw new Error(`graphql comments returned ${response.status}`);
        const payload = await response.json() as {
          errors?: { message?: string }[];
          data?: { repository?: {
            pullRequest?: { comments?: { pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
              nodes?: { databaseId?: number; author?: { login?: string; __typename?: string } | null; body?: string | null; isMinimized?: boolean }[] } };
            issue?: { comments?: { pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
              nodes?: { databaseId?: number; author?: { login?: string; __typename?: string } | null; body?: string | null; isMinimized?: boolean }[] } };
          } };
        };
        if (payload.errors?.length) throw new Error(payload.errors.map(item => item.message ?? "error").join("; "));
        const connection = targetKind === "issue"
          ? payload.data?.repository?.issue?.comments
          : payload.data?.repository?.pullRequest?.comments;
        if (!connection || !Array.isArray(connection.nodes)) throw new Error("graphql comments returned no connection");
        for (const node of connection.nodes) {
          comments.push({
            id: node.databaseId,
            author: typeof node.author?.login === "string" ? node.author.login : null,
            authorType: typeof node.author?.__typename === "string" ? node.author.__typename : null,
            body: node.body ?? null,
            isMinimized: node.isMinimized !== false,
          });
        }
        if (!connection.pageInfo?.hasNextPage) return comments;
        after = connection.pageInfo.endCursor ?? null;
      }
    },
    async readCi(_pr, head) {
      const runsResponse = await request(`actions/workflows/ci.yml/runs?head_sha=${head}&per_page=20`);
      if (!runsResponse.ok) return null;
      const runsData = await runsResponse.json() as {
        workflow_runs?: { id?: number | string; status?: string; conclusion?: string | null; head_sha?: string; event?: string }[];
      };
      if (!Array.isArray(runsData.workflow_runs)) return null;
      const runs = runsData.workflow_runs.filter(run => run.head_sha === head);
      const run = runs[0];
      if (!run) return { status: "queued", redJobs: [], read: true };
      if (run.status !== "completed") {
        const status = run.status === "in_progress" ? "in progress" : "queued";
        return { status, redJobs: [], read: true };
      }
      if (run.conclusion === "success") return { status: "passed", redJobs: [], read: true };
      const jobsResponse = await request(`actions/runs/${run.id}/jobs?per_page=100`);
      if (!jobsResponse.ok) return null;
      const jobsData = await jobsResponse.json() as {
        jobs?: { name?: string; conclusion?: string | null; status?: string }[];
      };
      if (!Array.isArray(jobsData.jobs)) return null;
      const redJobs = jobsData.jobs
        .filter(job => job.status === "completed" && job.conclusion !== "success" && job.conclusion !== "skipped")
        .map(job => job.name ?? "")
        .filter(Boolean);
      return { status: "red", redJobs, read: true };
    },
    async isCommitInNext(sha) {
      const response = await request(`compare/${sha}...next`);
      if (!response.ok) return null;
      const data = await response.json() as { status?: string };
      if (data.status === "ahead" || data.status === "identical") return true;
      if (data.status === "behind" || data.status === "diverged") return false;
      return null;
    },
    async isVersionOnNpm(version) {
      try {
        const response = await fetch(`https://registry.npmjs.org/material/${encodeURIComponent(version)}`, {
          redirect: "error",
          signal: AbortSignal.timeout(20_000),
          headers: { Accept: "application/json" },
        });
        if (response.ok) return true;
        if (response.status === 404) return false;
        return null;
      } catch {
        return null;
      }
    },
    async postComment(pr, body) {
      if (!token) throw new Error("GITHUB_TOKEN is required to post comments");
      const response = await request(`issues/${pr}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (!response.ok) throw new Error(`POST issues/${pr}/comments returned ${response.status}`);
      const payload = await response.json().catch(() => null) as { id?: number } | null;
      return payload && typeof payload.id === "number" ? { id: payload.id } : undefined;
    },
  };
}

if (import.meta.main) {
  main(process.argv.slice(2), { adapters: createLiveAdapters(process.env) })
    .then(code => process.exit(code))
    .catch(error => {
      console.error(errorMessage(error));
      process.exit(1);
    });
}
