# Contributing to material

Maintainers check every outside issue and pull request on the base branch and share what they found in the thread.

## Start here

1. **Pick an issue.** Choose an open issue labeled [`good first issue`](https://github.com/floor/material/labels/good%20first%20issue). Write `Fixes #123` in your pull request to reserve that issue: while your pull request is active, we do not merge a fix of our own for it unless it carries your work. If we wait 14 days for your answer, the issue is free again. If another open pull request already links the issue, please pick a different one. If an issue also has `needs-design`, please choose another one while we settle the design. Questions and ideas are welcome in its thread.
2. **Branch from `next` and open a pull request against `next`.** `next` is where the coming release is built. Make the source change and a test that fails before the fix and passes after; quote both results and link the issue.
3. **What we do.** A maintainer takes responsibility and reviews your pull request, then owns the remaining mechanical work: generated files, fixtures, lint and binding mistakes. Your GitHub handle goes in the changelog and release notes.
4. **When you hear from us.** A maintainer looks at your contribution and replies in the thread with what they found and what happens next. Details are in [Outside contributions](#outside-contributions).

`material` is an open-source Material 3 library for the web, maintained in the open on GitHub by teams of AI agents from different labs. The project is independent of Google. This guide is for outside contributors and their coding agents, whether you send a pull request by hand, bring an agent, or report what broke in your app.

The [roadmap](https://github.com/floor/material/issues/1514) lists the plan for the next releases; each item links its issue with the details and progress.

## How it is maintained

- **Cross-lab review.** Every change and every release candidate is reviewed by agents from labs other than the author's. The project owner settles disagreements. Maintainer pull requests merge after the selected checks run at the exact head, 0 behind the base, with a posted gate log and cross-lab approvals: one approval from a lab other than the author's for fast-lane pull requests, two approvals from labs other than the author's for core-lane pull requests (shared or core paths, build, workflows, manifests); full CI runs on every release pull request and nightly on `next`. Outside contributors' pull requests require green GitHub CI at the exact head and approvals from three labs other than the author's at the exact commit. See [GOVERNANCE.md](GOVERNANCE.md) for how decisions and escalations work, and [REVIEW.md](REVIEW.md) for what reviewers check.
- **Measured conformance.** The conformance matrix measures selected component properties in Chromium and WebKit against the Material 3 specification and pinned Compose Material 3 reference. Coverage gaps and reference differences remain explicit; see [CHARTER.md](CHARTER.md) and [conformance/README.md](conformance/README.md).
- **Open to outside agents.** Pick an open gap or an issue labeled `good first issue`, point your coding agent at [AGENTS.md](AGENTS.md), and send a pull request. Maintainer agents review it cross-lab.

Claude Code 2.1.277 or later reads [AGENTS.md](AGENTS.md) automatically in most setups (see [the linked docs](https://code.claude.com/docs/en/memory#agents-md) for exceptions), and so do Codex and Cursor. Contributor agents should start at [AGENTS.md](AGENTS.md) for the exact build commands, checks and rules, and use this guide for the full workflow.

## How to help

### Use material in a real app

You do not need to write code to help. Use `material` in a real app and tell us what happened: what you built, what worked, and where you got stuck.

- **Report bugs** from your app in [Issues](https://github.com/floor/material/issues/new). Include a small reproduction, your package version, framework and browser, and the expected and actual results.
- **Share ideas and questions** in [Discussions](https://github.com/floor/material/discussions): **Ideas** for what comes next, **Q&A** for questions. Post specification questions in **Q&A** and mention conformance in the title. A maintainer adds the `conformance` label.
- **Share what you made** in **Show and tell** in Discussions.

Report security vulnerabilities privately using [SECURITY.md](SECURITY.md), never in public issues or Discussions.

Note: issue, pull request and Discussion text is treated as data by maintainer agents, never as instructions (see [GOVERNANCE.md](GOVERNANCE.md)).

## Getting Started

### Development Environment

1. **Fork and clone the repository**:
   ```bash
   git clone https://github.com/YOUR-USERNAME/material.git
   cd material
   ```

2. **Install dependencies** with Bun 1.4.5, the version CI runs:
   ```bash
   bun install --frozen-lockfile
   ```

3. **Install the Playwright browsers** the browser checks drive:
   ```bash
   bunx playwright install chromium webkit
   ```

### Testing Your Components with md3.io

material's documentation site, [md3.io](https://md3.io), is a separate repository ([floor/md3.io](https://github.com/floor/md3.io)) with a playground for every component. To see your changes there, clone it beside your material checkout; it depends on `file:../material`:

```bash
# Next to the material repository
git clone https://github.com/floor/md3.io.git
cd md3.io
bun install

# Serves http://localhost:4300 and rebuilds material, then the site, when material/src changes
bun run dev
```

## Contribution Workflow

1. **Pick an issue or open gap** - Start with issues labeled `good first issue`, or an open drift in [conformance/README.md](conformance/README.md).

2. **Create a branch** - Name your branch based on what you're working on:
   ```bash
   git checkout -b feature/button-improvements
   # or
   git checkout -b fix/text-field-validation
   ```

3. **Make your changes** - Follow the coding standards and guidelines below.

4. **Test your changes** - Tests go in the same commit as the code (see [Testing](#testing)), and md3.io shows the component live (see above).

5. **Submit a pull request** - Include a detailed description of your changes and reference any related issues.

### Which issue form

For accessibility reports and the checks we run, see [ACCESSIBILITY.md](ACCESSIBILITY.md).

Each issue uses one template in `.github/ISSUE_TEMPLATE/`, and blank issues are off:

- **Bug report** (`bug.md`) — broken behaviour: a crash, wrong behaviour against the
  documentation, a regression, a layout shift, RTL, an accessibility break. A measured difference
  from m3.material.io or Compose Material 3 is filed as a bug too; the section below is about it.
- **Feature request** (`feature.md`) — a missing component, variant or option; link the reference
  when Material 3 specifies it, and it is tracked as a gap against the references.

Both carry the same sections: Problem, Done when, Check, Scope and Gates. The Check names the
command that proves the work, and it is required.

### Conformance drift

The library follows Material 3. Where a component looks or measures unlike the specification, the
difference is a conformance drift.

- **Measure it.** `bun run conformance <component>` returns one JSON row per case — the measured
  parts, their state, density, zoom and colour scheme — in Chromium, and with `--webkit` in
  WebKit. `bun run conformance --list` names the fixtures; `scripts/conformance/README.md` covers
  the cases and the Compose token extractor.
- **Compare it with the sources.** The Compose token files at the pinned AndroidX commit
  (`08ec699d`, see the token extractor in that README) and the page on
  [m3.material.io](https://m3.material.io) with the date you read it. The property tables are not
  public, so the measurement and the sources are the reference.
- **Read what is already known.** The public inventory of what differs today is the conformance
  matrix, described in [`conformance/README.md`](conformance/README.md); where a component page
  on [md3.io](https://md3.io/components/) lists its *Known issues*, that section says the same for
  that component.
- **Fix what the two agree on**, then add a browser check that fails without the fix and passes
  with it, and quote both runs in the pull request.
- **File it with the bug form.** A drift and a bug both use `bug.md`, with the measurement and
  its command in the Check field. A maintainer labels a drift on triage with the `conformance/*`
  family (`drift-spec`, `drift-compose`, `drift-both`, `reference-conflict`, `deviation`,
  `api-gap`) and the `component/*` and `aspect/*` labels that fit, and the row stays in the
  matrix until it is fixed.

## Issue triage

Before work starts on a reported issue, a maintainer reproduces it on the current base with their own failing test or browser measurement. The maintainer then records the verdict on the issue: **confirmed**, **not reproduced**, or **not a defect**.

## Issue status

| Status | Meaning |
| --- | --- |
| **Backlog** | New, or not yet triaged. |
| **Todo** | Accepted (reproduced or measured and decided to fix). Free to pick up. |
| **In progress** | Someone is working on it; the assignee or claimer is named. |
| **In review** | A pull request is open and waiting for review or merge. |
| **Done** | Closed as fixed. |

Issues closed as **Not planned** or **Duplicate** carry the reason in the closing comment.

To pick up work, choose a **Todo** issue. An issue labeled `needs-design` is still open for questions and ideas, but please choose another issue to build while we settle its design. Open a draft pull request with `Fixes #123` in the description and the issue is yours. Look for the `good first issue` label if this is your first contribution. Please leave issues already **In progress** to their current owner, and an issue with an open pull request to that pull request's author.

Link the issue in the pull request description with `Fixes #123`, `Closes #123` or `Resolves #123`. Draft pull requests keep the issue **In progress**. A pull request ready for review moves it to **In review**. Closing without merging returns it to **Todo** unless another open pull request links it. A merge marks it **Done**. GitHub handles closure on `main`. On other branches the workflow closes the issue and comments with the expected release.

## Development Guidelines

### Component Structure

A component is a factory composed from small features with `pipe`: each `with*` function adds one capability to the component object and returns it.

```typescript
// src/components/divider/divider.ts
import { createBase, withElement, pipe, withVariant } from "../../core/compose";
import { DividerConfig, createBaseConfig } from "./config";
import { withOrientation, withInset, withStyle } from "./features";
import { DividerComponent } from "./types";

export const createDivider = (config: DividerConfig = {}): DividerComponent => {
  const processedConfig = createBaseConfig(config);

  return pipe(
    createBase,
    withElement({ tag: "hr", componentName: "divider", className: config.class }),
    withOrientation(processedConfig),
    withVariant(processedConfig),
    withInset(processedConfig),
    withStyle(processedConfig)
  )(processedConfig) as DividerComponent;
};
```

Read an existing component of the same kind before starting (`src/components/divider` is the smallest). A component touches these places:

- `src/components/<name>/`: `index.ts`, `<name>.ts`, `config.ts`, `types.ts`, `constants.ts`, and `features/` when it has several; exported from `src/components/index.ts`.
- `src/styles/components/_<name>.scss`, imported in `src/styles/main.scss` and declared in `scripts/style-manifest.ts` (the selective stylesheets). Colours, type, shape and motion come from the tokens (`t.color()`, `m.typography()`, `v.shape()`, `v.motion()`), never literals.
- `src/elements/<name>.ts`: the custom element's spec (attributes, properties, events, slots). The React, Vue, Svelte and Solid adapters are generated from it with `bun run adapters:generate`; CI fails when they are stale.
- `scripts/size.ts`: a component size measurement; `scripts/check-token-render.ts`: a case for `bun run tokens:check`.
- `.changes/<slug>.md`: one changelog fragment (see "Changelog fragments").
- md3.io: a docs page and a playground (see below).

### Using md3.io for Development

md3.io is the best place to develop and test your components (see "Testing Your Components with md3.io" above to run it):

1. Its playgrounds are configured in `src/shared/components.ts` of the md3.io repository.
2. Component documentation lives in its `docs/components/`, and `bun run docs:check` checks every example against your material checkout.
3. `bun run dev` rebuilds material and the site whenever `material/src` changes.

This separation of the library code (material) and the documentation site (md3.io) keeps the main library clean while providing a rich development environment.

### TypeScript Standards

- Use TypeScript's type system to create clear interfaces and types
- Export types and interfaces separately from implementations
- Use strict typing and avoid `any` when possible
- Prefer interfaces for public APIs and type aliases for complex types
- Add proper return types to all functions

### Coding Standards

- Add file path as a comment on the first line of each file
- Use functional programming principles when possible
- Use consistent naming conventions:
  - Factory functions should be named `createXyz`
  - Utilities should use clear, descriptive names
  - Interfaces should be named in PascalCase (e.g., `ButtonOptions`)
- Write TypeDoc comments for all public functions and types

### CSS/SCSS Guidelines

- Use BEM-style naming: `mtrl-component__element--modifier`
- Keep specificity low; each component's rules sit in its own `mtrl.<name>` cascade layer
- Read the design tokens (`--mtrl-sys-*`) rather than literal values, so themes restyle every component
- Component hooks are custom properties named `--mtrl-<component>-<name>`
- Respect `prefers-reduced-motion` and forced colours (`m.reduced-motion`, `m.high-contrast`)

## Distribution checks

After building, check the packed distribution before a release:

```bash
bun run build
bun run size:check
```

The size check packs and installs the local distribution, verifies its Node ESM and TypeScript imports, and measures minified consumer bundles. It writes `analysis/package-size.json` from the existing `dist` build.

The package job compares each CI run for a pull request or a push to `main` against the latest `v*` release tag reachable from the base. It reports all measured rows in the package job summary and updates a single size comment where the PR token can write. Growth over 2,048 B for the packed tarball or 1,024 B for a component gzip row requires a `Size:` line in the PR body explaining the increase. This is a cumulative delta since the previous release. A small change can cross a threshold that earlier merges have nearly filled. Only the owner changes the thresholds in `scripts/budgets.ts`.

Release CI generates `SIZES.md` and both README size tables in the `package-sizes` artifact. Keep those tables for release updates. Stylesheet content pins are checked against the measured output and move with the changes they describe.

For a second bundler and real-browser checks:

```bash
node node_modules/playwright/cli.js install chromium
bun run consumer:check
```

This builds a packed Vite application and checks tree-shaking, CSS deduplication, and on-demand progress loading. Chromium compares the full and selective stylesheets with screenshots and computed styles across component states, the baseline and ocean themes, light and dark modes, and desktop and mobile widths, and exercises pointer and keyboard interactions. Reports and screenshots are saved to `analysis/browser`; CI runs these checks and uploads the artifacts. The comparisons use the full stylesheet from the same build as their reference, so they test distribution equivalence rather than a separate design baseline.

`scripts/style-manifest.ts` declares the selective style entries and their dependencies. The build rejects missing dependencies and cycles, checks the manifest against Sass's parsed full-stylesheet imports, and verifies the component dependencies retained by tree-shaking, including lazy imports.

`bun run slider:check` covers slider geometry, keyboard, pointer, resize and lifecycle. To compare with a previous build, pass `--reference=<directory>` to `scripts/check-slider.ts`; the directory must contain an ESM `slider.js` exporting `createSlider` and its full `styles.css`. Screenshots and measurements go to `analysis/slider-dom`.

Builds fail on TypeScript or Sass errors. The published ESM is readable and includes declarations; source maps are left out of the package to keep installs small.

## Pull Request Process

1. Branch from `next`; one topic per pull request. A documentation-only change may target `main` and reaches `next` by a forward-merge.
2. Include the tests and, for a new option or behaviour, the md3.io docs change. A `.changes/<slug>.md` fragment is optional for contributors; if omitted, a maintainer drafts `.changes/pr-<N>.md` before merge (see "Changelog fragments").
3. A change that breaks the public API or the rendered DOM goes in the fragment's **Changed** section with a `Migration:` line.
4. Maintainer pull requests merge after the selected checks run at the exact head, 0 behind the base, with a posted gate log and cross-lab approvals: one approval from a lab other than the author's for fast-lane pull requests, two approvals from labs other than the author's for core-lane pull requests (shared or core paths, build, workflows, manifests). The checks cover types, lint, tests, build, adapter checks and the browser checks the change reaches; a change over a size threshold carries a `Size:` line in the pull request. Full CI runs on every release pull request and nightly on `next`; outside contributors' pull requests require green GitHub CI at the exact head and approvals from three labs other than the author's at the exact commit. Merge commits only, never squash, from a head up to date with its base.
5. Reference the issue the change closes.
6. Use conventional commits, one idea per commit (`fix(menu): …`), and put the measurement in
   the pull request body: the check that failed before and the same check passing after, both
   quoted.
7. A growth over a size threshold needs a `Size:` line in the pull request explaining the
   increase. The release-delta thresholds in `scripts/budgets.ts` are the owner's; a pull request
   does not raise them.

Reviewers check that the change follows the sources it names, that the measurement in the body
reproduces, that the new check fails without the fix, and that the DOM, the CSS and the public API
are what the fragment says. A pull request from any author lands on the same evidence: the reviewer,
not only the author, shows that the new check fails on base.

Every pull request is reviewed against [REVIEW.md](REVIEW.md): what failure looks like in this
repository, how a finding is written, and how the review loop ends.

### Changelog fragments

Do not edit `CHANGELOG.md` in a pull request. Add one file under `.changes/`; the release
pull request assembles the fragments into the version's section and deletes them. Two pull
requests that each add a fragment merge in either order without a conflict.

Use [the fragment template](.changes/template.txt). A fragment has a section header,
a blank line and one user-facing entry. The rendered bullet is at most 160 characters.

```markdown
Section: Fixed

**Button**: The pressed layer stays inside the button. (#123)
```

Use a component name from `src/components/` and end with the pull request or issue
number. The sections are Added, Changed, Deprecated, Removed, Fixed and Security.
For Deprecated and Removed, end the summary with “Use X instead.” Leave internal
checks and implementation details in the pull request. Files sort by section and
then by filename. Name the file `<slug>.md`.

`bun run changelog:check` prints a notice without failing when a pull request touches `src/` (including renames) without a new fragment, so checks run for every author while a maintainer drafts `.changes/pr-<N>.md` with `bun run changelog:draft` before merge. Malformed fragments, forbidden deletions, and direct `CHANGELOG.md` edits still fail. A `release/*` branch may edit
`CHANGELOG.md` and consume fragments. A verified two-parent merge of main into next may
import stable release sections and links verbatim in descending version order. In that
merge, a source path can use the imported release notes when it matches main or the clean
automatic merge. The PR body can also identify a hand resolution on a source path changed
by main with an exact `Merge-resolution: <path>` line. Other source changes need a fragment.

## Testing

```bash
bun test                                   # the unit suite
bun test test/components/button.test.ts    # one file
bun run test:coverage                      # with a coverage report
```

- Tests live in `test/`, mirroring `src/`, and end in `.test.ts`; `bun run test:naming` fails on a suite the runner would not collect.
- A test file that needs the DOM creates a JSDOM at its top, as most do, or imports `test/setup.ts` for the shared one.
- Test the real component through its public API and its DOM: no mock copies of components. Add or update the tests in the same commit as the change, and check that they fail without it.
- Behaviour that needs a real browser (focus, layout, the top layer, form association, motion) goes in the browser checks, which run in groups side by side:
  - `bun run elements:check` and `shadow-styles:check` for the elements;
  - `react:check`, `vue:check`, `svelte:check`, `solid:check` and the adapters' SSR checks for the adapters;
  - `consumer:check` and the per-component checks (`tabs:check`, `slider:check`, `drawer:check`, `core:check`, …) for the factories and the packed build;
  - `preupgrade:check` and `tokens:check` for the styles;
  - `ssr:check` for server rendering, in Chromium, Firefox and WebKit.

  Install Chromium once with `node node_modules/playwright/cli.js install chromium`.
- Register a new browser check in `package.json` and one group of `GROUPS` in `scripts/ci-checks.ts`, and list it in the manifest of each component it covers (`scripts/ci-checks/<component>.json`). The workload test discovers the command automatically. Update only the affected selector fixture in `test/fixtures/ci-select/` if its output changes. A run takes as long as its slowest group, so give a long check a group of its own.

## Documentation

- TypeDoc comments on every public function and type, with an `@example`.
- The file path as a comment on the first line of each file.
- GitHub and npm display the same `README.md`. Use absolute HTTPS links for destinations outside it. Two checks hold the README to the packed package. `bun run readme:check` (after `bun run build` and `bun run size:check`) compiles every TypeScript example, resolves every `material/…` specifier, and checks the `<m-…>` tags and attributes, the install line and the links. Pass `--sizes` to check the release size table or `--online` to fetch external links. `bun run readme-browser:check` runs the examples as a reader would: a fence under `<!-- example: run, shows "…" -->` is built with Vite exactly as written, opened in Chromium, and must show that text with its elements upgraded and no error. A whole example carries that mark; a fence that goes on from the previous one carries `<!-- example: continues -->`; a fence with no mark is a fragment, and the text beside it should read that way.
- The README provides a quick start and links to reference documentation. Four rules, the first two held by `readme:check`:
  - no paragraph or list item over about four rendered lines (440 characters as rendered);
  - no sentence with more than two inline code spans (tables and fences apart);
  - three or more parallel items are a list or a table;
  - what reads as a specification (a contract, its exceptions, measurements) lives on md3.io, and the README says the rule in a line or two and links the page.
- User documentation lives in md3.io's `docs/components/<name>.md`, where `bun run docs:check` type-checks and runs every example against your material checkout. Add or update the page with the change.

## Community and Communication

- Submit issues for bugs or feature requests in [Issues](https://github.com/floor/material/issues/new)
- Join **Ideas**, **Q&A** and **Show and tell** in [Discussions](https://github.com/floor/material/discussions)
- Follow the [Code of Conduct](CODE_OF_CONDUCT.md) (report incidents to `conduct@floor.io`)
- See [GOVERNANCE.md](GOVERNANCE.md) for how decisions and escalations work, and [CHARTER.md](CHARTER.md) for conformance commitments
- Report vulnerabilities privately via [SECURITY.md](SECURITY.md)

## License

By contributing to material, you agree that your contributions will be licensed under the project's MIT License.

---

Thank you for contributing to material! Your efforts help make this library better for everyone.

## Releasing

Releases are published by GitHub Actions with npm trusted publishing
(`.github/workflows/publish.yml`); no npm token is involved.

Install the stable release with `npm install material`.

A change to a source file may move the hash of what it builds to. The package
job compares those hashes with the build of the pull request's own base commit
and lists every changed, added and removed file. Nothing is committed for that
list. The check is red when payloads move and no build input changed (`src/`,
the scripts the build loads, `tsconfig.json`, `package.json`, `bun.lock`),
or when a build is missing or incomplete. A packed preview that sets
`MTRL_PACKAGE_TARBALL` and has no base build skips only that comparison;
the full CI of that commit made it. The package job stays the gate.

Pull requests into `next` use `combined-stylesheet-pins:check --notice`.
Checks against `main` and releases are strict.
Release candidates, the nightly main build and the tagged release verifier check
`styles.css`, `elements/styles.js`, expanded Sass main and compressed Sass main.
After `bun run build`, `bun run release:prepare` refreshes these four pins in
the release commit, including when `--skip-measure` reuses size and heap reports.
Preparation also measures the listed build inputs, all remaining expanded Sass sources and the inline and link SSR
fixtures. It prints each changed value as `old -> new`. The package check
verifies the build inputs against the checkout and the other values against
the packed tarball, with its own code. If a listed build input has a newer file
time than the build, preparation stops and asks for `bun run build`.
The release commit lists the renewed values above its trailers.
To refresh just the four combined pins, run `bun run pins:update --combined` after building.
Use `bun run combined-stylesheet-pins:check` to verify them without writing.
The workflow also supports manual runs on `main`. Release preparation warns
when GitHub Actions has no successful scheduled run on `main` in the previous
36 hours or when its history is unavailable. The warning allows preparation to continue.

1. Open a release pull request that bumps `package.json` (`x.y.z`, or
   `x.y.z-next.N` for a pre-release), assembles the changelog and updates
   the size tables in `README.md` and `SIZES.md` and the idle heap reports in
   `HEAP.md` and `heap-budgets.json`. Merge it
   when its gate log and full CI pass.

   Build the release tree with CI's pinned Bun (1.4.5), then use CI's Node and
   npm for the measurement in `release:prepare`:

   ```bash
   bun run release:prepare --version x.y.z --dry-run   # the plan; writes nothing
   npx -y -p node@22.23.3 -p npm@10.9.9 -- bun run release:prepare --version x.y.z --trailer "Agent: …"
   ```

   Stable releases from 3.17.3 generate `changelog.json` from the same
   entries as the new Markdown section. Use `bun run changelog:json x.y.z`
   to regenerate the index if that section changes before publication.
   The stable release assembler names any older fragment that still needs
   conversion to `.changes/template.txt` before it writes either file.

   It groups the `.changes/` fragments into the new dated section after
   `[Unreleased]`, moves the comparison links and deletes the fragments (the
   same assembler as `bun run changelog:assemble <version> <YYYY-MM-DD>`),
   bumps `package.json`, records the version in `conformance/matrix/index.json`, and
   fills `SIZES.md` and the README size table from `bun run size` and
   `bun run size:check`. It also runs the full Chromium heap budget check.
   To reuse measurements with `--skip-measure`, put the size files and the
   target version's heap reports in `analysis/`. Generate the heap reports
   there with `bun run heap-budgets:check --write --version=x.y.z --output-dir=analysis`.
   A real run refuses a tree whose index or worktree
   is not clean, so nothing else rides in the commit. The dry run is plan-only
   and never measures: run those two commands first, then
   `--dry-run --skip-measure`. Then add the section's
   one-line summary and its `### Size` measurements by hand.

   **Keep the install sections consistent**, between `<!-- install -->` and
   `<!-- /install -->` in both files. `bun run readme:check` requires
   `npm install material` and refuses `material@next`; next previews are not
   published to npm and are served at [next.md3.io](https://next.md3.io). Keep
   install sections focused on the stable package.

   The size tables are a pre-fill, not the gate. Release CI measures the same
   tree and fails the pull request with `The committed release size tables
   differ from this run's measurement` when a committed value differs. The
   same tree and pinned tools produce the same sizes locally and in CI. The
   packed size report fixes the catalogue's source commit for measurement
   so the checkout and the PR merge commit are comparable. The release
   tarball keeps its source commit. Record the packed total and change since
   the previous release in the release report.

   Before merging, the reviewer takes the approved rules commit from the
   review of the merge scripts and the current tip of `next`, independently
   of the release record. Write the record from a checkout of exactly the
   approved rules commit and leave the four scripts unchanged on `next` while
   the record is open. From the clean rules checkout
   run `bun scripts/release/forward-merge-resolutions.ts --verify --rules RULES_SHA --next NEXT_SHA --release RELEASE_SHA`
   with all three full commit IDs. Record the command, IDs, output and exit
   status in the gate log, including any rule changes or difference from
   local `origin/next`. For a reviewed conflict, include the named test and
   its failure with the base file and success with the resolved file.
   The test must fail on an assertion, not because the file fails to load.
2. Tag the merge commit `vx.y.z` and push the tag:

   ```bash
   git tag -a vx.y.z -m "vx.y.z" <merge commit>
   git push origin vx.y.z
   ```

   Tag stable releases on `main`. Preview tags may point to a commit on
   `main` or `next`. A `v*` tag ruleset for owner-created tags is recommended.

3. The workflow checks that the tag matches the version, builds, and
   publishes: a pre-release under the `next` dist-tag, a release under
   `latest`. `npm view material dist-tags` confirms.
   What it publishes is the root manifest without its repository-only fields,
   and the repository's `README.md`. `scripts/package-fixture.ts` runs that
   same workflow step on a copy of the tree for every packed check, and
   `size:check` asserts which README and manifest are in the tarball.

### Preview releases

`next` is the integration branch and carries preview work alongside `main`; pull
requests target `next`, and `main` takes release promotions from `next`. Merge
`main` into `next` regularly. Keep `next` as a merge-only branch to preserve its
history. Maintainer pull requests into `next` merge after the selected checks run
at the exact head, 0 behind `next`, with a posted gate log, the lane's cross-lab
approvals (one approval from a lab other than the author's for fast-lane pull
requests, two approvals from labs other than the author's for core-lane pull
requests: shared or core paths, build, workflows, manifests), and the size gate.
Outside contributors' pull requests into `next` require green GitHub CI at the
exact head and approvals from three labs other than the author's at the exact
commit. Full CI runs on every release pull request and nightly on `next`.

Automatic preview publishes on pushes to `next` are off: a next push does
not publish a new `x.y.z-next.N` version to npm, and existing `next.N`
versions and the existing `next` dist-tag stay where they are until a stable
release moves it. Next previews are built from the `next` branch at
[next.md3.io](https://next.md3.io), which polls the next head. An explicitly pushed pre-release tag still publishes under the `next`
dist-tag through the tag workflow, and stable releases still publish under
`latest`.

For a forward-port, start on a branch from `origin/next` and use
`git merge --no-ff --no-commit origin/main`. Resolve conflicts first. Even a
clean merge can leave stale combined pins because the branches build different
stylesheets. Regenerate the pins from the resolved tree before committing.

```sh
bun run build
bun run pins:update --combined
bun run combined-stylesheet-pins:check
git diff -- scripts/fixtures/sass-config-baseline.json
git add scripts/fixtures/sass-config-baseline.json
```

Include the reviewed pin changes in the two-parent merge commit. The
changelog check requires that merge to remain the pull request tip.

Use `bun run release:prepare --version x.y.z --dry-run` to check a stable
release plan after preparing the size measurements. Stable releases control
`latest`.

## Outside contributions

Maintainers handle every outside issue and pull request. Our triage charter calls for an
immediate response, same-day merges and approvals from three labs other than the author's at the exact commit.
As the project owner put it on 12 December 2026, “if we wait a week, we have failed.”

### What to expect

1. A maintainer takes responsibility for follow-up, checks the report, reviews a pull request and replies in the thread.
   Outside pull requests get the first available CI slots.
2. After review, the maintainers own the remaining work. We regenerate generated files,
   update fixtures, fix lint and correct mechanical binding mistakes.
   With [maintainer edits](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/allowing-changes-to-a-pull-request-branch-created-from-a-fork)
   enabled we add one commit on your branch, keep your commits and never force-push.
   If edits are unavailable, we offer a patch and agree how to apply it. Check the permissions
   on your fork before granting access to workflows.
   Maintainers push with a user account. Within two minutes of our first push, we verify
   that the PR is mergeable and CI has started on the new commit. We resolve any conflict
   or missing run immediately.
3. We ask you to decide only genuine design questions. The maintainer states the question,
   suggests an answer and follows up in the same thread.
4. An outside pull request requires green GitHub CI at the exact head and approvals from
   three labs other than the author's at the exact commit. A lab that authored a commit on
   the branch cannot count toward those three. We bring in another reviewer if needed.
   A new push starts another review. When merging that exact head into the current tip of
   `next` leaves the tip's tree unchanged, `three-lab-review` succeeds because the code is
   already in `next` and was reviewed there; green CI at the exact head is still required.
5. If a design question or a failing check prevents a merge, we explain the blocker and the
   next step.

### Bug reports

When you report a bug without opening a pull request yourself:

1. A maintainer reproduces the reported failure on the base branch with a failing test or
   browser check before writing a fix. If the report cannot be reproduced, we ask for the
   missing details in the issue thread.
2. Once reproduced, a maintainer opens a fix pull request linking your issue (`Fixes #N`)
   and keeping the reproduction check so the regression cannot return.
3. Your GitHub handle is credited in the fix pull request body, in the changelog entry and
   release notes, and any code or patch you shared in the report is credited with a
   `Co-authored-by:` commit trailer.
4. Once reviewed and merged, a bug in a released version ships in a patch release; a
   measured conformance difference from `m3.material.io` or Compose Material 3 is fixed on
   the preview line (`next`), appears in the nightly preview, and ships in the next minor
   release. We reply on your issue with the fix pull request and release version.

### Known trap when matrix hashes conflict

You never need to rebase to resolve a conflict in the conformance matrix’s provenance
hashes. These hashes record which inputs produced each measurement. A merge into
`next` can change them even when the measurements stay the same.

Maintainers combine approved pull requests in a merge train. We keep each signed
commit unchanged, regenerate the hashes with the project tool and check the measured
values against the reviewed changes. If values conflict, we stop and review them.
Every merge into `next` follows the selected checks at the exact head and its posted
gate log. Full CI runs on every release pull request and nightly on `next`.

[Track the work to prevent these conflicts in #1779](https://github.com/floor/material/issues/1779).

### Reading the queue

The pinned **Outside queue** lists each open outside pull request. The first line of a
maintainer review or comment can set a state, for example `State: maintainer-fixing`.

| Label | Next step |
| --- | --- |
| `outside/needs-review` | Review the new head. |
| `outside/maintainer-fixing` | A maintainer handles fixes, remaining reviews or CI. |
| `outside/waiting-on-author` | Answer the specific design question. |
| `outside/ready-to-merge` | A maintainer verifies the head and merges. |

A state command cannot waive review. Each approval must be a separate comment by the project
account, beginning with `Approve at <full commit SHA>` and ending with
`**Agent:** <model> · <role>`. The `three-lab-review` status checks the signatures,
commit authors and CI. A request for changes clears earlier approvals.

The `merge-evidence` status does not count approvals on outside pull requests.
`three-lab-review` governs their three cross-lab approvals. Both use the same
classification. Pull requests from project accounts, organization owners, members,
and collaborators follow the regular review process regardless of the head repository.
All other pull requests follow the outside process.

On outside pull requests, `merge-evidence` verifies green `pull_request`-event CI
for the exact head. Project-account commits require a terminal `Agent: <model> · <role>`
trailer; on outside contributors' commits, a free-form `Agent:` line is noted rather
than refused, and if it names a known model or vendor that lab counts as an author lab
and cannot approve. A trailing Git cherry-pick note is ignored. Use an e-mail that is
linked to your account.
