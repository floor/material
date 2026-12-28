#!/usr/bin/env bun
// scripts/release-rehearsal.ts
//
// Pre-merge release rehearsal: runs publish's own release checks on the open
// release PR head before merge into `main`, calling the exact functions from
// `release-notes.ts`, `release-on-merge.ts`, and `main-ci-proof.ts` without
// copying any rule.
import { readFile } from "node:fs/promises";
import { type MergeEvidenceRules, type Pull } from "./merge-evidence";
import { rehearseBackportPlan } from "./release/backport-plan";
import { verifyReceiptForRelease, type JobSummary, type MergeProof } from "./main-ci-proof";
import { hasWorkflowDispatchTrigger } from "./release/dispatch-ci";
import { reproduceForwardMergeTreeInRepo } from "./release/forward-merge";
import { changelogSection, releaseNotes } from "./release-notes";
import {
  resolveAuthorLabs,
  verifyChangelogSection,
  verifyVersionBump,
  type GitCommit,
} from "./release-on-merge";

const SHA_RE = /^[0-9a-f]{40}$/;

export interface ReleaseRehearsalInput {
  repository: string;
  pull: {
    number: number;
    baseRef: string;
    baseSha: string;
    headRef: string;
    headSha: string;
    mergeTreeSha: string;
  };
  docsOnly?: boolean;
  runId: number;
  packageName: string;
  packageVersion: string;
  changelog: string;
}

export interface AfterReleaseRehearsalResult {
  readonly ok: boolean;
  readonly tree?: string;
  readonly reason?: string;
}

export interface ReleaseRehearsalEvidence {
  api<T>(path: string): Promise<T>;
  npmLatest(packageName: string): Promise<string>;
  receipt(runId: number): Promise<MergeProof>;
  jobs(runId: number): Promise<JobSummary[]>;
  rehearseForwardMerge: (version: string) => Promise<AfterReleaseRehearsalResult>;
  rehearseBackports: (previousVersion: string) => Promise<{ failures: string[]; pending: string[] }>;
  readWorkflowFile?: (ref: "next" | "head", path: string) => Promise<string | null>;
}

export interface ReleaseRehearsalResult {
  ok: boolean;
  kind?: "patch" | "minor";
  authorLabs: string[];
  failures: string[];
}

function checkChangelogForRehearsal(changelog: string, version: string): string[] {
  const failures: string[] = [];
  if (!verifyChangelogSection(changelog, version)) {
    failures.push(`CHANGELOG.md has no ## [${version}] section`);
    return failures;
  }
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const datedHeading = new RegExp(`^## \\[${escaped}\\]\\s+-\\s+\\d{4}-\\d{2}-\\d{2}(?:\\s|$)`, "m");
  if (!datedHeading.test(changelog)) {
    failures.push(`CHANGELOG.md heading ## [${version}] is missing a YYYY-MM-DD release date`);
  }
  try {
    const section = changelogSection(changelog, version);
    const notes = releaseNotes(changelog, version);
    if (!notes.trim()) {
      failures.push(`release-notes.ts returned an empty body for ${version}`);
    }
    if (!/^\s*[-*+]\s+\S/m.test(section)) {
      failures.push(`CHANGELOG.md section for ${version} has no entry`);
    }
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }
  return failures;
}

export async function verifyReleaseRehearsal(
  input: ReleaseRehearsalInput,
  evidence: ReleaseRehearsalEvidence,
): Promise<ReleaseRehearsalResult> {
  const failures: string[] = [];
  const root = `repos/${input.repository}`;

  // 1. Changelog section: heading + date + release-notes.ts non-empty body + at least one entry.
  failures.push(...checkChangelogForRehearsal(input.changelog, input.packageVersion));

  // 2. Version step: +1 patch or +1 minor with patch 0 over npm latest (publish's verifyVersionBump).
  let kind: "patch" | "minor" | undefined;
  let currentLatest: string | undefined;
  try {
    currentLatest = await evidence.npmLatest(input.packageName);
    const bump = verifyVersionBump(input.packageVersion, currentLatest, input.packageName);
    if (bump.ok === false) {
      failures.push("reason" in bump ? bump.reason : "invalid version bump");
    } else if ("kind" in bump) {
      kind = bump.kind;
    }
  } catch (error) {
    failures.push(`could not read npm latest for ${input.packageName}: ${error instanceof Error ? error.message : String(error)}`);
  }

  // 3. Author lab: publish's resolveAuthorLabs (handles plain head and merge head).
  let authorLabs: string[] = [];
  if (!SHA_RE.test(input.pull.headSha)) {
    failures.push(`invalid PR head SHA "${input.pull.headSha}"`);
  } else if (!input.docsOnly) {
    try {
      const headCommit = await evidence.api<GitCommit>(`${root}/git/commits/${input.pull.headSha}`);
      const resolved = await resolveAuthorLabs(input.pull.headSha, headCommit, root, evidence, input.pull.headRef);
      if (resolved.ok === false) {
        failures.push("reason" in resolved ? resolved.reason : "author lab could not be resolved");
      } else if ("labs" in resolved) {
        authorLabs = resolved.labs;
      }
    } catch (error) {
      failures.push(`could not resolve author lab for ${input.pull.headSha}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // 4. Tested-tree receipt: pr-merge-proof present, matches current refs/pull/N/merge
  //    (parents [baseSha, headSha] and same tree), scope satisfies version kind,
  //    and this run's required jobs are green (without waiting for ci-ok).
  if (!input.docsOnly) {
    try {
      const proof = await evidence.receipt(input.runId);
      const testedCommit = await evidence.api<GitCommit>(`${root}/git/commits/${proof.merge}`);
      const jobs = await evidence.jobs(input.runId);
      const receiptCheck = verifyReceiptForRelease(
        proof,
        jobs,
        { number: input.pull.number, head: { sha: input.pull.headSha } },
        input.runId,
        kind,
        undefined,
        {
          requireCiOk: false,
          testedCommit,
          expectedBase: input.pull.baseSha,
          expectedTree: input.pull.mergeTreeSha,
        },
      );
      if (receiptCheck.ok === false) {
        failures.push("reason" in receiptCheck ? receiptCheck.reason : "receipt verification failed");
      }
    } catch (error) {
      failures.push(`PR #${input.pull.number} CI run ${input.runId} is missing pr-merge-proof receipt (${error instanceof Error ? error.message : String(error)})`);
    }
  }

  // 5. After-release forward-merge rehearsal (#2024): verify main -> next forward-merge
  //    reproduces cleanly without conflicts or version regression, and that next/main carry
  //    the workflow_dispatch triggers needed to start CI, conformance-export, and auto-merge.
  try {
    const fm = await evidence.rehearseForwardMerge(input.packageVersion);
    if (!fm.ok) {
      failures.push(`after-release forward-merge rehearsal failed: ${fm.reason ?? "unknown error"}`);
    } else if (!fm.tree || !SHA_RE.test(fm.tree)) {
      failures.push("after-release forward-merge rehearsal did not reproduce a tree");
    }
  } catch (error) {
    failures.push(`after-release forward-merge rehearsal threw: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (kind === "patch" && currentLatest) {
    try {
      const backports = await evidence.rehearseBackports(currentLatest);
      failures.push(...backports.failures.map(reason => `backport plan: ${reason}`));
      failures.push(...backports.pending.map(reason => `backport plan waiting for evidence: ${reason}`));
    } catch (error) {
      failures.push(`backport plan: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (evidence.readWorkflowFile) {
    const requiredTriggers: ReadonlyArray<{ ref: "next" | "head"; path: string; label: string }> = [
      { ref: "next", path: ".github/workflows/ci.yml", label: "next ci.yml" },
      { ref: "next", path: ".github/workflows/conformance-export.yml", label: "next conformance-export.yml" },
      { ref: "head", path: ".github/workflows/forward-merge-auto-merge.yml", label: "release PR forward-merge-auto-merge.yml" },
    ];
    for (const item of requiredTriggers) {
      try {
        const yaml = await evidence.readWorkflowFile(item.ref, item.path);
        if (!yaml) {
          failures.push(`after-release workflow missing: ${item.label} (${item.path} on ${item.ref})`);
        } else if (!hasWorkflowDispatchTrigger(yaml)) {
          failures.push(`after-release workflow lacks workflow_dispatch trigger: ${item.label}`);
        }
      } catch (error) {
        failures.push(`could not read ${item.label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  return { ok: failures.length === 0, kind, authorLabs, failures };
}

async function execGit(args: readonly string[]): Promise<{ code: number; stdout: string }> {
  const proc = Bun.spawn(["git", ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  return { code, stdout };
}

async function execGitOut(args: readonly string[]): Promise<string | null> {
  const { code, stdout } = await execGit(args);
  return code === 0 ? stdout.trim() : null;
}

async function runCli(): Promise<void> {
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? "";
  const prNumber = Number(process.env.PR_NUMBER ?? "");
  const baseRef = process.env.PR_BASE_REF ?? "main";
  const baseSha = process.env.PR_BASE_SHA ?? "";
  const headRef = process.env.PR_HEAD_REF ?? "";
  const headSha = process.env.PR_HEAD_SHA ?? "";
  const mergeTreeSha = process.env.PR_MERGE_TREE_SHA ?? "";
  const runId = Number(process.env.GITHUB_RUN_ID ?? "");
  const receiptPath = process.env.PR_MERGE_PROOF_PATH ?? "analysis/pr-merge-proof.json";

  if (
    !repository || !token || !Number.isSafeInteger(prNumber) || prNumber <= 0
    || !SHA_RE.test(baseSha) || !SHA_RE.test(headSha) || !SHA_RE.test(mergeTreeSha)
    || !Number.isSafeInteger(runId) || runId <= 0
  ) {
    throw new Error("release-rehearsal: missing required environment (GITHUB_REPOSITORY, GH_TOKEN, PR_NUMBER, PR_BASE_SHA, PR_HEAD_SHA, PR_MERGE_TREE_SHA, GITHUB_RUN_ID)");
  }

  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };

  const api = async <T>(path: string): Promise<T> => {
    const res = await fetch(`https://api.github.com/${path.replace(/^\//, "")}`, { headers });
    if (!res.ok) throw new Error(`GitHub API ${path} returned HTTP ${res.status}`);
    return await res.json() as T;
  };

  const pkg = JSON.parse(await readFile("package.json", "utf8")) as { name: string; version: string };
  const changelog = await readFile("CHANGELOG.md", "utf8");

  const evidence: ReleaseRehearsalEvidence = {
    api,
    async npmLatest(packageName: string): Promise<string> {
      const res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(packageName)}/latest`);
      if (!res.ok) throw new Error(`npm registry returned HTTP ${res.status}`);
      const data = await res.json() as { version?: string };
      if (!data.version) throw new Error("npm latest response missing version");
      return data.version;
    },
    async receipt(): Promise<MergeProof> {
      return JSON.parse(await readFile(receiptPath, "utf8")) as MergeProof;
    },
    async jobs(id: number): Promise<JobSummary[]> {
      const out: JobSummary[] = [];
      for (let page = 1; page <= 10; page++) {
        const res = await api<{ jobs?: JobSummary[] }>(`repos/${repository}/actions/runs/${id}/jobs?per_page=100&page=${page}`);
        const batch = res.jobs ?? [];
        out.push(...batch);
        if (batch.length < 100) break;
      }
      return out;
    },
    async rehearseForwardMerge(version: string): Promise<AfterReleaseRehearsalResult> {
      const nextSha = await execGitOut(["rev-parse", "origin/next"]);
      const releaseHead = await execGitOut(["rev-parse", "HEAD"]);
      if (!nextSha) return { ok: false, reason: "could not resolve origin/next" };
      if (!releaseHead) return { ok: false, reason: "could not resolve HEAD" };
      const res = await reproduceForwardMergeTreeInRepo({
        cwd: process.cwd(),
        version,
        baseParent: nextSha,
        mainParent: releaseHead,
        npmLatestVersion: version,
      });
      if (res.ok === false) {
        return { ok: false, reason: "reason" in res ? res.reason : "forward-merge reproduction failed" };
      }
      const tree = "tree" in res ? res.tree : undefined;
      if (tree) console.log(`after-release forward-merge rehearsal: pass (next ${nextSha}, tree ${tree})`);
      return { ok: true, tree };
    },
    async rehearseBackports(previousVersion) {
      const pull = await api<Pull>(`repos/${repository}/pulls/${prNumber}`);
      if (pull.state !== "open" || pull.base.ref !== "main" || pull.base.sha !== baseSha ||
          pull.head.sha !== headSha || pull.head.repo?.full_name !== repository) {
        throw new Error("release PR moved or does not match the rehearsed head and base");
      }
      const liveNext = await execGitOut(["rev-parse", "origin/next"]);
      if (!liveNext) throw new Error("could not resolve origin/next");
      const rules = JSON.parse(await readFile(".github/merge-evidence-rules.json", "utf8")) as MergeEvidenceRules;
      const result = await rehearseBackportPlan({ rules, repository, pull, version: pkg.version, previousVersion,
        liveNext, api, git: execGit, read: path => fetch(`https://api.github.com/repos/${repository}/${path}`, { headers }) });
      if (result.failures.length === 0 && result.pending.length === 0) {
        console.log(`release backports: pass (next ${result.cutoff}, carried ${result.carried.length}, deferred ${result.deferred.length})`);
      }
      return result;
    },
    async readWorkflowFile(ref: "next" | "head", path: string): Promise<string | null> {
      const gitRef = ref === "next" ? "origin/next" : "HEAD";
      return await execGitOut(["show", `${gitRef}:${path}`]);
    },
  };

  const result = await verifyReleaseRehearsal(
    {
      repository,
      pull: { number: prNumber, baseRef, baseSha, headRef, headSha, mergeTreeSha },
      runId,
      docsOnly: process.env.RELEASE_SCOPE === "docs",
      packageName: pkg.name,
      packageVersion: pkg.version,
      changelog,
    },
    evidence,
  );

  if (!result.ok) {
    for (const failure of result.failures) {
      console.error(`::error::release-rehearsal: ${failure}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(`release-rehearsal: passed (${result.kind} ${pkg.version}, author labs: ${result.authorLabs.join(", ")})`);
}

if (import.meta.main) {
  runCli().catch((error) => {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
