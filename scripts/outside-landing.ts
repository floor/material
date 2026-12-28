// scripts/outside-landing.ts
//
// Follow-up for pull requests that carry outside changes (`Carries #N`):
// ask two eligible non-author labs for exact-head signs while merge-evidence
// still reports only a cross-lab-signature gap, and, when both signs and all
// gates are green, leave one operator merge request behind an off-by-default
// switch. The merge-evidence result is reused as-is; this script never merges,
// signs, approves, or touches checks or statuses.
import { readFileSync } from "node:fs";
import { main as mergeEvidenceMain, type MergeEvidenceReport, type MergeEvidenceRules } from "./merge-evidence";
import { carriedPullNumbers } from "./outside-claims";

export const OPERATOR_REQUEST_ENV = "OUTSIDE_LANDING_OPERATOR_REQUEST";
const WORKFLOW_BOT_LOGIN = "github-actions[bot]";
const WORKFLOW_BOT_TYPE = "Bot";

export const signAskMarker = (head: string): string => `<!-- outside-landing:sign-ask:${head} -->`;
export const operatorRequestMarker = (head: string): string => `<!-- outside-landing:merge-request:${head} -->`;

export interface OutsideLandingApi {
  createComment(pr: number, body: string): Promise<{ id?: number } | void>;
}

export interface OutsideLandingOutcome {
  action: "wait" | "skip" | "sign-ask" | "already-asked" | "merge-request" | "already-requested";
  reason?: string;
}

export interface ReconcileOptions {
  operatorRequestEnabled?: boolean;
}

export interface OutsideLandingDeps {
  rules: MergeEvidenceRules;
  api: OutsideLandingApi;
  loadEvidence?: (
    env: NodeJS.ProcessEnv,
    onReport: (report: MergeEvidenceReport) => void | Promise<void>,
  ) => Promise<number | void>;
  log?: (line: string) => void;
}

const CROSS_LAB_GAP = /^cross-lab signatures at head \((?:fast|core) lane\): need \d+ distinct lab\(s\), have \d+/;
const HEAD_RE = /^[0-9a-f]{40}$/;

const wait = (reason: string): OutsideLandingOutcome => ({ action: "wait", reason });
const skip = (reason: string): OutsideLandingOutcome => ({ action: "skip", reason });

const uniqueStrings = (values: readonly string[] | undefined): string[] =>
  [...new Set((values ?? []).filter(value => typeof value === "string" && value.length > 0))];

type MarkerComment = {
  author?: unknown;
  authorType?: unknown;
  user?: { login?: unknown; type?: unknown } | null;
  body?: unknown;
  isMinimized?: unknown;
};

/** Only our own workflow account's visible, unminimized comment can own a marker. */
const isOwnWorkflowComment = (comment: MarkerComment): boolean => {
  if (!comment || typeof comment !== "object") return false;
  if (comment.isMinimized !== false) return false;
  const login = typeof comment.author === "string"
    ? comment.author
    : typeof comment.user?.login === "string" ? comment.user.login : null;
  const type = typeof comment.authorType === "string"
    ? comment.authorType
    : typeof comment.user?.type === "string" ? comment.user.type : null;
  return login === WORKFLOW_BOT_LOGIN && type === WORKFLOW_BOT_TYPE;
};

const hasMarker = (report: MergeEvidenceReport, marker: string): boolean =>
  (Array.isArray(report.comments) ? report.comments : [])
    .some((comment) => {
      const candidate = comment as MarkerComment;
      return isOwnWorkflowComment(candidate)
        && typeof candidate.body === "string"
        && candidate.body.startsWith(marker);
    });

const signAskText = (head: string, labs: readonly string[]): string => [
  signAskMarker(head),
  `Two independent approvals from labs other than the author's are needed at head \`${head}\` for this pull request, which carries outside changes.`,
  "",
  "Please review and add your sign at this exact head:",
  ...labs.map(lab => `- ${lab}`),
  "",
  "A comment or review with an Approve line at this head counts.",
].join("\n");

const operatorRequestText = (
  report: MergeEvidenceReport,
  head: string,
  gateLogCommentId: number,
  signs: readonly { lab: string; commentId: number; author: string }[],
): string => [
  operatorRequestMarker(head),
  `Merge request: all merge evidence is green at head \`${head}\`.`,
  "",
  `- Repository: ${report.repository}`,
  `- Pull request: #${report.pr}`,
  `- Head: ${head}`,
  `- Gate log comment: ${gateLogCommentId}`,
  ...signs.map((sign, index) =>
    `- Approval ${index + 1} (${sign.lab}): comment ${sign.commentId} by ${sign.author}`),
  "",
  "Both independent cross-lab approvals are recorded at this exact head.",
].join("\n");

/**
 * Decide and perform the single append-only write for one merge-evidence
 * report. Everything eligibility-related comes from report.result; this
 * function only checks carry/gate-log presence, switches, markers and details.
 */
export async function reconcileOutsideLanding(
  report: MergeEvidenceReport,
  rules: Pick<MergeEvidenceRules, "labs" | "repository">,
  api: OutsideLandingApi,
  options: ReconcileOptions = {},
): Promise<OutsideLandingOutcome> {
  if (!report || typeof report !== "object") return wait("merge-evidence report is unavailable");
  if (report.staleReason) return wait(`merge-evidence skipped stale evidence: ${report.staleReason}`);
  if (typeof report.repository !== "string" || !report.repository) return wait("repository is unavailable");
  if (!Number.isSafeInteger(report.pr) || report.pr < 1) return wait("pull request number is unavailable");
  if (typeof report.head !== "string" || !HEAD_RE.test(report.head)) return wait("exact head SHA is unavailable");
  if (!report.pull || typeof report.pull !== "object") return wait("pull request data is unavailable");
  if (report.pull.head?.sha !== report.head) return wait("merge-evidence head is not the live pull request head");
  if (typeof report.pull.body !== "string") return wait("pull request body is unavailable");

  const carried = carriedPullNumbers(report.pull.body);
  if (carried.size === 0) return skip("not a carry pull request (no Carries #N)");

  const result = report.result;
  if (!result || !Array.isArray(result.missing) || !Array.isArray(result.refused)
      || !Array.isArray(result.gaps) || !Array.isArray(result.reviewerLabs)
      || !Array.isArray(result.authorLabs)) {
    return wait("merge-evidence result is unavailable or incomplete");
  }
  if (result.refused.length > 0) {
    return wait(`merge-evidence refused: ${result.refused.join("; ")}`);
  }
  if (result.ok && (result.missing.length > 0 || result.gaps.length > 0)) {
    return wait("merge-evidence result is inconsistent (ok with gaps)");
  }
  if (!result.ok && result.missing.length === 0) {
    return wait("merge-evidence result is incomplete (no gap details)");
  }
  if (result.gaps.some(gap => gap.startsWith("gate log:"))) {
    return wait("merge-evidence reports a gate-log gap");
  }

  const details = report.details;
  const gateLog = details?.gateLog;
  if (!gateLog || gateLog.head !== report.head) {
    return wait("no unique gate log v1 comment at the exact head");
  }
  if (gateLog.commentId === null || gateLog.commentId === undefined) {
    return wait("gate log comment ID is unavailable");
  }

  if (result.ok) {
    const reviewerLabs = uniqueStrings(result.reviewerLabs)
      .filter(lab => !result.authorLabs.includes(lab));
    const byLab = new Map(
      (Array.isArray(details.reviewerSigns) ? details.reviewerSigns : [])
        .filter(sign => sign && typeof sign.lab === "string")
        .map(sign => [sign.lab, sign] as const),
    );
    const required = reviewerLabs.slice(0, 2);
    if (required.length < 2) {
      return wait("merge-evidence does not show two distinct non-author cross-lab approvals");
    }
    const signs: { lab: string; commentId: number; author: string }[] = [];
    for (const lab of required) {
      const sign = byLab.get(lab);
      if (!sign) return wait(`approval details for lab ${lab} are unavailable`);
      if (sign.commentId === null || sign.commentId === undefined) {
        return wait(`approval comment ID for lab ${lab} is unavailable`);
      }
      if (typeof sign.author !== "string" || !sign.author.trim()) {
        return wait(`approval author for lab ${lab} is unavailable`);
      }
      signs.push({ lab, commentId: sign.commentId, author: sign.author.trim() });
    }
    if (!options.operatorRequestEnabled) {
      return wait(`operator merge request off (${OPERATOR_REQUEST_ENV} is not enabled)`);
    }
    if (hasMarker(report, operatorRequestMarker(report.head))) {
      return { action: "already-requested", reason: "operator merge request already written for this head" };
    }
    const body = operatorRequestText(report, report.head, gateLog.commentId, signs);
    try {
      await api.createComment(report.pr, body);
    } catch (error) {
      return wait(`could not write operator merge request: ${error instanceof Error ? error.message : String(error)}`);
    }
    return { action: "merge-request", reason: "operator merge request written for this head" };
  }

  if (!result.pending) return wait("merge-evidence did not report a pending cross-lab-signature state");
  const crossLabGaps = result.missing.filter(gap => CROSS_LAB_GAP.test(gap));
  if (crossLabGaps.length === 0) {
    return wait("merge-evidence missing list has no cross-lab-signature gap");
  }
  const otherMissing = result.missing.filter(gap => !CROSS_LAB_GAP.test(gap));
  if (otherMissing.length > 0) {
    return wait(`merge-evidence still missing: ${otherMissing.join("; ")}`);
  }

  const authorLabs = new Set(uniqueStrings(result.authorLabs));
  const signedLabs = uniqueStrings(result.reviewerLabs).filter(lab => !authorLabs.has(lab));
  const needed = Math.max(0, 2 - signedLabs.length);
  if (needed === 0) {
    return wait("merge-evidence still reports a cross-lab-signature gap with two non-author labs signed");
  }
  if (!rules?.labs || typeof rules.labs !== "object") {
    return wait("configured labs are unavailable");
  }
  const eligible = Object.keys(rules.labs)
    .filter(lab => !authorLabs.has(lab) && !signedLabs.includes(lab))
    .sort((a, b) => a.localeCompare(b));
  if (eligible.length < needed) {
    return wait(`need ${needed} eligible non-author lab(s) to ask, have ${eligible.length} available`);
  }
  const askLabs = eligible.slice(0, needed);
  if (hasMarker(report, signAskMarker(report.head))) {
    return { action: "already-asked", reason: "sign request already written for this head" };
  }
  const body = signAskText(report.head, askLabs);
  try {
    await api.createComment(report.pr, body);
  } catch (error) {
    return wait(`could not write sign request: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { action: "sign-ask", reason: `asked ${askLabs.join(", ")}` };
}

export async function runOutsideLanding(
  env: NodeJS.ProcessEnv,
  deps: OutsideLandingDeps,
): Promise<number> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const loadEvidence = deps.loadEvidence ?? ((currentEnv, onReport) =>
    mergeEvidenceMain(currentEnv, { postStatus: false, onEvidence: onReport }));
  const reports: MergeEvidenceReport[] = [];
  try {
    await loadEvidence(env, report => { reports.push(report); });
  } catch (error) {
    log(`outside-landing: waiting: merge-evidence evidence could not be read: ${error instanceof Error ? error.message : String(error)}`);
    return 0;
  }
  if (reports.length === 0) {
    log("outside-landing: waiting: merge-evidence produced no evidence report");
    return 0;
  }
  const operatorRequestEnabled = env[OPERATOR_REQUEST_ENV] === "1";
  for (const report of reports) {
    const outcome = await reconcileOutsideLanding(report, deps.rules, deps.api, {
      operatorRequestEnabled,
    });
    if (outcome.action === "wait") {
      log(`outside-landing: waiting: ${outcome.reason ?? "unknown reason"}`);
    } else if (outcome.action === "skip") {
      log(`outside-landing: skipped: ${outcome.reason ?? "nothing to do"}`);
    } else {
      log(`outside-landing: ${outcome.action}: ${outcome.reason ?? "done"}`);
    }
  }
  return 0;
}

export function githubOutsideLandingApi(env: NodeJS.ProcessEnv = process.env): OutsideLandingApi {
  return {
    async createComment(pr: number, body: string): Promise<{ id?: number } | void> {
      const token = env.GITHUB_TOKEN;
      if (!token) throw new Error("GITHUB_TOKEN is required to write comments");
      const repository = env.GITHUB_REPOSITORY || "floor/material";
      const base = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
      const response = await fetch(`${base}/repos/${repository}/issues/${pr}/comments`, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ body }),
      });
      if (!response.ok) throw new Error(`POST issues/${pr}/comments returned ${response.status}`);
      const payload = await response.json().catch(() => null) as { id?: unknown } | null;
      return payload && typeof payload.id === "number" ? { id: payload.id } : undefined;
    },
  };
}

export async function main(env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const args = process.argv.slice(2);
  const argValue = (name: string): string | undefined => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const rulesPath = argValue("--rules") ?? env.MERGE_EVIDENCE_RULES ?? ".github/merge-evidence-rules.json";
  let rules: MergeEvidenceRules;
  try {
    rules = JSON.parse(readFileSync(rulesPath, "utf8")) as MergeEvidenceRules;
  } catch (error) {
    console.log(`outside-landing: waiting: rules could not be read: ${error instanceof Error ? error.message : String(error)}`);
    return 0;
  }
  return runOutsideLanding(env, { rules, api: githubOutsideLandingApi(env) });
}

if (import.meta.main) {
  main().then(code => process.exit(code)).catch(error => {
    console.error(`outside-landing: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  });
}
