// test/scripts/release-check.test.ts
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  gateOfJob,
  parseGateLog,
  withFullGroups,
  type GuardJob,
  type MergeEvidenceRules,
} from "../../scripts/approval-rules";
import { expectedCoverageJobs } from "../../scripts/merge-evidence";
import { classifyReleasePr, isPackageJsonVersionOnly } from "../../scripts/release-scope";
import {
  checkRelease,
  formatReleaseCheck,
  releaseCheckSummary,
  GithubReadError,
  parseReleaseCheckArgs,
  runReleaseCheckCli,
  readCompareHistoryForCheck,
  type CheckStatus,
  type GithubReader,
  type GraphqlResponse,
  type ReleaseCheckResult,
} from "../../scripts/release/release-check";
import { packageScripts } from "../../scripts/approval-rules";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const fixturePath = resolve(root, "test/scripts/fixtures/release-check/recorded-releases.json.gz");
const recordedRaw = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(fixturePath)))) as {
  capturedAt: string;
  paths: Record<string, RecordedEntry>;
};

type RecordedEntry = { ok: true; data: unknown } | { ok: false; error: string };
type Overrides = Record<string, unknown | { error: string }>;

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function mapReader(entries: ReadonlyMap<string, RecordedEntry>, overrides: Overrides = {}): GithubReader {
  const lookup = (key: string): unknown => {
    if (Object.prototype.hasOwnProperty.call(overrides, key)) {
      const override = overrides[key];
      if (override && typeof override === "object" && "error" in override) {
        throw new GithubReadError(key, null, (override as { error: string }).error);
      }
      return clone(override);
    }
    const entry = entries.get(key);
    if (!entry) throw new GithubReadError(key, null, `unrecorded path ${key}`);
    if ("error" in entry) throw new GithubReadError(key, null, entry.error);
    return clone(entry.data);
  };
  return {
    async get<T>(path: string): Promise<T> {
      return lookup(path) as T;
    },
    async graphql<T>(query: string, variables: Record<string, unknown>): Promise<GraphqlResponse<T>> {
      const kind = query.includes("reviews(") ? "reviews" : "comments";
      const after = typeof variables.after === "string" && variables.after ? `:${variables.after}` : "";
      const key = `graphql:${kind}:${String(variables.number ?? "")}${after}`;
      return lookup(key) as GraphqlResponse<T>;
    },
  };
}

const gqlCommentsKey = (pr = PR): string => `graphql:comments:${pr}`;
const gqlReviewsKey = (pr = PR): string => `graphql:reviews:${pr}`;

function graphqlCommentsPayload(comments: any[]): { data: unknown } {
  return {
    data: {
      repository: {
        pullRequest: {
          comments: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: comments.map(comment => ({
              databaseId: comment.id,
              author: comment.user ? { login: comment.user.login } : null,
              authorAssociation: comment.author_association,
              createdAt: comment.created_at,
              body: comment.body,
              isMinimized: Boolean(comment.isMinimized),
            })),
          },
        },
      },
    },
  };
}

function graphqlReviewsPayload(reviews: any[]): { data: unknown } {
  return {
    data: {
      repository: {
        pullRequest: {
          reviews: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: reviews.map(review => ({
              databaseId: review.id,
              author: review.user ? { login: review.user.login } : null,
              authorAssociation: review.author_association,
              submittedAt: review.submitted_at,
              body: review.body,
              state: review.state,
              isMinimized: Boolean(review.isMinimized),
              commit: review.commit_id ? { oid: review.commit_id } : null,
            })),
          },
        },
      },
    },
  };
}

function entriesOf(record: Record<string, unknown>): Map<string, RecordedEntry> {
  return new Map(Object.entries(record).map(([path, data]) => [path, { ok: true as const, data }]));
}

const contents = (text: string): ContentsEntry => ({
  encoding: "base64",
  content: Buffer.from(text, "utf8").toString("base64"),
});

const PR = 777;
const HEAD = "2".repeat(40);
const BASE = "1".repeat(40);
const CI_RUN = "12345678";
const NEXT_HEAD = "3".repeat(40);
const repo = "floor/material";
const apiPath = (path: string): string => `repos/${repo}/${path}`;

function responseOf(record: Record<string, unknown>, path: string): any {
  const full = apiPath(path);
  if (!(full in record)) throw new Error(`baseline missing ${full}`);
  return record[full];
}

function buildBaseline(): Record<string, unknown> {
  const localPackage = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as Record<string, unknown>;
  const scripts = packageScripts(localPackage);
  if (!scripts) throw new Error("package.json scripts are unreadable");
  const basePackage = { ...localPackage, version: "3.23.15" };
  const headPackage = { ...localPackage, version: "3.23.16" };
  const labels = ["full-ci", "release"];
  const files = [{ filename: "package.json", status: "modified" }];
  const changedFiles = ["package.json"];
  const comparison = { base: BASE, branch: "main", head: HEAD };
  const scope = classifyReleasePr({
    files: changedFiles,
    oldVersion: "3.23.15",
    newVersion: "3.23.16",
    packageJsonVersionOnly: isPackageJsonVersionOnly(basePackage, headPackage),
    labels,
  });
  const requireFullGroups = scope.releaseType === "minor" || scope.releaseType === "patch";
  const expected = expectedCoverageJobs(changedFiles, comparison, {
    removedFiles: [],
    labels,
    baseScripts: scripts,
    headScripts: scripts,
    contextRoot: root,
  });
  const allJobs = requireFullGroups ? withFullGroups(expected, comparison, scripts) : expected;
  const byCommand = new Map<string, GuardJob>();
  for (const job of allJobs) if (!byCommand.has(job.command)) byCommand.set(job.command, job);
  const engines = [...new Set(allJobs.flatMap(job => job.engines ?? (job.engine ? [job.engine] : [])))].sort();
  const rows = [...byCommand.values()].map(job => `| ${gateOfJob(job)} | \`${job.command}\` | pass | 1 |`);
  const gateLog = [
    "<!-- material-gate-log v1 -->",
    "Gate log v1",
    `Head: ${HEAD}`,
    `Next: ${BASE}`,
    "Lane: core",
    `Full CI: ${CI_RUN}`,
    "Size: 1,000 B packed",
    "",
    "| Gate | Command | Result | Seconds |",
    "| --- | --- | --- | ---: |",
    ...rows,
    "",
    `Engines: ${engines.join(" ") || "none"}`,
    "Result: pass",
    `Total: ${byCommand.size + 10} s`,
    "",
    "**Agent:** GPT Sol 6.2 · orchestrator",
  ].join("\n");
  const gateComment = {
    id: 10,
    user: { login: "floor", type: "User" },
    author_association: "OWNER",
    created_at: "2026-12-28T08:00:00Z",
    body: gateLog,
  };
  const approvals = [
    { id: 11, body: `Approve at ${HEAD}\n\n**Agent:** Grok 4.7 · reviewer`, created_at: "2026-12-28T08:01:00Z" },
    { id: 12, body: `Approve at ${HEAD}\n\n**Agent:** GLM 5.3 · reviewer`, created_at: "2026-12-28T08:02:00Z" },
  ].map(entry => ({
    ...entry,
    user: { login: "floor", type: "User" },
    author_association: "OWNER",
  }));
  const pull = {
    number: PR,
    state: "open",
    draft: false,
    mergeable: true,
    mergeable_state: "clean",
    author_association: "OWNER",
    user: { login: "floor", type: "User" },
    title: "chore(release): 3.23.16",
    body: "## Release 3.23.16\n",
    labels: labels.map(name => ({ name })),
    base: { ref: "main", sha: BASE, repo: { id: 1, full_name: repo } },
    head: { ref: "release/3.23.16", sha: HEAD, repo: { id: 1, full_name: repo } },
    commits: 1,
    changed_files: files.length,
    updated_at: "2026-12-28T08:00:00Z",
  };
  const commit = {
    sha: HEAD,
    parents: [{ sha: BASE }],
    author: { login: "floor", type: "User" },
    committer: { login: "floor", type: "User" },
    commit: {
      message: "release: bump material to 3.23.16\n\nAgent: GPT Sol 6.2 · orchestrator",
      author: { name: "floor", date: "2026-12-28T07:00:00Z" },
      committer: { name: "floor", date: "2026-12-28T07:00:00Z" },
      verification: { verified: false, reason: "unsigned", signature: null },
    },
  };
  const baseChangelog = "# Changelog\n\n## [3.23.15] - 2026-12-27\n\n### Fixed\n\n- Old fix.\n";
  const headChangelog = `${baseChangelog.replace("# Changelog\n\n", "# Changelog\n\n## [3.23.16] - 2026-12-28\n\n### Fixed\n\n- New fix. (#2333)\n\n")}`;

  return {
    [apiPath(`pulls/${PR}`)]: pull,
    [apiPath(`pulls/${PR}/commits?per_page=100&page=1`)]: [commit],
    [apiPath(`pulls/${PR}/files?per_page=100&page=1`)]: files,
    [apiPath(`pulls/${PR}/files?per_page=100&page=2`)]: [],
    [apiPath(`pulls/${PR}/reviews?per_page=100&page=1`)]: [],
    [apiPath(`issues/${PR}/comments?per_page=100&page=1`)]: [gateComment, ...approvals],
    [apiPath(`issues/${PR}/comments?per_page=100&page=2`)]: [],
    [gqlCommentsKey()]: graphqlCommentsPayload([gateComment, ...approvals]),
    [gqlReviewsKey()]: graphqlReviewsPayload([]),
    [apiPath(`actions/runs/${CI_RUN}/jobs?per_page=100&page=1`)]: {
      total_count: 5,
      jobs: [
        { name: "build", conclusion: "success" },
        { name: "package", conclusion: "success" },
        { name: "browser (host-01)", conclusion: "success" },
        { name: "comparator (material-elements)", conclusion: "success" },
        { name: "ci-ok", conclusion: "success" },
      ],
    },
    [apiPath(`commits/${HEAD}/pulls?per_page=100&page=1`)]: [],
    [apiPath(`commits/${HEAD}?per_page=100&page=1`)]: {
      sha: HEAD,
      files: [{ filename: "package.json", status: "modified", additions: 1, deletions: 1, patch: "-a\n+b" }],
    },
    [apiPath(`actions/runs/${CI_RUN}`)]: {
      id: Number(CI_RUN),
      name: "CI",
      path: ".github/workflows/ci.yml",
      event: "pull_request",
      status: "completed",
      conclusion: "success",
      head_sha: HEAD,
      head_branch: "release/3.23.16",
      head_repository: { id: 1 },
      run_attempt: 1,
      updated_at: "2026-12-28T08:00:00Z",
    },
    [apiPath(`commits/${HEAD}/statuses?per_page=100&page=1`)]: [{
      id: 100,
      context: "merge-evidence",
      state: "success",
      description: "Merge evidence passes at this head",
      created_at: "2026-12-28T08:00:00Z",
      updated_at: "2026-12-28T08:00:00Z",
    }],
    [apiPath("git/ref/heads/main")]: { ref: "refs/heads/main", object: { sha: BASE } },
    [apiPath("git/ref/heads/next")]: { ref: "refs/heads/next", object: { sha: NEXT_HEAD } },
    [apiPath(`compare/main...${HEAD}`)]: {
      status: "ahead",
      ahead_by: 1,
      behind_by: 0,
      total_commits: 1,
      merge_base_commit: { sha: BASE },
    },
    [apiPath(`compare/${BASE}...${HEAD}?per_page=1`)]: {
      status: "ahead",
      ahead_by: 1,
      behind_by: 0,
      merge_base_commit: { sha: BASE },
    },
    [apiPath("compare/main...next")]: {
      status: "ahead",
      ahead_by: 5,
      behind_by: 0,
      total_commits: 5,
      base_commit: { sha: HEAD },
    },
    [apiPath(`contents/package.json?ref=${BASE}`)]: contents(JSON.stringify(basePackage)),
    [apiPath(`contents/package.json?ref=${HEAD}`)]: contents(JSON.stringify(headPackage)),
    [apiPath(`contents/CHANGELOG.md?ref=${BASE}`)]: contents(baseChangelog),
    [apiPath(`contents/CHANGELOG.md?ref=${HEAD}`)]: contents(headChangelog),
  };
}

type ContentsEntry = { encoding: "base64"; content: string };

const baselineEntries = entriesOf(buildBaseline());
const baseline = Object.fromEntries([...baselineEntries.entries()].map(([path, entry]) => [path, entry.ok ? entry.data : null]));

async function runBaseline(overrides: Overrides = {}): Promise<ReleaseCheckResult> {
  return await checkRelease({ pr: PR, head: HEAD, ciRun: CI_RUN, root }, mapReader(baselineEntries, overrides), rules, root);
}

const statusOf = (result: ReleaseCheckResult, number: number): string =>
  result.conditions.find(condition => condition.number === number)?.status ?? "missing";
const evidenceOf = (result: ReleaseCheckResult, number: number): string =>
  result.conditions.find(condition => condition.number === number)?.evidence ?? "";

describe("release check", () => {
  test("baseline release passes all eleven conditions and prints one line per condition", async () => {
    const result = await runBaseline();
    for (const condition of result.conditions) {
      expect(condition.status, `${condition.number}: ${condition.evidence}`).toBe("ok");
    }
    expect(result.ok).toBe(true);
    expect(result.conditions).toHaveLength(11);
    expect(result.conditions.map(condition => condition.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);

    const printed: string[] = [];
    const code = await runReleaseCheckCli(
      ["--pr", String(PR), "--head", HEAD, "--ci-run", CI_RUN],
      { reader: mapReader(baselineEntries), rules, root, print: line => printed.push(line), printError: line => printed.push(line) },
    );
    expect(code).toBe(0);
    expect(printed).toHaveLength(11);
    for (const line of printed) expect(line).toMatch(/^\d+\. (ok|NOT OK|UNKNOWN): /);
  });

  test("evidence lines name the run, comment/status ids, labs and shas a person needs", async () => {
    const result = await runBaseline();
    expect(evidenceOf(result, 1)).toContain(HEAD);
    expect(evidenceOf(result, 1)).toContain(BASE);
    expect(evidenceOf(result, 2)).toContain(BASE);
    expect(evidenceOf(result, 2)).toContain(HEAD);
    expect(evidenceOf(result, 3)).toContain(CI_RUN);
    expect(evidenceOf(result, 3)).toContain(HEAD);
    expect(evidenceOf(result, 4)).toContain("comment 10");
    expect(evidenceOf(result, 4)).toContain(HEAD);
    expect(evidenceOf(result, 5)).toContain("status 100");
    expect(evidenceOf(result, 5)).toContain(HEAD);
    expect(evidenceOf(result, 6)).toContain("xai (comment 11)");
    expect(evidenceOf(result, 6)).toContain("zhipu (comment 12)");
    expect(evidenceOf(result, 7)).toContain(HEAD);
    expect(evidenceOf(result, 7)).toContain("openai");
    expect(evidenceOf(result, 8)).toContain("3.23.15 -> 3.23.16");
    expect(evidenceOf(result, 8)).toContain(BASE);
    expect(evidenceOf(result, 8)).toContain(HEAD);
    expect(evidenceOf(result, 9)).toContain("full-ci, release");
    expect(evidenceOf(result, 10)).toContain(BASE);
    expect(evidenceOf(result, 10)).toContain(NEXT_HEAD);
    expect(evidenceOf(result, 11)).toContain("3.23.16");
    expect(evidenceOf(result, 11)).toContain(HEAD);
  });

  test("planted fault (1): closed, not mergeable, or wrong base/head turns condition 1 red; unknown mergeable is UNKNOWN", async () => {
    const closed = await runBaseline({ [apiPath(`pulls/${PR}`)]: { ...responseOf(baseline, `pulls/${PR}`), state: "closed" } });
    expect(statusOf(closed, 1)).toBe("NOT OK");
    expect(evidenceOf(closed, 1)).toContain("closed");

    const conflicting = await runBaseline({ [apiPath(`pulls/${PR}`)]: { ...responseOf(baseline, `pulls/${PR}`), mergeable: false, mergeable_state: "dirty" } });
    expect(statusOf(conflicting, 1)).toBe("NOT OK");
    expect(evidenceOf(conflicting, 1)).toContain("mergeable is false");

    const wrongHead = await runBaseline({ [apiPath(`pulls/${PR}`)]: { ...responseOf(baseline, `pulls/${PR}`), head: { ...responseOf(baseline, `pulls/${PR}`).head, sha: "4".repeat(40) } } });
    expect(statusOf(wrongHead, 1)).toBe("NOT OK");

    const unknown = await runBaseline({ [apiPath(`pulls/${PR}`)]: { ...responseOf(baseline, `pulls/${PR}`), mergeable: null } });
    expect(statusOf(unknown, 1)).toBe("UNKNOWN");
    expect(unknown.ok).toBe(false);
  });

  test("planted fault (2): behind main turns condition 2 red", async () => {
    const result = await runBaseline({
      [apiPath(`compare/main...${HEAD}`)]: { status: "behind", ahead_by: 0, behind_by: 2, total_commits: 0 },
    });
    expect(statusOf(result, 2)).toBe("NOT OK");
    expect(evidenceOf(result, 2)).toContain("2 commit(s) behind main");
  });

  test("planted fault (3): a failed, wrong-head or non-full CI run turns condition 3 red", async () => {
    const failed = await runBaseline({
      [apiPath(`actions/runs/${CI_RUN}`)]: { ...responseOf(baseline, `actions/runs/${CI_RUN}`), conclusion: "failure" },
    });
    expect(statusOf(failed, 3)).toBe("NOT OK");
    expect(evidenceOf(failed, 3)).toContain("conclusion is failure");

    const wrongHead = await runBaseline({
      [apiPath(`actions/runs/${CI_RUN}`)]: { ...responseOf(baseline, `actions/runs/${CI_RUN}`), head_sha: "4".repeat(40) },
    });
    expect(statusOf(wrongHead, 3)).toBe("NOT OK");
  });

  test("planted fault (4): gate log failures, a second log, a missing check or a foreign browser n/a turn condition 4 red", async () => {
    const comments = () => clone(responseOf(baseline, `issues/${PR}/comments?per_page=100&page=1`) as any[]);
    const gateBody = comments()[0].body as string;

    const failedRow = await runBaseline({
      [gqlCommentsKey()]: graphqlCommentsPayload(comments().map((comment, index) => index === 0
        ? { ...comment, body: gateBody.replace("| build | `bun run build` | pass | 1 |", "| build | `bun run build` | fail | 1 |") }
        : comment)),
    });
    expect(statusOf(failedRow, 4)).toBe("NOT OK");
    expect(evidenceOf(failedRow, 4)).toMatch(/failed row/);

    const duplicate = await runBaseline({
      [gqlCommentsKey()]: graphqlCommentsPayload([...comments(), { ...comments()[0], id: 99 }]),
    });
    expect(statusOf(duplicate, 4)).toBe("NOT OK");
    expect(evidenceOf(duplicate, 4)).toContain("2 trusted v1 gate logs");

    const untrusted = await runBaseline({
      [gqlCommentsKey()]: graphqlCommentsPayload(comments().map((comment, index) => index === 0
        ? { ...comment, author_association: "CONTRIBUTOR" }
        : comment)),
    });
    expect(statusOf(untrusted, 4)).toBe("NOT OK");
    expect(evidenceOf(untrusted, 4)).toContain("no trusted v1 gate log");

    const missingPick = await runBaseline({
      [gqlCommentsKey()]: graphqlCommentsPayload(comments().map((comment, index) => index === 0
        ? { ...comment, body: gateBody.split("\n").filter(line => !line.includes("`bun run build`")).join("\n") }
        : comment)),
    });
    expect(statusOf(missingPick, 4)).toBe("NOT OK");
    expect(evidenceOf(missingPick, 4)).toContain("missing guard-checks pick: bun run build");

    const otherRunNa = await runBaseline({
      [gqlCommentsKey()]: graphqlCommentsPayload(comments().map((comment, index) => index === 0
        ? { ...comment, body: gateBody.replace(/\| browser \| `([^`]+)` \| pass \| 1 \|/, "| browser | `$1` | n/a: covered by Full CI 99999999 | 1 |") }
        : comment)),
    });
    expect(statusOf(otherRunNa, 4)).toBe("NOT OK");
    expect(evidenceOf(otherRunNa, 4)).toMatch(/Full CI 99999999|n\/a/);

    const namedRunNa = await runBaseline({
      [gqlCommentsKey()]: graphqlCommentsPayload(comments().map((comment, index) => index === 0
        ? { ...comment, body: gateBody.replace(/\| browser \| `([^`]+)` \| pass \| 1 \|/, `| browser | \`$1\` | n/a: covered by Full CI ${CI_RUN} | 1 |`) }
        : comment)),
    });
    expect(statusOf(namedRunNa, 4), evidenceOf(namedRunNa, 4)).toBe("ok");
  });

  test("planted fault (5): merge-evidence failure or pending at head turns condition 5 red", async () => {
    const result = await runBaseline({
      [apiPath(`commits/${HEAD}/statuses?per_page=100&page=1`)]: [{
        id: 101,
        context: "merge-evidence",
        state: "failure",
        description: "waiting for 1 more cross-lab sign",
        created_at: "2026-12-28T08:03:00Z",
        updated_at: "2026-12-28T08:03:00Z",
      }],
    });
    expect(statusOf(result, 5)).toBe("NOT OK");
    expect(evidenceOf(result, 5)).toContain("is failure");
  });

  test("planted fault (6): one reviewer, wrong role, an author-lab or minimized approval turns condition 6 red", async () => {
    const comments = () => clone(responseOf(baseline, `issues/${PR}/comments?per_page=100&page=1`) as any[]);

    const testerRole = await runBaseline({
      [gqlCommentsKey()]: graphqlCommentsPayload(comments().map((comment, index) => index === 2
        ? { ...comment, body: `Approve at ${HEAD}\n\n**Agent:** GLM 5.3 · tester` }
        : comment)),
    });
    expect(statusOf(testerRole, 6)).toBe("NOT OK");
    expect(evidenceOf(testerRole, 6)).toContain("have 1 (xai (comment 11))");

    const authorLab = await runBaseline({
      [gqlCommentsKey()]: graphqlCommentsPayload(comments().map((comment, index) => index === 2
        ? { ...comment, body: `Approve at ${HEAD}\n\n**Agent:** GPT Sol 6.2 · reviewer` }
        : comment)),
    });
    expect(statusOf(authorLab, 6)).toBe("NOT OK");
    expect(evidenceOf(authorLab, 6)).toContain("have 1 (xai (comment 11))");

  });

  test("planted fault (7): a missing or unrecognized commit Agent trailer turns condition 7 red", async () => {
    const commits = () => clone(responseOf(baseline, `pulls/${PR}/commits?per_page=100&page=1`) as any[]);
    const missing = await runBaseline({
      [apiPath(`pulls/${PR}/commits?per_page=100&page=1`)]: commits().map(commit => ({
        ...commit,
        commit: { ...commit.commit, message: "release: bump material to 3.23.16" },
      })),
    });
    expect(statusOf(missing, 7)).toBe("NOT OK");
    expect(evidenceOf(missing, 7)).toContain("no terminal Agent trailer");

    const unknown = await runBaseline({
      [apiPath(`pulls/${PR}/commits?per_page=100&page=1`)]: commits().map(commit => ({
        ...commit,
        commit: { ...commit.commit, message: "release: bump material to 3.23.16\n\nAgent: Mystery 1 · builder" },
      })),
    });
    expect(statusOf(unknown, 7)).toBe("NOT OK");
    expect(evidenceOf(unknown, 7)).toContain("unrecognized Agent trailer");
  });

  test("planted fault (8): major, non-step version, or new API in a patch turns condition 8 red", async () => {
    const basePackage = JSON.parse(Buffer.from(responseOf(baseline, `contents/package.json?ref=${BASE}`).content, "base64").toString("utf8"));
    const headPackage = JSON.parse(Buffer.from(responseOf(baseline, `contents/package.json?ref=${HEAD}`).content, "base64").toString("utf8"));

    const major = await runBaseline({
      [apiPath(`contents/package.json?ref=${HEAD}`)]: contents(JSON.stringify({ ...headPackage, version: "4.0.0" })),
    });
    expect(statusOf(major, 8)).toBe("NOT OK");
    expect(evidenceOf(major, 8)).toContain("major");

    const skipped = await runBaseline({
      [apiPath(`contents/package.json?ref=${HEAD}`)]: contents(JSON.stringify({ ...headPackage, version: "3.23.18" })),
    });
    expect(statusOf(skipped, 8)).toBe("NOT OK");
    expect(evidenceOf(skipped, 8)).toContain("not +1 patch or +1 minor");

    const newApi = await runBaseline({
      [apiPath(`contents/package.json?ref=${HEAD}`)]: contents(JSON.stringify({
        ...headPackage,
        exports: { ...(headPackage.exports ?? {}), "./extra": "./dist/extra.js" },
      })),
    });
    expect(statusOf(newApi, 8)).toBe("NOT OK");
    expect(evidenceOf(newApi, 8)).toContain("package.json exports");
    expect(basePackage.version).toBe("3.23.15");
  });

  test("planted fault (9): a release/hold label turns condition 9 red", async () => {
    const result = await runBaseline({
      [apiPath(`pulls/${PR}`)]: {
        ...responseOf(baseline, `pulls/${PR}`),
        labels: [...responseOf(baseline, `pulls/${PR}`).labels, { name: "release/hold" }],
      },
    });
    expect(statusOf(result, 9)).toBe("NOT OK");
    expect(evidenceOf(result, 9)).toContain("release/hold");
  });

  test("planted fault (10): main not contained in next turns condition 10 red", async () => {
    const result = await runBaseline({
      [apiPath("compare/main...next")]: { status: "diverged", ahead_by: 2, behind_by: 3, total_commits: 2 },
    });
    expect(statusOf(result, 10)).toBe("NOT OK");
    expect(evidenceOf(result, 10)).toContain("behind_by 3");
  });

  test("planted fault (11): private names, tracker ids and host names in the changelog diff or notes turn condition 11 red", async () => {
    const headChangelog = Buffer.from(responseOf(baseline, `contents/CHANGELOG.md?ref=${HEAD}`).content, "base64").toString("utf8");
    for (const [term, label] of [["flo-12345", "tracker id"], ["Priam", "private name"], ["host-02", "host name"]] as const) {
      const result = await runBaseline({
        [apiPath(`contents/CHANGELOG.md?ref=${HEAD}`)]: contents(headChangelog.replace("- New fix. (#2333)", `- New fix with ${term}. (#2333)`)),
      });
      expect(statusOf(result, 11), term).toBe("NOT OK");
      expect(evidenceOf(result, 11), term).toContain(label);
    }
  });

  test("review point 1: a commit whose source cannot be named turns conditions 7 and 6 UNKNOWN, never ok", async () => {
    const uncarriedSource = await runBaseline({
      [apiPath(`commits/${HEAD}?per_page=100&page=1`)]: {
        sha: HEAD,
        files: [{ filename: "src/button.ts", status: "modified", additions: 1, deletions: 1, patch: "-a\n+b" }],
      },
    });
    expect(statusOf(uncarriedSource, 7)).toBe("UNKNOWN");
    expect(evidenceOf(uncarriedSource, 7)).toContain("author source cannot be named");
    expect(evidenceOf(uncarriedSource, 7)).toContain(HEAD);
    expect(statusOf(uncarriedSource, 6)).toBe("UNKNOWN");
  });

  test("review point 2: minimized gate logs, approvals and change-request reviews do not count", async () => {
    const comments = () => clone(responseOf(baseline, `issues/${PR}/comments?per_page=100&page=1`) as any[]);

    const minimizedLog = await runBaseline({
      [gqlCommentsKey()]: graphqlCommentsPayload(comments().map((comment, index) => index === 0
        ? { ...comment, isMinimized: true }
        : comment)),
    });
    expect(statusOf(minimizedLog, 4)).toBe("NOT OK");
    expect(evidenceOf(minimizedLog, 4)).toContain("no trusted v1 gate log");

    const minimizedApproval = await runBaseline({
      [gqlCommentsKey()]: graphqlCommentsPayload(comments().map((comment, index) => index === 2
        ? { ...comment, isMinimized: true }
        : comment)),
    });
    expect(statusOf(minimizedApproval, 6)).toBe("NOT OK");
    expect(evidenceOf(minimizedApproval, 6)).toContain("have 1 (xai (comment 11))");

    const changeReview = {
      id: 21,
      user: { login: "floor", type: "User" },
      author_association: "OWNER",
      state: "CHANGES_REQUESTED",
      commit_id: HEAD,
      submitted_at: "2026-12-28T08:03:00Z",
      body: "Changes requested\n\n**Agent:** Gemini Neon 4 · reviewer",
    };
    const activeChangeReview = await runBaseline({
      [gqlReviewsKey()]: graphqlReviewsPayload([changeReview]),
    });
    expect(statusOf(activeChangeReview, 6)).toBe("NOT OK");
    expect(evidenceOf(activeChangeReview, 6)).toContain("changes requested at head from google");

    const minimizedChangeReview = await runBaseline({
      [gqlReviewsKey()]: graphqlReviewsPayload([{ ...changeReview, isMinimized: true }]),
    });
    expect(statusOf(minimizedChangeReview, 6)).toBe("ok");
  });

  test("review point 3: a fast or docs-only CI run without every required job family turns condition 3 red", async () => {
    const fastRun = await runBaseline({
      [apiPath(`actions/runs/${CI_RUN}/jobs?per_page=100&page=1`)]: {
        total_count: 2,
        jobs: [
          { name: "build", conclusion: "success" },
          { name: "package", conclusion: "success" },
        ],
      },
    });
    expect(statusOf(fastRun, 3)).toBe("NOT OK");
    expect(evidenceOf(fastRun, 3)).toContain("not a full CI run");
    expect(evidenceOf(fastRun, 3)).toContain("browser: missing");
    expect(evidenceOf(fastRun, 3)).toContain("comparator: missing");

    const skippedBrowser = await runBaseline({
      [apiPath(`actions/runs/${CI_RUN}/jobs?per_page=100&page=1`)]: {
        total_count: 5,
        jobs: [
          { name: "build", conclusion: "success" },
          { name: "package", conclusion: "success" },
          { name: "browser (host-01)", conclusion: "skipped" },
          { name: "comparator (material-elements)", conclusion: "success" },
          { name: "ci-ok", conclusion: "success" },
        ],
      },
    });
    expect(statusOf(skippedBrowser, 3)).toBe("NOT OK");
    expect(evidenceOf(skippedBrowser, 3)).toContain("browser: skipped");
  });

  test("review point 4: compare history reads GitHub's object response with commits, using a recorded real answer", async () => {
    const base = "d0e39de553080c1f90630b489365dbf68093d65d";
    const head = "c0e050b5766ad22a25f8c8829df05427e6d9a592";
    const entries = new Map(Object.entries(recordedRaw.paths));
    const history = await readCompareHistoryForCheck(mapReader(entries), repo, base, head);
    expect(history, "recorded compare response is an object with commits").not.toBeNull();
    expect(history!.length).toBe(4);
    expect(history!.some(commit => commit.sha === head)).toBe(true);
  });

  test("failed reads, a missing run and cut-off lists are UNKNOWN, never ok", async () => {
    const readError = { error: "HTTP 503 Service Unavailable" };
    const pullReadFailed = await runBaseline({ [apiPath(`pulls/${PR}`)]: readError });
    expect(pullReadFailed.ok).toBe(false);
    expect(statusOf(pullReadFailed, 1)).toBe("UNKNOWN");

    const missingRun = await runBaseline({ [apiPath(`actions/runs/${CI_RUN}`)]: { error: "HTTP 404 Not Found" } });
    expect(missingRun.ok).toBe(false);
    expect(statusOf(missingRun, 3)).toBe("UNKNOWN");
    expect(evidenceOf(missingRun, 3)).toContain("could not be read");

    const statusPages: Overrides = {};
    for (let page = 1; page <= 20; page++) {
      statusPages[apiPath(`commits/${HEAD}/statuses?per_page=100&page=${page}`)] = Array.from({ length: 100 }, (_, index) => ({
        id: (page - 1) * 100 + index + 1,
        context: "other",
        state: "success",
        description: "filler",
        created_at: "2026-12-28T08:00:00Z",
        updated_at: "2026-12-28T08:00:00Z",
      }));
    }
    const statusesCutOff = await runBaseline(statusPages);
    expect(statusesCutOff.ok).toBe(false);
    expect(statusOf(statusesCutOff, 5)).toBe("UNKNOWN");
    expect(evidenceOf(statusesCutOff, 5)).toContain("cut off");

    const incompleteFiles = await runBaseline({
      [apiPath(`pulls/${PR}`)]: { ...responseOf(baseline, `pulls/${PR}`), changed_files: 3000 },
    });
    expect(incompleteFiles.ok).toBe(false);
    expect(statusOf(incompleteFiles, 4)).toBe("UNKNOWN");
    expect(statusOf(incompleteFiles, 8)).toBe("UNKNOWN");

    const incompleteCommits = await runBaseline({
      [apiPath(`pulls/${PR}`)]: { ...responseOf(baseline, `pulls/${PR}`), commits: 250 },
    });
    expect(incompleteCommits.ok).toBe(false);
    expect(statusOf(incompleteCommits, 7)).toBe("UNKNOWN");
  });

  test("argument parsing validates --pr, full --head, numeric --ci-run and the summary flags", () => {
    expect(parseReleaseCheckArgs(["--pr", "2370", "--head", HEAD, "--ci-run", CI_RUN])).toEqual({ pr: 2370, head: HEAD, ciRun: CI_RUN, summary: false });
    expect(parseReleaseCheckArgs(["--summary", "--pr", "2370", "--head", HEAD, "--ci-run", CI_RUN]).summary).toBe(true);
    expect(parseReleaseCheckArgs(["--dry-run", "--pr", "2370", "--head", HEAD, "--ci-run", CI_RUN]).summary).toBe(true);
    expect(() => parseReleaseCheckArgs(["--pr", "0", "--head", HEAD, "--ci-run", CI_RUN])).toThrow(/--pr/);
    expect(() => parseReleaseCheckArgs(["--pr", "2370", "--head", "abc", "--ci-run", CI_RUN])).toThrow(/--head/);
    expect(() => parseReleaseCheckArgs(["--pr", "2370", "--head", HEAD, "--ci-run", "12"])).toThrow(/--ci-run/);
    expect(() => parseReleaseCheckArgs(["--pr", "2370", "--head", HEAD, "--ci-run", CI_RUN, "--extra"])).toThrow(/unknown argument/);
  });

  test("--summary and --dry-run add only the 'N ok, N not ok, N unknown' line and ignore nothing", async () => {
    const printed: string[] = [];
    const code = await runReleaseCheckCli(
      ["--pr", String(PR), "--head", HEAD, "--ci-run", CI_RUN, "--summary"],
      { reader: mapReader(baselineEntries), rules, root, print: line => printed.push(line), printError: line => printed.push(line) },
    );
    expect(code).toBe(0);
    expect(printed).toHaveLength(12);
    expect(printed.at(-1)).toBe("11 ok, 0 not ok, 0 unknown");
    expect(printed.slice(0, 11).every(line => /^\d+\. ok: /.test(line))).toBe(true);
    expect(releaseCheckSummary(await runBaseline())).toBe("11 ok, 0 not ok, 0 unknown");

    const faultPrinted: string[] = [];
    const faultCode = await runReleaseCheckCli(
      ["--dry-run", "--pr", String(PR), "--head", HEAD, "--ci-run", CI_RUN],
      {
        reader: mapReader(baselineEntries, { [apiPath(`pulls/${PR}`)]: { ...responseOf(baseline, `pulls/${PR}`), state: "closed" } }),
        rules,
        root,
        print: line => faultPrinted.push(line),
        printError: line => faultPrinted.push(line),
      },
    );
    expect(faultCode).toBe(1);
    expect(faultPrinted).toHaveLength(12);
    expect(faultPrinted.at(-1)).toBe("10 ok, 1 not ok, 0 unknown");
  });
});

describe("recorded releases 3.23.12 to 3.23.16 (honest historical differences)", () => {
  const fixtureEntries = (() => {
    const entries = new Map<string, RecordedEntry>(Object.entries(recordedRaw.paths));
    for (const pr of [2323, 2325, 2342, 2347, 2370]) {
      const comments = entries.get(apiPath(`issues/${pr}/comments?per_page=100&page=1`));
      const reviews = entries.get(apiPath(`pulls/${pr}/reviews?per_page=100&page=1`));
      entries.set(gqlCommentsKey(pr), {
        ok: true,
        data: graphqlCommentsPayload(comments?.ok && Array.isArray(comments.data) ? comments.data : []),
      });
      entries.set(gqlReviewsKey(pr), {
        ok: true,
        data: graphqlReviewsPayload(reviews?.ok && Array.isArray(reviews.data) ? reviews.data : []),
      });
    }
    return entries;
  })();
  const releases = [
    { name: "3.23.12", pr: 2323, head: "e4e35b66ba23462985306f0d7ecf0154421955f6", ciRun: "52035629335", version: "3.23.11 -> 3.23.12" },
    { name: "3.23.13", pr: 2325, head: "b152de3c84408b5f4bc4b2f0226280ce645e360a", ciRun: "52079840766", version: "3.23.12 -> 3.23.13" },
    { name: "3.23.14", pr: 2342, head: "8bd2903fb89757d6f129e957c93126813018973d", ciRun: "52111172657", version: "3.23.13 -> 3.23.14" },
    { name: "3.23.15", pr: 2347, head: "74a28ed12668f9857074fcb05004c794343d3e6b", ciRun: "52151959405", version: "3.23.14 -> 3.23.15" },
    { name: "3.23.16", pr: 2370, head: "c0e050b5766ad22a25f8c8829df05427e6d9a592", ciRun: "52255832853", version: "3.23.15 -> 3.23.16" },
  ];
  const expected: Record<string, { statuses: CheckStatus[]; differences: string[] }> = {
    "3.23.12": {
      statuses: ["NOT OK", "NOT OK", "ok", "NOT OK", "ok", "NOT OK", "UNKNOWN", "ok", "ok", "ok", "ok"],
      differences: ["closed PR", "behind today's main", "older gate log lacks current selected checks", "first approval uses · tester, not · reviewer", "author source cannot be named"],
    },
    "3.23.13": {
      statuses: ["NOT OK", "NOT OK", "ok", "NOT OK", "ok", "NOT OK", "UNKNOWN", "ok", "ok", "ok", "ok"],
      differences: ["closed PR", "behind today's main", "older gate log lacks current selected checks", "first approval uses · tester, not · reviewer", "author source cannot be named"],
    },
    "3.23.14": {
      statuses: ["NOT OK", "NOT OK", "ok", "NOT OK", "ok", "UNKNOWN", "UNKNOWN", "ok", "ok", "ok", "ok"],
      differences: ["closed PR", "behind today's main", "older gate log lacks current selected checks", "author source cannot be named"],
    },
    "3.23.15": {
      statuses: ["NOT OK", "NOT OK", "ok", "NOT OK", "ok", "ok", "ok", "ok", "ok", "ok", "ok"],
      differences: ["closed PR", "behind today's main", "older gate log lacks current selected checks", "carried PR #2346 authors included"],
    },
    "3.23.16": {
      statuses: ["NOT OK", "NOT OK", "ok", "NOT OK", "ok", "ok", "ok", "ok", "ok", "ok", "ok"],
      differences: ["closed PR", "behind today's main by its merge commit", "older gate log lacks current selected checks", "carried PR #2353 authors included"],
    },
  };

  test.each(releases)("$name recorded data reports each condition honestly", async release => {
    const result = await checkRelease({ pr: release.pr, head: release.head, ciRun: release.ciRun, root }, mapReader(fixtureEntries), rules, root);
    expect(result.conditions.map(condition => condition.status)).toEqual(expected[release.name]!.statuses);
    expect(statusOf(result, 1)).toBe("NOT OK");
    expect(evidenceOf(result, 1)).toContain("closed");
    expect(evidenceOf(result, 2)).toContain("behind main");
    expect(statusOf(result, 3)).toBe("ok");
    expect(statusOf(result, 4)).toBe("NOT OK");
    expect(evidenceOf(result, 4)).toContain("missing guard-checks pick");
    expect(statusOf(result, 5)).toBe("ok");
    expect(statusOf(result, 8)).toBe("ok");
    expect(evidenceOf(result, 8)).toContain(release.version);
    expect(statusOf(result, 9)).toBe("ok");
    expect(statusOf(result, 10)).toBe("ok");
    expect(statusOf(result, 11)).toBe("ok");
    if (release.name === "3.23.12" || release.name === "3.23.13") {
      // These old approvals end in "· tester", not "· reviewer"; only Grok is a reviewer lab.
      expect(statusOf(result, 6)).toBe("NOT OK");
      expect(evidenceOf(result, 6)).toContain("have 1 (xai (comment ");
      expect(evidenceOf(result, 2)).toContain(release.name === "3.23.12" ? "80 commit(s) behind main" : "31 commit(s) behind main");
      expect(statusOf(result, 7)).toBe("UNKNOWN");
      expect(evidenceOf(result, 7)).toContain("author source cannot be named");
      expect(evidenceOf(result, 7)).toMatch(/commit [0-9a-f]{40}:/);
    } else if (release.name === "3.23.14") {
      expect(statusOf(result, 6)).toBe("UNKNOWN");
      expect(statusOf(result, 7)).toBe("UNKNOWN");
      expect(evidenceOf(result, 7)).toContain("author source cannot be named");
      expect(evidenceOf(result, 7)).toMatch(/commit [0-9a-f]{40}:/);
    } else {
      expect(statusOf(result, 6)).toBe("ok");
      expect(statusOf(result, 7)).toBe("ok");
    }
  });

  test("3.23.15 and 3.23.16 include carried pull request author labs and exclude them from reviewer labs", async () => {
    const r15 = await checkRelease({ pr: 2347, head: releases[3]!.head, ciRun: releases[3]!.ciRun, root }, mapReader(fixtureEntries), rules, root);
    expect(evidenceOf(r15, 7)).toContain("carried PRs #2346 head ");
    expect(evidenceOf(r15, 6)).toContain("deepseek (comment ");
    expect(evidenceOf(r15, 6)).toContain("xai (comment ");

    const r16 = await checkRelease({ pr: 2370, head: releases[4]!.head, ciRun: releases[4]!.ciRun, root }, mapReader(fixtureEntries), rules, root);
    expect(evidenceOf(r16, 7)).toContain("carried PRs #2353 head ");
    expect(evidenceOf(r16, 7)).toContain("deepseek, google, openai");
    expect(evidenceOf(r16, 6)).toContain("xai (comment ");
    expect(evidenceOf(r16, 6)).toContain("zhipu (comment ");
  });
});
