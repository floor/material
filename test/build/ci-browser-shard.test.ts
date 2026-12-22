import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import RequireTestReporter from "../../browser-checks/require-test-reporter";
import { browserGroupSteps } from "../../scripts/ci-browser-shard";

const file = (name: string) => `browser-checks/${name}.pw.ts`;
const play = (name: string) => `bunx --bun playwright test ${file(name)}`;
const group = (checks: string[], args?: string) => ({ group: "fixture", browsers: "chromium", checks, args });

test("batches consecutive literal Playwright checks and leaves command boundaries intact", () => {
  const scripts = {
    one: `${play("one")} && ${play("two")}`,
    two: play("three"),
    tagged: `${play("tagged")} -g '@case$'`,
    projected: `${play("projected")} --project=webkit`,
    nested: `${play("nested")} && bun run fallback`,
    "tooltip:check": play("tooltip"),
    end: play("end"),
    repeat: play("end"),
  };
  expect(browserGroupSteps(group(Object.keys(scripts)), scripts)).toEqual([
    { checks: ["one", "two"], files: [file("one"), file("two"), file("three")] },
    { checks: ["tagged"] },
    { checks: ["projected"] },
    { checks: ["nested"] },
    { checks: ["tooltip:check"] },
    { checks: ["end"], files: [file("end")] },
    { checks: ["repeat"], files: [file("end")] },
  ]);
  expect(browserGroupSteps(group(["one", "two"], "--extra"), scripts)).toEqual([{ checks: ["one"] }, { checks: ["two"] }]);
  expect(browserGroupSteps(group(["one", "two"]), { ...scripts, preone: "bun setup.ts", posttwo: "bun cleanup.ts" }))
    .toEqual([{ checks: ["one"] }, { checks: ["two"] }]);
});

test("every file in a Playwright batch must run a test", async () => {
  const prior = process.env.MTRL_PW_CHAIN;
  process.env.MTRL_PW_CHAIN = JSON.stringify([file("one"), file("two")]);
  try {
    const reporter = new RequireTestReporter();
    reporter.onTestEnd({ location: { file: resolve(file("one")), line: 1, column: 1 } }, { status: "passed" });
    reporter.onTestEnd({ location: { file: resolve(file("two")), line: 1, column: 1 } }, { status: "skipped" });
    expect(await reporter.onEnd({ status: "passed" })).toEqual({ status: "failed" });
    reporter.onTestEnd({ location: { file: resolve(file("two")), line: 1, column: 1 } }, { status: "passed" });
    expect(await reporter.onEnd({ status: "passed" })).toBeUndefined();
  } finally {
    if (prior === undefined) delete process.env.MTRL_PW_CHAIN;
    else process.env.MTRL_PW_CHAIN = prior;
  }
});

test("batched specs get fresh worker state", () => {
  const root = mkdtempSync(join(tmpdir(), "playwright-worker-state-"));
  try {
    mkdirSync(join(root, "browser-checks"));
    for (const path of ["playwright.config.ts", "browser-checks/named-engines.ts", "browser-checks/timings.ts", "browser-checks/require-test-reporter.ts"]) {
      copyFileSync(path, join(root, path));
    }
    symlinkSync(resolve("node_modules"), join(root, "node_modules"), "dir");
    const files = [file("one"), file("two")];
    for (const path of files) {
      writeFileSync(join(root, path), `
        import { expect, test } from "@playwright/test";
        test("starts with fresh state", () => {
          expect(process.env.MTRL_TEST_WORKER_STATE).toBeUndefined();
          process.env.MTRL_TEST_WORKER_STATE = "set";
        });
      `);
    }
    const result = Bun.spawnSync(["bun", resolve("node_modules/@playwright/test/cli.js"), "test", ...files], {
      cwd: root,
      env: { ...process.env, BROWSERS: "chromium", MTRL_PW_CHAIN: JSON.stringify(files), MTRL_TEST_WORKER_STATE: undefined },
      stdout: "pipe",
      stderr: "pipe",
      timeout: 10_000,
    });
    expect(result.exitCode, result.stdout.toString() + result.stderr.toString()).toBe(0);
    expect(result.stdout.toString()).toContain("2 passed");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 15_000);
