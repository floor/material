// Run a shard using the original group order, arguments and eight-minute deadline.
import { cp, mkdir, rename, rm } from "node:fs/promises";
import type { Group } from "./ci-checks";
import { RetryableRunnerError, runnerRetryBudget, screenshotFailureExit, withRunnerRetry } from "./ci-retry";

const evidence = "build/ci-browser-evidence";

async function runBrowserGroup(group: Group) {
  const args = group.args?.split(/\s+/).filter(Boolean) ?? [];
  for (const script of group.checks) {
    console.log(`::group::${group.group} / ${script}`);
    const started = performance.now();
    try {
      await withRunnerRetry(runnerRetryBudget, async attempt => {
        const result = Bun.spawnSync(["bun", "run", script, ...args], {
          stdout: "inherit", stderr: "inherit", stdin: "inherit",
          env: { ...process.env, CI_SCREENSHOT_RETRY: "1" },
        });
        if (result.exitCode === 0) return;
        if (result.exitCode === screenshotFailureExit && script === "tooltip:check") {
          if (attempt === 1) {
            await cp("analysis", `${evidence}/${group.group}/first-attempt`, { recursive: true });
            await rm("analysis/tooltip-colours", { recursive: true, force: true });
          }
          throw new RetryableRunnerError("Page.captureScreenshot", `${script} exited ${result.exitCode}`);
        }
        throw new Error(`${script} exited ${result.exitCode}`);
      });
    } finally {
      console.log("::endgroup::");
      console.log(`${script}: finished in ${((performance.now() - started) / 1000).toFixed(1)}s`);
    }
  }
}

async function runShard(groups: Group[]) {
  let failed = false;
  for (const group of groups) {
    await mkdir("analysis", { recursive: true });
    const child = Bun.spawnSync(["timeout", "--kill-after=15s", "8m", "bun", import.meta.path, JSON.stringify(group)], {
      stdout: "inherit", stderr: "inherit", stdin: "inherit",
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
