// test/build/combined-stylesheet-pins.test.ts
import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as sass from "sass";

import { measureCombinedPins } from "../../scripts/check-combined-stylesheet-pins";
import { defaultPayloadDrift, stylesheetPayloadDigest } from "../../scripts/stylesheet-pins";

const pinned = {
  "elements/styles.js": "combined elements",
  "styles.css": "combined CSS",
  "styles/menu.css": "menu CSS",
  "components/menu/features/keyboard.js": "menu keyboard",
};

describe("pull request stylesheet pins", () => {
  test("allows both combined payloads to change", () => {
    expect(defaultPayloadDrift({
      ...pinned, "elements/styles.js": "updated elements", "styles.css": "updated CSS",
    }, pinned)).toEqual([]);
  });

  test("still checks component hashes and the default payload inventory", () => {
    const changed = {
      "elements/styles.js": "updated elements",
      "styles/menu.css": "updated menu",
      "components/menu/features/keyboard.js": "updated keyboard",
      "styles/new.css": "added payload",
    };
    expect(defaultPayloadDrift(changed, pinned)).toEqual([
      "~ components/menu/features/keyboard.js: updated keyboard",
      "- styles.css",
      "~ styles/menu.css: updated menu",
      "+ styles/new.css: added payload",
    ]);
  });
});

type Step = { name?: string; run?: string; if?: string; shell?: string; env?: Record<string, string>; "continue-on-error"?: boolean };
type Job = {
  if?: string;
  needs?: string | string[];
  steps: Step[];
  "continue-on-error"?: boolean;
};
type Workflow = { on: Record<string, unknown>; jobs: Record<string, Job> };

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const readWorkflow = async (name: string): Promise<Workflow> =>
  YAML.parse(await Bun.file(`.github/workflows/${name}.yml`).text()) as Workflow;
const command = "bun run combined-stylesheet-pins:check";

const expectStrictCheck = (job: Job) => {
  const steps = job.steps.filter(step => step.run === command);
  expect(steps).toHaveLength(1);
  const step = steps[0]!;
  const buildIndex = job.steps.findIndex(candidate => candidate.run === "bun run build");
  expect(buildIndex).toBeGreaterThanOrEqual(0);
  expect(job.steps.indexOf(step)).toBeGreaterThan(buildIndex);
  expect(step.if).toBeUndefined();
  expect(step["continue-on-error"]).toBeUndefined();
  expect(job["continue-on-error"]).toBeUndefined();
};

describe("combined stylesheet pin workflows", () => {
  test("checks nightly or on demand on main after building", async () => {
    const workflow = await readWorkflow("combined-stylesheet-pins");
    expect(Object.keys(workflow.on)).toEqual(["schedule", "workflow_dispatch"]);
    expect(workflow.on.schedule).toHaveLength(1);
    expect(workflow.jobs.verify!.if).toBe("github.ref == 'refs/heads/main'");
    expectStrictCheck(workflow.jobs.verify!);
  });

  test("requires the check in release verification before staging the package", async () => {
    const workflow = await readWorkflow("publish");
    const verify = workflow.jobs.verify!;
    expect(verify.if).toBe("github.event_name == 'push' && github.ref_type == 'tag' && !github.event.deleted");
    expectStrictCheck(verify);
    const checkIndex = verify.steps.findIndex(step => step.run === command);
    const stageIndex = verify.steps.findIndex(step => step.run === "bun scripts/stage-package.ts");
    expect(stageIndex).toBeGreaterThan(checkIndex);
    expect(workflow.jobs.publish!.needs).toBe("verify");
  });

  test("keeps the packed Sass check in pull request CI", async () => {
    const workflow = await readWorkflow("ci");
    const runs = Object.values(workflow.jobs).flatMap(job => job.steps.map(step => step.run));
    expect(runs).toContain("bun run styles-package:check");
    // A release candidate still checks the combined pins where it is tested,
    // and that check stays red when the pins differ.
    const pack = workflow.jobs.package!;
    const strict = pack.steps.filter(step => step.run === command);
    expect(strict.map(step => step.if)).toEqual(["steps.release.outputs.candidate == 'true'"]);
    expect(strict[0]!["continue-on-error"]).toBeUndefined();
  });

  test("notices stale combined pins on a style pull request and skips the step otherwise", async () => {
    const workflow = await readWorkflow("ci");
    const pack = workflow.jobs.package!;
    const detect = pack.steps.find(step => step.run?.includes("--style-change"));
    const notice = pack.steps.find(step => step.run === `${command} --notice`);
    expect(detect?.if).toBe("github.event_name == 'pull_request' && steps.release.outputs.candidate != 'true'");
    expect(notice).toBeDefined();
    // No style change: the notice step does not run.
    expect(notice?.if).toBe(
      "github.event_name == 'pull_request' && steps.release.outputs.candidate != 'true' && steps.stylesheet_sources.outputs.run == 'true'",
    );
    expect(notice?.["continue-on-error"]).toBeUndefined();
    expect(pack.steps.indexOf(notice!)).toBeGreaterThan(pack.steps.findIndex(step => step.run === "bun run build" || step.name === "Fetch verified dist"));
  });

  test("a failed git diff fails the stylesheet-source step", async () => {
    const workflow = await readWorkflow("ci");
    const detect = workflow.jobs.package!.steps.find(step => step.name === "Stylesheet sources changed");
    expect(detect?.shell).toBe("bash");
    expect(detect?.env?.PR_BASE_SHA).toBe("${{ github.event.pull_request.base.sha }}");
    expect(detect?.run).toContain("set -euo pipefail");
    expect(detect?.run).toContain('git diff --name-only "$PR_BASE_SHA" HEAD | bun scripts/check-combined-stylesheet-pins.ts --style-change');
    expect(detect?.run).not.toContain("github.event.pull_request.base.sha");
  });
});

const NOTICE =
  "This change moves the combined stylesheet pins. Nothing to do for you: the maintainers add the pin data (`bun run build && bun run pins:update --combined`) before the merge.";
const script = resolve(import.meta.dir, "../../scripts/check-combined-stylesheet-pins.ts");
const repo = resolve(import.meta.dir, "../..");

async function runCheck(cwd: string, args: string[], stdin = ""): Promise<{ code: number; output: string }> {
  const child = Bun.spawn(["bun", script, ...args], {
    cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe",
    env: { ...process.env, GITHUB_STEP_SUMMARY: join(cwd, "step-summary.txt") },
  });
  child.stdin.write(stdin);
  child.stdin.end();
  const [code, stdout, stderr] = await Promise.all([
    child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
  ]);
  return { code, output: stdout + stderr };
}

async function writePinFixture(stale: boolean): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "combined-pins-"));
  await mkdir(join(root, "src/styles"), { recursive: true });
  await mkdir(join(root, "src/styles/elements"), { recursive: true });
  await mkdir(join(root, "outside"), { recursive: true });
  await mkdir(join(root, "dist/elements"), { recursive: true });
  await mkdir(join(root, "scripts/fixtures"), { recursive: true });
  await writeFile(join(root, "src/styles/main.scss"), '@use "tone";\n@use "../../outside/extra";\n.m { color: tone.$c; }\n');
  await writeFile(join(root, "src/styles/_tone.scss"), "$c: red;\n");
  await writeFile(join(root, "outside/_extra.scss"), ".extra { color: blue; }\n");
  await writeFile(join(root, "src/styles/elements/_index.scss"), '@use "../tone";\n');
  await writeFile(join(root, "src/styles/elements/_app-bars.scss"), "@use \"../tone\";\n.bar { color: tone.$c; }\n");
  const css = "combined css\n";
  const elements = "combined elements\n";
  await writeFile(join(root, "dist/styles.css"), css);
  await writeFile(join(root, "dist/elements/styles.js"), elements);
  const baseline = {
    bun: Bun.version,
    sass: sass.info,
    sourceOptions: { loadPaths: ["src/styles"] },
    sources: { main: "0".repeat(64) },
    payloads: { "elements/styles.js": "0".repeat(64), "styles.css": "0".repeat(64) },
    contrastSplit: { sha256: "0".repeat(64), length: 0 },
  };
  await writeFile(join(root, "scripts/fixtures/sass-config-baseline.json"), `${JSON.stringify(baseline, null, 2)}\n`);
  const { measured } = await measureCombinedPins(root);
  const pinned = stale
    ? { ...measured, sources: { main: "f".repeat(64) } }
    : measured;
  await writeFile(join(root, "scripts/fixtures/sass-config-baseline.json"), `${JSON.stringify({
    ...baseline,
    sources: pinned.sources,
    payloads: {
      "elements/styles.js": pinned.payloads["elements/styles.js"] ?? stylesheetPayloadDigest(elements),
      "styles.css": pinned.payloads["styles.css"] ?? stylesheetPayloadDigest(css),
    },
    contrastSplit: pinned.contrastSplit,
  }, null, 2)}\n`);
  return root;
}

describe("combined stylesheet pin notice", () => {
  test("a style pull request with stale pins prints the notice and exits 0", async () => {
    const root = await writePinFixture(true);
    try {
      const result = await runCheck(root, ["--notice"]);
      expect(result.code).toBe(0);
      expect(result.output).toContain(`::notice::${NOTICE}`);
      expect(await Bun.file(join(root, "step-summary.txt")).text()).toContain(NOTICE);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a style pull request with matching pins prints no notice", async () => {
    const root = await writePinFixture(false);
    try {
      const result = await runCheck(root, ["--notice"]);
      expect(result.code).toBe(0);
      expect(result.output).not.toContain("::notice::");
      expect(result.output).not.toContain(NOTICE);
      const summary = Bun.file(join(root, "step-summary.txt"));
      expect(await summary.exists() ? await summary.text() : "").not.toContain(NOTICE);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a broken measurement exits non-zero", async () => {
    const root = await writePinFixture(false);
    try {
      await rm(join(root, "dist/styles.css"));
      const result = await runCheck(root, ["--notice"]);
      expect(result.code).not.toBe(0);
      expect(result.output).not.toContain(`::notice::${NOTICE}`);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a release candidate with stale pins exits non-zero", async () => {
    const root = await writePinFixture(true);
    try {
      const result = await runCheck(root, []);
      expect(result.code).not.toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("the style-change step runs only for a stylesheet source the combined entry loads", async () => {
    const root = await writePinFixture(false);
    try {
      const style = await runCheck(root, ["--style-change"], "src/styles/components/_top-app-bar.scss\n");
      expect(style.code).toBe(0);
      expect(style.output.trim().split("\n").at(-1)).toBe("true");
      const loaded = await runCheck(root, ["--style-change"], "outside/_extra.scss\n");
      expect(loaded.code).toBe(0);
      expect(loaded.output.trim().split("\n").at(-1)).toBe("true");
      const other = await runCheck(root, ["--style-change"], "README.md\nsrc/components/button/button.ts\n");
      expect(other.code).toBe(0);
      expect(other.output.trim().split("\n").at(-1)).toBe("false");
      const unloaded = await runCheck(root, ["--style-change"], "docs/unused.scss\n");
      expect(unloaded.code).toBe(0);
      expect(unloaded.output.trim().split("\n").at(-1)).toBe("false");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("the real combined entry's loaded stylesheets are derived, not listed", async () => {
    const result = await runCheck(repo, ["--style-change"], "src/styles/elements/_shared-app-bar.scss\n");
    expect(result.code).toBe(0);
    expect(result.output.trim().split("\n").at(-1)).toBe("true");
  }, 30_000);
});
