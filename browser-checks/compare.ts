/**
 * Run each converted check both ways and compare: the script, as
 * `package.json` runs it, and its spec, in the three projects.
 *
 *   bun browser-checks/compare.ts run <name>...
 *   bun browser-checks/compare.ts part <number>
 *   bun browser-checks/compare.ts plants [name...]
 *   bun browser-checks/compare.ts selftest
 *
 * Run from the repository root, after `bun run build`. `<name>` is the spec's
 * name without `.pw.ts`, in `browser-checks/` or `browser-checks/on-demand/`;
 * an on-demand spec runs with `PW_ON_DEMAND=1`. `part` runs the names `browser-checks/parts.tsv`
 * gives that number (part, name), so one part is one job in its own checkout.
 *
 * `run` prints one line for each pair, starting with `PAIR`, and exits 1 when
 * a pair differs. A pair is `equal` when the script passes, the spec names the
 * engines the script opened, and the spec passes in each of them; it has no
 * test in the others. The engines are recorded while the script runs
 * (`record-launches.ts`), never read from the spec. `equal-red` means both
 * fail with the same message: a match to read, never an acceptance. The table
 * of a comparison run fails on one, unless `browser-checks/known-red.tsv`
 * lists the pair with its issue.
 * Under a pair whose script failed, lines starting with `SCRIPT` give the
 * script's own failing lines, the first five.
 *
 * `plants` reads `browser-checks/plants.tsv` (name, text, replacement). For
 * each line, or each line of the names given, it runs a copy of the spec with that one text changed, prints a
 * line starting with `PLANT`, and exits 1 unless every copy fails. A green
 * spec proves nothing until it has been seen red.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import browserCommandSwitch from "./command-switch.json";
import { ENGINES, namedEngines, type Engine } from "./named-engines";

const root = resolve(import.meta.dir, "..");
const ON_DEMAND = "browser-checks/on-demand/";

/** A spec's path from the root: in `browser-checks/`, else in its on-demand folder. */
const specOf = (name: string): string =>
  existsSync(join(root, `browser-checks/${name}.pw.ts`)) ? `browser-checks/${name}.pw.ts` : `${ON_DEMAND}${name}.pw.ts`;
/** The gate gave a lane this long. */
const CHILD_TIMEOUT_MS = 1_800_000;

interface Side { ok: boolean; message: string }
type SpecResult = Record<Engine, { statuses: string[]; message: string }>;

// eslint-disable-next-line no-control-regex -- stripping ANSI colour codes needs ESC.
const stripAnsi = (text: string): string => text.replace(/\x1b\[[0-9;]*m/g, "");

/**
 * What failed, without the prefixes the two runners add. Bun prints an
 * uncaught throw as `error: message`, after whatever the script logged; the
 * runner's report starts with the error's name. A message that ends with a
 * colon (`Expected values to be strictly equal:`) carries its values on the
 * next lines, up to the stack; any other message is its own line and nothing
 * more, because Bun prints the error's fields under it and the report does
 * not.
 */
export const failureLine = (output: string): string => {
  const lines = stripAnsi(output).split("\n").map((line) => line.trim()).filter(Boolean);
  const thrown = lines.findIndex((line) => /^error:\s/.test(line));
  const named = lines.findIndex((line) => /^\w*Error\b/.test(line));
  // A script that sets its exit code without throwing prints its failures
  // last, on stderr, which follows stdout here: with no thrown line, the
  // last line is the one reported.
  const at = thrown !== -1 ? thrown : named !== -1 ? named : lines.length - 1;
  const head = lines[at]?.replace(/^(?:error:\s*)?(?:\w*Error(?: \[\w+\])?:\s*)*/, "") ?? "";
  if (!head.endsWith(":")) return head.slice(0, 200);
  const stack = lines.findIndex((line, index) => index > at && /^at\s/.test(line));
  return [head, ...lines.slice(at + 1, stack === -1 ? at + 6 : Math.min(stack, at + 6))].join(" ").slice(0, 200);
};

/**
 * The lines a failed script printed about its failures, the first five: those
 * that say FAIL, or, from a script that never does, the last five it printed
 * before the stack.
 */
export const failingLines = (output: string): string[] => {
  const lines = stripAnsi(output).split("\n").map((line) => line.trim()).filter((line) => line && !/^at\s/.test(line));
  const said = lines.filter((line) => /\bFAIL\b/.test(line));
  return (said.length ? said.slice(0, 5) : lines.slice(-5)).map((line) => line.slice(0, 400));
};

/**
 * `equal`, `equal-red: message`, or `DIFFERS: why`. `launched` holds the
 * engines the script opened, `named` the ones the spec's `engines(...)` line
 * names. A script that failed may have stopped before its last engine, so
 * only one that passed is held to opening every engine the spec names.
 */
export const verdict = (baseline: Side, launched: Engine[], named: Engine[], spec: SpecResult): string => {
  const red = (engine: Engine): boolean => spec[engine].statuses.some((status) => status !== "passed" && status !== "skipped");
  const failed = ENGINES.filter(red);
  const unnamed = launched.filter((engine) => !named.includes(engine));
  if (unnamed.length) return `DIFFERS: the script opened ${unnamed.join(" and ")}, the spec does not name it`;
  const unopened = named.filter((engine) => !launched.includes(engine));
  if (baseline.ok && unopened.length) return `DIFFERS: the spec names ${unopened.join(" and ")}, the script did not open it`;
  if (!baseline.ok) {
    if (!failed.length) return `DIFFERS: the script fails (${baseline.message}), the spec passes`;
    const same = failed.some((engine) => spec[engine].message === baseline.message);
    return same ? `equal-red: ${baseline.message}` : `DIFFERS: the script fails at "${baseline.message}", the spec at "${spec[failed[0]!].message}"`;
  }
  for (const engine of ENGINES) {
    const { statuses, message } = spec[engine];
    if (red(engine)) return `DIFFERS: the script passes, the spec is ${statuses.join(",")} in ${engine}: ${message}`;
    const passed = statuses.includes("passed");
    if (named.includes(engine) && !passed) return `DIFFERS: the script runs in ${engine}, the spec has no passed test there`;
    if (!named.includes(engine) && passed) return `DIFFERS: the spec names no ${engine}, and a test passed there`;
  }
  return "equal";
};

const rows = (file: string): string[][] =>
  readFileSync(join(root, "browser-checks", file), "utf8").split("\n").filter((row) => row && !row.startsWith("#")).map((row) => row.split("\t"));

/**
 * The script's argument lists, one for each different way the manifest runs
 * or ran it, or, for a script that only another script starts with arguments, the
 * ways `browser-checks/started-by.tsv` lists. Else the bare command.
 */
export const commandsFor = (script: string): string[][] => {
  const scripts = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
  const found = new Set<string>();
  for (const line of [...Object.values(scripts), ...Object.values(browserCommandSwitch).map(({ before }) => before)]) {
    for (const step of line.split("&&")) {
      const words = step.trim().split(/\s+/);
      if (words.includes(script)) found.add(words.slice(words.indexOf(script) + 1).join(" "));
    }
  }
  if (!found.size) for (const [name, args] of rows("started-by.tsv")) if (script === `scripts/check-${name}.ts`) found.add(args!);
  return found.size ? [...found].map((args) => (args ? args.split(" ") : [])) : [[]];
};

const child = async (command: string[], env: Record<string, string> = {}): Promise<{ code: number; output: string; seconds: number }> => {
  const started = performance.now();
  const proc = Bun.spawn(command, { cwd: root, stdout: "pipe", stderr: "pipe", env: { ...Bun.env, ...env }, timeout: CHILD_TIMEOUT_MS });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { code, output: `${out}\n${err}`, seconds: Math.round((performance.now() - started) / 1000) };
};

interface Suite { suites?: Suite[]; specs?: { tests: { projectName: string; results: { status: string; error?: { message?: string } }[] }[] }[] }

const runSpec = async (spec: string): Promise<{ result: SpecResult; seconds: number; loadError: string }> => {
  const report = join(tmpdir(), `browser-checks-compare-${process.pid}.json`);
  const env: Record<string, string> = { PLAYWRIGHT_JSON_OUTPUT_FILE: report };
  // The config leaves the on-demand folder out unless asked.
  if (spec.startsWith(ON_DEMAND)) env.PW_ON_DEMAND = "1";
  const ran = await child(["bunx", "--bun", "playwright", "test", spec, "--reporter=json"], env);
  const result = Object.fromEntries(ENGINES.map((engine) => [engine, { statuses: [] as string[], message: "" }])) as SpecResult;
  if (!existsSync(report)) return { result, seconds: ran.seconds, loadError: failureLine(ran.output) || `no report, exit ${ran.code}` };
  const json = JSON.parse(readFileSync(report, "utf8")) as Suite & { errors?: { message?: string }[] };
  rmSync(report);
  const walk = (suite: Suite): void => {
    for (const item of suite.specs ?? []) {
      for (const test of item.tests) {
        const last = test.results.at(-1);
        const slot = result[test.projectName as Engine];
        slot.statuses.push(last?.status ?? "none");
        if (last?.error?.message && !slot.message) slot.message = failureLine(last.error.message);
      }
    }
    for (const inner of suite.suites ?? []) walk(inner);
  };
  walk(json);
  return { result, seconds: ran.seconds, loadError: json.errors?.length ? failureLine(json.errors[0]!.message ?? "") || "the report names an error" : "" };
};

const engineColumns = (result: SpecResult): string[] => ENGINES.map((engine) => `${engine}=${result[engine].statuses.join(",") || "-"}`);

/**
 * Runs the script and says which engines it opened. `BUN_OPTIONS` reaches the
 * Bun processes it starts too: some scripts start themselves for each engine.
 */
const runScript = async (script: string, args: string[]): Promise<{ code: number; output: string; seconds: number; launched: Engine[] }> => {
  const record = join(tmpdir(), `browser-checks-launched-${process.pid}.txt`);
  rmSync(record, { force: true });
  const options = [Bun.env.BUN_OPTIONS, `--preload=${join(import.meta.dir, "record-launches.ts")}`].filter(Boolean).join(" ");
  const ran = await child(["bun", "run", script, ...args], { BUN_OPTIONS: options, RECORD_LAUNCHES: record });
  const names = existsSync(record) ? readFileSync(record, "utf8").split("\n") : [];
  rmSync(record, { force: true });
  return { ...ran, launched: ENGINES.filter((engine) => names.includes(engine)) };
};

const runPairs = async (names: string[]): Promise<void> => {
  const counts = { equal: 0, "equal-red": 0, DIFFERS: 0 };
  for (const name of names) {
    const script = `scripts/check-${name}.ts`;
    const spec = specOf(name);
    assert(existsSync(join(root, script)), `no ${script}`);
    assert(existsSync(join(root, spec)), `no ${spec}`);
    const baseline: Side = { ok: true, message: "" };
    let baselineSeconds = 0;
    const said: string[] = [];
    const launched = new Set<Engine>();
    for (const args of commandsFor(script)) {
      const ran = await runScript(script, args);
      for (const engine of ran.launched) launched.add(engine);
      baselineSeconds += ran.seconds;
      if (ran.code !== 0) said.push(...failingLines(ran.output));
      if (ran.code !== 0 && baseline.ok) Object.assign(baseline, { ok: false, message: failureLine(ran.output) || `exit ${ran.code}` });
    }
    const { result, seconds, loadError } = await runSpec(spec);
    const outcome = loadError ? `DIFFERS: the spec did not load: ${loadError}` : verdict(baseline, [...launched], namedEngines(readFileSync(join(root, spec), "utf8")), result);
    counts[outcome.split(":")[0] as keyof typeof counts]++;
    console.log(["PAIR", name, baseline.ok ? "script=passed" : "script=FAILED", ...engineColumns(result), `${baselineSeconds}s/${seconds}s`, outcome].join("\t"));
    for (const line of said.slice(0, 5)) console.log(["SCRIPT", name, line].join("\t"));
  }
  console.log(`SUM\t${names.length} pairs: ${counts.equal} equal, ${counts["equal-red"]} equal-red, ${counts.DIFFERS} differ`);
  if (counts.DIFFERS) process.exit(1);
};

const [mode, ...rest] = process.argv.slice(2);

if (mode === "selftest") {
  const spec = (chromium: string[], firefox: string[], webkit: string[], message = ""): SpecResult => ({
    chromium: { statuses: chromium, message }, firefox: { statuses: firefox, message }, webkit: { statuses: webkit, message },
  });
  const green = { ok: true, message: "" };
  const red = { ok: false, message: "five at 320px" };
  assert.equal(verdict(green, ["chromium", "webkit"], ["chromium", "webkit"], spec(["passed"], ["skipped"], ["passed"])), "equal");
  assert.equal(verdict(green, ["chromium", "webkit"], ["chromium", "webkit"], spec(["passed", "skipped"], ["skipped", "skipped"], ["skipped", "passed"])), "equal");
  assert.match(verdict(green, ["chromium", "webkit"], ["chromium", "webkit"], spec(["passed"], ["skipped"], ["failed"], "x")), /^DIFFERS: the script passes, the spec is failed in webkit: x/);
  assert.match(verdict(green, ["chromium"], ["chromium"], spec(["passed"], ["passed"], ["skipped"])), /^DIFFERS: the spec names no firefox/);
  assert.match(verdict(green, ["chromium"], ["chromium"], spec([], ["skipped"], ["skipped"])), /^DIFFERS: the script runs in chromium, the spec has no passed test there/);
  assert.match(verdict(green, ["chromium"], ["chromium"], spec(["skipped"], ["skipped"], ["skipped"])), /^DIFFERS: the script runs in chromium/);
  assert.match(verdict(green, ["chromium"], ["chromium"], spec(["timedOut"], ["skipped"], ["skipped"], "Test timeout")), /^DIFFERS: the script passes, the spec is timedOut in chromium/);
  assert.match(verdict(red, ["chromium"], ["chromium"], spec(["passed"], ["skipped"], ["skipped"])), /^DIFFERS: the script fails \(five at 320px\), the spec passes/);
  assert.equal(verdict(red, ["chromium"], ["chromium"], spec(["failed"], ["skipped"], ["skipped"], "five at 320px")), "equal-red: five at 320px");
  assert.match(verdict(red, ["chromium"], ["chromium"], spec(["failed"], ["skipped"], ["skipped"], "six")), /^DIFFERS: the script fails at "five at 320px", the spec at "six"/);
  // The spec is held to the engines the script opened, not to the ones it names itself.
  assert.equal(verdict(green, ["chromium", "webkit"], ["chromium"], spec(["passed"], [], [])), "DIFFERS: the script opened webkit, the spec does not name it");
  assert.equal(verdict(green, ["chromium"], ["chromium", "webkit"], spec(["passed"], [], ["passed"])), "DIFFERS: the spec names webkit, the script did not open it");
  assert.equal(verdict(green, [], ["chromium"], spec(["passed"], [], [])), "DIFFERS: the spec names chromium, the script did not open it");
  assert.equal(verdict(red, ["chromium", "firefox"], ["chromium"], spec(["failed"], [], [], "five at 320px")), "DIFFERS: the script opened firefox, the spec does not name it");
  // A script that failed in its first engine never opened the second.
  assert.equal(verdict(red, ["chromium"], ["chromium", "webkit"], spec(["failed"], [], ["passed"], "five at 320px")), "equal-red: five at 320px");
  // package.json's ways; the ways a parent starts a script no package.json line runs; else the bare command.
  assert.deepEqual(commandsFor("scripts/check-ssr-upgrade.ts"), [["--engine=chromium"], ["--engine=webkit"]]);
  assert.deepEqual(commandsFor("scripts/check-scaffold-element.ts"), [["--engine=chromium"], ["--engine=firefox"], ["--engine=webkit"]]);
  assert.deepEqual(commandsFor("scripts/check-scaffold-frame.ts"), [[]]);
  assert.equal(failureLine("120 | assert(x)\n\x1b[31merror\x1b[0m: AssertionError [ERR_ASSERTION]: five at 320px\n    at x"), "five at 320px");
  assert.equal(failureLine("AssertionError [ERR_ASSERTION]: five at 320px"), "five at 320px");
  assert.equal(failureLine("Error: 2 of 40 checks failed\n  at y"), "2 of 40 checks failed");
  assert.equal(failureLine("AssertionError: Expected values to be strictly equal:\n\ntrue !== false\n\n      at check (x.ts:3:1)"), "Expected values to be strictly equal: true !== false");
  // Bun's print of a throw comes after the script's own lines and before the error's fields.
  assert.equal(failureLine("FAIL chromium/ltr: dot\nAssertionError: logged, not thrown\nerror: Failed #1082 check (4 failure(s)).\n      at x"), "Failed #1082 check (4 failure(s)).");
  assert.equal(failureLine("error: PROTOTYPE_BASE_SHA must name the base\n generatedMessage: false,\n actual: undefined,\n      at x"), "PROTOTYPE_BASE_SHA must name the base");
  assert.equal(failureLine("TimeoutError: page.waitForFunction: Timeout 15000ms exceeded.\n log: [],\n      at x"), "page.waitForFunction: Timeout 15000ms exceeded.");
  assert.equal(failureLine("ok one\nok two"), "ok two");
  // What the script logged first is not what failed: its collected failures come last.
  assert.equal(failureLine("inside: captured=true before=-61.2 after=-90.3\n4/5 cases passed\n\nlost capture: the drag moved the field before the loss"), "lost capture: the drag moved the field before the loss");
  assert.equal(failureLine(""), "");
  assert.deepEqual(failingLines("PASS a\nPASS b\n\n\x1b[31mFAIL\x1b[0m c: got 1, want 2\nFAIL d\nCHECK FAILED (2/4 failed)"), ["FAIL c: got 1, want 2", "FAIL d"]);
  assert.deepEqual(failingLines("FAIL 1\nFAIL 2\nFAIL 3\nFAIL 4\nFAIL 5\nFAIL 6"), ["FAIL 1", "FAIL 2", "FAIL 3", "FAIL 4", "FAIL 5"]);
  assert.deepEqual(failingLines("ok\nFAILURES (1):\nwebkit: no growth\n    at x (y.ts:1:1)"), ["ok", "FAILURES (1):", "webkit: no growth"]);
  assert.deepEqual(failingLines(""), []);
  assert.deepEqual(namedEngines('import { engines, test } from "./fixtures";\nengines("chromium", "webkit");\n'), ["chromium", "webkit"]);
  assert.deepEqual(namedEngines('import { engines as ranIn, test } from "./fixtures";\nconst engines = [1];\nranIn("firefox");\n'), ["firefox"]);
  assert.deepEqual(namedEngines('import { test } from "./fixtures";\n'), ["chromium", "firefox", "webkit"]);
  console.log("selftest passed");
} else if (mode === "run" && rest.length) {
  await runPairs(rest);
} else if (mode === "part" && rest.length === 1) {
  const names = rows("parts.tsv").filter(([part]) => part === rest[0]).map(([, name]) => name!);
  assert(names.length, `parts.tsv has no part ${rest[0]}`);
  await runPairs(names);
} else if (mode === "plants") {
  let missed = 0;
  for (const [name, text, replacement] of rows("plants.tsv").filter(([name]) => !rest.length || rest.includes(name!))) {
    assert(name && text && replacement && text !== replacement, `plants.tsv: name, text, replacement; got ${name}`);
    // The copy sits beside its spec, so the spec's relative imports still resolve.
    const spec = join(root, specOf(name));
    const copy = join(dirname(spec), "zz-plant.pw.ts");
    const source = readFileSync(spec, "utf8");
    assert.equal(source.split(text).length - 1, 1, `${name}: the text to change must occur once`);
    writeFileSync(copy, source.replace(text, () => replacement));
    let line: string;
    try {
      const { result, loadError } = await runSpec(relative(root, copy));
      const failed = ENGINES.filter((engine) => result[engine].statuses.includes("failed"));
      if (loadError) line = `MISSED: the changed spec did not load: ${loadError}`;
      else if (!failed.length) line = `MISSED: the changed spec did not fail (${engineColumns(result).join(" ")})`;
      else line = `fails in ${failed.join(",")}: ${result[failed[0]!].message}`;
    } finally {
      rmSync(copy);
    }
    if (line.startsWith("MISSED")) missed++;
    console.log(["PLANT", name, line].join("\t"));
  }
  if (missed) process.exit(1);
} else {
  console.error("usage: bun browser-checks/compare.ts run <name>... | part <number> | plants [name...] | selftest");
  process.exit(2);
}
