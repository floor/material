// scripts/release-on-merge.ts
//
// Decision logic for OD-20261213-04:
// (a) Publish on merge into `main` when a PR labelled `release` merges,
//     verified by tree-identical full CI, cross-lab sign from a hard-coded
//     team login, +1 patch/+1 minor version bump over npm `latest`, and a
//     matching CHANGELOG.md section.
// (b) Roll back npm `latest` via workflow_dispatch only to an existing
//     published stable version strictly earlier than current `latest`.
// (c) One CI per patch: accepts full CI either on the release PR's own head
//     or on a merged fix PR's head whose tree hash equals the merge commit's
//     tree hash.
import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { checkRequiredJobs, type JobSummary } from "./main-ci-proof";

const SHA_RE = /^[0-9a-f]{40}$/;
const STABLE_SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const positiveId = (id: number): boolean => Number.isSafeInteger(id) && id > 0;

export interface StableVersion {
  major: number;
  minor: number;
  patch: number;
}

export function parseStableVersion(text: string): StableVersion | null {
  const m = STABLE_SEMVER_RE.exec(text.trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

export function compareStableVersion(a: StableVersion, b: StableVersion): number {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return 0;
}

const LAB_PATTERNS: ReadonlyArray<readonly [string, RegExp]> = [
  ["anthropic", /\b(claude|anthropic)\b/i],
  ["google", /\b(gemini|google)\b/i],
  ["deepseek", /\bdeepseek\b/i],
  ["xai", /\b(grok|xai)\b/i],
  ["mistral", /\bmistral\b/i],
  ["openai", /\b(gpt|codex|openai|o[134])\b/i],
];

export function detectLab(model: string): string | null {
  for (const [lab, pattern] of LAB_PATTERNS) {
    if (pattern.test(model)) return lab;
  }
  return null;
}

export function parseCommitAuthorLab(message: string): { model: string; lab: string } | null {
  const lines = message.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^Agent:\s*(.+?)\s*·\s*.+$/.exec(lines[i]!);
    if (m) {
      const model = m[1]!.trim();
      const lab = detectLab(model);
      return lab ? { model, lab } : null;
    }
  }
  return null;
}

export interface IssueComment {
  id: number;
  body: string | null;
  user: { login: string } | null;
}

export function verifyCrossLabSign(
  comments: readonly IssueComment[],
  exactHeadSha: string,
  authorLab: string,
  teamLogins: readonly string[],
): { ok: true; commentId: number; login: string; reviewerLab: string; model: string } | { ok: false; reason: string } {
  if (!SHA_RE.test(exactHeadSha)) return { ok: false, reason: "invalid head SHA" };
  const allowed = new Set(teamLogins.map((l) => l.trim()).filter(Boolean));
  if (allowed.size === 0) return { ok: false, reason: "team login allowlist is empty" };

  let lastReject = `no Approve at ${exactHeadSha} comment from team logins (${[...allowed].join(", ")})`;
  for (let i = comments.length - 1; i >= 0; i--) {
    const comment = comments[i]!;
    const login = comment.user?.login ?? "";
    const body = (comment.body ?? "").trim();
    const approvePrefix = new RegExp(`^Approve at ${exactHeadSha}(?:[\\s.,;:()\\n]|$)`);
    if (!approvePrefix.test(body)) continue;
    if (!allowed.has(login)) {
      lastReject = `Approve comment ${comment.id} by non-team login "${login}" ignored`;
      continue;
    }
    const lines = body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const lastLine = lines[lines.length - 1] ?? "";
    const agentMatch = /^\*\*Agent:\*\*\s*(.+?)\s*·\s*.+$/.exec(lastLine);
    if (!agentMatch) {
      lastReject = `Approve comment ${comment.id} lacks trailing **Agent:** <model> · <role> line`;
      continue;
    }
    const model = agentMatch[1]!.trim();
    const reviewerLab = detectLab(model);
    if (!reviewerLab) {
      lastReject = `Approve comment ${comment.id} names unknown lab model "${model}"`;
      continue;
    }
    if (reviewerLab === authorLab) {
      lastReject = `Approve comment ${comment.id} is same-lab (${reviewerLab} === ${authorLab})`;
      continue;
    }
    return { ok: true, commentId: comment.id, login, reviewerLab, model };
  }
  return { ok: false, reason: lastReject };
}

export function verifyVersionBump(
  candidate: string,
  currentLatest: string,
  packageName = "material",
): { ok: true; kind: "patch" | "minor" } | { ok: false; reason: string } {
  const next = parseStableVersion(candidate);
  if (!next) {
    return { ok: false, reason: `version "${candidate}" is not a stable X.Y.Z release (prereleases are refused)` };
  }
  if (packageName === "material" && next.major < 3) {
    return { ok: false, reason: `material ${candidate} is below 3.0.0` };
  }
  const latest = parseStableVersion(currentLatest);
  if (!latest) {
    return { ok: false, reason: `npm latest "${currentLatest}" is not a stable X.Y.Z version` };
  }
  if (next.major > latest.major) {
    return { ok: false, reason: `major bump ${currentLatest} -> ${candidate} is refused for automatic publish` };
  }
  if (compareStableVersion(next, latest) <= 0) {
    return { ok: false, reason: `version ${candidate} is equal to or lower than npm latest ${currentLatest}` };
  }
  if (next.major === latest.major && next.minor === latest.minor && next.patch === latest.patch + 1) {
    return { ok: true, kind: "patch" };
  }
  if (next.major === latest.major && next.minor === latest.minor + 1 && next.patch === 0) {
    return { ok: true, kind: "minor" };
  }
  return {
    ok: false,
    reason: `version ${candidate} must be exactly one patch (${latest.major}.${latest.minor}.${latest.patch + 1}) or one minor (${latest.major}.${latest.minor + 1}.0) above npm latest ${currentLatest}`,
  };
}

export function verifyChangelogSection(changelog: string, version: string): boolean {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^## \\[${escaped}\\](?:\\s|$)`, "m").test(changelog);
}

export function verifyRollbackVersion(
  target: string,
  currentLatest: string,
  publishedVersions: readonly string[],
): { ok: true; target: string; from: string } | { ok: false; reason: string } {
  const parsedTarget = parseStableVersion(target);
  if (!parsedTarget) {
    return { ok: false, reason: `rollback target "${target}" is not a stable X.Y.Z version` };
  }
  const parsedLatest = parseStableVersion(currentLatest);
  if (!parsedLatest) {
    return { ok: false, reason: `current npm latest "${currentLatest}" is not a stable X.Y.Z version` };
  }
  if (!publishedVersions.includes(target.trim())) {
    return { ok: false, reason: `version ${target} does not exist in npm published versions` };
  }
  if (compareStableVersion(parsedTarget, parsedLatest) >= 0) {
    return { ok: false, reason: `rollback target ${target} must be strictly earlier than current npm latest ${currentLatest}` };
  }
  return { ok: true, target: target.trim(), from: currentLatest.trim() };
}

interface GitCommit {
  sha: string;
  message: string;
  tree: { sha: string };
  parents: { sha: string }[];
}

interface PullRequest {
  number: number;
  merged_at: string | null;
  merge_commit_sha: string;
  labels: { name: string }[];
  base: { ref: string; repo: { id: number } };
  head: { sha: string; ref: string; repo: { id: number } | null };
}

interface WorkflowRun {
  id: number;
  event: string;
  path: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
}

export interface ReleaseMergeInput {
  repository: string;
  sha: string;
  packageName: string;
  packageVersion: string;
  changelog: string;
  teamLogins: readonly string[];
}

export interface ReleaseMergeEvidence {
  api<T>(path: string): Promise<T>;
  jobs(run: number): Promise<JobSummary[]>;
  comments(pull: number): Promise<IssueComment[]>;
  npmLatest(packageName: string): Promise<string>;
}

async function findGreenFullPrRun(
  root: string,
  headSha: string,
  evidence: ReleaseMergeEvidence,
): Promise<{ ok: true; run: number } | { ok: false; reason: string }> {
  const query = new URLSearchParams({
    event: "pull_request",
    head_sha: headSha,
    status: "completed",
    per_page: "20",
  });
  const res = await evidence.api<{ workflow_runs?: WorkflowRun[] }>(`${root}/actions/workflows/ci.yml/runs?${query}`);
  const greenRuns = (res.workflow_runs ?? []).filter(
    (r) => positiveId(r.id) && r.event === "pull_request"
      && (!r.path || r.path === ".github/workflows/ci.yml")
      && r.head_sha === headSha && r.conclusion === "success",
  );
  if (greenRuns.length === 0) {
    return { ok: false, reason: `no green pull_request CI run on ${headSha}` };
  }
  let lastReason = "";
  for (const run of greenRuns) {
    const jobs = await evidence.jobs(run.id);
    const problems = checkRequiredJobs(jobs);
    const ciOk = jobs.some((j) => j.name === "ci-ok" && j.conclusion === "success");
    if (problems.length === 0 && ciOk) return { ok: true, run: run.id };
    lastReason = `CI run ${run.id} on ${headSha} is not a full green ci-ok (${[...problems, ...(!ciOk ? ["ci-ok: missing or not success"] : [])].join("; ")})`;
  }
  return { ok: false, reason: lastReason };
}

export type ReleaseMergeResult =
  | { release: false; reason: string }
  | { release: true; ok: false; message: string }
  | {
    release: true;
    ok: true;
    version: string;
    pull: number;
    head: string;
    ciHead: string;
    run: number;
    tree: string;
    reviewer: string;
    message: string;
  };

export async function verifyReleaseOnMerge(
  input: ReleaseMergeInput,
  evidence: ReleaseMergeEvidence,
): Promise<ReleaseMergeResult> {
  if (!input.repository || !SHA_RE.test(input.sha)) {
    return { release: false, reason: "invalid repository or SHA" };
  }
  const root = `repos/${input.repository}`;

  const mergeCommit = await evidence.api<GitCommit>(`${root}/git/commits/${input.sha}`);
  if (mergeCommit.sha !== input.sha || !SHA_RE.test(mergeCommit.tree?.sha) || mergeCommit.parents.length !== 2) {
    return { release: false, reason: "pushed commit is not a merge commit" };
  }
  const secondParent = mergeCommit.parents[1]!.sha;

  const pulls = await evidence.api<PullRequest[]>(`${root}/commits/${input.sha}/pulls?per_page=100`);
  const mergedIntoMain = pulls.filter(
    (p) => p.merge_commit_sha === input.sha && !!p.merged_at && p.base.ref === "main"
      && p.head.repo?.id === p.base.repo.id && p.head.sha === secondParent,
  );
  if (mergedIntoMain.length !== 1) {
    return { release: false, reason: "no unique merged PR into main for pushed commit" };
  }
  const [pull] = mergedIntoMain;
  const hasReleaseLabel = (pull!.labels ?? []).some((l) => l.name === "release");
  if (!hasReleaseLabel) {
    return { release: false, reason: `PR #${pull!.number} is not labelled release` };
  }

  // From here on, this IS a release-labelled PR merge into main: every check MUST pass or we refuse loudly.
  const headCommit = await evidence.api<GitCommit>(`${root}/git/commits/${pull!.head.sha}`);
  if (headCommit.sha !== pull!.head.sha || !SHA_RE.test(headCommit.tree?.sha)) {
    return { release: true, ok: false, message: `PR #${pull!.number}: could not read head commit ${pull!.head.sha}` };
  }
  if (headCommit.tree.sha !== mergeCommit.tree.sha) {
    return {
      release: true,
      ok: false,
      message: `PR #${pull!.number}: merge tree ${mergeCommit.tree.sha} differs from PR head tree ${headCommit.tree.sha}`,
    };
  }

  // 1. Full green CI on PR head, or (one CI per patch) on a merged fix PR head with the identical tree.
  let ciHead = pull!.head.sha;
  let ciResult = await findGreenFullPrRun(root, ciHead, evidence);
  if (!ciResult.ok && headCommit.parents.length === 2) {
    const fixHeadSha = headCommit.parents[1]!.sha;
    try {
      const fixHead = await evidence.api<GitCommit>(`${root}/git/commits/${fixHeadSha}`);
      if (fixHead.sha === fixHeadSha && fixHead.tree?.sha === mergeCommit.tree.sha) {
        const fixCi = await findGreenFullPrRun(root, fixHeadSha, evidence);
        if (fixCi.ok) {
          ciHead = fixHeadSha;
          ciResult = fixCi;
        }
      }
    } catch {
      // Keep primary ciResult error.
    }
  }
  if (!ciResult.ok) {
    return { release: true, ok: false, message: `PR #${pull!.number}: ${ciResult.reason}` };
  }

  // 2. Cross-lab sign from a hard-coded team login at exact head SHA.
  let author = parseCommitAuthorLab(headCommit.message);
  if (!author && ciHead !== pull!.head.sha) {
    try {
      const ciHeadCommit = await evidence.api<GitCommit>(`${root}/git/commits/${ciHead}`);
      author = parseCommitAuthorLab(ciHeadCommit.message);
    } catch {
      // Handled below.
    }
  }
  if (!author) {
    return { release: true, ok: false, message: `PR #${pull!.number}: head commit ${pull!.head.sha} lacks a recognizable Agent: trailer` };
  }
  const comments = await evidence.comments(pull!.number);
  const sign = verifyCrossLabSign(comments, pull!.head.sha, author.lab, input.teamLogins);
  if (!sign.ok) {
    return { release: true, ok: false, message: `PR #${pull!.number}: cross-lab sign failed (${sign.reason})` };
  }

  // 3. Version bump: +1 patch or +1 minor over npm latest (major/prerelease/lower/equal refused).
  const currentLatest = await evidence.npmLatest(input.packageName);
  const bump = verifyVersionBump(input.packageVersion, currentLatest, input.packageName);
  if (!bump.ok) {
    return { release: true, ok: false, message: `PR #${pull!.number}: ${bump.reason}` };
  }

  // 4. Changelog section ## [X.Y.Z].
  if (!verifyChangelogSection(input.changelog, input.packageVersion)) {
    return { release: true, ok: false, message: `PR #${pull!.number}: CHANGELOG.md has no ## [${input.packageVersion}] section` };
  }

  return {
    release: true,
    ok: true,
    version: input.packageVersion,
    pull: pull!.number,
    head: pull!.head.sha,
    ciHead,
    run: ciResult.run,
    tree: mergeCommit.tree.sha,
    reviewer: `${sign.login} (${sign.model})`,
    message: `tree-identical to release PR #${pull!.number} head ${ciHead}: CI ${ciResult.run} green; signed by ${sign.login} (${sign.reviewerLab} != ${author.lab}); ${bump.kind} ${currentLatest} -> ${input.packageVersion}`,
  };
}

async function command(args: string[]): Promise<string> {
  const child = Bun.spawn(args, { stdout: "pipe", stderr: "ignore", signal: AbortSignal.timeout(15_000) });
  const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  assert.equal(code, 0, `${args[0]} failed`);
  return output.trim();
}

function liveEvidence(repository: string): ReleaseMergeEvidence {
  return {
    async api<T>(path: string): Promise<T> {
      return JSON.parse(await command(["gh", "api", path])) as T;
    },
    async jobs(run: number): Promise<JobSummary[]> {
      const out = await command([
        "gh", "api", "--paginate",
        `repos/${repository}/actions/runs/${run}/jobs?per_page=100`,
        "--jq", ".jobs[] | {name, conclusion}",
      ]);
      return out.split("\n").filter(Boolean).map((line) => JSON.parse(line) as JobSummary);
    },
    async comments(pull: number): Promise<IssueComment[]> {
      const out = await command([
        "gh", "api", "--paginate",
        `repos/${repository}/issues/${pull}/comments?per_page=100`,
        "--jq", ".[] | {id, body, user: {login: .user.login}}",
      ]);
      return out.split("\n").filter(Boolean).map((line) => JSON.parse(line) as IssueComment);
    },
    async npmLatest(packageName: string): Promise<string> {
      const res = await fetch(`https://registry.npmjs.org/-/package/${encodeURIComponent(packageName)}/dist-tags`);
      assert(res.ok, `failed to read npm dist-tags for ${packageName} (HTTP ${res.status})`);
      const data = await res.json() as { latest?: string };
      assert(typeof data.latest === "string" && data.latest.length > 0, `npm latest tag missing for ${packageName}`);
      return data.latest;
    },
  };
}

async function runVerifyCli(): Promise<void> {
  const { GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, TEAM_LOGINS } = process.env;
  assert(GITHUB_REPOSITORY && GITHUB_SHA && SHA_RE.test(GITHUB_SHA), "GITHUB_REPOSITORY and GITHUB_SHA are required");
  assert(TEAM_LOGINS, "TEAM_LOGINS must be set by the workflow");
  const pkg = await Bun.file("package.json").json() as { name: string; version: string };
  const changelog = await Bun.file("CHANGELOG.md").text();
  const teamLogins = TEAM_LOGINS.split(",").map((s) => s.trim()).filter(Boolean);

  const result = await verifyReleaseOnMerge(
    {
      repository: GITHUB_REPOSITORY,
      sha: GITHUB_SHA,
      packageName: pkg.name,
      packageVersion: pkg.version,
      changelog,
      teamLogins,
    },
    liveEvidence(GITHUB_REPOSITORY),
  );

  if (!result.release) {
    console.log(`Skipping automatic release: ${result.reason}`);
    if (GITHUB_OUTPUT) await appendFile(GITHUB_OUTPUT, "release=false\n");
    return;
  }
  if (!result.ok) {
    console.error(`::error::${result.message}`);
    if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `Release refused: ${result.message}\n`);
    process.exitCode = 1;
    return;
  }

  console.log(result.message);
  if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `${result.message}\n`);
  if (GITHUB_OUTPUT) {
    await appendFile(GITHUB_OUTPUT, `release=true\nversion=${result.version}\nname=${pkg.name}\n`);
  }
}

async function runRollbackCli(target: string): Promise<void> {
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  const pkg = await Bun.file("package.json").json() as { name: string };
  const res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}`);
  assert(res.ok, `failed to read npm registry metadata for ${pkg.name} (HTTP ${res.status})`);
  const meta = await res.json() as { "dist-tags"?: { latest?: string }; versions?: Record<string, unknown> };
  const latest = meta["dist-tags"]?.latest ?? "";
  const versions = Object.keys(meta.versions ?? {});
  const check = verifyRollbackVersion(target, latest, versions);
  if (!check.ok) {
    console.error(`::error::Rollback refused: ${check.reason}`);
    if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `Rollback refused: ${check.reason}\n`);
    process.exitCode = 1;
    return;
  }
  const note = `Verified npm latest rollback for ${pkg.name}: ${check.from} -> ${check.target}`;
  console.log(note);
  if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `${note}\n`);
  if (GITHUB_OUTPUT) {
    await appendFile(GITHUB_OUTPUT, `name=${pkg.name}\nversion=${check.target}\nfrom=${check.from}\n`);
  }
}

if (import.meta.main) {
  const mode = process.argv[2];
  try {
    if (mode === "verify") {
      await runVerifyCli();
    } else if (mode === "rollback") {
      await runRollbackCli(process.argv[3] ?? "");
    } else {
      throw new Error(`unknown mode "${mode ?? ""}" (expected "verify" or "rollback")`);
    }
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : "release-on-merge failed"}`);
    process.exitCode = 1;
  }
}
