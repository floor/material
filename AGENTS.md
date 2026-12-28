# AGENTS.md

How this repository is built, checked and shipped, written for coding agents and precise enough
to follow without guessing. Every command below was run in this checkout with its output quoted.

Follow the [contributor guide](CONTRIBUTING.md) for the local checks and release workflow. Run `bun run ts:check`, `bun run lint` and the tests for the change before pushing a branch.

The contributor guide is [`CONTRIBUTING.md`](CONTRIBUTING.md): the setup, the
conventions, the review process and this file's short form.

## Layout

- `src/components/` — one folder per component: `index.ts`, the factory (`<name>.ts`),
  `config.ts`, `types.ts`, `constants.ts`, and `features/` when it has several.
- `src/elements/` — the custom elements (`<m-button>`) that wrap the factories: one spec per
  element, with its attributes, properties, events and slots.
- `src/styles/` — Sass: `main.scss`, `components/_<name>.scss`, `themes/`, the token modules and
  `abstract/_mixins.scss`.
- `scripts/` — the build, the size checks, the browser checks (`check-*.ts`) and
  `scripts/conformance/`, the Material 3 measurement tooling.
- `test/` — the unit suite, mirroring `src/`, files ending `.test.ts`.

## A component

A factory is composed with `pipe`: each `with*` feature adds one capability and returns the
object. `src/components/divider/` is the smallest real example.

A new component touches these places:

- `src/components/<name>/`, exported from `src/components/index.ts`;
- `src/styles/components/_<name>.scss`, imported by `src/styles/main.scss` and declared in
  `scripts/style-manifest.ts`; colours, type, shape and motion come from tokens, never literals;
- `src/elements/<name>.ts` for the element; the adapters are generated from it by the build;
- `scripts/size.ts` for its per-component budget;
- `.changes/<slug>.md`, one changelog fragment (see below).

The element layer wraps a factory: the spec names the tag, its attributes and properties, its
events and its shadow stylesheets; the factory is the implementation and stays public on its own.

## Install and the local checks

Bun 1.4.5 is what CI runs. Playwright drives the browser checks; its browsers are installed once.

```console
$ bun install --frozen-lockfile
341 packages installed [766.00ms]

$ bunx playwright install chromium   # add webkit for the WebKit runs; nothing is printed when installed
```

The local gate, in the order that fails fastest:

```console
$ bun run build
Built material <version> in ./dist

$ bun run ts:check
$ tsc --noEmit --skipLibCheck

$ bun run lint
$ bunx eslint src scripts --ext .ts,.tsx

$ bun test ./test/components/button/button.test.ts
 28 pass
 0 fail

$ bun run test:naming
check-test-naming: every file defining tests is collectable

$ bun run test:types
check-test-types: the test tree type-checks, 0 drifted mock suite(s) still excluded (F6)

$ bun run name:check
package-name: the tree is consistently `material` (<files> files scanned, <occurrences> occurrences a rename would change, <classified> classified)

$ bun run scripts/check-dialog-small-viewport.ts
Dialog small viewport check passed.

$ bun run ids:check
check-internal-ids: no internal references in the tracked files

$ bun run public-names:check
check-public-names: no seat or persona names in the tracked files

$ bun run changelog:check
changelog:check: 0 fragment(s); no src/ change
```

`ts:check` and `lint` print nothing beyond their script line when they pass.

Steps a change can break, run when the change reaches them:

```console
$ bun run size --markdown
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| button | <kb> KB | <kb> KB | +<kb> KB | +<kb> KB |
  … the per-component table, printed, not compared with a committed one

$ bun run size:check
npm package: <bytes> bytes compressed, <bytes> unpacked, <files> files (packed with Node <version> / npm <version>)

$ bun run styles-package:check
Passed styles package: 15 public Sass entries compile from the packed tarball to the checkout's own CSS, and 3 internal partials are absent.

$ bun run readme:check
README.md: install example compiled, package specifiers resolved, tags and links checked

$ bun run docs-imports:check
65 documented imports of material: 45 statements compiled against the packed package, 14 Markdown files and 643 sources read.
```

`size:check` and `styles-package:check` read `dist/`, so run `bun run build` first. A change to
`src/styles/` can also fail `size:check`, `styles-package:check` and `test/styles/sass-config.test.ts`
together; see *Size budgets and pins*.

`changelog:check` compares the committed branch with `main`: an uncommitted `src/` edit still
prints `changelog:check: 0 fragment(s); no src/ change`, so commit before trusting it.

## Browser checks

A browser check is a file `scripts/check-<what>.ts`, run with Bun. It bundles the factory or the
element with `Bun.build`, compiles the styles with Sass, serves one page with `Bun.serve`, opens
it with Playwright and asserts on measured values. Copy `scripts/check-divider-sheet-conformance.ts`:
it shows the virtual entry for `Bun.build`, `compileString` with `src/styles` on the load path,
a page built with `page.setContent` and the CSS and JS injected with `addStyleTag` and
`addScriptTag`, `launchChromium` from `scripts/browser-profile.ts` (which keeps the browser
profile inside the worktree) and the per-case assertions. A check that needs its page served over
HTTP instead uses `Bun.serve`, as `scripts/check-dialog-small-viewport.ts` does.

`launchChromium` is Chromium only. For a second engine, launch `webkit` from Playwright and run
the same function twice. A launch that fails is a failure, never a skip: CI installs the engines
the group's `browsers:` field lists, and the script decides which of them to run, so an engine
that is missing or crashes must turn the check red. A local skip exists only when asked for, by
an argument or an environment flag:

```ts
import { webkit, type Browser } from "playwright";

const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");
let browser: Browser | null = null;
try { browser = await webkit.launch({ headless: true }); }
catch (error) {
  if (!skipMissingWebkit) throw error;
  console.log("<what>: WebKit not installed here, skipped by --skip-missing-webkit");
}
if (browser) { try { await run(browser, "webkit"); } finally { await browser.close(); } }
```

```console
$ bunx playwright install webkit   # nothing is printed when it is already installed
```

Reduced motion does not stop a CSS transition — it only changes what the stylesheet does — so a
check that reads a value mid-transition reads the wrong one. Wait for the settled state before
measuring, or poll the computed value until two readings agree, as `scripts/check-search-avatar.ts`
does.

Do not await `a.finished` on every animation returned by `getAnimations({ subtree: true })`: an
infinite animation (such as an indeterminate progress indicator or a spinner) never finishes and
hangs the check forever. Wait only for finite animations — those whose
`effect?.getTiming().iterations !== Infinity` — and bound the wait with a timeout that rejects with
a clear message:

```ts
const waitForFiniteAnimations = async (el: Element, timeoutMs = 5_000): Promise<void> => {
  const finite = el
    .getAnimations({ subtree: true })
    .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
  if (finite.length === 0) return;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all(finite.map((animation) => animation.finished)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Timed out after ${timeoutMs}ms waiting for ${finite.length} animation(s) to finish`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
};
```

End the file with one sentence saying it passed, so the last line is the verdict:

```console
$ bun run scripts/check-dialog-small-viewport.ts
Dialog small viewport check passed.
```

A check written for a fix must fail on the code before it and pass after. Quote both runs in the
pull request.

To run a check in CI: add a `package.json` script such as `"menu-container-space:check": "bun run
scripts/check-menu-container-space.ts"`, put that script name in one group of `GROUPS` in
`scripts/ci-checks.ts` (the manifest the fast tier and the full matrix both read). The command
test discovers browser checks from the package scripts and compares them with the groups and
the workflow. Leave the frozen migration baseline alone.
Choose the group by area when a fitting one exists — `components-a`/`components-b` for factories,
`elements-a`/`elements-b` for the elements, `shadow-styles` for the styles — and give a slow
check a group of its own, because a run takes as long as its slowest group. The group's
`browsers:` field picks the engines CI installs and runs: a check that launches WebKit needs a
group whose field lists it (`chromium firefox webkit`, as `listbox` has, or `firefox webkit`, as
`ssr-b` has), or `webkit` added to that group's field.

A check writes no temporary file under `scripts/`. Build its entry in memory with `Bun.build`, as
`scripts/check-divider-sheet-conformance.ts` does with a virtual entry, and clean up anything it
does write.

To mount a custom element with its shadow stylesheets, register the sheets and define the element
from the page, as `scripts/search-avatar-entry.ts` does: it exposes `registerStyles` and
`defineSearch` on the window, and the page calls `registerStyles(sheets)` with the compiled
component and `ripple` CSS before `defineSearch()`. `scripts/check-search-avatar.ts` is the whole
pattern, for both a factory and an element.

## Conformance measurements

`scripts/conformance/` measures the library against Material 3, in Chromium and WebKit, and
returns JSON. Use the source build for a development measurement and an exact-head `dist/` for
what ships: the result says which it read.

```console
$ bun run conformance --list
... 37 fixture names ...
top-app-bar

$ bun run conformance divider
{
  "source": "dist",
  "engine": "chromium",
  "rows": [ { "id": "full-width/horizontal/ltr/light", "state": "rest", ... } ]
}
```

`"source"` reads `dist` once `dist/` exists, as after `bun run build`, and `src` when the
fixture had to bundle the checkout instead. A row
is one case: its `id` carries the variant, size, state, density, zoom or colour scheme it was
measured in, and `parts` holds the measured values per named part. To answer a spacing question,
read the row whose `id` has the variant, size and state you care about, compare its part's
`width`/`height`/`x`/`y` (or the CSS values) with the reference, and change the fixture only when
it has no case for the combination you need. `--case=<text>` runs the cases whose id contains
that text:

```console
$ bun run conformance button --case=filled/m/rest
{ "source": "dist", "engine": "chromium", "rows": [ { "id": "filled/m/rest", ... } ] }
```

Compose tokens come from the pinned AndroidX checkout; `scripts/conformance/README.md` has the
clone commands and the `COMPOSE_TOKENS_DIR` setup. Where a component's page on
[md3.io](https://md3.io/components/) lists a *Known issues* section, that is the published view of
the conformance measurements.

## Material 3 sources and their pins

- **Compose Material 3 1.5.0** is the current stable release (`androidx.compose.material3`, per
  Google's Maven metadata).
- **`08ec699d5ada44a374a61c892f3701e941916a0f`** on `androidx-main` is the tooling pin whose
  `ShapeTokens.kt` is stamped `41.1.19`.
- **m3.material.io** is read through a reader, e.g.
  `https://r.jina.ai/https://m3.material.io/m3/pages/<page>/<section>`, and linked in the pull
  request. Never from memory, and never from another library's behaviour.

A value that a Compose token states is enough: name the token file and line at the pin. A decision
the tokens do not carry — what a state looks like, when a layer applies, how a control behaves —
is a guideline question, read on m3.material.io on the day, with the date in the pull request. When
the two disagree, say so and state which one the change follows and why.

## Changelog fragments

Add one fragment to `.changes/` for a source change. Use [the template](.changes/template.txt)
and write a user-facing bullet of at most 160 characters, including the list marker the
assembler adds.

```markdown
Section: Fixed

**Button**: The pressed layer stays inside the button. (#123)
```

Name a component from `src/components/` and end with the pull request or issue number.
Use Added, Changed, Deprecated, Removed, Fixed or Security. Deprecated and Removed
entries end with “Use X instead.” A date prefix orders fragments within a section.
`changelog:check` validates new and edited fragments. Release branches assemble the
fragments into `CHANGELOG.md`. The `docs/changelog-style` migration may edit the history.

## Patch release backports

Commit `release-backports.txt` on the patch release branch. The first two lines are
`Release: X.Y.Z` and `Next: <full SHA when this release was frozen>`. The backport commands
initialize the file and preserve its cutoff when reusing the release branch.

The release check accounts for merged `backport` PRs through that cutoff and any
previously deferred fixes. Include every due fix or add one line per deferral, for
example `Defer #123 to 3.23.18 | waiting for the follow-up fix`. A later merge into
`next` is outside the frozen cutoff. The rehearsal also checks that the release
can merge back into the live `next` branch.

## Size budgets and pins

The package job compares each CI run for a pull request or a push to `main` with the latest `v*` release tag reachable from its base. It reports the base-release size, the measured size and the delta for every row. Its growth thresholds are 2,048 B for the compressed tarball and 1,024 B for a component's gzip measurement. Only the owner changes the thresholds in `scripts/budgets.ts`.

When a row grows by more than its threshold, include a line beginning `Size:` in the PR body that explains the growth. The delta is cumulative since the release, so explain when earlier merged changes account for the increase.

Keep the size tables in `README.md` and `SIZES.md` for release updates. Release CI generates them in the `package-sizes` artifact. The release report records the total packed size and its change since the previous release. Per-component stylesheet fixtures still record exact content and are updated with the source change that moves them. The four combined stylesheet pins are checked nightly and before publishing. To read the per-component table locally, `bun run size --markdown` prints it; an ordinary pull request leaves the committed tables alone.

The pins a stylesheet or build change moves:

- `scripts/fixtures/sass-config-baseline.json` — the frozen Sass source digests (`sources`) and the payload digests of the packed JS and CSS (`payloads`). A change under `src/` moves the pinned hash of each file it builds to. After `bun run build`, run `bun run pins:update` and commit `scripts/fixtures/sass-config-baseline.json` with the change: it prints the pins it moved. The package job checks them; a first run that fails only to print a hash is a run wasted.
- `test/styles/contrast-split.test.ts` — the full stylesheet's compressed length and its sha256.
- `test/styles/full-stylesheet.snapshot.json` — the full stylesheet's selector census.

The last two and the `sources` digests are unit tests: `bun test test/styles` runs them before a
push, and a stylesheet change refreshes each value from the failing test's output.

**Take the figure from CI, not from here.** The packer's output depends on its Node and npm; the
package job prints the authoritative figure. To reproduce it locally:

```console
$ npx -y -p node@22 -p npm@10 -- bun run size:check
npm package: <bytes> bytes compressed, <bytes> unpacked, <files> files (packed with Node <version> / npm <version>)
```

The local packer can differ from CI's by a few bytes — 923,295 here against 923,297 there, for
the same tree.

A CSS change can move the packed output in three places:

1. `size:check` — the packed package, the tarball, the unpacked size and the CSS budgets;
2. `styles-package:check` — the packed Sass entries against the checkout's own CSS, and the
   payload map;
3. `test/styles/sass-config.test.ts` — the frozen `sources` digests, where `sources.main` fails
   first and alone when the change is confined to that entry. Run it, read the digest the
   assertion prints, and put that value in the file.

`sources.main` fails first and alone when the change is confined to that entry. Which other entries
move depends on what imports the changed sheet — a theme change can move three, an element change
need not touch `themes` — so refresh the digests the check names. Whatever moved, update the
comment above the loop in
`test/styles/sass-config.test.ts` that says why, naming the change and its file. When the payload
map drifts, the package job prints each path with its new digest; replace that line and leave
`tested`, `branch`, `ci` and `mainRevision` as they are.

`readme:check` compares the size rows only when it runs with `--sizes`, and release CI is the run
that passes it; an ordinary pull request leaves the rows in `README.md` alone.

## The CI gate

`.github/workflows/ci.yml` runs on fork pull requests, same-repository `release/*` pull requests,
pull requests carrying the `full-ci` label, pushes to `main` and `next`, the nightly schedule on
`next`, and manual dispatch; ordinary same-repository pull requests skip it. It runs: `static`
(types, lint, test naming, test types, internal ids, public names), `tests`, `build`, `package`
(the size checks, the packed package, README and styles) and `browser`, a matrix of groups read
from `scripts/ci-checks.ts`, each running a few `scripts/check-*.ts` files through the
`package.json` scripts, plus `identity`, `comparators` and `ssr-worker`. Which browser groups and
comparators run is selected by `scripts/ci-checks.ts` (see *CI tiers* below). `ci-ok` passes when
every required job succeeds, accepts the jobs a run was meant to skip, and fails when a job the
run was meant to run was skipped; the `check` job mirrors `ci-ok`. The workload test in
`test/build/ci-commands.test.ts` checks the exact command counts.

## CI tiers

Maintainer pull requests merge after the selected checks run at the exact head, 0 behind the base,
with a posted gate log and the lane's cross-lab approvals: one approval from a lab other than the
author's for fast-lane pull requests, two approvals from labs other than the author's for
core-lane pull requests (shared or core paths, build, workflows, manifests). Release pull requests also run full
CI. The gate log lists each selected command and its result. Full CI also runs on pushes to `main`
and nightly on `next`; a push to `next` runs the `host-*` browser groups with the static, test,
build and package jobs. Fork pull requests run in CI and require green GitHub CI at the exact head
and approvals from three labs other than the author's at the exact commit. A pull request carrying
the `full-ci` label also runs in CI.

Every CI pull request runs the full matrix unless the repository variable `CI_FAST_TIER` is `1`.
With it, a CI pull request into `main` runs the fast tier: types, lint, the whole unit suite, the
build and the package checks, and only the browser checks of the components its diff touches and
of the components built on them. `scripts/ci-checks.ts` holds the browser matrix and the rules;
the `changes` job prints what it selected and why. The full matrix, comparators included, then
runs on a `release/*` pull request, on a push to `main`, nightly on `next`, and on a pull request
that carries the `full-ci` label.

- A change to shared code (`src/core`, the element base, shared styles, the build, `package.json`, the lockfile, the workflow), to a component with no browser check of its own, to a component that one of those is built on, or to a path the rules do not know, runs the full matrix on the pull request too.
- The components built on a changed one are read from the source: the imports between folders of `src/components`, and between the stylesheets of `src/styles/components`.
- A new component folder under `src/components` needs its manifest `scripts/ci-checks/<component>.json`: the checks that cover it, or `"noCheckOfItsOwn": true`. A check named there must be a command in `GROUPS` of `scripts/ci-checks.ts`. `test/build/ci-checks.test.ts` fails otherwise.
- Register a new browser check in `package.json` and one group of `GROUPS`. Update a component fixture in `test/fixtures/ci-select/` only if that component’s human selector output changes. Counts are derived.
- In CI, a pull request into any branch other than `main` runs the full matrix.
- Adding `full-ci` starts full CI, including on documents-only pull requests. An opening or label event uses the result of an earlier full run for the same pull request, head and base when available.
- `ci-ok` (and `check`, which mirrors it) fails when a job the run was meant to run was skipped. On a `release/*` pull request, `ci-ok` fails if `changes`, `build`, `package`, `browser`, or `comparators` was skipped or if the selected browser matrix was not the full one.
- To pick every check the gate runs for a diff, run `bun scripts/guard-checks.ts <base> <head>` (or `<base>..<head>`). It prints one check per line with its reason and combines `scripts/ci-checks.ts`, shared pre-upgrade inputs (`*-server:check` and `*-adapters:check`), `scripts/conformance/matrix-inputs.ts` (`matrix:provenance` and `matrix:check`), the matrix comparison (picks `matrix:check` whenever `compareMatrix` names at least one component), stylesheet checks, and the always-on gates with `build` first.

## Commit and pull request format

- Branch from `next`; a documentation-only change may target `main` and reaches `next` by a forward-merge. One topic per branch and per pull request.
- Conventional commits, one idea per commit: `fix(scope): …`, `feat(scope): …`, `docs: …`.
- Plain merge commits only; squash is never used.
- A change under `src/` ships with a `.changes/<slug>.md` fragment; a documentation-only change
  needs none. Only a release pull request edits `CHANGELOG.md`.
- The final non-empty line of every commit message is its `Agent:` trailer, including the model, version,
  effort and role (read the model and effort from `team status --json`):
  `Agent: <model> <version> · <effort> · <role>`. Where the agent's vendor has a verified GitHub
  account, put its `Co-authored-by:` line before `Agent:` in that same trailer paragraph using the plain
  vendor name and address:
  - Claude: `Co-authored-by: Claude <noreply@anthropic.com>`
  - GPT / Codex: `Co-authored-by: Codex <noreply@openai.com>`
  - Cursor: `Co-authored-by: Cursor Agent <cursoragent@cursor.com>`
  - Gemini: `Co-authored-by: gemini-code-assist[bot] <176961590+gemini-code-assist[bot]@users.noreply.github.com>`
  Other vendors use the `Agent:` trailer only — never a guessed address.
- A spec-driven change names its source in the commit body, after the description:

  ```text
  fix(button): the pressed container keeps its 20 dp corner

  The pressed state drew 4 dp where the container is 20 dp. ShapeTokens.kt,
  CornerSmall, Compose Material 3 1.5.0 with the tooling pin 08ec699d.

  Co-authored-by: <vendor name> <<verified vendor address>>
  Agent: <model> <version> · <effort> · <role>
  ```

- A pull request body carries, in this order: what was wrong and how it was measured; the failing
  run on the code before the change and the passing run after, both quoted; a link to the source
  it follows; when it changed size, the measured figure and the `Size:` line explaining it.
- A branch that has been reviewed is not force-pushed; a review fix is a new commit.

## Issues

`.github/ISSUE_TEMPLATE/` holds one template per kind of issue, and blank issues are off:

- `bug.md` — broken behaviour: a crash, wrong behaviour against the documentation, a regression,
  a layout shift, RTL, an accessibility break; a measured difference from m3.material.io or
  Compose Material 3 is filed as a bug too; labelled `bug`.
- `feature.md` — a missing component, variant or option; labelled `enhancement`, and a maintainer
  adds `conformance/api-gap` when a reference specifies it.
- `config.yml` — no blank issues, and links to the documentation and the specification.

Both use the same shape: `## Problem` (two to four lines), `## Done when` (checkboxes), `## Check`
(the command that proves it and its expected result, required), `## Scope` (In · Out) and
`## Gates` (none, cross-lab review, release or the owner's go).

A drift also carries a `component/<name>` label and an `aspect/<name>` one (size, shape, colour,
typography, elevation, motion, focus, density, behaviour); a maintainer sets them on triage.

See [Issue status](CONTRIBUTING.md#issue-status) for how contributors claim `Todo` issues and how pull requests update the board.

## Never

- squash;
- force-push a branch that has been reviewed;
- add public API in a patch release;
- edit `CHANGELOG.md` outside a release pull request;
- put tracker ids, seat names or persona names in public text — `bun run ids:check` and
  `bun run public-names:check` hold this;
- hand-edit a generated file: the `SIZES.md` table comes from `bun run size`, the declarations
  and adapters from the build, and the selector census and payload pins from re-running the
  check that owns them.
