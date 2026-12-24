import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { matrixIndexPath } from "../conformance/matrix-store";
import { isRegenerableGeneratedFile } from "./backport";

interface CandidateIdentity {
  readonly repositoryId: number;
  readonly baseRef: string;
  readonly headRef: string;
  readonly base: string;
  readonly head: string;
}

export interface ReleaseFreezeInput extends CandidateIdentity {
  readonly sourcePrs: readonly number[];
  readonly stableAnchor: { readonly tag: string; readonly sha: string };
  readonly version: string;
  readonly channel: "latest" | "next";
  readonly title: string;
  readonly body: string;
  readonly generated: {
    readonly inputTree: string;
    readonly tree: string;
    readonly paths: readonly string[];
  };
}

export interface FrozenRelease {
  readonly release: ReleaseFreezeInput;
  readonly sizeLine: string | null;
  readonly bodyDigest: string;
  readonly digest: string;
}

export interface ReleaseRun {
  readonly id: number;
  readonly attempt: number;
  readonly pr: number;
  readonly base: string;
  readonly head: string;
}

export interface ReleaseObservation extends CandidateIdentity {
  readonly pr: number;
  readonly title: string;
  readonly body: string;
  readonly run?: ReleaseRun;
}

export interface FreezeAssessment {
  readonly decision: "matches" | "repair-metadata" | "replace-candidate";
  readonly changedIdentity: readonly (keyof CandidateIdentity)[];
  readonly run: ReleaseRun | null;
  readonly repair: { readonly title?: string; readonly body?: string };
}

const candidateFields = ["repositoryId", "baseRef", "headRef", "base", "head"] as const;
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const digest = (text: string): string => createHash("sha256").update(text).digest("hex");

function positive(value: number, label: string): number {
  assert(Number.isSafeInteger(value) && value > 0, `Invalid ${label}`);
  return value;
}

function text(value: string, label: string): string {
  assert(typeof value === "string" && value.trim() !== "", `Invalid ${label}`);
  return value;
}

export function exactGitId(value: string, label: string): string {
  assert(typeof value === "string" && /^[0-9a-f]{40}$/.test(value), `Invalid ${label}`);
  return value;
}

function identity(value: CandidateIdentity): CandidateIdentity {
  return {
    repositoryId: positive(value.repositoryId, "repository ID"),
    baseRef: text(value.baseRef, "base ref"),
    headRef: text(value.headRef, "head ref"),
    base: exactGitId(value.base, "base commit"),
    head: exactGitId(value.head, "head commit"),
  };
}

function generatedPaths(paths: readonly string[]): string[] {
  assert(Array.isArray(paths), "Invalid generated path list");
  const unique = new Set<string>();
  for (const path of paths) {
    assert(typeof path === "string" && !path.includes("\\") &&
      Array.from(path).every(character => character.charCodeAt(0) >= 32) &&
      path.split("/").every(part => part && part !== "." && part !== ".." && part !== ".git"),
    `Invalid generated path ${path}`);
    assert(isRegenerableGeneratedFile(path) || path === matrixIndexPath || path === "conformance/reference.json",
      `Path outside receiving-tree generation: ${path}`);
    assert(!unique.has(path), `Repeated generated path ${path}`);
    unique.add(path);
  }
  return [...unique].sort();
}

/** Seal the input to release creation before a PR number or CI run exists. */
export function sealRelease(input: ReleaseFreezeInput): FrozenRelease {
  const candidate = identity(input);
  assert(Array.isArray(input.sourcePrs) && input.sourcePrs.length > 0, "One or more source PRs are required");
  const sourcePrs = input.sourcePrs.map(pr => positive(pr, "source PR number")).sort((a, b) => a - b);
  assert(new Set(sourcePrs).size === sourcePrs.length, "Repeated source PR number");
  const version = text(input.version, "version");
  assert(versionPattern.test(version), "Invalid release version");
  const stableTag = text(input.stableAnchor.tag, "stable anchor tag");
  assert(stableTag.startsWith("v") && versionPattern.test(stableTag.slice(1)), "Invalid stable anchor tag");
  assert(input.channel === "latest" || input.channel === "next", "Invalid registry channel");
  const body = text(input.body, "PR body");
  const sizeLines = body.split(/\r?\n/).filter(line => /^Size:/.test(line));
  assert(sizeLines.length <= 1 && (sizeLines.length === 0 || /^Size:[ \t]*\S/.test(sizeLines[0]!)),
    "Expected at most one populated Size line");
  const release: ReleaseFreezeInput = {
    ...candidate,
    sourcePrs,
    stableAnchor: { tag: stableTag, sha: exactGitId(input.stableAnchor.sha, "stable anchor commit") },
    version,
    channel: input.channel,
    title: text(input.title, "PR title"),
    body,
    generated: {
      inputTree: exactGitId(input.generated.inputTree, "receiving tree"),
      tree: exactGitId(input.generated.tree, "generated tree"),
      paths: generatedPaths(input.generated.paths),
    },
  };
  const manifest = { release, sizeLine: sizeLines[0] ?? null, bodyDigest: digest(body) };
  return { ...manifest, digest: digest(JSON.stringify(manifest)) };
}

export function validateReleaseSeal(seal: FrozenRelease): FrozenRelease {
  const checked = sealRelease(seal.release);
  assert.equal(checked.digest, seal.digest, "Seal digest mismatch");
  assert.equal(checked.bodyDigest, seal.bodyDigest, "Seal body digest mismatch");
  assert.equal(checked.sizeLine, seal.sizeLine, "Seal Size line mismatch");
  return checked;
}

/** Describe the policy response using the current PR read and the existing run identity. */
export function inspectFrozenRelease(seal: FrozenRelease, observed: ReleaseObservation): FreezeAssessment {
  const frozen = validateReleaseSeal(seal).release;
  const live = identity(observed);
  const pr = positive(observed.pr, "observed PR number");
  const changedIdentity = candidateFields.filter(field => frozen[field] !== live[field]);
  if (changedIdentity.length) return { decision: "replace-candidate", changedIdentity, run: null, repair: {} };

  // The PR, base and head together bind a run to this candidate.
  const recorded = observed.run;
  const run = recorded && recorded.pr === pr && recorded.head === live.head && recorded.base === live.base
    ? { id: positive(recorded.id, "run ID"), attempt: positive(recorded.attempt, "run attempt"), pr, base: live.base, head: live.head }
    : null;
  assert(typeof observed.title === "string" && typeof observed.body === "string", "Invalid observed metadata");
  const repair: { title?: string; body?: string } = {};
  if (observed.title !== frozen.title) repair.title = frozen.title;
  if (digest(observed.body) !== seal.bodyDigest) repair.body = frozen.body;
  return { decision: Object.keys(repair).length ? "repair-metadata" : "matches", changedIdentity, run, repair };
}
