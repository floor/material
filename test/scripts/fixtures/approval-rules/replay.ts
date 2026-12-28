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

export function replayInput(entry: FrozenPullRequest, rules: MergeEvidenceRules): EvidenceInput {
  const pull = structuredClone(entry.pull);
  return {
    rules: structuredClone(rules),
    head: pull.head.sha,
    pull,
    branchTip: pull.base.sha,
    changedFiles: [...entry.changedFiles],
    ...(entry.removedFiles ? { removedFiles: [...entry.removedFiles] } : {}),
    commits: structuredClone(entry.commits),
    comments: structuredClone(entry.comments),
    reviews: structuredClone(entry.reviews),
    compare: async (base, head) => entry.compares[`${base}...${head}`] ?? null,
    run: async id => entry.runs[id] ?? null,
    runJobs: async id => entry.runJobs[id] ?? null,
    readPackageJson: async ref => entry.packages[ref] ?? null,
    readReleasePull: async number => entry.releasePulls?.[String(number)] ?? null,
    readReleaseAssociations: async sha => entry.releaseAssociations?.[sha] ?? null,
    readReleaseFiles: async sha => entry.releaseFiles?.[sha] ?? null,
    readReleaseHistory: async (base, head) => entry.releaseHistory?.[`${base}...${head}`] ?? null,
    ...(entry.carriedPulls ? { readCarriedPull: async number => entry.carriedPulls![String(number)] ?? null } : {}),
  };
}
