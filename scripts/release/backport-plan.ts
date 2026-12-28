import { join } from "node:path";
import { mergedReleaseSource, releaseSourceLabs, releaseSourceReaders, type MergeEvidenceRules, type Pull, type ReleasePullSource } from "../merge-evidence";

export const BACKPORT_PLAN_PATH = "release-backports.txt";
const SHA = /^[0-9a-f]{40}$/;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

const START = /^Start: ([0-9a-f]{40}) from #([1-9]\d*) in v(\d+\.\d+\.\d+) \| (\S.*)$/;
type Start = { cutoff: string; source: number; carrier: string };

interface BackportPlan {
  cutoff: string;
  start?: Start;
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
  let start: Start | undefined;
  if (entries[0]?.startsWith("Start:")) {
    const initial = START.exec(entries.shift()!);
    const source = Number(initial?.[2]);
    if (!initial || !Number.isSafeInteger(source)) {
      throw new Error(`${BACKPORT_PLAN_PATH} has an invalid starting freeze`);
    }
    start = { cutoff: initial[1]!, source, carrier: initial[3]! };
  }
  for (const line of entries) {
    const match = /^Defer #([1-9]\d*) to (\d+\.\d+\.\d+) \| (\S.*)$/.exec(line);
    const number = Number(match?.[1]);
    if (!match || !Number.isSafeInteger(number) || match[2] !== nextPatch || deferred.has(number)) {
      throw new Error(`${BACKPORT_PLAN_PATH} has an invalid or duplicate deferral: ${line}`);
    }
    deferred.set(number, match[3]!);
  }
  return { cutoff, deferred, ...(start ? { start } : {}) };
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

type Git = BackportRehearsalInput["git"];

async function readPlanFile(git: Git, ref: string): Promise<string> {
  const blob = await git(["show", `${ref}:${BACKPORT_PLAN_PATH}`]);
  if (blob.code !== 0) throw new Error(`could not read ${BACKPORT_PLAN_PATH} at ${ref}`);
  return blob.stdout;
}

async function readPreviousFreeze(git: Git, base: string, version: string): Promise<BackportPlan | undefined> {
  if (!VERSION.test(version)) throw new Error(`invalid previous release version ${version}`);
  for (const ref of [base, `refs/tags/v${version}`]) {
    const tree = await git(["ls-tree", ref, "--", BACKPORT_PLAN_PATH]);
    if (tree.code !== 0) throw new Error(`could not inspect ${BACKPORT_PLAN_PATH} at ${ref}`);
    if (!tree.stdout.trim()) continue;
    const text = await readPlanFile(git, ref);
    // A minor release can inherit a file that records an older patch.
    if (text.split(/\r?\n/, 1)[0] === `Release: ${version}`) return parseBackportPlan(text, version);
  }
  return undefined;
}

async function verifyCutoffHistory(
  git: Git,
  pull: Pull,
  version: string,
  initial: string,
  plan: BackportPlan,
  nextPositions: ReadonlyMap<string, number>,
): Promise<void> {
  const history = await git(["log", "--first-parent", "--reverse", "--full-history", "--format=%H",
    `${pull.base.sha}..${pull.head.sha}`, "--", BACKPORT_PLAN_PATH]);
  if (history.code !== 0) throw new Error(`could not read release branch history for ${BACKPORT_PLAN_PATH}`);

  let last = initial;
  let recorded = false;
  let recordedStart = false;
  for (const commit of history.stdout.trim().split("\n").filter(Boolean)) {
    if (!SHA.test(commit)) throw new Error("release branch history returned an invalid commit SHA");
    const [release, freeze, starting] = (await readPlanFile(git, commit)).split(/\r?\n/, 3);
    if (!recorded && release !== `Release: ${version}`) continue;
    const cutoff = release === `Release: ${version}` && /^Next: ([0-9a-f]{40})$/.exec(freeze ?? "")?.[1];
    if (!cutoff || !nextPositions.has(cutoff)) {
      throw new Error(`backport cutoff at ${commit} must belong to the first-parent history of next`);
    }
    if (recordedStart || starting?.startsWith("Start:")) {
      const match = START.exec(starting ?? "");
      if (!plan.start || match?.[1] !== plan.start.cutoff || Number(match[2]) !== plan.start.source
          || match[3] !== plan.start.carrier) {
        throw new Error(`backport starting freeze changed at ${commit}`);
      }
      recordedStart = true;
    }
    const position = nextPositions.get(cutoff)!;
    if (position > nextPositions.get(last)!) {
      throw new Error(`backport cutoff moved backward at ${commit}: ${last} to ${cutoff}`);
    }
    last = cutoff;
    recorded = true;
  }
  if (!recorded || last !== plan.cutoff || (plan.start && !recordedStart)) {
    throw new Error("release branch history does not prove the current backport cutoff");
  }
}

async function exactNextPull(
  api: BackportRehearsalInput["api"],
  repository: string,
  sha: string,
  association: ReleasePullSource,
): Promise<ReleasePullSource | null> {
  const matches = (pull: ReleasePullSource) =>
    pull.number === association.number && pull.base?.ref === "next"
    && mergedReleaseSource(pull, repository) && pull.merge_commit_sha === sha && Array.isArray(pull.labels);
  if (matches(association)) return association;
  if (!Number.isSafeInteger(association.number) || association.number < 1) {
    throw new Error(`next commit ${sha} has a pull request association without a valid number`);
  }
  const problem = `could not verify PR #${association.number} merged as ${sha} with readable labels`;
  let refreshed: ReleasePullSource;
  try {
    refreshed = await api<ReleasePullSource>(`repos/${repository}/pulls/${association.number}`);
  } catch (error) {
    throw new Error(`could not read PR #${association.number} while verifying next commit ${sha}`, { cause: error });
  }
  if (!refreshed || refreshed.number !== association.number || !refreshed.base?.ref
      || !mergedReleaseSource(refreshed, repository)) {
    throw new Error(`could not read verified merge metadata for PR #${association.number}`);
  }
  if (refreshed.merge_commit_sha !== sha || refreshed.base.ref !== "next") return null;
  if (!matches(refreshed)) throw new Error(problem);
  return refreshed;
}

async function readPublishedRelease(input: BackportRehearsalInput, version: string): Promise<Pull> {
  const { git, api, repository, pull, read } = input;
  const tag = `refs/tags/v${version}`;
  const graph = await git(["rev-list", "--parents", "-n", "1", tag]);
  const [merge, base, head, extra] = graph.stdout.trim().split(/\s+/);
  if (graph.code !== 0 || !merge || !base || !head || extra || ![merge, base, head].every(sha => SHA.test(sha))) {
    throw new Error(`could not prove the published merge for v${version}`);
  }
  if ((await git(["merge-base", "--is-ancestor", merge, pull.base.sha])).code !== 0) {
    throw new Error(`published v${version} does not belong to the receiving release history`);
  }
  const sources = releaseSourceReaders(read);
  const associations = await sources.readReleaseAssociations(merge);
  const branch = `release/${version}`;
  const matches = (source: ReleasePullSource) => mergedReleaseSource(source, repository)
    && source.merge_commit_sha === merge && source.base.ref === "main"
    && source.head?.sha === head && source.head.ref === branch;
  const releases = associations?.filter(matches);
  const association = releases?.length === 1 ? releases[0] : undefined;
  if (!association) throw new Error(`could not verify the published pull request for v${version}`);
  const release = await api<ReleasePullSource>(`repos/${repository}/pulls/${association.number}`);
  if (!release || release.number !== association.number || !matches(release)
      || typeof release.commits !== "number" || !Number.isSafeInteger(release.commits) || release.commits < 1) {
    throw new Error(`could not verify the published pull request for v${version}`);
  }
  return {
    number: release.number,
    state: "closed",
    draft: false,
    commits: release.commits,
    base: { ref: "main", sha: base },
    head: { ref: branch, sha: head, repo: { full_name: repository } },
  };
}

export async function rehearseBackportPlan(input: BackportRehearsalInput) {
  const { rules, repository, pull, previousVersion, version, liveNext, api, git, read } = input;
  const plan = parseBackportPlan(await readPlanFile(git, pull.head.sha), version);
  const previousPlan = await readPreviousFreeze(git, pull.base.sha, previousVersion);
  if (previousPlan && plan.start) throw new Error("a starting freeze is only valid for the first backport plan");
  const initial = previousPlan?.cutoff ?? plan.start?.cutoff;
  if (!initial) throw new Error(`could not determine the recorded next freeze for v${previousVersion}`);

  if (!SHA.test(liveNext)) throw new Error("could not resolve live next for the backport cutoff");
  const firstParents = await git(["rev-list", "--first-parent", liveNext]);
  if (firstParents.code !== 0) throw new Error(`could not read first-parent history of next at ${liveNext}`);
  const commits = firstParents.stdout.trim().split("\n");
  const nextPositions = new Map(commits.map((sha, position) => [sha, position]));
  if (!nextPositions.has(plan.cutoff)) {
    throw new Error(`backport cutoff ${plan.cutoff} must belong to the first-parent history of next`);
  }
  if (!nextPositions.has(initial)) {
    throw new Error(`recorded freeze for v${previousVersion} does not belong to the first-parent history of next`);
  }
  await verifyCutoffHistory(git, pull, version, initial, plan, nextPositions);

  const sources = releaseSourceReaders(read);
  // Start at the recorded freeze, including any next merges before publication.
  const mergedShas = commits.slice(nextPositions.get(plan.cutoff)!, nextPositions.get(initial)!);
  const required = new Set(previousPlan?.deferred.keys());
  for (let offset = 0; offset < mergedShas.length; offset += 8) {
    const linked = await Promise.all(mergedShas.slice(offset, offset + 8).map(async sha => {
      if (!SHA.test(sha)) throw new Error("next history returned an invalid commit SHA");
      const associations = await sources.readReleaseAssociations(sha);
      if (!associations) throw new Error(`could not read pull requests associated with next commit ${sha}`);
      const candidates = associations.filter(pr =>
        (pr.merged === true || pr.merged_at != null || (pr.merged == null && pr.merged_at === undefined))
        && (!pr.base?.ref || pr.base.ref === "next")
        && (!pr.base?.repo?.full_name || pr.base.repo.full_name === repository));
      const refreshed = await Promise.all(candidates.map(pr => exactNextPull(api, repository, sha, pr)));
      const merged = refreshed.filter(pr => pr !== null);
      if (candidates.length && !merged.length) {
        const pulls = candidates.map(pr => `PR #${pr.number}`).join(", ");
        throw new Error(`could not verify ${pulls} merged as ${sha}`);
      }
      return merged.filter(pr => pr.labels!.some(label => label.name === "backport"));
    }));
    for (const pr of linked.flat()) required.add(pr.number);
  }
  const missing: string[] = [];
  const refused: string[] = [];
  const carried = new Set<number>();
  const collectCarries = async (release: Pull, result: Set<number>) => {
    const history = await sources.readReleaseHistory(release.base.sha, release.head.sha);
    if (!history) throw new Error(`could not read the complete release history of PR #${release.number}`);
    await releaseSourceLabs({
      rules, pull: release, head: release.head.sha, commits: history,
      ...sources, readReleaseHistory: () => history,
      readPackageJson: async ref => {
        const manifest = await git(["show", `${ref}:package.json`]);
        return manifest.code === 0 ? JSON.parse(manifest.stdout) as Record<string, unknown> : null;
      },
    }, history, missing, refused, result);
  };
  if (plan.start) {
    const { source: number, cutoff, carrier } = plan.start;
    const source = await api<ReleasePullSource>(`repos/${repository}/pulls/${number}`);
    const position = nextPositions.get(source?.merge_commit_sha ?? "");
    if (!source || source.number !== number || source.base?.ref !== "next"
        || !mergedReleaseSource(source, repository) || position === undefined || commits[position + 1] !== cutoff
        || !mergedShas.includes(source.merge_commit_sha!)) {
      throw new Error(`starting freeze must be the first parent of the merged next PR #${number}`);
    }
    const [, major, minor, firstPatch] = VERSION.exec(carrier)!;
    const [, lastMajor, lastMinor, lastPatch] = VERSION.exec(previousVersion)!;
    const first = Number(firstPatch);
    const last = Number(lastPatch);
    if (major !== lastMajor || minor !== lastMinor || !Number.isSafeInteger(first)
        || !Number.isSafeInteger(last) || first > last) {
      throw new Error(`starting freeze carrier v${carrier} must be a published patch on the receiving release line`);
    }
    for (let patch = first; patch <= last; patch++) {
      const publishedCarries = new Set<number>();
      const published = `${major}.${minor}.${patch}`;
      await collectCarries(await readPublishedRelease(input, published), publishedCarries);
      if (patch === first && !publishedCarries.has(number)) {
        throw new Error(`starting freeze source PR #${number} was not verified as carried by v${carrier}`);
      }
      for (const carry of publishedCarries) carried.add(carry);
    }
    required.add(number);
  }
  await collectCarries(pull, carried);
  const result = backportCoverage(required, carried, plan);
  return { cutoff: plan.cutoff, carried: [...carried].filter(number => required.has(number)), ...result,
    failures: [...refused, ...(missing.length === 0 ? result.failures : [])], pending: missing };
}
