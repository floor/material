// test/build/ci-ok-gate.test.ts
//
// The gate, run for real: the script of the `ci-ok` job, in bash, with the
// results and outputs a run would have. `ci-ok` is the one check a merge
// requires, so what it accepts is what can merge. It fails closed: a job the
// run was meant to run may not be skipped, whether the run is a full one, a
// pull request's fast tier, or one forced to the full matrix by its label.
import { describe, expect, test } from "bun:test";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as { jobs: Record<string, { needs: string[]; if?: string; steps: { run?: string; env?: Record<string, string> }[] }> };
const gate = workflow.jobs["ci-ok"];
const script = gate.steps.map((step) => step.run ?? "").join("\n");
const jobs = gate.needs;

interface Run {
  results?: Record<string, string>;
  outputs?: Record<string, string>;
  localGates?: boolean;
  releasePr?: boolean;
  previousCi?: string;
}

/** Fills the workflow expressions of the script in, as the runner would before bash sees it. */
const render = ({ results = {}, outputs = {} }: Run): string => {
  const value = (name: string): string => outputs[name] ?? "";
  return script
    // `a == 'true' || b == 'true' …` over outputs of the changes job.
    .replace(/\$\{\{ ((?:needs\.changes\.outputs\.\w+ == 'true'(?: \|\| )?)+) \}\}/g, (_all, expression: string) =>
      String(expression.split(" || ").some((term) => value(/outputs\.(\w+)/.exec(term)![1]!) === "true")))
    .replace(/\$\{\{ needs\.([\w-]+)\.result \}\}/g, (_all, job: string) => results[job] ?? "success")
    .replace(/\$\{\{ needs\.changes\.outputs\.(\w+) \}\}/g, (_all, name: string) => value(name));
};
const runGate = (run: Run) => {
  const rendered = render(run);
  expect(rendered).not.toContain("${{");
  return Bun.spawnSync(["bash", "-e", "-c", rendered], {
    env: {
      ...process.env,
      LOCAL_GATES: String(run.localGates ?? false),
      RELEASE_PR: String(run.releasePr ?? false),
      RELEASE_TYPE: run.outputs?.release_type ?? "",
      PREVIOUS_CI: run.previousCi ?? "",
      SELECTION_REASON: run.outputs?.selection_reason ?? "",
      SELECTED_CHECKS: run.outputs?.selected_checks ?? "",
      OMITTED_CHECKS: run.outputs?.omitted_checks ?? "",
    },
    stdout: "pipe", stderr: "pipe",
  });
};
const passes = (run: Run): boolean => runGate(run).exitCode === 0;

// What the changes job says for each kind of run.
const full = { library: "true", checks: "false", run_all: "false", full: "true", forced: "false", browser: "true", covered: "false" };
const fast = { ...full, full: "false" };
const documents = { ...full, library: "false" };
const skipped = (...names: string[]): Record<string, string> => Object.fromEntries(names.map((name) => [name, "skipped"]));

describe("ci-ok", () => {
  test("runs CI work on fork PRs, same-repo release/* and next->main PRs, full-ci PRs, and all non-PR events", () => {
    expect(workflow.jobs.changes.if).toContain("github.event.action == 'labeled' && github.event.label.name == 'full-ci'");
    expect(gate.steps[0]?.env?.LOCAL_GATES).toBe(
      "${{ github.event_name == 'pull_request' && github.event.action != 'labeled' && github.event.pull_request.head.repo.full_name == github.repository && !startsWith(github.head_ref, 'release/') && !(github.base_ref == 'main' && github.head_ref == 'next') && !contains(github.event.pull_request.labels.*.name, 'full-ci') }}",
    );
    expect(gate.steps[0]?.env?.RELEASE_PR).toBe(
      "${{ github.event_name == 'pull_request' && (startsWith(github.head_ref, 'release/') || (github.base_ref == 'main' && github.head_ref == 'next')) }}",
    );
    expect(gate.if).toBe("always() && (github.event.action != 'labeled' || github.event.label.name == 'full-ci')");
    expect(workflow.jobs.check.if).toBe(gate.if);
    expect(workflow.jobs.check.needs).toEqual(["ci-ok", "changes"]);
    const releaseScope = workflow.jobs.changes.steps.find((step) => step.run === "bun scripts/release-scope.ts");
    expect(releaseScope).toBeDefined();
  });

  test("evaluates changes.if, LOCAL_GATES, and RELEASE_PR across all five event shapes", () => {
    interface Context {
      eventName: string;
      repo: string;
      headRepo?: string;
      baseRef?: string;
      headRef?: string;
      labels?: string[];
      action?: string;
      eventLabel?: string;
    }
    const evalExpr = (raw: string, ctx: Context): boolean => {
      const expr = raw.replace(/^\$\{\{\s*|\s*\}\}$/g, "");
      const startsWith = (value: string, prefix: string) => value.startsWith(prefix);
      const contains = (list: string[], item: string) => list.includes(item);
      const github = {
        event_name: ctx.eventName,
        repository: ctx.repo,
        base_ref: ctx.baseRef ?? "",
        head_ref: ctx.headRef ?? "",
        event: {
          action: ctx.action ?? "opened",
          label: { name: ctx.eventLabel ?? "" },
          pull_request: {
            head: { repo: { full_name: ctx.headRepo ?? "" } },
            labels: ctx.labels ?? [],
          },
        },
      };
      const js = expr.replace(/github\.event\.pull_request\.labels\.\*\.name/g, "github.event.pull_request.labels");
      return Boolean(new Function("github", "startsWith", "contains", `return (${js});`)(github, startsWith, contains));
    };

    const changesIf = workflow.jobs.changes.if!;
    const localGates = gate.steps[0]!.env!.LOCAL_GATES!;
    const releasePr = gate.steps[0]!.env!.RELEASE_PR!;
    const cases: Array<[string, Context, { changes: boolean; localGates: boolean; releasePr: boolean }]> = [
      ["same-repo release/3.17.3 PR", { eventName: "pull_request", repo: "floor/material", headRepo: "floor/material", baseRef: "main", headRef: "release/3.17.3", labels: [] }, { changes: true, localGates: false, releasePr: true }],
      ["same-repo next->main minor promotion PR", { eventName: "pull_request", repo: "floor/material", headRepo: "floor/material", baseRef: "main", headRef: "next", labels: [] }, { changes: true, localGates: false, releasePr: true }],
      ["same-repo PR with full-ci", { eventName: "pull_request", repo: "floor/material", headRepo: "floor/material", baseRef: "next", headRef: "fix/example", labels: ["full-ci"] }, { changes: true, localGates: false, releasePr: false }],
      ["full-ci added after opening", { eventName: "pull_request", action: "labeled", eventLabel: "full-ci", repo: "floor/material", headRepo: "floor/material", baseRef: "next", headRef: "fix/example" }, { changes: true, localGates: false, releasePr: false }],
      ["another label on a PR with full-ci", { eventName: "pull_request", action: "labeled", eventLabel: "documentation", repo: "floor/material", headRepo: "floor/material", baseRef: "next", headRef: "fix/example", labels: ["documentation", "full-ci"] }, { changes: false, localGates: false, releasePr: false }],
      ["another label on a fork PR", { eventName: "pull_request", action: "labeled", eventLabel: "documentation", repo: "floor/material", headRepo: "contributor/material", baseRef: "next", headRef: "fix/example", labels: ["documentation"] }, { changes: false, localGates: false, releasePr: false }],
      ["ordinary same-repo PR", { eventName: "pull_request", repo: "floor/material", headRepo: "floor/material", baseRef: "next", headRef: "fix/example", labels: [] }, { changes: false, localGates: true, releasePr: false }],
      ["fork PR", { eventName: "pull_request", repo: "floor/material", headRepo: "contributor/material", baseRef: "next", headRef: "fix/example", labels: [] }, { changes: true, localGates: false, releasePr: false }],
      ["push to main", { eventName: "push", repo: "floor/material" }, { changes: true, localGates: false, releasePr: false }],
    ];
    for (const [label, ctx, expected] of cases) {
      expect({
        changes: evalExpr(changesIf, ctx),
        localGates: evalExpr(localGates, ctx),
        releasePr: evalExpr(releasePr, ctx),
      }, label).toEqual(expected);
    }
  });

  test("preserves the prior full run verdict when it skips the second workload", () => {
    const results = skipped(...jobs.filter(job => job !== "changes"));
    expect(passes({ results, previousCi: "success" })).toBe(true);
    expect(passes({ results, previousCi: "failure" })).toBe(false);
    expect(passes({ results, previousCi: "timed_out" })).toBe(false);
    expect(passes({ results: { ...results, changes: "failure" }, previousCi: "success" })).toBe(false);
  });

  test("release PR enforces scoped requirements by release_type (minor, patch, docs)", () => {
    const minor = { ...full, release_type: "minor", speed_readings: "true" };
    expect(passes({ outputs: minor, results: skipped("size-comment"), releasePr: true })).toBe(true);
    for (const job of ["changes", "static", "tests", "build", "package", "browser", "identity", "comparators", "ssr-worker"]) {
      expect(passes({ outputs: minor, results: skipped(job), releasePr: true }), `minor skipped ${job}`).toBe(false);
    }
    expect(passes({ outputs: { ...minor, full: "false" }, releasePr: true }), "minor full=false").toBe(false);
    expect(passes({ outputs: { ...minor, browser: "false" }, releasePr: true }), "minor browser=false").toBe(false);

    const patch = { ...fast, release_type: "patch", speed_readings: "false" };
    expect(passes({ outputs: patch, results: skipped("size-comment", "comparators"), releasePr: true }), "scoped patch").toBe(true);
    expect(passes({ outputs: patch, results: skipped("size-comment", "comparators", "browser"), releasePr: true }), "patch skipped browser").toBe(false);
    const hotPatch = { ...fast, release_type: "patch", speed_readings: "true" };
    expect(passes({ outputs: hotPatch, results: skipped("size-comment", "comparators"), releasePr: true }), "hot-path patch").toBe(true);

    const docs = { ...documents, release_type: "docs", full: "false", browser: "false", speed_readings: "false" };
    expect(passes({ outputs: docs, results: skipped("tests", "build", "package", "size-comment", "browser", "identity", "comparators", "ssr-worker"), releasePr: true }), "docs release").toBe(true);
    expect(passes({ outputs: docs, results: skipped("static", "tests", "build", "package", "size-comment", "browser", "identity", "comparators", "ssr-worker"), releasePr: true }), "docs release skipped static").toBe(false);

    // Even if LOCAL_GATES were somehow true, RELEASE_PR enforces release checks before it.
    expect(passes({ outputs: {}, results: skipped(...jobs), localGates: true, releasePr: true })).toBe(false);
  });

  test("passes the required gate when a same-repository PR skips every CI job", () => {
    const results = skipped(...jobs);
    expect(passes({ results, localGates: true })).toBe(true);
    expect(passes({ results, localGates: false })).toBe(false);
  });

  test("reads every job it needs", () => {
    for (const job of jobs) expect(script).toContain(`needs.${job}.result`);
  });

  test("passes a full run where every job succeeded", () => {
    expect(passes({ outputs: full, results: skipped("size-comment") })).toBe(true);
  });

  for (const job of ["browser", "comparators", "identity", "ssr-worker", "static", "tests", "build", "package"]) {
    test(`fails a full run where ${job} was skipped`, () => {
      expect(passes({ outputs: full, results: skipped(job) })).toBe(false);
    });
  }

  for (const job of jobs) {
    test(`fails when ${job} failed or was cancelled`, () => {
      expect(passes({ outputs: full, results: { [job]: "failure" } })).toBe(false);
      expect(passes({ outputs: full, results: { [job]: "cancelled" } })).toBe(false);
    });
  }

  test("passes a fast-tier run: the selected browser checks ran, the comparators did not", () => {
    expect(passes({ outputs: fast, results: skipped("comparators") })).toBe(true);
  });

  test("fails a fast-tier run whose selected browser checks were skipped", () => {
    expect(passes({ outputs: fast, results: skipped("browser", "comparators") })).toBe(false);
  });

  test("passes a fast-tier run with nothing to run in a browser", () => {
    expect(passes({ outputs: { ...fast, browser: "false" }, results: skipped("browser", "comparators") })).toBe(true);
  });

  test("passes a documents-only change with no browser and no comparator", () => {
    expect(passes({ outputs: documents, results: skipped("browser", "comparators") })).toBe(true);
  });

  // The full-ci label forces every job, on a documents-only change too: the
  // path filter no longer excuses a skipped browser or comparator job.
  test("fails a labelled documents-only change whose browser or comparator jobs were skipped", () => {
    const forced = { ...documents, forced: "true" };
    expect(passes({ outputs: forced, results: skipped("browser", "comparators") })).toBe(false);
    expect(passes({ outputs: forced, results: skipped("browser") })).toBe(false);
    expect(passes({ outputs: forced, results: skipped("comparators") })).toBe(false);
    expect(passes({ outputs: forced })).toBe(true);
  });

  test("passes a push to main that a full run already covers, with every job skipped", () => {
    const results = skipped(...jobs.filter((job) => job !== "changes"));
    expect(passes({ outputs: { ...full, covered: "true" }, results })).toBe(true);
  });

  test("fails a run whose changes job did not succeed and whose jobs were skipped", () => {
    const results = { ...skipped(...jobs.filter((job) => job !== "changes")), changes: "failure" };
    expect(passes({ outputs: {}, results })).toBe(false);
  });

  test("fork PRs run scripts/ci-checks.ts from an archived base commit and ci-ok reports selected and omitted checks", () => {
    const selectStep = workflow.jobs.changes.steps.find((step) => (step.run ?? "").includes("scripts/ci-checks.ts select"));
    expect(selectStep?.env?.CI_FORK_PR).toContain("head.repo.full_name != github.repository");
    expect(selectStep?.env?.BASE_SHA).toBe("${{ github.event.pull_request.base.sha }}");
    expect(selectStep?.env?.CI_CHANGED_LINES).toBe("${{ runner.temp }}/changed-lines.txt");
    expect(selectStep?.run).toContain('git archive "$BASE_SHA"');
    expect(selectStep?.run).not.toContain("CI_HEAD_ROOT");
    expect(selectStep?.run).not.toContain("CI_RUN_ALL=true bun scripts/ci-checks.ts select");
    expect(selectStep?.run).toContain("exit 1");
    const classifyStep = workflow.jobs.changes.steps.find((step) => (step.run ?? "").includes("changed-files.txt"));
    expect(classifyStep?.run).toContain('git diff --text "$BASE_SHA...HEAD" > "$RUNNER_TEMP/changed-lines.txt"');
    expect(gate.steps[0]?.env?.SELECTED_CHECKS).toBe("${{ needs.changes.outputs.selected_checks }}");
    expect(gate.steps[0]?.env?.OMITTED_CHECKS).toBe("${{ needs.changes.outputs.omitted_checks }}");
    expect(gate.steps[0]?.env?.SELECTION_REASON).toBe("${{ needs.changes.outputs.selection_reason }}");

    const res = runGate({
      outputs: {
        ...fast,
        selection_reason: "the fast tier for drawer: 2 of 3 checks",
        selected_checks: "drawer:check smoke:check",
        omitted_checks: "tabs:check",
      },
      results: skipped("comparators"),
    });
    expect(res.exitCode, res.stderr.toString()).toBe(0);
    const out = res.stdout.toString();
    expect(out).toContain("Browser check selection: the fast tier for drawer: 2 of 3 checks");
    expect(out).toContain("Selected browser checks (2): drawer:check smoke:check");
    expect(out).toContain("Not selected (1): tabs:check");
  });
});
