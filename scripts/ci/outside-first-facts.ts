// scripts/ci/outside-first-facts.ts
//
// Read-only helper that prints a DRAFT of the first factual comment for an
// outside pull request. It never posts to GitHub and never calls the network:
// a person or seat reviews the draft, adds what was run and what reviewers
// found, and posts it.
//
// Refuses to print unless at least one of --test-result or --review-result is
// supplied, so an empty acknowledgement or greeting cannot be produced.
import { readFileSync } from "node:fs";
import { fixedIssueResult, linkedIssueResult } from "../outside-claims";

export type CiStatus = "queued" | "in progress" | "passed" | "red";

export interface ChangedFileGroups {
  source: string[];
  tests: string[];
  other: string[];
}

export interface RedJobInput {
  name: string;
  reason?: string | null;
}

export interface OutsideFirstFactsInput {
  prTitle?: string | null;
  prBody?: string | null;
  linkedIssues?: readonly (number | string)[];
  changedFiles?: readonly string[];
  ciStatus?: string | null;
  redJobs?: readonly (string | RedJobInput)[];
  expectedTime?: string | null;
  testResult?: string | null;
  reviewResult?: string | null;
}

export interface CliIo {
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
}

export const KNOWN_CI_FAILURE_REASONS: Readonly<Record<string, string>> = {
  tests: "missing changelog fragment",
  package: "frozen baseline pins",
};

const stripLeadingDotSlash = (file: string): string => file.replace(/^\.\//, "").replace(/\\/g, "/");

const isTestFile = (file: string): boolean =>
  file.startsWith("test/")
  || file.startsWith("tests/")
  || file.startsWith("browser-checks/")
  || /(?:^|\/)__tests__\//.test(file)
  || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file);

const uniqueSorted = (values: readonly string[]): string[] =>
  [...new Set(values)].sort((a, b) => a.localeCompare(b));

/** Group changed paths into source, tests, and everything else. */
export function classifyChangedFiles(files: readonly string[] | undefined): ChangedFileGroups {
  const source: string[] = [];
  const tests: string[] = [];
  const other: string[] = [];
  for (const raw of files ?? []) {
    if (typeof raw !== "string") continue;
    const file = stripLeadingDotSlash(raw.trim());
    if (!file) continue;
    if (isTestFile(file)) tests.push(file);
    else if (file.startsWith("src/")) source.push(file);
    else other.push(file);
  }
  return {
    source: uniqueSorted(source),
    tests: uniqueSorted(tests),
    other: uniqueSorted(other),
  };
}

export function normalizeCiStatus(status: string | null | undefined): CiStatus | null {
  if (typeof status !== "string" || !status.trim()) return null;
  const key = status.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (["queued", "pending", "waiting"].includes(key)) return "queued";
  if (["in progress", "running"].includes(key)) return "in progress";
  if (["passed", "pass", "green", "success", "successful", "ok"].includes(key)) return "passed";
  if (["red", "failed", "failure", "error"].includes(key)) return "red";
  return null;
}

/** Known repository-side failure reasons for a red CI job, or null when unexplained. */
export function knownCiFailureReason(job: string): string | null {
  if (typeof job !== "string") return null;
  const key = job.trim().toLowerCase();
  return Object.hasOwn(KNOWN_CI_FAILURE_REASONS, key) ? KNOWN_CI_FAILURE_REASONS[key]! : null;
}

const trimText = (value: unknown): string => typeof value === "string" ? value.trim() : "";

const normalizedIssueNumbers = (values: readonly (number | string)[] | undefined): number[] => {
  const out: number[] = [];
  for (const value of values ?? []) {
    const number = typeof value === "number"
      ? value
      : typeof value === "string" && /^#?[1-9]\d*$/.test(value.trim()) ? Number(value.trim().replace(/^#/, "")) : NaN;
    if (Number.isSafeInteger(number) && number > 0 && !out.includes(number)) out.push(number);
  }
  return out;
};

const normalizedRedJobs = (jobs: readonly (string | RedJobInput)[] | undefined): string[] => {
  const out: string[] = [];
  for (const job of jobs ?? []) {
    const name = typeof job === "string" ? job.trim() : trimText(job?.name);
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
};

// When scripts/outside-expected-time.ts (ci/outside-expected-time) is
// available, callers pass its computed text as expectedTime / --expected-time.
// With no supplied value, the draft prints no time line rather than guessing.
const formatExpectedTime = (value: unknown): string | null => {
  const text = trimText(value);
  return text ? text.replace(/\s*\r?\n\s*/g, " ") : null;
};

/** Build the FIRST LOOK draft text. Throws unless a test result and/or review result is supplied. */
export function buildFirstFactsDraft(input: OutsideFirstFactsInput): string {
  const testResult = trimText(input.testResult);
  const reviewResult = trimText(input.reviewResult);
  if (!testResult && !reviewResult) {
    throw new Error(
      "Refusing to draft first facts: supply --test-result and/or --review-result; an empty acknowledgement or greeting is not allowed.",
    );
  }

  const body = typeof input.prBody === "string" ? input.prBody : "";
  const title = typeof input.prTitle === "string" ? input.prTitle : "";
  const linked = normalizedIssueNumbers(input.linkedIssues);
  const fixed = fixedIssueResult(body, title);
  const linkedFromBody = linkedIssueResult(body, linked);
  const issues = new Set<number>([...fixed.issues, ...linkedFromBody.issues, ...linked]);
  const fixesLine = fixed.overLimit || linkedFromBody.overLimit
    ? "Fixes: not listed (too many issue references to parse safely)"
    : issues.size > 0
      ? `Fixes: ${[...issues].sort((a, b) => a - b).map(number => `#${number}`).join(", ")}`
      : "Fixes: none linked in the PR body or linked issues";

  let status: CiStatus | null = null;
  if (typeof input.ciStatus === "string" && input.ciStatus.trim()) {
    status = normalizeCiStatus(input.ciStatus);
    if (!status) {
      throw new Error(`unknown CI status "${input.ciStatus.trim()}"; expected queued, in progress, passed or red`);
    }
  }
  const redJobs = normalizedRedJobs(input.redJobs);
  const expectedTime = formatExpectedTime(input.expectedTime);
  const groups = classifyChangedFiles(input.changedFiles);

  const filesSummary = [
    `source: ${groups.source.length > 0 ? groups.source.join(", ") : "none"}`,
    `tests: ${groups.tests.length > 0 ? groups.tests.join(", ") : "none"}`,
    ...(groups.other.length > 0 ? [`other: ${groups.other.join(", ")}`] : []),
  ].join("; ");
  const changesLine = `${fixesLine}. Changes — ${filesSummary}.`;

  let ciLine = `CI: ${status ?? "not reported"}`;
  if (redJobs.length > 0) {
    const known = redJobs.filter(job => knownCiFailureReason(job) !== null);
    const unknown = redJobs.filter(job => knownCiFailureReason(job) === null);
    const details: string[] = [];
    if (known.length > 0) {
      details.push(`we are fixing: ${known.map(job => `${job} (${knownCiFailureReason(job)})`).join(", ")}`);
    }
    if (unknown.length > 0) {
      details.push(`unexplained (not claimed as ours): ${unknown.join(", ")}`);
    }
    ciLine += `; ${details.join("; ")}`;
  } else if (status === "red") {
    ciLine += "; red jobs not reported";
  }
  ciLine += ".";

  const singleLine = (value: string): string => value.replace(/\s*\r?\n\s*/g, " ").trim();
  const lines: string[] = [changesLine, ciLine];
  if (expectedTime) lines.push(`Expected landing time: ${expectedTime}.`);
  if (testResult) lines.push(`Test result: ${singleLine(testResult)}.`);
  if (reviewResult) lines.push(`Review result: ${singleLine(reviewResult)}.`);
  lines.push("**Agent:** ...");
  return lines.join("\n");
}

function usage(): string {
  return [
    "Usage: bun scripts/ci/outside-first-facts.ts --test-result <text>|--test-result-file <path>",
    "       [--review-result <text>|--review-result-file <path>] [--pr-body <text>|--pr-body-file <path>]",
    "       [--title <text>] [--file <path> ...] [--changed-files <a,b,...>] [--linked-issue <n> ...]",
    "       [--ci-status queued|in-progress|passed|red] [--red-job <name> ...] [--red-jobs <a,b,...>]",
    "       [--expected-time <text>]",
    "At least one of --test-result or --review-result is required. Prints a draft to stdout; never posts.",
  ].join("\n");
}

const parseList = (value: string): string[] => value.split(/[\n,]/).map(part => part.trim()).filter(Boolean);

const parseIssues = (value: string): number[] => {
  const parts = value.split(/[\s,]+/).filter(Boolean);
  return parts.map((part) => {
    if (!/^#?[1-9]\d*$/.test(part)) throw new Error(`invalid linked issue "${part}"`);
    const number = Number(part.replace(/^#/, ""));
    if (!Number.isSafeInteger(number)) throw new Error(`invalid linked issue "${part}"`);
    return number;
  });
};

export function parseArgs(argv: readonly string[]): OutsideFirstFactsInput {
  const options: {
    prTitle?: string;
    prBody?: string;
    linkedIssues?: number[];
    changedFiles?: string[];
    ciStatus?: string;
    redJobs?: string[];
    expectedTime?: string;
    testResult?: string;
    reviewResult?: string;
  } = { linkedIssues: [], changedFiles: [], redJobs: [] };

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
      case "--help":
      case "-h":
        throw new Error(usage());
      case "--title":
      case "--pr-title":
        options.prTitle = value();
        break;
      case "--pr-body":
      case "--body":
        options.prBody = value();
        break;
      case "--pr-body-file":
      case "--body-file":
        options.prBody = readFileSync(value(), "utf8");
        break;
      case "--file":
      case "--changed-file":
        options.changedFiles!.push(value());
        break;
      case "--changed-files":
      case "--files":
        options.changedFiles!.push(...parseList(value()));
        break;
      case "--linked-issue":
      case "--linked-issues":
        options.linkedIssues!.push(...parseIssues(value()));
        break;
      case "--ci-status":
      case "--ci-state":
        options.ciStatus = value();
        break;
      case "--red-job":
        options.redJobs!.push(value());
        break;
      case "--red-jobs":
        options.redJobs!.push(...parseList(value()));
        break;
      case "--expected-time":
        options.expectedTime = value();
        break;
      case "--test-result":
        options.testResult = value();
        break;
      case "--test-result-file":
        options.testResult = readFileSync(value(), "utf8");
        break;
      case "--review-result":
        options.reviewResult = value();
        break;
      case "--review-result-file":
        options.reviewResult = readFileSync(value(), "utf8");
        break;
      default:
        throw new Error(`unknown argument: ${arg}\n${usage()}`);
    }
  }
  return options;
}

/** CLI entry: prints the draft on success, or an error on stderr and returns nonzero. */
export function main(argv: readonly string[], io: CliIo = {}): number {
  const stdout = io.stdout ?? ((line: string) => console.log(line));
  const stderr = io.stderr ?? ((line: string) => console.error(line));
  try {
    const options = parseArgs(argv);
    const draft = buildFirstFactsDraft(options);
    stdout(draft);
    return 0;
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
