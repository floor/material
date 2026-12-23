// Pure decision for the history-only sync exemption in merge-evidence.
//
// The exemption counts no content authors only for ONE standalone two-parent
// merge into next whose first parent is the live next tip, whose tree equals
// its first parent's tree exactly, and whose actual second parent is the full
// SHA declared in the PR body and independently proven to be an ancestor of
// the named same-repo release/X.Y.Z branch. Everything else keeps the ordinary
// strict author and review rules.

export interface HistorySyncReplay {
  ok: boolean;
  reason?: string;
  head: string;
  parents: string[];
  headTree: string;
  firstParentTree?: string;
  secondParentTree?: string;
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
const SHORT_SHA = /\b[0-9a-f]{7,39}\b/;
const RELEASE_TOKEN = /\brelease\/[A-Za-z0-9._-]+/g;
const EXACT_RELEASE = /^release\/\d+\.\d+\.\d+$/;
const DECLARATION_LINE = /history[- ]?(?:only )?sync|merge\s+-s\s+ours/i;

const unique = (values: readonly string[]): string[] => [...new Set(values.filter(Boolean))].sort();
const short = (sha: string | undefined): string => (sha ? sha.slice(0, 12) : "missing");

export const parseHistorySyncDeclaration = (
  body: string | null | undefined,
): { ok: true; declaration: HistorySyncDeclaration } | { ok: false; reason: string } => {
  const matches: HistorySyncDeclaration[] = [];
  let declarationLines = 0;
  for (const rawLine of (body ?? "").split(/\r?\n/)) {
    if (!DECLARATION_LINE.test(rawLine)) continue;
    declarationLines++;
    const full = rawLine.match(/\b[0-9a-f]{40}\b/g) ?? [];
    const withoutFull = rawLine.replace(/\b[0-9a-f]{40}\b/g, " ");
    const releaseTokens = (rawLine.match(RELEASE_TOKEN) ?? []).map(token => token.replace(/\.+$/, ""));
    if (full.length === 0) {
      if (SHORT_SHA.test(withoutFull)) {
        return { ok: false, reason: "the declared second parent must be a full 40-character lowercase SHA, not a short prefix" };
      }
      return { ok: false, reason: "the history sync line names no full 40-character second-parent SHA" };
    }
    if (full.length > 1) {
      return { ok: false, reason: `the history sync line names ${full.length} full SHAs; declare exactly one second parent` };
    }
    if (releaseTokens.length !== 1) {
      return {
        ok: false,
        reason: releaseTokens.length === 0
          ? "the history sync line names no release/X.Y.Z branch"
          : `the history sync line names ${releaseTokens.length} release refs; declare exactly one release/X.Y.Z branch`,
      };
    }
    const releaseBranch = releaseTokens[0]!;
    if (!EXACT_RELEASE.test(releaseBranch)) {
      return { ok: false, reason: `release token ${JSON.stringify(releaseBranch)} is not exactly release/X.Y.Z` };
    }
    matches.push({ secondParent: full[0]!, releaseBranch });
  }
  if (matches.length === 0) {
    return {
      ok: false,
      reason: declarationLines > 0
        ? "the history sync declaration could not be read"
        : "no history sync declaration naming a full second-parent SHA and release/X.Y.Z branch is present in the PR body",
    };
  }
  const distinct = new Map(matches.map(match => [`${match.secondParent}:${match.releaseBranch}`, match]));
  if (distinct.size > 1) return { ok: false, reason: "multiple conflicting history sync declarations are present in the PR body" };
  return { ok: true, declaration: [...distinct.values()][0]! };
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
  if (!declarationResult.ok) gaps.push(`declaration: ${declarationResult.reason}`);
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
