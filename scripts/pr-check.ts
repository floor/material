#!/usr/bin/env bun
// scripts/pr-check.ts
//
// Runs the pre-push verification list in fail-fast order, printing the head
// commit and working-tree cleanliness at the start and the end together with
// each executed step's exit code.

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

export interface TreeState {
  commit: string;
  clean: boolean;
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
  mergeBase: string;
  light: boolean;
  steps: StepRecord[];
  failedStep?: string;
  output: string;
}

export interface PrCheckOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  light?: boolean;
  steps?: readonly PrCheckStep[];
  readTree?: (cwd: string) => Promise<TreeState>;
  resolveBase?: (cwd: string, env: Record<string, string | undefined>) => Promise<string>;
  runStep?: (step: PrCheckStep, options: { cwd: string; env: Record<string, string | undefined> }) => Promise<StepExecutionResult>;
  onOutput?: (chunk: string) => void;
}

export const stepsFor = (options: { light?: boolean; steps?: readonly PrCheckStep[] } = {}): PrCheckStep[] => {
  const all = options.steps ?? PR_CHECK_STEPS;
  return options.light ? all.filter((step) => step.light) : [...all];
};

const runGit = async (args: string[], cwd: string): Promise<{ code: number; stdout: string }> => {
  const child = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return { code, stdout: stdout.trim() };
};

export const readTreeState = async (cwd = process.cwd()): Promise<TreeState> => {
  const [head, status] = await Promise.all([
    runGit(["rev-parse", "HEAD"], cwd),
    runGit(["status", "--porcelain"], cwd),
  ]);
  if (head.code !== 0 || !head.stdout) {
    throw new Error(`pr:check: cannot read HEAD commit in ${cwd}`);
  }
  return {
    commit: head.stdout,
    clean: status.code === 0 && status.stdout.length === 0,
  };
};

export const resolveMergeBase = async (
  cwd = process.cwd(),
  env: Record<string, string | undefined> = process.env,
): Promise<string> => {
  const candidates = [
    env.CHANGELOG_BASE,
    env.CHANGELOG_BASE_REF ? `origin/${env.CHANGELOG_BASE_REF}` : undefined,
    "origin/main",
    "main",
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const target of candidates) {
    const res = await runGit(["merge-base", "HEAD", target], cwd);
    if (res.code === 0 && res.stdout) return res.stdout;
  }
  if (env.CHANGELOG_BASE) return env.CHANGELOG_BASE;
  const head = await runGit(["rev-parse", "HEAD"], cwd);
  return head.stdout || "HEAD";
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

export const runPrCheck = async (options: PrCheckOptions = {}): Promise<PrCheckResult> => {
  const cwd = options.cwd ?? process.cwd();
  const baseEnv: Record<string, string | undefined> = { ...process.env, ...options.env };
  const light = Boolean(options.light);
  const readTree = options.readTree ?? readTreeState;
  const resolveBase = options.resolveBase ?? resolveMergeBase;
  const executeStep = options.runStep ?? defaultRunStep;
  const lines: string[] = [];
  const emit = (text: string): void => {
    lines.push(text);
    options.onOutput?.(text);
  };

  const start = await readTree(cwd);
  const mergeBase = await resolveBase(cwd, baseEnv);
  const selected = stepsFor({ light, steps: options.steps });

  emit(`pr:check start: ${formatTree(start)}${light ? " --light" : ""} (CHANGELOG_BASE=${mergeBase})\n`);

  const records: StepRecord[] = [];
  let failedStep: string | undefined;
  let exitCode = 0;

  for (const step of selected) {
    const stepEnv = step.withChangelogBase
      ? { ...baseEnv, CHANGELOG_BASE: mergeBase }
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

  const end = await readTree(cwd);
  const summary = records.map((record) => `${record.name}=${record.exitCode}`).join(", ");
  const verdict = failedStep
    ? `FAIL at ${failedStep} (exit ${exitCode})`
    : "PASS (exit 0)";
  emit(`pr:check end: ${verdict} ${formatTree(end)} [${summary}]\n`);

  return {
    exitCode,
    start,
    end,
    mergeBase,
    light,
    steps: records,
    failedStep,
    output: lines.join(""),
  };
};

if (import.meta.main) {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== "--light");
  if (unknown.length > 0) {
    console.error(`pr:check: unknown argument(s): ${unknown.join(" ")}`);
    process.exit(1);
  }
  const result = await runPrCheck({
    light: args.includes("--light"),
    onOutput: (chunk) => process.stdout.write(chunk),
  });
  process.exit(result.exitCode);
}
