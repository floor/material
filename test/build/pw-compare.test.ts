// test/build/pw-compare.test.ts
//
// The comparison run's own steps, in bash, with the files a run would have. A
// pull request cites its table as proof, so the table must fail on a red pair
// nobody has an issue for, and the opt-in bar prototype must be measured
// against the revision its branch left next at, never against itself.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Step { name?: string; id?: string; run?: string; uses?: string; with?: Record<string, unknown>; env?: Record<string, string> }
const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/pw-compare.yml").text()) as {
  jobs: Record<string, { needs?: string | string[]; outputs?: Record<string, string>; steps: Step[] }>;
};
const step = (job: string, name: string): Step => workflow.jobs[job]!.steps.find((one) => one.name === name)!;

const scratch = mkdtempSync(join(tmpdir(), "pw-compare-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** A step as the runner starts one with `shell: bash`. */
const bash = (script: string, cwd: string, env: Record<string, string> = {}) => {
  const ran = Bun.spawnSync(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", script], { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  return { code: ran.exitCode, output: ran.stdout.toString() + ran.stderr.toString() };
};

describe("the opt-in bar prototype's base", () => {
  const find = step("build", "Find the base revision");

  test("is one output of the build job, for the checkout and the check alike", () => {
    expect(find.id).toBe("base");
    expect(workflow.jobs.build!.outputs?.base).toBe("${{ steps.base.outputs.sha }}");
    expect(workflow.jobs.compare!.needs).toBe("build");
    const base = "${{ needs.build.outputs.base }}";
    expect(step("compare", "Base revision for the opt-in bar prototype").with?.ref).toBe(base);
    expect(step("compare", "Compare").env?.PROTOTYPE_BASE_SHA).toBe(base);
  });

  test("is found in a full clone", () => {
    const steps = workflow.jobs.build!.steps;
    const checkout = steps.findIndex((one) => one.uses?.startsWith("actions/checkout@"));
    expect(steps[checkout]!.with?.["fetch-depth"]).toBe(0);
    expect(checkout).toBeLessThan(steps.indexOf(find));
  });

  test("is where the branch left next, and never the revision under test", () => {
    const repo = join(scratch, "repo");
    mkdirSync(repo);
    const git = (...args: string[]): string => {
      const ran = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: repo, stdout: "pipe", stderr: "pipe" });
      expect(ran.exitCode, ran.stderr.toString()).toBe(0);
      return ran.stdout.toString().trim();
    };
    const commit = (message: string): string => { git("commit", "-q", "--allow-empty", "-m", message); return git("rev-parse", "HEAD"); };
    const output = join(scratch, "output");
    const run = () => { writeFileSync(output, ""); return { ...bash(find.run!, repo, { GITHUB_OUTPUT: output }), said: readFileSync(output, "utf8") }; };

    git("init", "-q", "-b", "next");
    commit("one");
    const left = commit("two");
    git("switch", "-q", "-c", "branch");
    commit("the branch's own");
    git("update-ref", "refs/remotes/origin/next", left);
    expect(run()).toMatchObject({ code: 0, said: `sha=${left}\n` });

    // next moved on after the branch left it.
    git("switch", "-q", "next");
    const ahead = commit("three");
    git("update-ref", "refs/remotes/origin/next", ahead);
    git("switch", "-q", "branch");
    expect(run()).toMatchObject({ code: 0, said: `sha=${left}\n` });

    // On next itself the base would be the revision under test.
    git("switch", "-q", "next");
    const itself = run();
    expect(itself.code).toBe(1);
    expect(itself.said).toBe("");
    expect(itself.output).toContain("the merge base with next is the revision under test");
  });
});

describe("the table", () => {
  const table = step("table", "One table").run!;
  const pair = (name: string, result: string): string => ["PAIR", name, "script", "chromium=passed", "firefox=-", "webkit=-", "1s/1s", result].join("\t");
  const planted = ["PLANT", "one", "fails in chromium: x"].join("\t");
  let runs = 0;
  const run = (results: Record<string, string>, known: string) => {
    const cwd = join(scratch, `table-${runs++}`);
    mkdirSync(join(cwd, "browser-checks"), { recursive: true });
    mkdirSync(join(cwd, "lines/lines-0"), { recursive: true });
    writeFileSync(join(cwd, "browser-checks/parts.tsv"), `# part\tname\n1\tone\n1\ttwo\n`);
    writeFileSync(join(cwd, "browser-checks/plants.tsv"), `# name\n` + "one\ta\tb\n");
    writeFileSync(join(cwd, "browser-checks/known-red.tsv"), known);
    writeFileSync(join(cwd, "lines/lines-0/lines.txt"), `${Object.entries(results).map(([name, result]) => pair(name, result)).join("\n")}\n${planted}\n`);
    const summary = join(cwd, "summary.md");
    const ran = bash(table, cwd, { GITHUB_STEP_SUMMARY: summary, GITHUB_SHA: "test" });
    return { ...ran, summary: ran.output.includes("pairs:") ? readFileSync(summary, "utf8") : "" };
  };
  const listed = "# name\tissue\ntwo\t#2027\n";
  const red = "equal-red: five at 320px";

  test("passes when every pair is equal", () => {
    expect(run({ one: "equal", two: "equal" }, "# name\tissue\n").code).toBe(0);
    expect(run({ one: "equal", two: "equal" }, listed).code).toBe(0);
  });

  test("fails on a pair that is red on both sides and has no issue", () => {
    const ran = run({ one: "equal", two: red }, "# name\tissue\n");
    expect(ran.code).toBe(1);
    expect(ran.output).toContain("1 equal-red (0 known, 1 without an issue)");
    expect(run({ one: red, two: red }, listed).code).toBe(1);
  });

  test("accepts a red pair listed with its issue, and names the issue", () => {
    const ran = run({ one: "equal", two: red }, listed);
    expect(ran.code, ran.output).toBe(0);
    expect(ran.output).toContain("1 equal-red (1 known, 0 without an issue)");
    expect(ran.summary).toContain("| known, #2027: equal-red: five at 320px |");
  });

  test("the list excuses no pair that differs, and no line without an issue number", () => {
    expect(run({ one: "equal", two: "DIFFERS: the spec passes" }, listed).code).toBe(1);
    const bare = run({ one: "equal", two: red }, "two\tsoon\n");
    expect(bare.code).toBe(1);
    expect(bare.output).toContain("known-red.tsv");
  });

  test("the repository's list names compared checks, each with an issue", () => {
    const rows = (file: string): string[][] => readFileSync(`browser-checks/${file}`, "utf8").split("\n").filter((row) => row && !row.startsWith("#")).map((row) => row.split("\t"));
    const compared = rows("parts.tsv").map(([, name]) => name);
    for (const [name, issue] of rows("known-red.tsv")) {
      expect(compared).toContain(name);
      expect(issue).toMatch(/^#\d+$/);
    }
  });
});

test("each command another script gives a check is one package.json does not give, from a script that names the check", () => {
  const commands = Object.values((JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts).join("\n");
  const listed = readFileSync("browser-checks/started-by.tsv", "utf8").split("\n").filter((row) => row && !row.startsWith("#")).map((row) => row.split("\t"));
  expect(listed.length).toBeGreaterThan(0);
  for (const [name, args, parent] of listed) {
    expect(args).toStartWith("--");
    expect(commands).not.toContain(`scripts/check-${name}.ts`);
    expect(readFileSync(parent!, "utf8")).toContain(`"scripts/check-${name}.ts"`);
  }
});

test("the comparison tools' own selftests pass", () => {
  for (const tool of ["compare", "timings"]) {
    const ran = Bun.spawnSync(["bun", `browser-checks/${tool}.ts`, "selftest"], { stdout: "pipe", stderr: "pipe" });
    expect(ran.exitCode, ran.stderr.toString()).toBe(0);
  }
});
