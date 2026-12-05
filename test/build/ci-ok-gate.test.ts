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
const passes = (run: Run): boolean => {
  const rendered = render(run);
  expect(rendered).not.toContain("${{");
  return Bun.spawnSync(["bash", "-e", "-c", rendered], {
    env: { ...process.env, LOCAL_GATES: String(run.localGates ?? false) },
    stdout: "pipe", stderr: "pipe",
  }).exitCode === 0;
};

// What the changes job says for each kind of run.
const full = { library: "true", checks: "false", run_all: "false", full: "true", forced: "false", browser: "true", covered: "false" };
const fast = { ...full, full: "false" };
const documents = { ...full, library: "false" };
const skipped = (...names: string[]): Record<string, string> => Object.fromEntries(names.map((name) => [name, "skipped"]));

describe("ci-ok", () => {
  test("runs CI work on fork pull requests and all non-PR events", () => {
    expect(workflow.jobs.changes.if).toBe("github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name != github.repository");
    expect(gate.steps[0]?.env?.LOCAL_GATES).toBe("${{ github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository }}");
    expect(gate.if).toBe("always()");
    expect(workflow.jobs.check.if).toBe("always()");
    expect(workflow.jobs.check.needs).toEqual(["ci-ok", "changes"]);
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
});
