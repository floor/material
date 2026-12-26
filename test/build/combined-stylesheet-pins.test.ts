// test/build/combined-stylesheet-pins.test.ts
import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { releaseBaselineDiff } from "../../scripts/check-combined-stylesheet-pins";
import { renderReport } from "../../scripts/report-release-baseline";
import { defaultPayloadDrift } from "../../scripts/stylesheet-pins";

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

type Step = { name?: string; run?: string; if?: string; uses?: string; env?: Record<string, string>; with?: Record<string, string>; "continue-on-error"?: boolean };
type Job = {
  if?: string;
  needs?: string | string[];
  steps: Step[];
  permissions?: Record<string, string>;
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
    // An ordinary pull request does not run the combined pins: they are
    // verified nightly and at publish. A release candidate does, where it is
    // tested: a release into a branch the nightly does not cover was tagged
    // with combined pins nothing had checked.
    const steps = Object.values(workflow.jobs).flatMap(job => job.steps as { run?: string; if?: string }[]).filter(step => step.run === command);
    expect(steps.map(step => step.if)).toEqual(["steps.release.outputs.candidate == 'true'"]);
  });
});

describe("release-owned stylesheet baseline", () => {
  test("the PR baseline holds per-file payload pins only; release-owned values live in the release baseline", async () => {
    const pr = await Bun.file("scripts/fixtures/sass-config-baseline.json").json() as { payloads: Record<string, string>; sources?: unknown };
    expect(Object.keys(pr.payloads).length).toBeGreaterThan(1000);
    expect(pr.payloads["styles.css"]).toBeUndefined();
    expect(pr.payloads["elements/styles.js"]).toBeUndefined();
    expect(pr.sources).toBeUndefined();
    const release = await Bun.file("scripts/fixtures/sass-config-release-baseline.json").json() as {
      payloads: Record<string, string>; sources: Record<string, string>; contrastSplit: unknown; ssr: unknown; buildInputs: unknown;
    };
    expect(Object.keys(release.payloads).sort()).toEqual(["elements/styles.js", "styles.css"]);
    expect(Object.keys(release.sources)).toContain("main");
    expect(release.contrastSplit).toBeTruthy();
    expect(release.ssr).toBeTruthy();
    expect(release.buildInputs).toBeTruthy();
  });

  test("the diff lists changed release values", () => {
    expect(releaseBaselineDiff({ sources: { main: "new" }, ssr: { modes: { inline: "a" } } }, { sources: { main: "old" }, ssr: { modes: { inline: "a" } } }))
      .toEqual(['~ sources.main: "old" -> "new"']);
    expect(releaseBaselineDiff({ sources: {} }, { sources: {} })).toEqual([]);
    expect(renderReport([])).toContain("No combined-value drift");
  });

  test("the nightly on next writes the release baseline report artifact without gating", async () => {
    const workflow = await readWorkflow("ci");
    const packageJob = workflow.jobs.package!;
    expect(packageJob.permissions).toEqual({ contents: "read", "pull-requests": "read", actions: "read" });
    const report = packageJob.steps.find(step => step.run?.includes("bun run release-baseline:report"));
    expect(report).toBeDefined();
    expect(report!.if).toContain("github.event_name == 'schedule'");
    expect(report!.env?.RELEASE_BASELINE_REPORT_PATH).toBe("analysis/release-baseline-report.md");
    expect(report!.run).toContain("bun run release-baseline:report");
    const upload = packageJob.steps.find(step => step.name === "Upload the release baseline report (nightly)");
    expect(upload?.uses).toStartWith("actions/upload-artifact@");
    expect(upload?.with).toMatchObject({ name: "release-baseline-report", path: "analysis/release-baseline-report.md" });
    const poster = workflow.jobs["release-baseline-report"]!;
    expect(poster.if).toBe("(github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.nightly == true)) && github.repository == 'floor/material'");
    expect([poster.needs].flat()).toEqual(["package"]);
    expect(poster.permissions).toEqual({ issues: "write" });
    expect(poster.steps[0]!.uses).toStartWith("actions/download-artifact@");
    expect(poster.steps[0]!.with).toMatchObject({ name: "release-baseline-report" });
    expect(poster.steps.some(step => step.uses?.startsWith("actions/checkout") || step.uses?.startsWith("oven-sh/setup-bun"))).toBe(false);
    const postStep = poster.steps[1]!;
    expect(postStep.run).not.toMatch(/\b(bun|npm|pnpm|yarn)\b|\b(?:bun|npm|pnpm|yarn) (?:install|ci)\b/);
    expect([workflow.jobs["ci-ok"]!.needs].flat()).toContain("release-baseline-report");
  });

  test("no job running on pull requests can write issues", async () => {
    const workflow = await readWorkflow("ci");
    for (const [name, job] of Object.entries(workflow.jobs)) {
      if (job.permissions?.issues !== "write") continue;
      expect(job.if, name).toContain("github.event_name == 'schedule'");
      expect(job.if, name).not.toContain("pull_request");
    }
    expect(workflow.jobs.package!.permissions?.issues).toBeUndefined();
  });
});

describe("release baseline tracking comment", () => {
  test("the small nightly job posts one comment on one tracking issue and edits it only when the diff changes", async () => {
    const workflow = await readWorkflow("ci");
    const poster = workflow.jobs["release-baseline-report"]!;
    const step = poster.steps[1]!;
    expect(step.run).toBeDefined();

    const dir = mkdtempSync(join(tmpdir(), "release-baseline-report-"));
    const reports = join(dir, "reports");
    mkdirSync(reports);
    const reportPath = join(reports, "release-baseline-report.md");
    const log = join(dir, "gh.log");
    const mock = join(dir, "gh");
    writeFileSync(mock, `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$GH_LOG"
[ "\${1:-}" = "api" ] || exit 99
shift
url=""; method=GET
while [ "$#" -gt 0 ]; do
  case "$1" in
    --paginate|--silent) shift ;;
    --method) method=$2; shift 2 ;;
    --jq) shift 2 ;;
    -F)
      case "$2" in
        body=@*)
          printf 'COMMENT_BODY_BEGIN\\n' >> "$GH_LOG"
          cat "\${2#body=@}" >> "$GH_LOG"
          printf '\\nCOMMENT_BODY_END\\n' >> "$GH_LOG" ;;
      esac
      shift 2 ;;
    -f) shift 2 ;;
    *) url=$1; shift ;;
  esac
done
case "$url" in
  *"/issues?state=open"*) printf '%s\\n' "$MOCK_ISSUES" ;;
  *"/comments?per_page=100"*) printf '%s\\n' "$MOCK_COMMENTS" ;;
  *"/issues/comments/"*)
    if [ "$method" = "GET" ]; then printf '%s' "$MOCK_CURRENT"; fi ;;
  *"/issues")
    if [ "$method" = "POST" ]; then printf '%s\\n' "7"; fi ;;
  *) ;;
esac
`);
    chmodSync(mock, 0o755);
    const run = (options: { issues: unknown; comments: unknown; current?: string; report: string }) => {
      writeFileSync(reportPath, options.report);
      writeFileSync(log, "");
      const result = Bun.spawnSync(["bash", "-euo", "pipefail", "-c", step.run!], {
        cwd: dir,
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          GH_TOKEN: "test",
          GH_REPO: "floor/material",
          GITHUB_REPOSITORY: "floor/material",
          GH_LOG: log,
          MOCK_ISSUES: JSON.stringify(options.issues),
          MOCK_COMMENTS: JSON.stringify(options.comments),
          MOCK_CURRENT: options.current ?? "",
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      return { result, logged: readFileSync(log, "utf8") };
    };
    const marker = "<!-- material-nightly-release-baseline -->";
    const report = "## report\n\n- drift: old -> new\n";
    const body = `${marker}\n${report}`;
    try {
      const issues = [{ number: 12, title: "other", pull_request: null }];
      const created = run({ issues, comments: [], report });
      expect(created.result.exitCode, String(created.result.stderr ?? "")).toBe(0);
      expect(created.logged).toContain("--method POST repos/floor/material/issues ");
      expect(created.logged).toContain("title=nightly release baseline");
      expect(created.logged).toContain("--method POST repos/floor/material/issues/7/comments");
      expect(created.logged).toContain(`COMMENT_BODY_BEGIN\n${body}`);

      const tracking = [{ number: 7, title: "nightly release baseline", pull_request: null }];
      const added = run({ issues: tracking, comments: [{ id: 55, body: "other comment" }], report });
      expect(added.result.exitCode, String(added.result.stderr ?? "")).toBe(0);
      expect(added.logged).not.toContain("--method POST repos/floor/material/issues ");
      expect(added.logged).toContain("--method POST repos/floor/material/issues/7/comments");
      expect(added.logged).toContain(`COMMENT_BODY_BEGIN\n${body}`);

      const unchanged = run({ issues: tracking, comments: [{ id: 55, body }], current: body, report });
      expect(unchanged.result.exitCode, String(unchanged.result.stderr ?? "")).toBe(0);
      expect(unchanged.logged).not.toContain("--method POST");
      expect(unchanged.logged).not.toContain("--method PATCH");
      expect(unchanged.logged).toContain("repos/floor/material/issues/comments/55");

      const changed = run({ issues: tracking, comments: [{ id: 55, body }], current: body, report: "## report\n\n- drift: old -> newer\n" });
      expect(changed.result.exitCode, String(changed.result.stderr ?? "")).toBe(0);
      expect(changed.logged).toContain("--method PATCH repos/floor/material/issues/comments/55");
      expect(changed.logged).not.toContain("--method POST");
      expect(changed.logged).toContain("old -> newer");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
