#!/usr/bin/env bun
// scripts/pr-check.ts
//
// Runs the pre-push verification list in fail-fast order, printing the head
// commit, the merge-base commit and its date, and working-tree cleanliness at
// the start and the end together with each executed step's exit code.

export interface PrCheckStep {
  name: string;
  command: string[];
  /** Included when `--light` is passed for docs-only diffs. */
  light?: boolean;
  /** Sets `CHANGELOG_BASE` from the merge base with the target branch. */
  withChangelogBase?: boolean;
}

export const PR_CHECK_STEPS: readonly PrCheckStep[] = [
  { name: "ts:check", command: ["bun", "run", "ts:check"] },
  { name: "lint", command: ["bun", "run", "lint"] },
  { name: "tooling:check", command: ["bun", "run", "tooling:check"] },
  { name: "test:types", command: ["bun", "run", "test:types"] },
  { name: "ids:check", command: ["bun", "run", "ids:check"], light: true },
  { name: "public-names:check", command: ["bun", "run", "public-names:check"], light: true },
  { name: "readme:check", command: ["bun", "run", "readme:check"], light: true },
  { name: "changelog:check", command: ["bun", "run", "changelog:check"], light: true, withChangelogBase: true },
  { name: "pins:check", command: ["bun", "run", "pins:check"] },
  { name: "bun test test/styles test/build", command: ["bun", "test", "test/styles", "test/build"] },
  { name: "bun test", command: ["bun", "test"] },
];

export const DEFAULT_TARGET_REF = "origin/main";
export const ALLOWED_TARGET_REFS: ReadonlySet<string> = new Set([
  "origin/main",
  "origin/next",
  "refs/remotes/origin/main",
  "refs/remotes/origin/next",
]);
export const MAX_BASE_AGE_SECONDS = 30 * 24 * 60 * 60;

export interface TreeState {
  commit: string;
  clean: boolean;
}

export interface BaseInfo {
  sha: string;
  date: string;
}

export interface StepExecutionResult {
  code: number;
  output: string;
}

export interface StepRecord {
  name: string;
  exitCode: number;
}

export interface PrCheckResult {
  exitCode: number;
  start: TreeState;
  end: TreeState;
  targetRef: string;
  mergeBase?: string;
  baseDate?: string;
  light: boolean;
  steps: StepRecord[];
  failedStep?: string;
  failureReason?: string;
  output: string;
}

export interface PrCheckOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  base?: string;
  light?: boolean;
  steps?: readonly PrCheckStep[];
  readTree?: (cwd: string) => Promise<TreeState>;
  resolveBase?: (cwd: string, targetRef: string, env: Record<string, string | undefined>) => Promise<string | BaseInfo>;
  readChangedPaths?: (cwd: string, mergeBase: string) => Promise<string[]>;
  runStep?: (step: PrCheckStep, options: { cwd: string; env: Record<string, string | undefined> }) => Promise<StepExecutionResult>;
  onOutput?: (chunk: string) => void;
}

export const stepsFor = (options: { light?: boolean; steps?: readonly PrCheckStep[] } = {}): PrCheckStep[] => {
  const all = options.steps ?? PR_CHECK_STEPS;
  return options.light ? all.filter((step) => step.light) : [...all];
};

export const isDocPath = (path: string): boolean =>
  path.endsWith(".md") || path === "LICENSE" || path === "NOTICE";

const runGit = async (args: string[], cwd: string): Promise<{ code: number; stdout: string; stderr: string }> => {
  const child = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout: stdout.trim(), stderr: stderr.trim() };
};

export const readTreeState = async (cwd = process.cwd()): Promise<TreeState> => {
  const [head, status] = await Promise.all([
    runGit(["rev-parse", "--verify", "HEAD^{commit}"], cwd),
    runGit(["status", "--porcelain", "--untracked-files=all"], cwd),
  ]);
  if (head.code !== 0 || !head.stdout) {
    throw new Error(`pr:check: cannot read HEAD commit in ${cwd}`);
  }
  return {
    commit: head.stdout,
    clean: status.code === 0 && status.stdout.length === 0,
  };
};

const shortBranchName = (ref: string): string =>
  ref.replace(/^refs\/remotes\/origin\/|^refs\/heads\/|^origin\//, "");

const remoteSpec = (ref: string): { remote: string; branch: string } | undefined => {
  const remotesMatch = /^refs\/remotes\/([^/]+)\/(.+)$/.exec(ref);
  if (remotesMatch) return { remote: remotesMatch[1]!, branch: remotesMatch[2]! };
  const slashMatch = /^(origin)\/(.+)$/.exec(ref);
  if (slashMatch) return { remote: slashMatch[1]!, branch: slashMatch[2]! };
  return undefined;
};

const isForbiddenHeadTarget = (ref: string): boolean => {
  const trimmed = ref.trim();
  return !trimmed || trimmed === "@" || /^HEAD(?:[~^:].*)?$/i.test(trimmed);
};

export const resolveMergeBaseInfo = async (
  cwd = process.cwd(),
  targetRef = DEFAULT_TARGET_REF,
  env: Record<string, string | undefined> = process.env,
): Promise<BaseInfo> => {
  if (isForbiddenHeadTarget(targetRef)) {
    throw new Error(`target ref '${targetRef}' may not be HEAD`);
  }
  if (!ALLOWED_TARGET_REFS.has(targetRef)) {
    throw new Error(`target ref '${targetRef}' is not an allowed destination ref (expected origin/main or origin/next)`);
  }
  if (env.CHANGELOG_BASE_REF !== undefined && env.CHANGELOG_BASE_REF.trim() !== "") {
    if (isForbiddenHeadTarget(env.CHANGELOG_BASE_REF)) {
      throw new Error(`CHANGELOG_BASE_REF '${env.CHANGELOG_BASE_REF}' may not be HEAD`);
    }
    if (shortBranchName(env.CHANGELOG_BASE_REF) !== shortBranchName(targetRef)) {
      throw new Error(
        `CHANGELOG_BASE_REF '${env.CHANGELOG_BASE_REF}' does not match target ref '${targetRef}'`,
      );
    }
  }
  if (env.CHANGELOG_BASE !== undefined && env.CHANGELOG_BASE.trim() !== "") {
    const explicitCommit = await runGit(["rev-parse", "--verify", "--quiet", `${env.CHANGELOG_BASE}^{commit}`], cwd);
    if (explicitCommit.code !== 0 || !explicitCommit.stdout) {
      throw new Error(`CHANGELOG_BASE '${env.CHANGELOG_BASE}' cannot be resolved to a commit`);
    }
  }

  const headCommit = await runGit(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], cwd);
  if (headCommit.code !== 0 || !headCommit.stdout) {
    throw new Error(`cannot resolve HEAD commit in ${cwd}`);
  }

  const remote = remoteSpec(targetRef);
  if (remote) {
    const remoteUrl = await runGit(["remote", "get-url", remote.remote], cwd);
    if (remoteUrl.code === 0 && remoteUrl.stdout) {
      const fetchRes = await runGit(
        ["fetch", "--quiet", remote.remote, `+refs/heads/${remote.branch}:refs/remotes/${remote.remote}/${remote.branch}`],
        cwd,
      );
      if (fetchRes.code !== 0) {
        throw new Error(
          `target ref '${targetRef}' cannot be fetched from ${remote.remote}: ${fetchRes.stderr || "fetch failed"}`,
        );
      }
    }
  }

  const targetCommit = await runGit(["rev-parse", "--verify", "--quiet", `${targetRef}^{commit}`], cwd);
  if (targetCommit.code !== 0 || !targetCommit.stdout) {
    throw new Error(`target ref '${targetRef}' cannot be resolved to a commit`);
  }
  if (targetCommit.stdout === headCommit.stdout) {
    throw new Error(`target ref '${targetRef}' resolves to HEAD (${headCommit.stdout})`);
  }

  const mergeBase = await runGit(["merge-base", "HEAD", targetCommit.stdout], cwd);
  if (mergeBase.code !== 0 || !mergeBase.stdout) {
    throw new Error(`cannot compute merge base between HEAD and '${targetRef}'`);
  }
  if (mergeBase.stdout === headCommit.stdout) {
    throw new Error(`merge base with '${targetRef}' is HEAD (${headCommit.stdout}); HEAD has no commits ahead of '${targetRef}'`);
  }

  const ancestor = await runGit(["merge-base", "--is-ancestor", mergeBase.stdout, "HEAD"], cwd);
  if (ancestor.code !== 0) {
    throw new Error(`merge base ${mergeBase.stdout} is not an ancestor of HEAD`);
  }

  const [baseMeta, headMeta] = await Promise.all([
    runGit(["show", "-s", "--format=%ct%n%cI", mergeBase.stdout], cwd),
    runGit(["show", "-s", "--format=%ct%n%cI", "HEAD"], cwd),
  ]);
  if (baseMeta.code !== 0 || headMeta.code !== 0) {
    throw new Error(`cannot read commit dates for ${mergeBase.stdout} and HEAD`);
  }
  const [baseEpochRaw, baseDateRaw] = baseMeta.stdout.split(/\r?\n/);
  const [headEpochRaw, headDateRaw] = headMeta.stdout.split(/\r?\n/);
  const baseEpoch = Number(baseEpochRaw);
  const headEpoch = Number(headEpochRaw);
  const baseDate = (baseDateRaw ?? "").trim();
  const headDate = (headDateRaw ?? "").trim();
  if (!Number.isFinite(baseEpoch) || !Number.isFinite(headEpoch) || !baseDate) {
    throw new Error(`invalid commit timestamp for ${mergeBase.stdout}`);
  }
  if (headEpoch - baseEpoch > MAX_BASE_AGE_SECONDS) {
    throw new Error(
      `merge base ${mergeBase.stdout} (${baseDate}) is not an ancestor within the last 30 days of HEAD (${headDate})`,
    );
  }

  return { sha: mergeBase.stdout, date: baseDate };
};

export const resolveMergeBase = async (
  cwd = process.cwd(),
  targetRef = DEFAULT_TARGET_REF,
  env: Record<string, string | undefined> = process.env,
): Promise<string> => (await resolveMergeBaseInfo(cwd, targetRef, env)).sha;

export const parseChangedPaths = (raw: string): string[] => {
  const fields = raw.split("\0");
  if (fields.at(-1) === "") fields.pop();
  const paths = new Set<string>();
  for (let i = 0; i < fields.length; ) {
    const status = fields[i++]!;
    const path = fields[i++];
    if (!path) throw new Error(`unexpected git diff output near '${status}'`);
    paths.add(path);
    if (status.startsWith("R") || status.startsWith("C")) {
      const nextPath = fields[i++];
      if (!nextPath) throw new Error(`missing destination path for '${status} ${path}'`);
      paths.add(nextPath);
    }
  }
  return [...paths].sort();
};

export const readChangedPathsFromGit = async (cwd: string, mergeBase: string): Promise<string[]> => {
  const child = Bun.spawn(["git", "diff", "--name-status", "-z", mergeBase, "HEAD"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) {
    throw new Error(`git diff against ${mergeBase} failed: ${stderr.trim()}`);
  }
  return parseChangedPaths(stdout);
};

export const defaultRunStep = async (
  step: PrCheckStep,
  options: { cwd: string; env: Record<string, string | undefined> },
): Promise<StepExecutionResult> => {
  const child = Bun.spawn(step.command, {
    cwd: options.cwd,
    env: options.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const combined = `${stdout}${stderr}`;
  return { code, output: combined };
};

const formatTree = (state: TreeState): string => `commit ${state.commit} (tree: ${state.clean ? "clean" : "dirty"})`;

export const parseCliArgs = (args: readonly string[]): { light: boolean; base: string } => {
  let light = false;
  let base = DEFAULT_TARGET_REF;
  let sawBase = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--light") {
      light = true;
      continue;
    }
    if (arg === "--base") {
      const value = args[++i];
      if (!value || value.startsWith("-")) {
        throw new Error("--base requires a target ref (e.g. --base origin/next)");
      }
      if (sawBase && base !== value) {
        throw new Error(`conflicting --base arguments: '${base}' and '${value}'`);
      }
      base = value;
      sawBase = true;
      continue;
    }
    if (arg.startsWith("--base=")) {
      const value = arg.slice("--base=".length);
      if (!value) {
        throw new Error("--base requires a target ref (e.g. --base=origin/next)");
      }
      if (sawBase && base !== value) {
        throw new Error(`conflicting --base arguments: '${base}' and '${value}'`);
      }
      base = value;
      sawBase = true;
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  return { light, base };
};

export const runPrCheck = async (options: PrCheckOptions = {}): Promise<PrCheckResult> => {
  const cwd = options.cwd ?? process.cwd();
  const baseEnv: Record<string, string | undefined> = { ...process.env, ...options.env };
  const light = Boolean(options.light);
  const targetRef = options.base ?? DEFAULT_TARGET_REF;
  const readTree = options.readTree ?? readTreeState;
  const resolveBase = options.resolveBase ?? resolveMergeBaseInfo;
  const readChangedPaths = options.readChangedPaths ?? readChangedPathsFromGit;
  const executeStep = options.runStep ?? defaultRunStep;
  const lines: string[] = [];
  const emit = (text: string): void => {
    lines.push(text);
    options.onOutput?.(text);
  };

  const start = await readTree(cwd);
  let mergeBase: string | undefined;
  let baseDate: string | undefined;
  let preflightFailure: string | undefined;

  if (!start.clean) {
    preflightFailure = "working tree is dirty";
  } else {
    try {
      const resolved = await resolveBase(cwd, targetRef, baseEnv);
      if (typeof resolved === "string") {
        mergeBase = resolved;
      } else {
        mergeBase = resolved.sha;
        baseDate = resolved.date;
      }
    } catch (error) {
      preflightFailure = error instanceof Error ? error.message : String(error);
    }
  }

  if (!preflightFailure && light && mergeBase) {
    try {
      const changed = await readChangedPaths(cwd, mergeBase);
      const nonDocs = changed.filter((path) => !isDocPath(path));
      if (nonDocs.length > 0) {
        preflightFailure = `--light requires a docs-only diff; found non-doc path(s): ${nonDocs.join(", ")}`;
      }
    } catch (error) {
      preflightFailure = error instanceof Error ? error.message : String(error);
    }
  }

  const dateSuffix = baseDate ? `, base_date=${baseDate}` : "";
  const baseNote = mergeBase
    ? ` (target=${targetRef}, CHANGELOG_BASE=${mergeBase}${dateSuffix})`
    : ` (target=${targetRef})`;
  emit(`pr:check start: ${formatTree(start)}${light ? " --light" : ""}${baseNote}\n`);

  const records: StepRecord[] = [];
  let failedStep: string | undefined;
  let failureReason = preflightFailure;
  let exitCode = preflightFailure ? 1 : 0;

  if (!preflightFailure && mergeBase) {
    const selected = stepsFor({ light, steps: options.steps });
    const targetBranch = shortBranchName(targetRef);
    const branchRes = await runGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
    const currentBranch = branchRes.code === 0 && branchRes.stdout ? branchRes.stdout : "HEAD";
    for (const step of selected) {
      const stepEnv = step.withChangelogBase
        ? {
            ...baseEnv,
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_HEAD_REF: currentBranch,
            CHANGELOG_BASE: mergeBase,
            CHANGELOG_BASE_REF: targetBranch,
            CHANGELOG_HEAD: start.commit,
          }
        : baseEnv;
      const { code, output } = await executeStep(step, { cwd, env: stepEnv });
      if (output) {
        emit(output.endsWith("\n") ? output : `${output}\n`);
      }
      emit(`pr:check step: ${step.name} (exit ${code})\n`);
      records.push({ name: step.name, exitCode: code });
      if (code !== 0) {
        failedStep = step.name;
        exitCode = code;
        break;
      }
    }
  } else if (preflightFailure) {
    emit(`pr:check error: ${preflightFailure}\n`);
  }

  const end = await readTree(cwd);
  if (exitCode === 0) {
    if (end.commit !== start.commit) {
      exitCode = 1;
      failureReason = `HEAD moved during run from ${start.commit} to ${end.commit}`;
      emit(`pr:check error: ${failureReason}\n`);
    } else if (!end.clean) {
      exitCode = 1;
      failureReason = "working tree is dirty";
      emit(`pr:check error: ${failureReason}\n`);
    }
  }

  const summary = records.map((record) => `${record.name}=${record.exitCode}`).join(", ");
  const verdict = failedStep
    ? `FAIL at ${failedStep} (exit ${exitCode})`
    : failureReason
      ? `FAIL (${failureReason}) (exit ${exitCode})`
      : "PASS (exit 0)";
  emit(`pr:check end: ${verdict} ${formatTree(end)} [${summary}]\n`);

  return {
    exitCode,
    start,
    end,
    targetRef,
    mergeBase,
    baseDate,
    light,
    steps: records,
    failedStep,
    failureReason,
    output: lines.join(""),
  };
};

if (import.meta.main) {
  let parsed: { light: boolean; base: string };
  try {
    parsed = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`pr:check: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  const result = await runPrCheck({
    light: parsed.light,
    base: parsed.base,
    onOutput: (chunk) => process.stdout.write(chunk),
  });
  process.exit(result.exitCode);
}
