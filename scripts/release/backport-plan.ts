import { join } from "node:path";
import { mergedReleaseSource, releaseSourceLabs, releaseSourceReaders, type MergeEvidenceRules, type Pull } from "../merge-evidence";

export const BACKPORT_PLAN_PATH = "release-backports.txt";
const SHA = /^[0-9a-f]{40}$/;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

interface BackportPlan {
  cutoff: string;
  deferred: Map<number, string>;
}

export function parseBackportPlan(text: string, version: string): BackportPlan {
  const [, major, minor, patch] = VERSION.exec(version) ?? [];
  const [release, freeze, ...entries] = text.trimEnd().split(/\r?\n/);
  const cutoff = /^Next: ([0-9a-f]{40})$/.exec(freeze ?? "")?.[1];
  if (patch === undefined || release !== `Release: ${version}` || !cutoff) {
    throw new Error(`${BACKPORT_PLAN_PATH} must start with Release: ${version} and Next: <full next SHA>`);
  }
  const nextPatch = `${major}.${minor}.${Number(patch) + 1}`;
  const deferred = new Map<number, string>();
  for (const line of entries) {
    const match = /^Defer #([1-9]\d*) to (\d+\.\d+\.\d+) \| (\S.*)$/.exec(line);
    const number = Number(match?.[1]);
    if (!match || !Number.isSafeInteger(number) || match[2] !== nextPatch || deferred.has(number)) {
      throw new Error(`${BACKPORT_PLAN_PATH} has an invalid or duplicate deferral: ${line}`);
    }
    deferred.set(number, match[3]!);
  }
  return { cutoff, deferred };
}

export async function initializeBackportPlan(root: string, version: string, cutoff: string): Promise<boolean> {
  const file = Bun.file(join(root, BACKPORT_PLAN_PATH));
  if (await file.exists()) {
    const existing = await file.text();
    if (existing.split(/\r?\n/, 1)[0] === `Release: ${version}`) {
      parseBackportPlan(existing, version);
      return false;
    }
  }
  const next = `Release: ${version}\nNext: ${cutoff}\n`;
  parseBackportPlan(next, version);
  await Bun.write(file, next);
  return true;
}

export function backportCoverage(required: ReadonlySet<number>, carried: ReadonlySet<number>, plan: BackportPlan) {
  const failures: string[] = [];
  const deferred: number[] = [];
  for (const number of [...required].sort((a, b) => a - b)) {
    if (carried.has(number)) continue;
    if (plan.deferred.has(number)) deferred.push(number);
    else failures.push(`#${number} is due at ${plan.cutoff.slice(0, 12)} and has no verified carry or deferral`);
  }
  for (const number of plan.deferred.keys()) {
    if (carried.has(number)) failures.push(`#${number} is both carried and deferred`);
    else if (!required.has(number)) failures.push(`#${number} is deferred but is outside the required backport set`);
  }
  return { failures, deferred };
}

interface BackportRehearsalInput {
  rules: MergeEvidenceRules;
  repository: string;
  pull: Pull;
  version: string;
  previousVersion: string;
  liveNext: string;
  api: <T>(path: string) => Promise<T>;
  git: (args: readonly string[]) => Promise<{ code: number; stdout: string }>;
  read: Parameters<typeof releaseSourceReaders>[0];
}

export async function rehearseBackportPlan(input: BackportRehearsalInput) {
  const { rules, repository, pull, previousVersion, version, liveNext, api, git, read } = input;
  const apiRoot = `repos/${repository}`;
  const previous = await git(["show", `${pull.base.sha}:${BACKPORT_PLAN_PATH}`]);
  const current = await git(["show", `${pull.head.sha}:${BACKPORT_PLAN_PATH}`]);
  if (current.code !== 0) throw new Error(`release head must commit ${BACKPORT_PLAN_PATH}`);
  const plan = parseBackportPlan(current.stdout, version);
  // The previous patch's file survives the merge back. A minor release can inherit it,
  // so its recorded version may be older than the current base's package version.
  const previousPlan = previous.code === 0
    ? parseBackportPlan(previous.stdout, /^Release: (\d+\.\d+\.\d+)$/m.exec(previous.stdout)?.[1] ?? "")
    : undefined;
  const checkedAncestry = async (before: string, after: string) => {
    const result = await git(["merge-base", "--is-ancestor", before, after]);
    if (result.code > 1) throw new Error(`cannot read ancestry ${before}..${after}`);
    return result.code === 0;
  };
  if (!SHA.test(liveNext)) throw new Error("could not resolve live next for the backport cutoff");
  const firstParents = await git(["rev-list", "--first-parent", liveNext]);
  if (firstParents.code !== 0 || !firstParents.stdout.trim().split("\n").includes(plan.cutoff)) {
    throw new Error(`backport cutoff ${plan.cutoff} must belong to the first-parent history of next`);
  }
  if (previousPlan && !await checkedAncestry(previousPlan.cutoff, plan.cutoff)) {
    throw new Error("backport cutoff cannot precede the previous recorded cutoff");
  }
  const sources = releaseSourceReaders(read);
  // First-parent commits identify merges into next. Comparing exact identities
  // avoids a search-index lag near the freeze and excludes later next merges.
  let publishedAt: string | undefined;
  if (!previousPlan) {
    const published = await api<{ published_at?: string }>(`${apiRoot}/releases/tags/v${previousVersion}`);
    if (!published.published_at || !Number.isFinite(Date.parse(published.published_at))) {
      throw new Error(`could not read the publication boundary of v${previousVersion}`);
    }
    publishedAt = published.published_at;
  }
  const nextHistory = await git(["rev-list", "--first-parent", ...(previousPlan
    ? [`${previousPlan.cutoff}..${plan.cutoff}`]
    : [`--since-as-filter=${publishedAt}`, plan.cutoff])]);
  if (nextHistory.code !== 0) throw new Error(`could not read next through ${plan.cutoff}`);
  const required = new Set(previousPlan?.deferred.keys());
  const mergedShas = nextHistory.stdout.trim().split("\n").filter(Boolean);
  for (let offset = 0; offset < mergedShas.length; offset += 8) {
    const linked = await Promise.all(mergedShas.slice(offset, offset + 8).map(async sha => {
      if (!SHA.test(sha)) throw new Error("next history returned an invalid commit SHA");
      const associations = await sources.readReleaseAssociations(sha);
      if (!associations) throw new Error(`could not read pull requests associated with next commit ${sha}`);
      const merged = associations.filter(pr => mergedReleaseSource(pr, repository) && pr.base.ref === "next" &&
        pr.merge_commit_sha === sha);
      for (const pr of merged) {
        if (!Array.isArray(pr.labels) || (publishedAt && !Number.isFinite(Date.parse(pr.merged_at ?? "")))) {
          throw new Error(`could not read the labels or merge date of PR #${pr.number}`);
        }
      }
      return merged.filter(pr => (!publishedAt || Date.parse(pr.merged_at!) >= Date.parse(publishedAt)) &&
        pr.labels!.some(label => label.name === "backport"));
    }));
    for (const pr of linked.flat()) required.add(pr.number);
  }
  const history = await sources.readReleaseHistory(pull.base.sha, pull.head.sha);
  if (!history) throw new Error("could not read the complete release history");
  const missing: string[] = [];
  const refused: string[] = [];
  const carried = new Set<number>();
  await releaseSourceLabs({
    rules, pull, head: pull.head.sha, commits: history,
    ...sources, readReleaseHistory: () => history,
    readPackageJson: async ref => {
      const manifest = await git(["show", `${ref}:package.json`]);
      return manifest.code === 0 ? JSON.parse(manifest.stdout) as Record<string, unknown> : null;
    },
  }, history, missing, refused, carried);
  const result = backportCoverage(required, carried, plan);
  return { cutoff: plan.cutoff, carried: [...carried].filter(number => required.has(number)), ...result,
    failures: [...refused, ...(missing.length === 0 ? result.failures : [])], pending: missing };
}
