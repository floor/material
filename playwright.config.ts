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
 */
import { readdirSync, readFileSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import { namedEngines, type Engine } from "./browser-checks/named-engines";

/**
 * The specs that do not name this engine in their `engines(...)` line. The
 * script never ran there, so the file is not loaded there. Skipping at run
 * time is not enough: Playwright runs a file's afterAll hook in a project
 * where every test was skipped, without its beforeAll, and a hook that stops
 * a server it never started fails the run.
 */
const notIn = (engine: Engine): string[] =>
  readdirSync("browser-checks")
    .filter((file) => file.endsWith(".pw.ts") && !namedEngines(readFileSync(`browser-checks/${file}`, "utf8")).includes(engine))
    .map((file) => `**/${file}`);

export default defineConfig({
  testDir: "browser-checks",
  // Not `.spec.ts` or `.test.ts`: `bun test` would pick those up as unit tests.
  testMatch: "**/*.pw.ts",
  // Tests in one file run in order, in one worker. Files run in parallel.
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
    ["html", { open: "never", outputFolder: "analysis/playwright-report" }],
  ],
  outputDir: "analysis/playwright-results",
  // One project per engine. Only the engine is set: viewport, locale and the
  // other context defaults stay the library's, as in the scripts. Tracing and
  // screenshots stay off so a check measures what its script measured; pass
  // `--trace on` to look into a failure.
  projects: [
    { name: "chromium", use: { browserName: "chromium" }, testIgnore: notIn("chromium") },
    { name: "firefox", use: { browserName: "firefox" }, testIgnore: notIn("firefox") },
    { name: "webkit", use: { browserName: "webkit" }, testIgnore: notIn("webkit") },
  ],
});
