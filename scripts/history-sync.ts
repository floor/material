// Pure decision for the history-only sync exemption in merge-evidence.
//
// The exemption counts no content authors only for ONE standalone two-parent
// merge into next whose first parent is the live next tip, whose tree equals
// its first parent's tree exactly, and whose actual second parent is the full
// SHA declared in the PR body, independently proven to be an ancestor of the
// named same-repo release/X.Y.Z branch and to contribute a positive count of
// distinct history outside the first parent in the isolated replay graph.
// Everything else keeps the ordinary strict author and review rules.

export interface HistorySyncReplay {
  ok: boolean;
  reason?: string;
  head: string;
  parents: string[];
  headTree: string;
  firstParentTree?: string;
  secondParentTree?: string;
  /** Commits reachable from the second parent but not the first parent in the isolated graph. */
  secondParentDistinctHistory?: number;
  treeEqualsFirstParent: boolean;
  truncated?: boolean;
}

export interface HistorySyncDeclaration {
  secondParent: string;
  releaseBranch: string;
}

export interface HistorySyncReleaseProof {
  declaredBranch: string;
  branchTip: string;
  sameRepo: boolean;
  secondParentIsAncestor: boolean;
}

export interface HistoryOnlySyncInput {
  /** Live next tip read at verification time. */
  base: string;
  head: string;
  pullBaseRef: string;
  sameRepo: boolean;
  body: string | null | undefined;
  replay: HistorySyncReplay;
  releaseProof?: HistorySyncReleaseProof;
  integrationApprovals: string[];
  integrationChangesRequested?: string[];
  requiredReviewers?: number;
}

export interface HistoryOnlySyncResult {
  ok: boolean;
  historyOnly: boolean;
  declaration?: HistorySyncDeclaration;
  gaps: string[];
  excludedLabs: string[];
  reviewerLabs: string[];
  requiredReviewers: number;
}

const FULL_SHA = /^[0-9a-f]{40}$/;
const DECLARATION_START = /^\s*-\s+History sync:/i;
const DECLARATION_LINE = /^- History sync: second parent `([0-9a-f]{40})` on `(release\/\d+\.\d+\.\d+)`\.$/;

const unique = (values: readonly string[]): string[] => [...new Set(values.filter(Boolean))].sort();
const short = (sha: string | undefined): string => (sha ? sha.slice(0, 12) : "missing");

export const parseHistorySyncDeclaration = (
  body: string | null | undefined,
): { ok: true; declaration: HistorySyncDeclaration } | { ok: false; reason: string } => {
  const lines = (body ?? "").split(/\r?\n/).filter(line => DECLARATION_START.test(line));
  if (lines.length === 0) {
    return { ok: false, reason: "no history sync declaration naming a full second-parent SHA and release/X.Y.Z branch is present in the PR body" };
  }
  if (lines.length !== 1) {
    return { ok: false, reason: "the PR body must contain exactly one history sync declaration" };
  }
  const match = DECLARATION_LINE.exec(lines[0]!);
  if (!match) {
    return { ok: false, reason: "expected one complete line: - History sync: second parent `<40-character lowercase SHA>` on `release/X.Y.Z`." };
  }
  return { ok: true, declaration: { secondParent: match[1]!, releaseBranch: match[2]! } };
};

export const attributeHistoryOnlySync = (input: HistoryOnlySyncInput): HistoryOnlySyncResult => {
  const gaps: string[] = [];
  const required = input.requiredReviewers ?? 2;
  if (input.integrationChangesRequested && input.integrationChangesRequested.length > 0) {
    gaps.push(`changes needed at head from ${unique(input.integrationChangesRequested).join(", ")}`);
  }
  if (input.pullBaseRef !== "next") gaps.push(`base ${input.pullBaseRef} is not next`);
  if (!input.sameRepo) gaps.push("the head must be in the same repository");

  const declarationResult = parseHistorySyncDeclaration(input.body);
  if (declarationResult.ok === false) gaps.push(`declaration: ${declarationResult.reason}`);
  const declaration = declarationResult.ok ? declarationResult.declaration : undefined;

  const replay = input.replay;
  if (!replay.ok) {
    gaps.push(`replay failed: ${replay.reason ?? "unknown reason"}`);
  } else if (replay.truncated) {
    gaps.push("replay evidence is truncated");
  } else {
    if (replay.head !== input.head) {
      gaps.push(`replayed head ${short(replay.head)} does not match PR head ${short(input.head)}`);
    }
    if (replay.parents.length !== 2) {
      gaps.push(`head ${short(input.head)} has ${replay.parents.length} parent(s); the exemption requires one two-parent merge`);
    } else {
      if (replay.parents[0] !== input.base) {
        gaps.push(`first parent ${short(replay.parents[0])} does not equal the live next tip ${short(input.base)}; the target moved`);
      }
      if (!replay.treeEqualsFirstParent || !replay.firstParentTree || replay.headTree !== replay.firstParentTree) {
        gaps.push(`head tree ${short(replay.headTree)} does not equal first-parent tree ${short(replay.firstParentTree)}; the merge changes content`);
      }
      const distinctHistory = replay.secondParentDistinctHistory;
      if (typeof distinctHistory !== "number" || !Number.isSafeInteger(distinctHistory) || distinctHistory < 0) {
        gaps.push(`distinct history from second parent ${short(replay.parents[1])} outside first parent ${short(replay.parents[0])} could not be read; failing closed`);
      } else if (distinctHistory === 0) {
        gaps.push(`second parent ${short(replay.parents[1])} contributes 0 distinct commits outside first parent ${short(replay.parents[0])}; positive distinct history is required`);
      }
      if (declaration) {
        if (!FULL_SHA.test(replay.parents[1] ?? "")) {
          gaps.push("the replayed second parent is not a full SHA");
        } else if (replay.parents[1] !== declaration.secondParent) {
          gaps.push(`actual second parent ${short(replay.parents[1])} does not equal the declared full SHA ${short(declaration.secondParent)}`);
        }
        const proof = input.releaseProof;
        if (!proof) {
          gaps.push(`no independent proof for declared release branch ${declaration.releaseBranch}`);
        } else {
          if (proof.declaredBranch !== declaration.releaseBranch) {
            gaps.push(`release proof is for ${proof.declaredBranch}, not declared ${declaration.releaseBranch}`);
          }
          if (!proof.sameRepo) gaps.push(`release branch ${proof.declaredBranch} is not in the same repository`);
          if (!FULL_SHA.test(proof.branchTip)) gaps.push(`release branch ${proof.declaredBranch} tip is missing or not a full SHA`);
          if (!proof.secondParentIsAncestor) {
            gaps.push(`declared second parent ${short(declaration.secondParent)} is not an ancestor of ${proof.declaredBranch}`);
          }
        }
      }
    }
  }

  const reviewerLabs = unique(input.integrationApprovals);
  if (reviewerLabs.length < required) {
    gaps.push(`history-only sync needs ${required} distinct eligible lab approvals at head: have ${reviewerLabs.length} (${reviewerLabs.join(", ") || "none"})`);
  }
  const historyOnly = gaps.length === 0
    && declaration !== undefined
    && replay.ok
    && !replay.truncated
    && replay.parents.length === 2
    && replay.parents[0] === input.base
    && replay.treeEqualsFirstParent
    && replay.headTree === replay.firstParentTree
    && replay.parents[1] === declaration.secondParent
    && typeof replay.secondParentDistinctHistory === "number"
    && Number.isSafeInteger(replay.secondParentDistinctHistory)
    && replay.secondParentDistinctHistory > 0
    && input.releaseProof?.secondParentIsAncestor === true;
  return {
    ok: gaps.length === 0 && historyOnly,
    historyOnly,
    ...(declaration ? { declaration } : {}),
    gaps: unique(gaps),
    excludedLabs: [],
    reviewerLabs,
    requiredReviewers: required,
  };
};
