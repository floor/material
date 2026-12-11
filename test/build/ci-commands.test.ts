// test/build/ci-commands.test.ts
import { describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserShards, GROUPS } from "../../scripts/ci-checks";

// What CI runs across its events. The jobs can be split, merged or reordered
// to make a run faster, and this list must come out the same: a check that moves
// stays in it, a check that is dropped fails here. Adding a check to CI adds it
// to this list in the same change.
const COMMANDS = [
  // static
  "ts:check", "lint", "test:naming", "test:types", "ids:check", "public-names:check", "changelog:check", "name:check", "matrix:provenance",
  // tests
  "bun test",
  // build, and the checks that read the built package
  "build", "dist-modules:check", "syntax:check", "typescale-defaults:check", "elements-css:check", "tokens:catalogue:check", "tooling:check", "classes:check", "ssr-comments:check", "ssr-consumer:check", "declaration-docs:check", "declaration-exports:check", "size:check", "readme:check", "notice:check", "docs-imports:check", "styles-package:check", "size",
  "adapters:size", "size:report",
  // on a release candidate only
  "combined-stylesheet-pins:check", "matrix:provenance",
  // the catalogue identity gate builds the merge base beside this tree, so
  // `build` runs a second time there (the step no-ops before it reaches the
  // build when no catalogue input changed)
  "build", "catalogue:identity:check",
  "comparators:check",
  "ssr-worker:check",
  // The nightly conformance step.
  "conformance-firefox:check",
  "conformance-rtl:check",
  // the browser checks
  "matrix:variants:check",
  "timepicker-dial-targets:check",
  "elements:check:a", "elements:check:b", "shadow-styles:check", "button-part-position:check", "form-control-state:check", "boolean-value-default:check",
  "upgrade-checked-state:check", "upgrade-text-state:check", "upgrade-control-focus:check", "form-reconnect:check",
  "react:check", "react-ssr:check", "vue:check", "svelte:check", "svelte-ssr:check", "vue-ssr:check", "solid-ssr:check", "solid:check", "solid-forms:check",
  // the same SSR checks on the lowest peer version package.json allows
  "solid-ssr:floor", "vue-ssr:floor",
  "react-types:check", "vue-types:check", "solid-types:check", "svelte-types:check",
  "react-types:floor", "vue-types:floor", "solid-types:floor", "svelte-types:floor",
"consumer:check", "menu-deferred:check", "menu-pending-keys:check", "menu-container-space:check", "menu-item-checked:check", "menu-focus-ring:check", "menu-drifts:check", "menu-role-name:check", "menu-opening-focus:check", "fab-menu-ripple:check", "fab-menu-position:check", "fab-menu-items:check", "divider-sheet-conformance:check", "list-conformance:check", "list-drifts:check", "list-trailing-gap:check", "list-row-targets:check", "search-input-focus:check", "search-zoom:check", "search-pressed-state:check", "zoom-shadow:check", "shadow-host:check", "search-trailing-space:check", "search-focus-margins:check", "app-bar-conformance:check", "app-bar-actions:check", "top-app-bar:check", "app-bar-scroll-layout:check", "layout-count:check", "app-bar-flexible:check", "bottom-app-bar-slots:check", "material-compat:check", "matrix:check", "closed-surfaces:check", "button-profile:check", "md2:check", "bottom-app-bar-toolbar:check", "listbox:check", "scaffold:check", "scaffold-server:check", "scaffold-adapters:check", "scaffold-split-pane:check", "scaffold-pane-bars:check", "scaffold-rail-regions:check", "scaffold-drag-handle:check", "scaffold-rulers:check", "scaffold-third-pane:check", "scaffold-reflow:check", "scaffold-nav-swap:check", "scaffold-webkit-zoom:check", "segmented-button:check", "segmented-button-keyboard:check", "segmented-button-aria-label:check", "segmented-button-server:check", "segmented-button-adapters:check", "card-state-layers:check", "card-last-region:check", "card-names:check", "browser-settle:check", "tabs:check", "tabs-scrollable:check", "slider:check", "tooltip:check", "icon-button-tooltip:check", "tooltip-menu:check", "tooltip-hide-delay:check", "tooltip-zoom:check", "drawer:check", "drawer-focus:check", "drawer-header:check", "drawer-divider:check", "navigation-bar:check", "navigation-rail:check", "navigation-rail-pressed-state:check", "carousel:check", "carousel-reference:check", "carousel-fluid-sweep:check", "carousel-fluid-sweep-firefox:check", "carousel-fluid-sweep-webkit:check", "toolbar-card:check", "split-button:check", "select:check", "select-opening-keys:check", "select-pressed-state:check", "datepicker-deferred:check", "progress:check", "theme-documents:check", "dialog-afteropen:check", "dialog-reduced-motion:check", "dialog-small-viewport:check", "bottom-sheet:check", "bottom-sheet-focus:check", "bottom-sheet-top-inset:check", "sheet-closed-focus:check", "snackbar-conformance:check", "drawer-label-weight:check", "carousel-behaviour-a:check", "carousel-behaviour-b:check", "carousel-behaviour-keys:check", "carousel-engine:check", "carousel-iframe-drag:check", "carousel-compare:check", "carousel-layout-padding-chromium:check", "carousel-layout-padding-webkit:check", "carousel-uncontained-widths:check",
  "timepicker-element-motion:check", "timepicker-dialog-targets:check", "timepicker-inline-targets:check", "timepicker-keyboard:check", "timepicker-scroll:check", "timepicker-input-focus-border:check", "core:check", "a11y-svg:check", "aria-describedby:check", "readme-browser:check", "rtl:check", "switch-transition:check", "preupgrade:check", "tokens:check", "tokens:catalogue-browser:check", "contrast-emit:check", "theme-root-scope:check", "theme-runtime:check", "theme-roles:check", "surface-tint-role:check", "theme-origins:check", "spring-tokens:check", "base-lite:check", "base-elements:check", "typescale-consumers:check", "component-sheets:check", "density:check", "ssr:check:a", "ssr:check:b", "ssr-upgrade:check", "ssr-nonce-csp:check", "input-chip-selection:check", "chip-hit-target:check",
  "menu-visible-startup:check", "menu-dense-padding:check", "menu-submenu-state:check", "fab-list-escape:check", "upgrade-focus:check", "upgrade-focus-rest:check", "card-actions-gap:check", "button-group-pressed-corner:check",
  "button-selected-square:check", 
  "button-group-coupled:check", "button-group-equal-width:check", "segmented-button-focus:check",
  "forced-colors-buttons:check", "forced-colors-edges:check", "forced-colors-state:check", "text-field-pressed-state:check", "text-field-preupgrade:check", "text-field-error-alert:check", "text-field-submit-invalid:check", "modal-focus-trap:check", "checkbox-selected-outline:check", "card-vertical-actions:check", "drawer-headline:check", "drawer-modal-focus:check", "toolbar-collapse-label:check", "toolbar-vibrant-selected-button:check", "tabs-fixed-row:check",
  "radio-pressed-state:check",
  "ripple-zoom:check", "progress-updates:check", "progress-context-retry:check", "ssr-progress-first-frame:check",
  "datepicker-menu-buttons:check", "datepicker-pressed-state:check",
  "side-sheet-pressed-state:check",
  "heap-budgets:check", "select-check-dense:check",
  // On the nightly run only.
  "matrix:determinism",
  "release-sync:check",
];

interface Step {
  id?: string; name?: string; uses?: string; run?: string; if?: string; env?: Record<string, string>;
  with?: { name?: string; path?: string; ref?: string; "if-no-files-found"?: string };
  "continue-on-error"?: unknown; "timeout-minutes"?: unknown;
}
interface Job {
  needs?: string | string[];
  if?: string;
  "timeout-minutes"?: string | number;
  "continue-on-error"?: unknown;
  outputs?: Record<string, string>;
  permissions?: Record<string, string>;
  steps: Step[];
  strategy?: { matrix?: { include?: Record<string, string>[] | string } };
}
interface Workflow {
  jobs: Record<string, Job>;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; "cancel-in-progress"?: string };
}

// Bun parses YAML; the installed @types/bun does not declare it yet.
const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as Workflow;
const manifest = await Bun.file("package.json").json() as { scripts: Record<string, string>; peerDependencies: Record<string, string> };
const { scripts, peerDependencies: peers } = manifest;

// The commands of one step: `bun test`, `bun run <script>` (direct or through
// the browser runner), and the scripts of a
// `for script in …` loop. A list written out counts once per step (the static step
// loops over it twice, to run and then to report). A list that comes from the
// matrix counts once per group it appears in, so a command in two groups, or twice
// in one, is two runs.
const commandsOf = (job: Job, step: Step): string[] => {
  if (step.name === "Run browser shard" && step.run?.includes('scripts/ci-browser-shard.ts "$BROWSER_GROUPS"')) {
    return browserShards(GROUPS).flatMap(shard => shard.groups.flatMap(group => [...group.checks]));
  }
  const written = new Set<string>();
  const perGroup: string[] = [];
  const fromMatrix = new Set<string>();
  for (const line of (step.run ?? "").split("\n").map(text => text.trim())) {
    if (line === "bun test") written.add(line);
    const single = /^(?:bun|"\$\{runner\[@\]\}") run ([\w:-]+)$/.exec(line);
    if (single) written.add(single[1]);
    const loop = /^for script in (.+); do$/.exec(line);
    if (!loop) continue;
    const key = /^\$\{\{ matrix\.(\w+) \}\}$/.exec(loop[1]);
    if (!key) for (const script of loop[1].split(/\s+/)) written.add(script);
    else if (!fromMatrix.has(key[1])) {
      fromMatrix.add(key[1]);
      // The browser job's matrix is computed from scripts/ci-checks.ts: the full matrix is every group there.
      const include = job.strategy?.matrix?.include;
      if (key[1] === "checks" && typeof include === "string") for (const group of GROUPS) perGroup.push(...group.checks);
      else for (const entry of (include as Record<string, string>[] | undefined) ?? []) perGroup.push(...entry[key[1]].split(/\s+/));
    }
  }
  return [...written, ...perGroup];
};

const ran = Object.values(workflow.jobs).flatMap(job => job.steps.flatMap(step => commandsOf(job, step)));

const firefoxArtifact = "analysis/conformance-firefox.json";

async function runFirefoxCollector(outcome: string, payload?: string, container = true) {
  const root = await mkdtemp(join(tmpdir(), "ci-firefox-"));
  try {
    const checkout = container ? join(root, "staged") : root;
    await mkdir(join(checkout, "analysis"), { recursive: true });
    if (payload !== undefined) await Bun.write(join(checkout, firefoxArtifact), payload);
    const step = workflow.jobs.browser.steps.find(step => step.name === "Collect Firefox twin artifact")!;
    const child = Bun.spawn(["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", step.run!], {
      cwd: root, env: { ...process.env, BROWSER_CHECKOUT: container ? checkout : "", FIREFOX_OUTCOME: outcome },
      stdout: "pipe", stderr: "pipe",
    });
    const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    const collected = Bun.file(join(root, firefoxArtifact));
    return { code, output: stdout + stderr, artifact: await collected.exists() ? await collected.text() : null };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("CI (.github/workflows/ci.yml)", () => {
  test("pins all nightly checkouts and their shared build to the resolved next revision", () => {
    const { changes, browser } = workflow.jobs;
    const pin = changes.steps.find(step => step.id === "nightly_next")!;
    expect(changes.outputs?.nightly_next_revision).toBe("${{ steps.nightly_next.outputs.sha }}");
    expect(pin.if).toBe("github.event_name == 'schedule'");
    expect(pin.run).toContain("refs/heads/next");

    const next = "${{ needs.changes.outputs.nightly_next_revision }}";
    for (const [name, job] of Object.entries(workflow.jobs)) {
      const checkout = job.steps.find(step => step.uses?.startsWith("actions/checkout@"));
      if (!checkout) continue;
      if (name === "changes") {
        expect(job.steps.indexOf(pin)).toBeLessThan(job.steps.indexOf(checkout));
        expect(checkout.with?.ref).toBe("${{ steps.nightly_next.outputs.sha }}");
      } else {
        expect([job.needs].flat()).toContain("changes");
        expect(checkout.with?.ref).toBe(name === "browser"
          ? "${{ needs.changes.outputs.nightly_next_revision || github.sha }}"
          : next);
      }
    }
    const rootJobs = [workflow.jobs.static, workflow.jobs.tests, workflow.jobs.build];
    for (const job of rootJobs) {
      expect(job.if).toContain("github.event_name != 'schedule' || needs.changes.outputs.nightly_next_revision != ''");
    }
    const fetch = browser.steps.find(step => step.name === "Fetch verified dist")!;
    expect(fetch.if).toBeUndefined();
    expect(fetch.env?.CI_ARTIFACT_TREE).toBe("${{ needs.build.outputs.tree }}");
    const baseline = browser.steps.find(step => step.name === "Base revision for the opt-in bar prototype");
    expect(baseline?.with?.ref).toStartWith("${{ needs.changes.outputs.nightly_next_revision ||");
    const run = browser.steps.find(step => step.name === "Run browser shard");
    expect(run?.env?.PROTOTYPE_BASE_SHA).toBe(baseline?.with?.ref);
  });

  test("publishes the nightly verdict on the pinned SHA with a link to the run", () => {
    const check = workflow.jobs.check;
    expect(workflow.permissions?.statuses).toBeUndefined();
    for (const [name, job] of Object.entries(workflow.jobs)) {
      expect(job.permissions?.statuses).toBe(name === "check" ? "write" : undefined);
    }
    expect(check.permissions).toEqual({ statuses: "write" });
    const status = check.steps.find(step => step.name === "Publish nightly status")!;
    expect(status.if).toBe("github.event_name == 'schedule'");
    expect(status.env).toEqual({
      GH_TOKEN: "${{ github.token }}",
      NIGHTLY_NEXT_REVISION: "${{ needs.changes.outputs.nightly_next_revision }}",
      CI_RESULT: "${{ needs.ci-ok.result }}",
    });
    const revision = "a".repeat(40);
    const publish = (result: string, pin = revision) => Bun.spawnSync(
      ["bash", "-c", 'gh() { printf "%s\n" "$@"; }\n' + status.run],
      { env: {
        ...process.env, NIGHTLY_NEXT_REVISION: pin, CI_RESULT: result,
        GITHUB_REPOSITORY: "test/repo", GITHUB_SERVER_URL: "https://github.example", GITHUB_RUN_ID: "42",
      }, stdout: "pipe", stderr: "pipe" },
    );
    for (const result of ["success", "failure", "cancelled", "skipped"]) {
      const published = publish(result);
      expect(published.exitCode).toBe(0);
      expect(published.stdout.toString().trim().split("\n")).toEqual([
        "api", "--method", "POST", `repos/test/repo/statuses/${revision}`,
        "-f", "context=nightly", "-f", `state=${result === "success" ? "success" : "failure"}`,
        "-f", "target_url=https://github.example/test/repo/actions/runs/42", "--silent",
      ]);
    }
    const missing = publish("success", "");
    expect(missing.exitCode).toBe(1);
    expect(missing.stdout.toString()).not.toContain("statuses/");
  });

  test("fails the browser job when the nightly Firefox run is missing", async () => {
    expect(await runFirefoxCollector("skipped")).toEqual({
      code: 1, output: expect.stringContaining("Firefox twin did not run"), artifact: null,
    });
  });

  test("requires the Firefox file even after the measurement command succeeds", async () => {
    expect(await runFirefoxCollector("success")).toEqual({
      code: 1, output: expect.stringContaining("Firefox twin did not write"), artifact: null,
    });
  });

  test("keeps the Firefox evidence from the runner, including a failed comparison", async () => {
    const payload = '{"method":{"browsers":["firefox"]}}\n';
    expect(await runFirefoxCollector("success", payload, false)).toMatchObject({ code: 0, artifact: payload });
    expect(await runFirefoxCollector("failure", payload)).toMatchObject({ code: 0, artifact: payload });
  });

  test("requires the nightly Firefox artifact and leaves time to collect it", () => {
    const browser = workflow.jobs.browser;
    const check = browser.steps.find(step => step.name === "Conformance Firefox twin (nightly)")!;
    const collect = browser.steps.find(step => step.name === "Collect Firefox twin artifact")!;
    const upload = browser.steps.find(step => step.name === "Firefox twin artifact")!;
    const determinism = browser.steps.find(step => step.name === "Conformance matrix determinism (nightly)")!;
    const cap = /^\$\{\{ matrix\.group == 'conformance-matrix' && github\.event_name == 'schedule' && (\d+) \|\| 25 \}\}$/.exec(String(browser["timeout-minutes"]));
    expect(Number(cap?.[1])).toBeGreaterThanOrEqual(Number(check["timeout-minutes"]) + Number(determinism["timeout-minutes"]) + 20);
    expect(check.id).toBe("firefox_twin");
    expect(collect.env?.FIREFOX_OUTCOME).toBe("${{ steps.firefox_twin.outcome }}");
    expect(collect.if).toBe(check.if);
    expect(upload.if).toBe(check.if);
    expect(upload.with?.path).toBe(firefoxArtifact);
    expect(upload.with?.["if-no-files-found"]).toBe("error");
    expect(browser.steps.indexOf(upload)).toBeGreaterThan(browser.steps.indexOf(collect));
    expect(browser.steps.every(step => step.with?.["if-no-files-found"] !== "ignore")).toBe(true);
  });

  test("runs each required command once across the workload", () => {
    expect([...ran].sort()).toEqual([...COMMANDS].sort());
  });

  // A floor run is the check's own script on another version of the peer, by a
  // script that restores the installed one: nothing a floor run could weaken.
  test("runs each peer-floor check through check-at-peer-floor.ts, on a check CI also runs as installed", () => {
    const floors = COMMANDS.filter(command => command.endsWith(":floor"));
    expect(floors.length).toBeGreaterThan(0);
    for (const floor of floors) {
      const match = /^bun run scripts\/check-at-peer-floor\.ts (\S+)(?: \S+)* -- ([\w:-]+)$/.exec(scripts[floor] ?? "");
      expect(match, `${floor} must run scripts/check-at-peer-floor.ts`).not.toBeNull();
      expect(match![2]).toBe(floor.replace(/:floor$/, ":check"));
      expect(COMMANDS).toContain(match![2]);
      expect(Object.keys(peers)).toContain(match![1]);
    }
  });

  test("runs only scripts that package.json defines", () => {
    expect(ran.filter(command => command !== "bun test" && !(command in scripts))).toEqual([]);
  });

  test("runs the keyboard-focus browser check inside core:check", () => {
    expect(scripts["keyboard-focus:check"]).toBe("bun run scripts/check-keyboard-focus.ts");
    expect(scripts["core:check"]).toContain("bun run scripts/check-keyboard-focus.ts");
  });

  // Browser groups and comparators can skip on a docs-only or tooling-only diff.
  // The changes job gates entry into CI and can prove that main is covered.
  const fullCi = "${{ !cancelled() && needs.changes.result != 'skipped' && (github.event_name != 'schedule' || needs.changes.outputs.nightly_next_revision != '') && (needs.changes.result != 'success' || needs.changes.outputs.covered != 'true') }}";
  test("uses only the declared job filters and fails on check errors", () => {
    const browser = workflow.jobs.browser;
    const nightlySteps = ["conformance-firefox:check"].map(command =>
      browser.steps.find(step => commandsOf(browser, step).includes(command)),
    );
    for (const step of nightlySteps) {
      expect(step?.if).toBe("always() && matrix.group == 'conformance-matrix' && github.event_name == 'schedule'");
      expect(step?.["timeout-minutes"]).toBe(24);
      expect(step?.["continue-on-error"]).toBeUndefined();
    }
    const nightlyRtl = browser.steps.find(step => commandsOf(browser, step).includes("conformance-rtl:check"));
    expect(nightlyRtl?.if).toBe("matrix.group == 'conformance-matrix' && github.event_name == 'schedule'");
    expect(nightlyRtl?.["timeout-minutes"]).toBe(24);
    expect(nightlyRtl?.["continue-on-error"]).toBeUndefined();
    // The path filter, which the full-ci label overrides: a labelled pull request runs every job.
    const affected = "(needs.changes.outputs.forced == 'true' || needs.changes.outputs.library == 'true' || needs.changes.outputs.checks == 'true' || needs.changes.outputs.run_all == 'true')";
    const ready = "needs.build.result == 'success' && needs.changes.result == 'success'";
    // The browser job runs when the selection is not empty; the comparators with the full matrix only.
    const filters: Record<string, string> = {
      browser: `${ready} && needs.changes.outputs.browser == 'true' && ${affected}`,
      comparators: `${ready} && needs.changes.outputs.full == 'true' && ${affected}`,
      // Reads the changes job's outputs, and still runs when that job failed and the build did not.
      package: "${{ !cancelled() && needs.build.result == 'success' }}",
      "ssr-worker": "${{ !cancelled() && needs.build.result == 'success' }}",
    };
    const stepFilters: Record<string, string> = {
      "static:release-sync:check": "github.event_name == 'schedule'",
      "package:combined-stylesheet-pins:check": "steps.release.outputs.candidate == 'true'",
      "package:matrix:provenance": "steps.release.outputs.candidate == 'true'",
      "browser:Run browser shard": "matrix.group != 'conformance-matrix' || github.event_name != 'schedule'",
      "browser:matrix:determinism": "matrix.group == 'conformance-matrix' && github.event_name == 'schedule'",
    };
    const loose: string[] = [];
    for (const [name, job] of Object.entries(workflow.jobs)) {
      const steps = job.steps.filter(step => !nightlySteps.includes(step) && step !== nightlyRtl && commandsOf(job, step).length);
      if (!steps.length) continue;
      const filtered = name in filters && job.if === filters[name] ||
        ["static", "tests", "build"].includes(name) && job.if === fullCi;
      if (job.if !== undefined && !filtered) loose.push(`${name}: if`);
      if (job["continue-on-error"] !== undefined) loose.push(`${name}: continue-on-error`);
      for (const step of steps) {
        const command = commandsOf(job, step).join(" ");
        const expected = stepFilters[`${name}:${step.name}`] ?? stepFilters[`${name}:${command}`];
        if (step.if !== expected) loose.push(`${name} (${step.name ?? command}): if`);
        if (step["continue-on-error"] !== undefined) loose.push(`${name} (${command}): continue-on-error`);
      }
    }
    expect(loose).toEqual([]);
  });

  // A command that hangs runs until the run is cancelled. On 2026-11-03 the
  // adapters job's checks step held its job for 30 minutes, and the step's log
  // was gone afterwards, so nothing named the sub-check that hung. A step that
  // loops over a group of commands therefore carries a deadline that fails on
  // its own, and logs each sub-check's start and its end.
  test("bounds a hung group of checks, and names each sub-check it runs", () => {
    const unbounded: string[] = [];
    for (const [jobName, job] of Object.entries(workflow.jobs)) {
      for (const step of job.steps) {
        const run = step.run ?? "";
        if (!run.includes("for script in ${{ matrix.")) continue;
        const label = `${jobName}: ${step.name ?? "unnamed step"}`;
        const minutes = step["timeout-minutes"];
        if (typeof minutes !== "number" || minutes < 1 || minutes > 10) unbounded.push(`${label}: timeout-minutes is ${String(minutes)}`);
        if (!run.includes('echo "::group::$script (start)"')) unbounded.push(`${label}: no start line`);
        if (!run.includes('echo "$script: passed in $((SECONDS - start))s"')) unbounded.push(`${label}: no end line`);
      }
    }
    expect(unbounded).toEqual([]);
  });

  test("gates ci-ok on every other job, and a skipped job still passes", () => {
    const gate = workflow.jobs["ci-ok"];
    const check = workflow.jobs.check;
    const jobs = Object.keys(workflow.jobs).filter(name => name !== "ci-ok" && name !== "check" && name !== "nightly-issue").sort();
    expect([gate.needs].flat().sort()).toEqual(jobs);
    expect(gate.if).toBe("always()");
    const body = gate.steps.map(step => step.run ?? "").join("\n");
    expect(body).toContain("success|skipped");
    for (const job of jobs) expect(body).toContain(`needs.${job}.result`);
    expect([check.needs].flat()).toEqual(["ci-ok", "changes"]);
    expect(check.if).toBe("always()");
    const mirror = check.steps.map(step => step.run ?? "").join("\n");
    expect(mirror).toContain("[ '${{ needs.ci-ok.result }}' = success ]");
  });

  test("opens, updates idempotently, and closes a single 'nightly red' issue on scheduled runs", async () => {
    const job = workflow.jobs["nightly-issue"];
    expect(job).toBeDefined();
    expect(job.if).toBe("always() && github.event_name == 'schedule' && github.repository == 'floor/material'");
    expect([job.needs].flat()).toEqual(["ci-ok", "changes"]);
    expect(job.permissions).toEqual({ actions: "read", issues: "write" });
    expect(job.steps.every(step => !step.uses)).toBe(true);
    const script = job.steps[0]!.run!;

    const dir = await mkdtemp(join(tmpdir(), "nightly-issue-"));
    const logFile = join(dir, "gh.log");
    try {
      await writeFile(join(dir, "gh"), `#!/usr/bin/env bash
set -euo pipefail
if [ "$1" = api ]; then
  shift
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --paginate) shift ;;
      *) url="$1"; shift ;;
    esac
  done
  case "$url" in
    *"/issues?"*) printf '%s\\n' "$MOCK_ISSUES" ;;
    *"/jobs?"*) printf '%s\\n' "$MOCK_JOBS" ;;
    *) exit 99 ;;
  esac
  exit 0
fi
printf '%s\\n' "$*" >> "${logFile}"
`);
      await chmod(join(dir, "gh"), 0o755);

      const sha = "0123456789abcdef0123456789abcdef01234567";
      const runUrl = "https://github.com/floor/material/actions/runs/999";
      const runStep = async (ciResult: string, issues: unknown[], jobs: unknown[]) => {
        await writeFile(logFile, "");
        const res = Bun.spawnSync(["bash", "-eo", "pipefail", "-c", script], {
          cwd: dir,
          env: {
            ...process.env,
            PATH: `${dir}:${process.env.PATH}`,
            GITHUB_REPOSITORY: "floor/material",
            GITHUB_RUN_ID: "999",
            CI_RESULT: ciResult,
            NIGHTLY_NEXT_REVISION: sha,
            RUN_URL: runUrl,
            MOCK_ISSUES: JSON.stringify(issues),
            MOCK_JOBS: JSON.stringify({ jobs }),
          },
          stdout: "pipe",
          stderr: "pipe",
        });
        return { res, log: (await readFile(logFile, "utf8")).trim() };
      };

      // 1. Red run with no open issue -> creates one 'nightly red' issue with failing jobs, run URL, and SHA.
      const opened = await runStep(
        "failure",
        [{ number: 12, title: "other", pull_request: null }],
        [
          { name: "package", conclusion: "failure" },
          { name: "browser (host-02)", conclusion: "timed_out" },
          { name: "static", conclusion: "success" },
          { name: "ci-ok", conclusion: "failure" },
        ],
      );
      expect(opened.res.exitCode).toBe(0);
      expect(opened.log).toContain("issue create --title nightly red --body");
      expect(opened.log).toContain(runUrl);
      expect(opened.log).toContain(sha);
      expect(opened.log).toContain("`package` (failure)");
      expect(opened.log).toContain("`browser (host-02)` (timed_out)");
      expect(opened.log).not.toContain("`static`");

      // 2. Second red run with existing open issue #42 -> edits #42 idempotently (no duplicate create).
      const updated = await runStep(
        "failure",
        [{ number: 42, title: "nightly red", pull_request: null }],
        [{ name: "tests", conclusion: "failure" }],
      );
      expect(updated.res.exitCode).toBe(0);
      expect(updated.log).toContain("issue edit 42 --body");
      expect(updated.log).not.toContain("issue create");
      expect(updated.log).toContain("`tests` (failure)");

      // 3. Next green run with open issue #42 -> comments with run URL + SHA and closes #42.
      const closed = await runStep(
        "success",
        [{ number: 42, title: "nightly red", pull_request: null }],
        [],
      );
      expect(closed.res.exitCode).toBe(0);
      expect(closed.log).toContain("issue comment 42 --body");
      expect(closed.log).toContain(runUrl);
      expect(closed.log).toContain(sha);
      expect(closed.log).toContain("issue close 42");

      // 4. Green run with no open issue -> no-op.
      const noop = await runStep("success", [], []);
      expect(noop.res.exitCode).toBe(0);
      expect(noop.log).toBe("");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("classifies a pull request before skipping browser jobs and comparators", () => {
    const changes = workflow.jobs.changes;
    expect(changes.outputs?.library).toBe("${{ steps.classify.outputs.library }}");
    expect(changes.outputs?.checks).toBe("${{ steps.classify.outputs.checks }}");
    expect(changes.outputs?.docs_only).toBe("${{ steps.classify.outputs.docs_only }}");
    expect(changes.outputs?.run_all).toBe("${{ steps.classify.outputs.run_all }}");
    const script = changes.steps.map(step => step.run ?? "").join("\n");
    expect(script).toContain("README.md) ;;");
    expect(script).toContain("README.md|test/*");
    expect(script).toContain('git diff -M --name-status "$BASE_SHA...HEAD"');
    expect(script).toContain("if ! git fetch --quiet --depth=1 origin");
    expect(script).toContain("jq -r '.version // empty'");
    expect(script).not.toContain("PR_TITLE");
    expect(script).not.toContain("release:");
    expect(workflow.jobs.browser.needs).toEqual(["build", "changes"]);
    expect(workflow.jobs.comparators.needs).toEqual(["build", "changes"]);
  });

  test("reuses CI results on main only after a successful tree proof", () => {
    const { changes, static: staticJob, tests, build, package: pack } = workflow.jobs;
    expect(changes.outputs?.covered).toBe("${{ steps.proof.outcome == 'success' && steps.proof.outputs.covered == 'true' }}");
    const proof = changes.steps.find(step => step.run === "bun scripts/main-ci-proof.ts check");
    expect(proof?.if).toBe("github.event_name == 'push' && github.ref == 'refs/heads/main'");
    expect(proof?.["continue-on-error"]).toBe(true);
    for (const root of [staticJob, tests, build]) {
      expect(root.needs).toBe("changes");
      expect(root.if).toBe(fullCi);
    }
    const size = pack.steps.findIndex(step => step.name === "Report and gate growth since the previous release");
    const record = pack.steps.findIndex(step => step.run === "bun scripts/main-ci-proof.ts record");
    expect(size).toBeGreaterThanOrEqual(0);
    expect(record).toBeGreaterThan(size);
    // Only a full run is evidence: a fast-tier run records nothing main could reuse.
    const sameRepoPr = "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && needs.changes.outputs.full == 'true'";
    expect(pack.needs).toEqual(["build", "changes"]);
    expect(pack.steps[record].if).toBe(sameRepoPr);
    const upload = pack.steps.findIndex(step => step.with?.name === "pr-merge-proof");
    expect(upload).toBeGreaterThan(record);
    expect(pack.steps[upload].if).toBe(sameRepoPr);
    const gate = workflow.jobs["ci-ok"].steps.map(step => step.run ?? "").join("\n");
    expect(gate).toContain("needs.changes.result }}:${{ needs.changes.outputs.covered }}' != success:true");
    expect(gate).toContain("needs.package.result }}' != success:success:success:success");
  });

  test("passes the original browser groups to the sequential shard runner", () => {
    const browser = workflow.jobs.browser;
    const step = browser.steps.find(step => step.name === "Run browser shard");
    expect(step?.run).toContain('scripts/ci-browser-shard.ts "$BROWSER_GROUPS"');
    expect(browser.strategy).toMatchObject({ "fail-fast": false });
  });

  test("computes the browser matrix in the changes job, and fails the run when it cannot", () => {
    const changes = workflow.jobs.changes;
    expect(changes.outputs?.full).toBe("${{ steps.select.outputs.full }}");
    expect(changes.outputs?.browser_matrix).toBe("${{ steps.select.outputs.browser_matrix }}");
    expect(changes.outputs?.browser).toBe("${{ steps.select.outputs.browser }}");
    expect(changes.outputs?.forced).toBe("${{ steps.select.outputs.forced }}");
    const select = changes.steps.find(step => step.run === "bun scripts/ci-checks.ts select") as (Step & { id?: string; env?: Record<string, string> }) | undefined;
    expect(select?.id).toBe("select");
    expect(select?.if).toBeUndefined();
    expect(select?.["continue-on-error"]).toBeUndefined();
    expect(select?.env?.CI_LABELS).toBe("${{ join(github.event.pull_request.labels.*.name, ' ') }}");
    expect(select?.env?.CI_RUN_ALL).toBe("${{ steps.classify.outputs.run_all }}");
    // The fast tier is a repository variable: unset, the selection is every check.
    expect(select?.env?.CI_FAST_TIER).toBe("${{ vars.CI_FAST_TIER }}");
    // And only for a pull request into the branch the merge queue protects.
    expect(select?.env?.CI_BASE_REF).toBe("${{ github.base_ref }}");
    const classify = changes.steps.map(step => step.run ?? "").join("\n");
    expect(classify).toContain('> "$RUNNER_TEMP/changed-files.txt"');
    expect(String(workflow.jobs.browser.strategy?.matrix?.include)).toBe("${{ fromJSON(needs.changes.outputs.browser_matrix) }}");
    // The step that runs the checks reads its list and its arguments from the matrix.
    const checks = workflow.jobs.browser.steps.map(step => step.run ?? "").join("\n");
    expect(checks).toContain('scripts/ci-browser-shard.ts "$BROWSER_GROUPS"');
    const shardStep = workflow.jobs.browser.steps.find(step => step.name === "Run browser shard") as Step & { env: Record<string, string> };
    expect(shardStep.env.BROWSER_GROUPS).toBe("${{ matrix.groups }}");
  });

  test("runs on the merge queue, with every job and the same required check", () => {
    const raw = workflow as unknown as { on: Record<string, unknown> };
    expect(Object.keys(raw.on).sort()).toEqual(["merge_group", "pull_request", "push", "schedule"]);
    // No job is limited to an event that leaves the merge queue out of the gate.
    for (const name of ["ci-ok", "check"]) expect(workflow.jobs[name].if).toBe("always()");
    const classify = workflow.jobs.changes.steps.map(step => step.run ?? "").join("\n");
    expect(classify).toContain('if [ "$EVENT_NAME" != "pull_request" ]; then');
    // A merge queue run compares sizes and prototypes with the commit it is queued on.
    const text = JSON.stringify(workflow);
    expect(text.split("github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before || github.sha").length - 1).toBe(3);
    expect(text).toContain("github.event.merge_group.head_ref");
  });

  test("fails ci-ok when a job the run was meant to run was skipped", () => {
    const gate = workflow.jobs["ci-ok"].steps.map(step => step.run ?? "").join("\n");
    expect(gate).toContain('require "${{ needs.identity.result }}" identity');
    expect(gate).toContain('require "${{ needs.ssr-worker.result }}" ssr-worker');
    expect(gate).toContain("if [ '${{ needs.changes.outputs.browser }}' = true ]; then require \"${{ needs.browser.result }}\" browser; fi");
    expect(gate).toContain("if [ '${{ needs.changes.outputs.full }}' = true ]; then require \"${{ needs.comparators.result }}\" comparators; fi");
    expect(gate).toContain('[ "$1" = success ] || { echo "::error::$2 was meant to run and is $1"; exit 1; }');
    // The requirement sits in the branch a covered push to main does not take.
    const open = gate.indexOf("!= success:true ]; then");
    expect(open).toBeGreaterThan(0);
    expect(gate.indexOf("require() {")).toBeGreaterThan(open);
    // What "meant to run" reads for the browser and the comparators is the changes job's own path filter.
    // The full-ci label counts as affected: a labelled documents-only pull request must run them too.
    expect(gate).toContain("affected='${{ needs.changes.outputs.forced == 'true' || needs.changes.outputs.library == 'true' || needs.changes.outputs.checks == 'true' || needs.changes.outputs.run_all == 'true' }}'");
  });

  test("treats a release on the merge queue as it does on its pull request", () => {
    const pack = workflow.jobs.package;
    const release = pack.steps.find(step => step.name === "Find the previous release on the base history") as (Step & { env?: Record<string, string> }) | undefined;
    const run = release?.run ?? "";
    expect(run).toContain('if [ "$GITHUB_EVENT_NAME" = pull_request ] || [ "$GITHUB_EVENT_NAME" = merge_group ]; then');
    expect(run).toContain('if [[ "$title" == release:* || "$base_version" != "$head_version" ]]; then');
    // On the queue the title is read from the queued pull request, found from the group's ref.
    expect(release?.env?.MERGE_GROUP_REF).toBe("${{ github.event.merge_group.head_ref }}");
    expect(run).toContain('gh api "repos/$GITHUB_REPOSITORY/pulls/$number" --jq \'.title // ""\'');
    const pins = pack.steps.findIndex(step => step.run === "bun run combined-stylesheet-pins:check");
    const size = pack.steps.findIndex(step => step.name === "Report and gate growth since the previous release");
    expect(pins).toBeGreaterThan(size);
    expect(pack.steps[pins].if).toBe("steps.release.outputs.candidate == 'true'");
    expect(pack.steps.find(step => step.name === "Matrix provenance on a release candidate")).toEqual({
      name: "Matrix provenance on a release candidate", if: "steps.release.outputs.candidate == 'true'", run: "bun run matrix:provenance",
    });
  });

  test("requires matrix provenance before packing the tarball to publish", async () => {
    const release = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as Workflow;
    const steps = release.jobs.verify.steps;
    const provenance = steps.findIndex(step => step.name === "Matrix provenance");
    expect(provenance).toBeGreaterThanOrEqual(0);
    expect(steps[provenance]).toEqual({ name: "Matrix provenance", run: "bun run matrix:provenance" });
    expect(steps.findIndex(step => step.name === "Pack the tarball")).toBeGreaterThan(provenance);
  });

  test("verifies next contains the latest release tag after a tag publish", async () => {
    const release = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as Workflow;
    const job = release.jobs["release-sync"];
    expect(job?.if).toBe("github.ref_type == 'tag'");
    expect(job?.needs).toBe("publish");
    const sync = job?.steps.find(step => step.name === "Verify next contains the latest release tag");
    expect(sync?.run).toContain("bun run release-sync:check origin/next");
  });

  // The full-ci label is read from the event of a run. Adding it starts no
  // run by itself (a `labeled` trigger would restart CI on any label): it
  // takes effect at the next push, or at an edit of the title or description.
  test("starts a run on a push and on an edit of the pull request, not on a label", () => {
    const raw = workflow as unknown as { on: { pull_request: { types: string[] } } };
    expect(raw.on.pull_request.types).toEqual(["opened", "synchronize", "reopened", "edited"]);
  });

  test("cancels a superseded pull request run and never a run on main", () => {
    expect(workflow.concurrency?.["cancel-in-progress"]).toBe("${{ github.event_name == 'pull_request' }}");
    const group = workflow.concurrency?.group ?? "";
    expect(group).toContain("github.run_id");
    expect(group).toContain("github.event.pull_request.number");
    expect(group).not.toContain("github.ref");
  });
});
