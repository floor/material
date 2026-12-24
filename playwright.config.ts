/**
 * The browser checks under `browser-checks/`, run by Playwright's test runner
 * under Bun:
 *
 *   bunx --bun playwright test --project=chromium
 *
 * The specs keep their Bun code (Bun.build, Bun.serve), so the `--bun` flag is
 * required: without it the runner starts under Node and the specs fail to
 * load. Run it from the repository root; the specs resolve `dist/` and `src/`
 * from there, as the scripts did.
 *
 * The specs under `browser-checks/on-demand/` are the scripts CI never ran
 * (DISPATCH_ONLY in scripts/ci-checks.ts): historical repros, benchmarks and
 * audits. A run leaves them out unless `PW_ON_DEMAND=1` asks for them:
 *
 *   PW_ON_DEMAND=1 bunx --bun playwright test browser-checks/on-demand/drift-1040.pw.ts
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { delimiter, join } from "node:path";
import { defineConfig } from "@playwright/test";
import { namedEngines, projectEngines, type Engine } from "./browser-checks/named-engines";
import { askedEngines } from "./browser-checks/timings";

/**
 * `--bun` puts a folder first on PATH in which `node` is Bun, so that
 * Playwright itself runs under Bun. A check that starts `node`, or a tool
 * that runs on it, means Node: the packed package and the server render are
 * tested there. Run as a script, the check got Node. Take that folder off
 * PATH, so a spec's child processes get the same `node`.
 */
if (process.versions.bun) {
  const bun = realpathSync(process.execPath);
  process.env.PATH = (process.env.PATH ?? "").split(delimiter).filter((folder) => {
    try {
      return realpathSync(join(folder, "node")) !== bun;
    } catch {
      return true;
    }
  }).join(delimiter);
}

/**
 * The specs that do not name this engine in their `engines(...)` line. The
 * script never ran there, so the file is not loaded there. Skipping at run
 * time is not enough: Playwright runs a file's afterAll hook in a project
 * where every test was skipped, without its beforeAll, and a hook that stops
 * a server it never started fails the run.
 */
const ON_DEMAND = "on-demand";

/** Every spec, as a path under `browser-checks/`. */
const specs = (): string[] => [
  ...readdirSync("browser-checks").filter((file) => file.endsWith(".pw.ts")),
  ...(existsSync(`browser-checks/${ON_DEMAND}`) ? readdirSync(`browser-checks/${ON_DEMAND}`) : []).filter((file) => file.endsWith(".pw.ts")).map((file) => `${ON_DEMAND}/${file}`),
];

const notIn = (engine: Engine): string[] =>
  specs()
    .filter((file) => !namedEngines(readFileSync(`browser-checks/${file}`, "utf8")).includes(engine))
    .map((file) => `**/${file}`);

/** What an engine's project leaves out: the specs that do not name it, and the on-demand folder unless asked for. */
const ignored = (engine: Engine): string[] =>
  process.env.PW_ON_DEMAND === "1" ? notIn(engine) : [...notIn(engine), `**/${ON_DEMAND}/**`];

const browsers = process.env.BROWSERS;
const selectedEngines = askedEngines(browsers);
const engineProjects = selectedEngines.map((engine) => ({
  name: engine,
  use: {
    browserName: engine,
    navigationTimeout: 30_000,
    actionTimeout: 30_000,
  },
  testIgnore: ignored(engine),
}));
const batchFiles = JSON.parse(process.env.MTRL_PW_CHAIN ?? "[]") as string[];
const args = process.argv.slice(2);
const unavailable = projectEngines(args).filter((engine) => !selectedEngines.includes(engine));
if (unavailable.length) {
  // Bunx supplies its own lifecycle name. Match the spec invocation back to
  // the package command, including an explicit project inside a chain.
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
  const step = `bunx --bun playwright ${args.join(" ")}`;
  const checks = Object.entries(scripts).filter(([, command]) =>
    command.split(" && ").some((part) => part.replaceAll("'", "") === step));
  const check = checks.map(([name]) => name).join(", ") || args.find((arg) => arg.endsWith(".pw.ts")) || "Playwright";
  throw new Error(`${check} requires ${unavailable.join(", ")} but BROWSERS=${browsers}`);
}

export default defineConfig({
  testDir: "browser-checks",
  // Not `.spec.ts` or `.test.ts`: `bun test` would pick those up as unit tests.
  testMatch: "**/*.pw.ts",
  // Keep the tests in each file in order in one worker.
  fullyParallel: false,
  // One worker: the scripts were written to run alone in a checkout (fixed
  // temporary files, generated folders, files under analysis/). Parallel runs
  // are lanes in separate checkouts.
  workers: 1,
  // A check that passes only on a second try is a failing check.
  retries: 0,
  forbidOnly: true,
  // The scripts had no time limit of their own, and the longest runs for
  // about nine minutes. Thirty minutes is what the gate gives a lane.
  timeout: 1_800_000,
  reporter: [
    ["list"],
    ["./browser-checks/require-test-reporter.ts"],
    ["html", { open: "never", outputFolder: "analysis/playwright-report" }],
  ],
  outputDir: "analysis/playwright-results",
  // Give each batched file its own project per engine. Playwright starts a
  // fresh worker per project, so fixtures can register process globals safely.
  projects: batchFiles.length
    ? batchFiles.flatMap(file => engineProjects.map(project => ({ ...project, testMatch: `**/${file}` })))
    : engineProjects,
});
