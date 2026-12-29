/**
 * How long each spec takes in each engine, and how a set of specs is packed
 * into lanes that run side by side.
 *
 *   bun browser-checks/timings.ts plan <lanes> [spec...]
 *   bun browser-checks/timings.ts run <lane>/<lanes> [spec...]
 *   bun browser-checks/timings.ts fold <file...>
 *   bun browser-checks/timings.ts selftest
 *
 * A unit is one spec in one engine it names. `plan` packs the units of the
 * named specs (every spec when none is named) into lanes by their seconds in
 * `timings.json`, the longest first into the lightest lane, and prints each
 * lane's spec files by engine and its expected seconds. `run` runs one lane of that plan, one
 * `playwright test` process for each unit, as the comparison ran them, and
 * prints a START line before each unit, a UNIT line after it and a LANE line
 * at the end; it exits 1 when a unit failed, did not run or skipped every
 * test. A spec that leaves an engine out in its file-level `engines(...)` line
 * has no unit there.
 * `fold` reads UNIT lines from the files it is given and writes the seconds of
 * the units that passed into `timings.json`.
 *
 * A unit with no seconds on record counts as the median of those that have.
 *
 * With no spec named, the plan holds the specs a plain run holds: the ones in
 * `browser-checks/`. A spec under `browser-checks/on-demand/` is planned only
 * when it is named, and its lane then runs with `PW_ON_DEMAND=1`.
 *
 * `BROWSERS` narrows `plan` and `run` to the engines it names, separated by
 * spaces as the browsers action reads it: `BROWSERS=chromium` plans the
 * Chromium units only. A name that is no engine is an error. A named spec
 * with no unit in those engines is not run, and is printed on a NONE line.
 */
import { strict as assert } from "node:assert";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENGINES, type Engine, namedEngines } from "./named-engines";

const root = join(import.meta.dir, "..");
const FILE = join(import.meta.dir, "timings.json");

export type Timings = Record<string, Partial<Record<Engine, number>>>;
export interface Unit { spec: string; engine: Engine; seconds: number }

const median = (values: number[]): number => {
  if (!values.length) return 10;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
};

/** The engines `BROWSERS` names, in the order they run; every engine when it names none. */
export const askedEngines = (value: string | undefined): Engine[] => {
  const names = (value ?? "").split(/\s+/).filter(Boolean);
  const unknown = names.filter((name) => !ENGINES.includes(name as Engine));
  if (unknown.length) throw new Error(`BROWSERS names no engine: ${unknown.join(" ")} (the engines are ${ENGINES.join(" ")})`);
  return ENGINES.filter((engine) => !names.length || names.includes(engine));
};

/** One unit for each engine each spec names, among the engines asked for, with its seconds on record. */
export const unitsOf = (specs: string[], named: (spec: string) => Engine[], timings: Timings, engines: readonly Engine[] = ENGINES): Unit[] => {
  const fallback = median(Object.values(timings).flatMap((engines) => Object.values(engines)));
  return specs.flatMap((spec) => named(spec).filter((engine) => engines.includes(engine)).map((engine) => ({ spec, engine, seconds: timings[spec]?.[engine] ?? fallback })));
};

/** The specs that have no unit: each names none of the engines asked for. */
export const withoutUnit = (specs: string[], units: Unit[]): string[] => specs.filter((spec) => !units.some((unit) => unit.spec === spec));

/** Assign the longest work first to the lane holding the fewest seconds. */
export const packBySeconds = <T extends { seconds: number }>(work: readonly T[], lanes: number): T[][] => {
  const packed: T[][] = Array.from({ length: lanes }, () => []);
  const load = new Array<number>(lanes).fill(0);
  const order = [...work].sort((a, b) => b.seconds - a.seconds);
  for (const item of order) {
    const lightest = load.indexOf(Math.min(...load));
    packed[lightest]!.push(item);
    load[lightest]! += item.seconds;
  }
  return packed;
};

export const pack = <T extends Unit>(units: T[], lanes: number): T[][] =>
  packBySeconds([...units].sort((a, b) => a.spec.localeCompare(b.spec) || a.engine.localeCompare(b.engine)), lanes);

const secondsOf = (units: Unit[]): number => Math.round(units.reduce((sum, unit) => sum + unit.seconds, 0));

/** A lane's units as one list of spec files for each engine in it. */
export const commandsOf = (lane: Unit[], pathOf: (spec: string) => string = (spec) => `browser-checks/${spec}.pw.ts`): { engine: Engine; files: string[] }[] =>
  ENGINES.map((engine) => ({ engine, files: lane.filter((unit) => unit.engine === engine).map((unit) => pathOf(unit.spec)).sort() }))
    .filter((command) => command.files.length);

/** UNIT lines from `run`, read back: the seconds of the units that passed. */
export const folded = (text: string, into: Timings = {}): Timings => {
  for (const line of text.split("\n")) {
    const [tag, spec, engine, status, seconds] = line.split("\t");
    if (tag !== "UNIT" || status !== "passed" || !spec || !ENGINES.includes(engine as Engine)) continue;
    (into[spec] ??= {})[engine as Engine] = Number(seconds);
  }
  return Object.fromEntries(Object.keys(into).sort().map((spec) => [spec, into[spec]!]));
};

interface Suite {
  file?: string;
  suites?: Suite[];
  specs?: { tests: { projectName: string; results: { status: string; duration: number; error?: { message?: string } }[] }[] }[];
}

/** What a JSON report says of each spec, by its name: its status, seconds and first failure. */
export const reportOf = (json: Suite): Map<string, { status: string; seconds: number; message: string }> => {
  const found = new Map<string, { status: string; seconds: number; message: string }>();
  const walk = (suite: Suite, file: string): void => {
    for (const item of suite.specs ?? []) {
      for (const test of item.tests) {
        const slot = found.get(file) ?? { status: "skipped", seconds: 0, message: "" };
        const last = test.results.at(-1);
        slot.seconds += test.results.reduce((sum, result) => sum + result.duration, 0) / 1000;
        if (last && last.status !== "passed" && last.status !== "skipped") {
          slot.status = "failed";
          // eslint-disable-next-line no-control-regex -- stripping ANSI colour codes needs ESC.
          slot.message ||= (last.error?.message ?? last.status).replace(/\x1b\[[0-9;]*m/g, "").split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 2).join(" ").slice(0, 200);
        } else if (last?.status === "passed" && slot.status !== "failed") slot.status = "passed";
        found.set(file, slot);
      }
    }
    for (const inner of suite.suites ?? []) walk(inner, inner.file ?? file);
  };
  for (const suite of json.suites ?? []) walk(suite, suite.file ?? "");
  // The report names a file from `browser-checks/`: `x.pw.ts` or `on-demand/x.pw.ts`.
  return new Map([...found].map(([file, said]) => [file.replace(/^.*\//, "").replace(/\.pw\.ts$/, ""), said]));
};

/** Only a passed test counts: a unit is planned where its spec names the engine, so one that skipped every test checked nothing. */
export const unitFailed = (status: string): boolean => status !== "passed";

const ON_DEMAND = "browser-checks/on-demand/";
const everySpec = (): string[] => readdirSync(import.meta.dir).filter((file) => file.endsWith(".pw.ts")).map((file) => file.slice(0, -".pw.ts".length)).sort();
/** A spec's path from the root: in `browser-checks/`, else in its on-demand folder. */
const pathOf = (spec: string): string => (existsSync(join(root, `browser-checks/${spec}.pw.ts`)) ? `browser-checks/${spec}.pw.ts` : `${ON_DEMAND}${spec}.pw.ts`);
const namedIn = (spec: string): Engine[] => namedEngines(readFileSync(join(root, pathOf(spec)), "utf8"));
const onRecord = (): Timings => (existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as Timings) : {});

const planned = (lanes: number, specs: string[]): Unit[][] => {
  const engines = askedEngines(Bun.env.BROWSERS);
  const units = unitsOf(specs.length ? specs : everySpec(), namedIn, onRecord(), engines);
  // A spec that was named and has nothing to run is said, not passed over.
  for (const spec of withoutUnit(specs, units)) console.log(`NONE\t${spec}\tnames none of: ${engines.join(" ")}`);
  return pack(units, lanes);
};

const plan = (lanes: number, specs: string[]): void => {
  planned(lanes, specs).forEach((lane, index) => {
    console.log(`LANE\t${index + 1}/${lanes}\t${lane.length} units\texpected ${secondsOf(lane)}s`);
    for (const { engine, files } of commandsOf(lane, pathOf)) console.log(`${engine}\t${files.length} specs\t${files.join(" ")}`);
  });
};

/** Run one file and case in its own Playwright process. */
export async function runUnit(
  file: string,
  engine: Engine,
  { grep, cwd = root, env = Bun.env }: { grep?: string; cwd?: string; env?: Record<string, string | undefined> } = {},
): Promise<{ status: string; seconds: number; message: string }> {
  const spec = file.replace(/^.*\//, "").replace(/\.pw\.ts$/, "");
  const directory = mkdtempSync(join(tmpdir(), "browser-check-unit-"));
  const report = join(directory, "report.json");
  const started = performance.now();
  try {
    const filter = grep ? ["-g", grep] : [];
    const proc = Bun.spawn(["bunx", "--bun", "playwright", "test", `--project=${engine}`, file, ...filter, "--reporter=json"], {
      cwd, stdout: "ignore", stderr: "pipe",
      env: { ...env, BROWSERS: engine, ...(file.startsWith(ON_DEMAND) ? { PW_ON_DEMAND: "1" } : {}), PLAYWRIGHT_JSON_OUTPUT_FILE: report },
    });
    const [stderr, exitCode] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
    const said = existsSync(report) ? reportOf(JSON.parse(readFileSync(report, "utf8")) as Suite).get(spec) : undefined;
    const seconds = (performance.now() - started) / 1000;
    const detail = stderr.trim().split("\n").at(-1)?.slice(0, 200) || `Playwright exit ${exitCode}`;
    if (!said) return { status: "missing", seconds, message: detail };
    if (said.status === "skipped") return { status: "skipped", seconds, message: "every test was skipped, in an engine the spec names" };
    if (exitCode !== 0 && said.status === "passed") return { status: "failed", seconds, message: detail };
    return { ...said, seconds };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const run = async (which: string, specs: string[]): Promise<void> => {
  const [index, lanes] = which.split("/").map(Number) as [number, number];
  const lane = planned(lanes, specs)[index - 1];
  if (!lane) throw new Error(`no lane ${which}`);
  const started = performance.now();
  let failed = 0;
  for (const { engine, files } of commandsOf(lane, pathOf)) {
    const began = performance.now();
    // One process for each spec, as its script had: the specs keep module
    // state, the working directory and the environment to themselves.
    for (const file of files) {
      const spec = file.replace(/^.*\//, "").replace(/\.pw\.ts$/, "");
      console.log(`START\t${spec}\t${engine}`);
      const got = await runUnit(file, engine);
      if (unitFailed(got.status)) failed++;
      // The seconds are the process's own, start included: what a lane pays.
      console.log(`UNIT\t${spec}\t${engine}\t${got.status}\t${got.seconds.toFixed(1)}\t${got.message}`);
    }
    console.log(`ENGINE\t${engine}\t${files.length} specs\t${Math.round((performance.now() - began) / 1000)}s`);
  }
  console.log(`LANE\t${which}\t${lane.length} units\t${Math.round((performance.now() - started) / 1000)}s\texpected ${secondsOf(lane)}s\t${failed} failed`);
  process.exit(failed ? 1 : 0);
};

const selftest = (): void => {
  const named = (spec: string): Engine[] => (spec === "one" ? ["chromium"] : ["chromium", "webkit"]);
  const units = unitsOf(["one", "two", "new"], named, { one: { chromium: 30 }, two: { chromium: 20, webkit: 10 } });
  // A spec with nothing on record counts as the median of the seconds on record.
  assert.deepEqual(units.map((unit) => `${unit.spec} ${unit.engine} ${unit.seconds}`), ["one chromium 30", "two chromium 20", "two webkit 10", "new chromium 20", "new webkit 20"]);
  const lanes = pack(units, 2);
  assert.deepEqual(lanes.map(secondsOf), [50, 50]);
  assert.deepEqual(lanes.flat().length, units.length);
  // The same units in another order give the same plan.
  assert.deepEqual(pack([...units].reverse(), 2), lanes);
  assert.deepEqual(commandsOf(lanes[0]!), [{ engine: "chromium", files: ["browser-checks/one.pw.ts", "browser-checks/two.pw.ts"] }]);
  assert.deepEqual(commandsOf(lanes[1]!), [{ engine: "chromium", files: ["browser-checks/new.pw.ts"] }, { engine: "webkit", files: ["browser-checks/new.pw.ts", "browser-checks/two.pw.ts"] }]);
  assert.deepEqual(folded("UNIT\ttwo\twebkit\tpassed\t4.5\t\nUNIT\tone\tchromium\tfailed\t1.0\tboom\nLANE\t1/2\nUNIT\tone\tfirefox\tpassed\t2.0\t", { one: { chromium: 30 } }), { one: { chromium: 30, firefox: 2 }, two: { webkit: 4.5 } });
  const report = reportOf({ suites: [{ file: "a.pw.ts", specs: [{ tests: [{ projectName: "chromium", results: [{ status: "passed", duration: 1500 }] }] }], suites: [{ specs: [{ tests: [{ projectName: "chromium", results: [{ status: "failed", duration: 500, error: { message: "\x1b[31mError: five\x1b[0m\n\n  at x" } }] }] }] }] }, { file: "b.pw.ts", specs: [{ tests: [{ projectName: "chromium", results: [{ status: "skipped", duration: 0 }] }] }] }] });
  assert.deepEqual(report.get("a"), { status: "failed", seconds: 2, message: "Error: five at x" });
  assert.deepEqual(report.get("b"), { status: "skipped", seconds: 0, message: "" });
  // A unit whose tests were all skipped fails; one skipped test beside a passed one does not.
  assert.deepEqual([...["a", "b"].map((spec) => unitFailed(report.get(spec)!.status)), unitFailed("missing"), unitFailed("passed")], [true, true, true, false]);
  const partly = reportOf({ suites: [{ file: "d.pw.ts", specs: [{ tests: ["skipped", "passed", "skipped"].map((status) => ({ projectName: "webkit", results: [{ status, duration: 0 }] })) }] }] });
  assert.equal(unitFailed(partly.get("d")!.status), false);
  // An engine left out in the file-level line has no unit to skip.
  assert.deepEqual(unitsOf(["e"], () => namedEngines('import { engines, test } from "./fixtures";\nengines("webkit");\n'), {}).map((unit) => unit.engine), ["webkit"]);
  assert.deepEqual(reportOf({ suites: [{ file: "on-demand/c.pw.ts", specs: [{ tests: [{ projectName: "webkit", results: [{ status: "passed", duration: 250 }] }] }] }] }).get("c"), { status: "passed", seconds: 0.25, message: "" });
  assert.deepEqual(commandsOf([{ spec: "c", engine: "webkit", seconds: 1 }], (spec) => `browser-checks/on-demand/${spec}.pw.ts`), [{ engine: "webkit", files: ["browser-checks/on-demand/c.pw.ts"] }]);
  // BROWSERS: nothing named is every engine; the names come back in the order the engines run.
  assert.deepEqual(askedEngines(undefined), ["chromium", "firefox", "webkit"]);
  assert.deepEqual(askedEngines("  "), ["chromium", "firefox", "webkit"]);
  assert.deepEqual(askedEngines("webkit chromium"), ["chromium", "webkit"]);
  assert.throws(() => askedEngines("chromium,webkit"), /BROWSERS names no engine: chromium,webkit/);
  assert.throws(() => askedEngines("chrome"), /BROWSERS names no engine: chrome /);
  // Only the units of the engines asked for; a spec that names none of them has no unit.
  const narrowed = unitsOf(["one", "two", "new"], named, { one: { chromium: 30 }, two: { chromium: 20, webkit: 10 } }, ["webkit"]);
  assert.deepEqual(narrowed.map((unit) => `${unit.spec} ${unit.engine} ${unit.seconds}`), ["two webkit 10", "new webkit 20"]);
  assert.deepEqual(withoutUnit(["one", "two", "new"], narrowed), ["one"]);
  assert.deepEqual(withoutUnit(["one", "two", "new"], units), []);
  console.log("selftest passed");
};

if (import.meta.main) {
  const [mode, first, ...rest] = process.argv.slice(2);
  if (mode === "plan" && Number(first) > 0) plan(Number(first), rest);
  else if (mode === "run" && /^\d+\/\d+$/.test(first ?? "")) await run(first!, rest);
  else if (mode === "fold" && first) {
    const timings = [first, ...rest].reduce((into, file) => folded(readFileSync(file, "utf8"), into), onRecord());
    writeFileSync(FILE, `${JSON.stringify(timings, null, 1)}\n`);
    console.log(`${Object.keys(timings).length} specs on record`);
  } else if (mode === "selftest") selftest();
  else {
    console.error("usage: bun browser-checks/timings.ts plan <lanes> [spec...] | run <lane>/<lanes> [spec...] | fold <file...> | selftest");
    process.exit(2);
  }
}
