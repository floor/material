import { expect, test } from "bun:test";
import { resolve } from "node:path";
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

test("keeps Svelte SSR's process-global renderer out of other specs", () => {
  const scripts = { svelte: play("svelte"), ssr: play("svelte-ssr"), next: play("next") };
  expect(browserGroupSteps(group(Object.keys(scripts)), scripts)).toEqual([
    { checks: ["svelte"], files: [file("svelte")] },
    { checks: ["ssr"] },
    { checks: ["next"], files: [file("next")] },
  ]);
});
