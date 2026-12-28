// Converts frozen raw pull request inputs into the EvidenceInput shape both
// the pre-move reader and the approval-rules decision consume. Imports are
// type-only so the baseline reader can load this helper unchanged.
import type { EvidenceInput, MergeEvidenceRules } from "../../../../scripts/merge-evidence";

export interface FrozenPullRequest {
  number: number;
  pull: EvidenceInput["pull"];
  comments: EvidenceInput["comments"];
  reviews: EvidenceInput["reviews"];
  commits: EvidenceInput["commits"];
  changedFiles: string[];
  removedFiles?: string[];
  compares: Record<string, EvidenceInput["compare"] extends (...args: any[]) => infer R ? NonNullable<Awaited<R>> : never>;
  packages: Record<string, Record<string, unknown>>;
  runs: Record<string, NonNullable<Awaited<ReturnType<EvidenceInput["run"]>>>>;
  runJobs: Record<string, NonNullable<Awaited<ReturnType<EvidenceInput["runJobs"]>>>>;
  releasePulls?: Record<string, any>;
  releaseAssociations?: Record<string, any>;
  releaseFiles?: Record<string, any>;
  releaseHistory?: Record<string, any>;
  carriedPulls?: Record<string, any>;
}

const frozenValue = <T>(raw: unknown): T | null => {
  if (raw === null || raw === undefined || raw === "absent") return null;
  if (typeof raw === "object" && !Array.isArray(raw) && (raw as { truncated?: unknown }).truncated === true &&
      Object.keys(raw).every(key => key === "truncated" || key === "value")) return null;
  return raw as T;
};

export function replayInput(entry: FrozenPullRequest, rules: MergeEvidenceRules): EvidenceInput {
  const pull = structuredClone(entry.pull);
  const commits = frozenValue<EvidenceInput["commits"]>(entry.commits) ?? [];
  const comments = frozenValue<EvidenceInput["comments"]>(entry.comments) ?? [];
  const reviews = (frozenValue<EvidenceInput["reviews"]>(entry.reviews) ?? []).map(review => {
    if ((review as { isMinimized?: unknown }).isMinimized === "absent") {
      const copy = { ...review };
      delete (copy as { isMinimized?: unknown }).isMinimized;
      return copy;
    }
    return review;
  });
  const changedFiles = frozenValue<string[]>(entry.changedFiles) ?? [];
  const removedFiles = frozenValue<string[]>(entry.removedFiles);
  return {
    rules: structuredClone(rules),
    head: pull.head.sha,
    pull,
    branchTip: pull.base.sha,
    changedFiles: [...changedFiles],
    ...(removedFiles ? { removedFiles: [...removedFiles] } : {}),
    commits: structuredClone(commits),
    comments: structuredClone(comments),
    reviews: structuredClone(reviews),
    compare: async (base, head) => frozenValue(entry.compares[`${base}...${head}`]),
    run: async id => frozenValue(entry.runs[id]),
    runJobs: async id => frozenValue(entry.runJobs[id]),
    readPackageJson: async ref => frozenValue(entry.packages[ref]),
    readReleasePull: async number => frozenValue(entry.releasePulls?.[String(number)]),
    readReleaseAssociations: async sha => frozenValue(entry.releaseAssociations?.[sha]),
    readReleaseFiles: async sha => frozenValue(entry.releaseFiles?.[sha]),
    readReleaseHistory: async (base, head) => frozenValue(entry.releaseHistory?.[`${base}...${head}`]),
    ...(entry.carriedPulls ? { readCarriedPull: async number => frozenValue(entry.carriedPulls![String(number)]) } : {}),
  };
}
