// Run a shard with one eight-minute deadline per group.
import { cp, mkdir, rename, rm } from "node:fs/promises";
import { browserSpecs } from "./browser-check-command";
import type { Group } from "./ci-checks";
import { RetryableRunnerError, runnerRetryBudget, screenshotFailureExit, withRunnerRetry } from "./ci-retry";

const evidence = "build/ci-browser-evidence";

type GroupStep = { checks: string[]; files?: string[] };

export function browserGroupSteps(group: Group, scripts: Readonly<Record<string, string>>): GroupStep[] {
  const steps: GroupStep[] = [];
  for (const check of group.checks) {
    // Arguments, lifecycle hooks and screenshot retries stay with the package command.
    const specs = group.args?.trim() || check === "tooltip:check" || `pre${check}` in scripts || `post${check}` in scripts
      ? undefined
      : browserSpecs(check, `bun run ${check}`, scripts[check]);
    // The Svelte SSR check installs a process-global renderer that other specs must not inherit.
    if (!specs || specs.some(spec => spec.grep || spec.project || spec.file.startsWith("browser-checks/on-demand/") ||
      spec.file === "browser-checks/svelte-ssr.pw.ts") ||
        new Set(specs.map(spec => spec.file)).size !== specs.length) {
      steps.push({ checks: [check] });
      continue;
    }

    const files = specs.map(spec => spec.file);
    const previous = steps.at(-1);
    const previousFiles = previous?.files;
    // A Playwright run selects a file once. Keep deliberate repeats separate.
    if (previous && previousFiles && !files.some(file => previousFiles.includes(file))) {
      previous.checks.push(check);
      previousFiles.push(...files);
    } else {
      steps.push({ checks: [check], files });
    }
  }
  return steps;
}

async function runBrowserGroup(group: Group) {
  const args = group.args?.split(/\s+/).filter(Boolean) ?? [];
  const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
  for (const step of browserGroupSteps(group, scripts)) {
    const files = (step.files?.length ?? 0) > 1 ? step.files : undefined;
    const label = step.checks.join(", ");
    const command = files
      ? ["bunx", "--bun", "playwright", "test", ...files]
      : ["bun", "run", step.checks[0]!, ...args];
    console.log(`::group::${group.group} / ${label}`);
    const started = performance.now();
    try {
      await withRunnerRetry(runnerRetryBudget, async attempt => {
        const result = Bun.spawnSync(command, {
          stdout: "inherit", stderr: "inherit",
          env: { ...process.env, CI_SCREENSHOT_RETRY: "1", MTRL_PW_CHAIN: files && JSON.stringify(files) },
        });
        if (result.exitCode === 0) return;
        if (result.exitCode === screenshotFailureExit && label === "tooltip:check") {
          if (attempt === 1) {
            await cp("analysis", `${evidence}/${group.group}/first-attempt`, { recursive: true });
            await rm("analysis/tooltip-colours", { recursive: true, force: true });
          }
          throw new RetryableRunnerError("Page.captureScreenshot", `${label} exited ${result.exitCode}`);
        }
        throw new Error(`${label} exited ${result.exitCode}`);
      });
    } finally {
      console.log("::endgroup::");
      console.log(`${label}: finished in ${((performance.now() - started) / 1000).toFixed(1)}s`);
    }
  }
}

async function runShard(groups: Group[]) {
  let failed = false;
  for (const group of groups) {
    await mkdir("analysis", { recursive: true });
    const child = Bun.spawnSync(["timeout", "--kill-after=15s", "8m", "bun", import.meta.path, JSON.stringify(group)], {
      stdout: "inherit", stderr: "inherit",
    });
    if (child.exitCode !== 0) {
      console.error(`::error::${group.group} failed (exit ${child.exitCode})`);
      failed = true;
    }
    await mkdir(`${evidence}/${group.group}`, { recursive: true });
    await rename("analysis", `${evidence}/${group.group}/analysis`);
    // Keep the original artifact layout for the isolated special jobs.
    if (groups.length === 1) {
      await cp(`${evidence}/${group.group}/analysis`, "analysis", { recursive: true });
    }
  }
  if (failed) process.exitCode = 1;
}

if (import.meta.main) {
  const input = JSON.parse(process.argv[2]) as Group[] | Group;
  if (Array.isArray(input)) await runShard(input);
  else await runBrowserGroup(input);
}
