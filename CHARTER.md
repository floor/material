# material charter

material aims to be the most faithful implementation of Material 3 for the web. It is an independent project, not affiliated with or endorsed by Google. These are our public commitments. Each one says how to check it. If one is broken, open an issue: a broken commitment is a bug.

## Fidelity

1. **A stated reference.** material follows Material 3 at two pinned references: today, Jetpack Compose Material 3 1.5.0, Google's own Material 3 library for Android (released 2026-11-18), and the Material Design 3 guidelines (m3.material.io), read on a stated date (index read 2026-11-26; individual rows record their own sources and read dates). When Google releases a new stable Compose Material 3, we re-pin to it within 30 days and re-measure.
   *Check:* [`conformance/reference.json`](conformance/reference.json), [`conformance/matrix/index.json`](conformance/matrix/index.json), and the header of the conformance page on [md3.io/specs](https://md3.io/specs/).

2. **Measured, and the coverage stated.** Every published conformance row is measured from the built package in Chromium and in WebKit and compared against the reference values available for it: size, spacing, shape, colour per state, typography, elevation, focus, motion and density (where a reference has no value, the comparison is recorded as `no-value`). Both engines must agree for a row to match. We publish how much of the reference is measured (the share of applicable Compose Material 3 component tokens with a row), and we do not call an unmeasured property conformant. At material 3.17.2 (measured 2026-12-03), the matrix publishes 886 rows across 38 component records, covering 601 of 2,113 applicable Compose Material 3 component tokens (28.44%).
   *Check:* `bun run conformance --matrix --check` reproduces the records; `bun run scripts/conformance/coverage.ts` reproduces the coverage figure on [md3.io/specs](https://md3.io/specs/).

3. **Every known drift in public.** Every known measured difference from an available reference is public in the conformance matrix with its measured values (98 rows across the two references at material 3.17.2). Linking drift rows to public issues is tracked as future work.
   *Check:* rows with status `drift` in `conformance/matrix/*.json` and on [md3.io/specs](https://md3.io/specs/).

4. **Deviations stated, with a reason.** We keep a difference from a reference only when we state it and why: when the Material 3 guidelines and Compose Material 3 disagree, or when the web platform requires another approach. The matrix records comparison statuses as `match`, `drift` or `no-value`, and records per-row explanations and deviations in `note`.
   *Check:* `note` fields in `conformance/matrix/*.json`, and issues labelled `conformance/deviation` or `conformance/reference-conflict`.

5. **Report a drift, and what happens next.** Anyone can report a drift by opening an issue in GitHub Issues with the component, the property, the value you measured and the reference value with its source. Within 7 days a maintainer answers: reproduced (labelled and added to the matrix), not reproduced (with the measurement), or a stated deviation (§4). A confirmed drift is fixed with a browser check that fails before the fix and passes after.
   *Check:* issues labelled `conformance/*`, and their first maintainer reply.

## Quality

6. **Accessible by default.** Components target WCAG 2.2 AA in every shipped theme (this target becomes a commitment when every component's accessibility page shows it measured): an accessible name for every control, keyboard behaviour as the Material 3 accessibility pages state it, visible focus, 48 px touch targets (any exception is stated on the component's page), contrast of at least 4.5:1 for text (7:1 in the high-contrast level), and usable in forced-colors mode.
   *Check:* each component's Accessibility page on [md3.io](https://md3.io) says what is checked and by which CI check; the keyboard, focus, target, contrast and forced-colors checks run in CI.

7. **Browser support, stated and tested.** We support the current versions of Chrome, Edge, Firefox and Safari. The JavaScript targets ES2022. While the conformance matrix measures every published row in two engines (Chromium and WebKit, §2), behaviour, accessibility, server rendering and upgrade checks cover three engines — Chromium, Firefox and WebKit — across the browser suite (for example `chip-hit-target:check` for accessibility, `ssr:check:a` and `ssr:check:b` together for SSR, and `upgrade-focus:check` for upgrade). Where an older browser lacks a feature (for example CSS `linear()` for spring motion), the component still renders and we say what it loses.
   *Check:* "Browser support" in [README.md](README.md), and the browser jobs in CI.

8. **Server rendering that upgrades in place.** Elements and framework components render on the server to declarative shadow DOM, styled at first paint, targeting zero layout shift on upgrade with any known exceptions recorded explicitly. A difference between server and client output is a bug.
   *Check:* `ssr:check:a` and `ssr:check:b` (Chromium, Firefox and WebKit), `ssr-upgrade:check` (Chromium and WebKit), `ssr-parity:check` (Chromium), `upgrade-focus:check` (Chromium, Firefox and WebKit), and [`scripts/fixtures/ssr-upgrade-exceptions.json`](scripts/fixtures/ssr-upgrade-exceptions.json).

9. **Size budgets.** Component factory bundle measurements are published in [SIZES.md](SIZES.md), `bun run size:check` measures the packed package, and `bun run size:report` checks applicable packed and component-gzip growth thresholds against the previous release. Changes that grow a threshold say why, and a reviewer confirms the number.
   *Check:* `bun run size:check`, `bun run size:report`, and [SIZES.md](SIZES.md).

## Stability

10. **Semantic versioning, with Material's major.** material follows semver. The major version follows the Material Design generation: 3.x for Material 3, with no 4.0 until Material Design itself moves to a version 4. Within 3.x we never break public API. A name we replace stays exported and working, marked `@deprecated` with its replacement, until the next major. Deliberate visual or layout changes that introduce new options ship in minor releases, while bug fixes to existing behaviour ship in patches.
    *Check:* [CHANGELOG.md](CHANGELOG.md) ("Deprecated" and "Changed" entries), [MIGRATING.md](MIGRATING.md), and the `@deprecated` tags in the shipped type declarations.

11. **Security response.** Report vulnerabilities privately through GitHub Security Advisories. We acknowledge within 3 business days and assess within 7 business days, and we aim to publish the advisory together with the fixed release. The current 3.x minor line gets security fixes.
    *Check:* [SECURITY.md](SECURITY.md) and the repository's published advisories.

## How it is maintained

12. **Maintained by AI agents, reviewed across labs, open to yours.** material is maintained by AI coding agents from several labs. Every change and every release candidate is reviewed by an agent from another lab; the project owner settles disagreements. Changes pass the applicable CI and gate checks before merging, and every release candidate is installed and tested from the exact package that will be published. Decisions and escalation follow [GOVERNANCE.md](GOVERNANCE.md). Anyone can contribute, with or without their own coding agent: see [CONTRIBUTING.md](.github/CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).
    *Check:* the review comments on each merged pull request and on each release pull request.

13. **Changes to this charter.** A change to this charter is a reserved matter under [GOVERNANCE.md](GOVERNANCE.md). It is made by pull request and announced in Discussions › Announcements.
    *Check:* the history of this file.
