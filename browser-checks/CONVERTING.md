# Converting a browser check to the test runner

The browser checks are scripts under `scripts/` that launch their own browsers.
This folder holds the same checks as specs for Playwright's test runner, where
the project chooses the engine:

```sh
bun run build                                      # the specs read dist/, as the scripts do
bunx --bun playwright test --project=chromium      # every spec, one engine
bunx --bun playwright test browser-checks/card-browser.pw.ts
```

`--bun` is required: the specs keep their Bun code. Run from the repository
root. The report is in `analysis/playwright-report`.

`--bun` also makes the name `node` mean Bun for every child process. A check
that starts `node`, `npm` or a tool from `node_modules/.bin` means Node, and
got Node as a script. The config takes Bun's `node` off `PATH`, so a spec's
children get the same one; keep those lines as the script has them.

The runner uses one worker. The scripts were written to run alone in a
checkout: they write fixed temporary files, generated folders and files under
`analysis/`, and two workers would share them. Parallel runs are lanes in
separate checkouts.

A spec also gets a process of its own, as its script had. Specs that share a
process share its modules, its working directory and its environment, and a
spec can then fail, or wait out its time limit, on what another one left.
`browser-checks/timings.ts` packs the specs into lanes by the seconds on
record in `timings.json`, and runs a lane one process for each spec and
engine:

```sh
bun browser-checks/timings.ts plan 4                 # what each of four lanes holds
bun browser-checks/timings.ts run 2/4                # lane 2 of 4; a START and a UNIT line for each spec
bun browser-checks/timings.ts run 1/1 card-browser   # the named specs only
BROWSERS=chromium bun browser-checks/timings.ts run 1/1   # the Chromium units only
bun browser-checks/timings.ts fold lane.log          # the seconds of the passed units, into timings.json
```

A conversion changes how the browser is opened and nothing else. The script
stays where it is, and its check name in `package.json` keeps pointing at it.
The names move to the specs in a later change.

## On-demand specs

`on-demand/` holds the specs of the scripts CI never ran: the ones
`DISPATCH_ONLY` lists in `scripts/ci-checks.ts` (historical repros,
benchmarks, audits). A run leaves that folder out unless `PW_ON_DEMAND=1` asks
for it:

```sh
PW_ON_DEMAND=1 bunx --bun playwright test browser-checks/on-demand/drift-1040.pw.ts
PW_ON_DEMAND=1 bunx --bun playwright test --project=chromium   # every spec, on-demand ones too
```

A spec there sits one folder deeper: it imports `../fixtures`, a module under
`scripts/` is `../../scripts/name`, and the repository root is
`resolve(import.meta.dir, "../..")`. Paths inside page strings and build
entries are from the repository root, as the scripts had them, and do not
change. `compare.ts` finds a name in either folder, and `parts.tsv` and
`plants.tsv` name it the same way.

Two worked examples:

- `card-browser.pw.ts`, from `scripts/check-card-browser.ts`: check functions
  unchanged, a block per engine, a command-line flag.
- `button-selected-square.pw.ts`, from
  `scripts/check-button-selected-square.ts`: a loop over three engines.

## Which scripts

`scripts.tsv` lists the 408 scripts that drive a browser, with a class each.
The class is a guess from the text. Read the script before you trust it.

| Class | Count | In this pass |
|---|---|---|
| `one-engine` | 100 | Convert |
| `several-engines` | 230 | Convert, unless it compares engines (see below) |
| `no-launch` | 49 | No. Its checks take a page from another script. It moves with that script |
| `harness` | 2 | 21 done through `browser-checks/harness.ts`; these 2 stay on their scripts: they spawn the conformance fixtures as child programs that launch browsers themselves. The class was a check of its own that opens its browser through `scripts/conformance/measure.ts` |
| `helper` | 2 | No. A module the specs import |
| `read` | 4 | No. Read it first and say what it is |

A `harness` script converts through `browser-checks/harness.ts`: `await createSpecHarness(options, await launchBrowser())` hands the runner's browser to `createConformanceHarness` for the creation call, so the spec uses the project's browser and the script keeps launching its own.

Leave a script alone, and name it in your report with the reason, when:

- **It compares engines.** A value measured in one engine is compared with a
  value measured in another, so two browsers are open in one run. A project
  runs one engine.
- **Another script starts it as a child program,** or it starts child programs
  that launch browsers themselves (`spawns` in the notes is a hint).
- **You cannot follow one of the steps below without a decision of your own.**

## Steps

1. **Run the script first.** `bun scripts/check-x.ts`, with the flags its
   `package.json` lines give it. Write down pass or fail. For a failure, write
   down the assertion (`file:line`). This is what the spec is compared with.

2. **Copy it.** `scripts/check-x.ts` becomes `browser-checks/x.pw.ts`, or
   `browser-checks/on-demand/x.pw.ts` when `DISPATCH_ONLY` lists it (see
   "On-demand specs" for its paths). Do not edit the script.

3. **Fix the imports.**
   - `./name` becomes `../scripts/name`. `../src/...` stays as it is.
   - Remove `chromium`, `firefox`, `webkit` and `launchChromium`.
   - Take `Page`, `Browser` and `BrowserContext` from `./fixtures`.
   - Add `import { engines, test } from "./fixtures";`. If the script keeps a
     variable of its own named `engines`, import the helper under another
     name: `engines as ranIn`.
   - Remove a `#!/usr/bin/env bun` first line.
   - `import.meta.url` and `import.meta.dir` now point into `browser-checks/`.
     A path built from them that named something under `scripts/`
     (`./fixtures/...`) becomes `../scripts/fixtures/...`. `..` is still the
     repository root.

4. **Empty the module level.** Imports, types, constants and function
   declarations stay. Everything else that runs when the file loads (a build, a
   Sass compile, a file read, a server start, any `await`) moves into
   `test.beforeAll(async () => { ... })` and assigns to `let` variables declared
   above it. A server started there is stopped in `test.afterAll`. The runner
   loads every spec to list its tests, so work left at module level runs on
   every run, for every file.

5. **Turn the run into one test per engine run.**
   `test("name", async ({ page, browserName }) => { ... })`.
   The `page` fixture is one page for the whole run. It replaces a page the
   script opened once, next to its launch. A page opened inside a function or
   a loop that does not launch the browser is a fresh page for every call:
   that is step 7, and the counter fails a spec that dropped such a line.
   - Delete the launch, the `newPage()`, the `close()` and the `try`/`finally`
     that only held them. Keep every line between them, in the same order.
   - A loop over engines goes: its variable becomes `browserName`.
   - A block per engine becomes `if (browserName === "webkit") { ... }`.
   - State the engines the script ran, once, above the tests:
     `engines("chromium", "webkit");`. Never add an engine. Write it at the
     margin, on a line of its own: the config reads that line and leaves the
     file out of every other engine, so none of its hooks run there. Inside a
     `describe` the helper only skips the tests. The describe's `afterAll`
     still runs in the other engines, without its `beforeAll`, so it must not
     assume the setup (`server?.stop(true)`).
   - **Plain Chromium.** If the script launched Chromium with
     `chromium.launch()`, or with one `type.launch()` for every engine, and
     not with `launchChromium()`, add `test.use({ plainChromium: true });`
     under `engines(...)`. Chromium then opens as in the script: a plain
     browser and a new context. Without it, Chromium is the persistent context
     of `launchChromium()`. The counter checks this.
   - A launch that was allowed to fail goes with the launch: the `catch` that
     printed "WebKit not installed here, skipped", its `throw error`, and a
     `--skip-missing-webkit` flag. A project whose engine is missing fails.
   - A check function imported from another script that launches its own
     browser is called as the script called it, at the same place in the
     order, inside the test and inside the block of the engine it launches.
     It keeps coming from `../scripts/...`.

6. **Keep the options.** `headless: true` is the default and goes. Any other
   option the script gave to `launch` goes in
   `test.use({ launchOptions: { ... } })`, and any option it gave to
   `newPage` or `newContext` goes in `test.use({ contextOptions: { ... } })`.

7. **If the script opens more than one page or context for an engine,** gives
   a page options of its own, or gives one engine other options than another,
   keep its own code and replace only the launch call. Take the launcher
   instead of `page` in the test's arguments:
   - `launchChromium(options)` becomes `launch(options)`. In Chromium it
     returns the persistent context the script had (`as BrowserContext`). That
     context has no `newContext`, and its `newPage` takes no options.
   - `chromium.launch(options)`, `firefox.launch(options)`,
     `webkit.launch(options)` or `type.launch(options)` becomes
     `launchBrowser(options)`. It returns a browser in every engine.

   - If the script took its pages from the profile's browser
     (`context.browser()!.newPage(options)`), keep those lines too. Such a
     page is in a new context of that browser, not in the persistent one, so
     `page` with `contextOptions` is not the same thing. The counter fails a
     spec with fewer `.browser()` calls than its script.

   - A launch inside a loop stays inside its loop: each turn had a fresh
     browser. The same holds when the script ran itself again for each row in
     a process of its own (`--row=`): the spec launches once for each row. A
     loop over the engines is the one that goes, because the project is the
     engine. The counter fails a spec with fewer launches inside a loop than
     its script; it cannot see a script that ran itself again.

   The script's `newContext`, `newPage` and `close` lines stay, and a function
   that took the browser keeps taking it.

8. **Flags.** A flag that only chooses the engine (`--engine=webkit`,
   `--firefox`) is not a test: the project is the engine. Use `browserName`
   where the script read the flag, and name in `engines(...)` the engines
   `package.json` runs the script with; the bare command line is the script's
   default engine. For any other flag: one test for each command line that
   `package.json` gives the script, and one for the bare command if the script
   is also run without flags. `process.argv.includes("--flag")` becomes the
   loop variable, and the title carries `@flag`. See the end of
   `card-browser.pw.ts`.
   - An environment variable that only chooses the engine (`BROWSER=webkit`)
     goes the same way as an engine flag.
   - The assertion that only validated the engine flag goes with the flag.
     Write it in the spec as a one-line comment, `// removed: assert(...)`.
     The counter counts those lines and prints them. Nothing else is ever
     marked removed.
   - A flag or an argument that no `package.json` line passes is not
     converted. Where the script read it, write the value the bare command
     gives (`false`, or the default path), and name the flag in your report.
     Under the test runner the argument list is the runner's, so no read of
     it stays in a spec. The counter fails one.
   - A script that no `package.json` line runs: the engines of its bare
     command.

9. **The ending.** A failing exit becomes a throw: where the script ran
   `process.exit(1)` or set `process.exitCode = 1`, the spec throws
   `new Error(...)` with the message the script printed. Deleting that line
   instead makes a failing check pass. `process.exit(0)` and the
   `import.meta.main` guard go. A final `assert` or `throw` on a list of
   failures stays, inside the test. No `process.exit` is left in a spec.

## What never changes

- An assertion, a selector, a wait, a timeout, a viewport, an expected value.
- `assert` stays `assert`. Do not rewrite to `expect`.
- The order of the checks, and the page they share. Do not split one engine's
  run into several tests: a later check may rely on what an earlier one left.
- No `test.only`, `test.fixme`, `test.fail`, no retry, and no skip other than
  `engines(...)`.
- The script, `package.json`, `fixtures.ts` and `playwright.config.ts`. If a
  script needs something they do not give, stop and report it.

## Acceptance

For each spec:

1. `bun browser-checks/count-assertions.ts scripts/check-x.ts browser-checks/x.pw.ts`
   (or `browser-checks/on-demand/x.pw.ts`) exits 0. If it says a push, a throw or a failing exit has no counterpart in
   the spec, name each removed line. It also fails a spec that kept a
   `process.exit`, that has fewer throws than the script had failing exits,
   that reads the argument list, or that opens Chromium another way than its
   script.
2. In each engine the script ran, the spec gives the script's result, on the
   same machine and the same build. Green where the script was green. Where
   the script is red on your machine, the spec must be red at the same
   assertion, and the pair is marked for a run on a machine where the script
   passes. A spec is never accepted green against a red script.
3. In the other engines the spec is skipped.

For each batch:

4. One planted failure. Change one expected value in one spec, run it, see it
   fail on that line, and restore it. A green spec proves nothing until one of
   them has been seen red.
5. `bunx tsc --project browser-checks/tsconfig.typecheck.json --noEmit` passes.

Report one line per script: script, spec, engines, the script's result, the
spec's result, the four counts, and any note. List the scripts you left alone
with the reason.

## What the two examples showed

On macOS arm64 with Playwright 1.66.1:

- `button-selected-square`: the script passes; the spec passes in Chromium,
  Firefox and WebKit; with `xs: 17` planted it fails in Chromium.
- `card-browser`: the script fails here in both engines, and the spec fails at
  the same three assertions (`checkCard`, the focus order in WebKit, the
  Control-click popup in Chromium). It is skipped in Firefox. It still needs a
  run on a machine where the script passes.
