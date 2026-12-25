<!-- material-gate-log v1 -->
Gate log v1
Head: 99253b716b516cc9f3eddfb013f73c475ebf29c8
Next: 3295ce3d48b4b8a8d5dad8f1f2bd93239f719d8a
Lane: core
Selector: `bun scripts/ci-checks.ts select --json` (full minor browser set: 256 unique checks from the 90 GROUPS, every check its own row; Chromium/Firefox/WebKit per GROUPS) plus `bun scripts/guard-checks.ts --json 7490ec6b620848cf7fae42b8121e40ca05116997..99253b716b516cc9f3eddfb013f73c475ebf29c8` (287 picks: 1 build, 9 static, 4 package, 56 tests, 217 browser; the 217 browser picks are within the 256-set) plus full `bun test` (6830 pass, 97 skip, 0 fail) and `bun run name:check`. All 256 full-set checks are covered by Full CI 50707464547 (34 browser shards; engine split 101 chromium firefox webkit, 99 chromium webkit, 51 chromium, 2 firefox webkit, 2 webkit, 1 firefox).

| Gate | Command | Result | Seconds |
| --- | --- | --- | ---: |
| build | `bun run build` | pass | 51 |
| static | `bun run lint` | pass | 19 |
| static | `bun run ts:check` | pass | 28 |
| static | `bun run test:naming` | pass | 0 |
| static | `bun run test:types` | pass | 39 |
| package | `bun run tooling:check` | pass | 62 |
| package | `bun run size:check` | pass | 8 |
| static | `bun run ids:check` | pass | 0 |
| static | `bun run public-names:check` | pass | 1 |
| static | `bun run prefix:check` | pass | 0 |
| static | `CHANGELOG_BASE=7490ec6b620848cf7fae42b8121e40ca05116997 CHANGELOG_BASE_REF=main CHANGELOG_HEAD=99253b716b516cc9f3eddfb013f73c475ebf29c8 bun run changelog:check` | pass | 0 |
| tests | `bun test test/build` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/scripts/changelog-fragments.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/styles` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| package | `bun run styles-package:check` | pass | 12 |
| package | `bun run combined-stylesheet-pins:check` | pass | 1 |
| browser | `bun run forced-colors-edges:check` | n/a: covered by Full CI 50707464547 | 0 |
| tests | `bun test test/build/ci-checks.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/ci-commands.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/ci-ok-gate.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/ci-static-step.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/ci-toolchain.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/declaration-comments.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/guard-checks.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/next-preview.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/pr-policy-signal.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/release-automation.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/release-on-merge.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/release-scope.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/build/workflow-triggers.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/button` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/button-toggle.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/carousel` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/custom-properties/behavior.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/icon-button` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/list` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/loading-indicator` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/navigation-rail` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/progress` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/scaffold` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/scroll-field` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/select` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/snackbar` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/snackbar-queue.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/split-button` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/switch` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/tabs` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/tabs-chaining.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/tabs-selectors.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/tabs-tokens.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/text-field` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/timepicker` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/timepicker-tokens.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/components/tooltip` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/core` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/elements` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/scripts/declaration-identity.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/scripts/merge-evidence.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/scripts/reference-resolver.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/scripts/size.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/scripts/token-generator.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/ssr` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/styles/bottom-sheet.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/styles/card.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/styles/density.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/styles/extended-fab-sizes.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/styles/radios.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/styles/sass-config.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/styles/sheet-motion.test.ts` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| tests | `bun test test/theme` | n/a: covered by full bun test (6830 pass, 97 skip, 0 fail) | 0 |
| static | `bun run matrix:provenance` | pass | 1 |
| browser | `MATRIX_BASE_SHA=7490ec6b620848cf7fae42b8121e40ca05116997 bun run matrix:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-adapters:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-server:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run segmented-button-adapters:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run segmented-button-server:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run elements:check:a` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run elements:check:b` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run shadow-styles:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-deferred:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-container-space:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-item-checked:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run fab-menu-ripple:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run fab-menu-position:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run divider-sheet-conformance:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run md2:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run button-profile:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run segmented-button:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run segmented-button-keyboard:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run preupgrade:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run tokens:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run tokens:catalogue-browser:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run contrast-emit:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run theme-root-scope:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run theme-runtime:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run theme-roles:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run surface-tint-role:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run theme-origins:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run spring-tokens:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run base-lite:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run base-elements:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run typescale-consumers:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run component-sheets:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run density:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run ssr:check:a` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run ssr-nonce-csp:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run core:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run consumer:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run app-bar-actions:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run app-bar-conformance:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run app-bar-scroll-layout:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run bottom-app-bar-slots:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run bottom-app-bar-toolbar:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run bottom-sheet-top-inset:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run bottom-sheet:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run sheet-closed-focus:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run button-disabled-container:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run button-part-position:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run button-selected-square:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run forced-colors-buttons:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run form-reconnect:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run heap-budgets:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run ripple-zoom:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run toolbar-collapse-label:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run toolbar-vibrant-selected-button:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run upgrade-focus-rest:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run button-group-coupled:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run button-group-equal-width:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run button-group-pressed-corner:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run boolean-value-default:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run card-actions-gap:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run card-last-region:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run card-link:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run card-names:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run card-state-layers:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run card-vertical-actions:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run material-compat:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run toolbar-card:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-ax-tree:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-behaviour-a:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-behaviour-b:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-behaviour-keys:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-click-retarget:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-clipped-corners:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-compare:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-engine:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-fluid-sweep:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-fullscreen-focus-ring:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-iframe-drag:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-layout-padding-chromium:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-loop-inset:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-offscreen-sliver:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-outlined:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-reference:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-size-stability:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-uncontained-widths:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-wheel-snap:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run ssr-upgrade:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run ssr:check:b` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run zoom-shadow:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run checkbox-selected-outline:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run forced-colors-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run upgrade-checked-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run upgrade-control-focus:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run chip-avatar-shape:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run chip-expressive:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run chip-hit-target:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run input-chip-selection:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run datepicker-deferred:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run datepicker-menu-buttons:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run datepicker-pressed-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run modal-focus-trap:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run closed-surfaces:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run dialog-afteropen:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run dialog-reduced-motion:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run dialog-small-viewport:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run drawer-divider:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run drawer-header:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run drawer-headline:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run drawer-label-weight:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run drawer-pressed-layer:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run drawer:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run extended-fab-baseline-typography:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run extended-fab-branded-variant:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run fab-baseline-options:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run fab-surface:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run fab-branded-variant:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run fab-list-escape:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run fab-menu-items:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run fab-menu-shadow:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-pending-keys:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run icon-button-spring-motion:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run icon-button-tooltip:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run list-conformance:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run list-drifts:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run list-item-trailing-slot:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run list-row-targets:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run list-selected-state-layer:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run list-trailing-gap:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run listbox:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run ssr-progress-first-frame:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run theme-documents:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-dense-padding:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-drifts:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-focus-ring:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-horizontal:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-item-inset:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-m3-geometry:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-opening-focus:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-owned-icon-button:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-role-name:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-section-label:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-submenu-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-trailing-icon:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run menu-visible-startup:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run tooltip-menu:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run navigation-bar:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-nav-swap:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run upgrade-focus:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run navigation-rail-pressed-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run navigation-rail:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run progress-context-retry:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run progress-hebrew-rtl:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run progress-updates:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run progress:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run radio-pressed-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-drag-handle:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-pane-bars:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-rail-regions:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-reflow:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-rulers:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-split-pane:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-third-pane:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scroll-field-border:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scroll-field-element:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scroll-field-sizing:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scroll-field:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run form-control-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run search-focus-margins:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run search-input-focus:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run search-pressed-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run search-trailing-space:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run search-zoom:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run segmented-button-aria-label:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run segmented-button-focus:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run select-check-dense:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run select-opening-keys:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run select-popup:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run select-pressed-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run select:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run text-field-preupgrade:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run side-sheet-detached:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run side-sheet-divider:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run side-sheet-pressed-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run slider-overlap:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run slider:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run snackbar-close-state-layer:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run snackbar-conformance:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run split-button:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run switch-transition:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run tabs-divider-hit-target:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run tabs-fixed-row:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run tabs-scrollable:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run tabs:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run text-field-error-alert:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run text-field-expressive:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run text-field-layouts:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run text-field-pressed-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run text-field-submit-invalid:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run text-field-suggestions:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run upgrade-text-state:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run timepicker-dial-targets:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run timepicker-dialog-targets:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run timepicker-element-motion:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run timepicker-focus-ring:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run timepicker-inline-targets:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run timepicker-input-focus-border:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run timepicker-keyboard:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run timepicker-scroll:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run tooltip-hide-delay:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run tooltip-zoom:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run tooltip:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run app-bar-flexible:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run app-bar-subtitle:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run top-app-bar:check` | n/a: covered by Full CI 50707464547 | 0 |
| static | `bun run name:check` | pass | 1 |
| tests | `bun test` | pass | 361 |
| browser | `bun run a11y-svg:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run aria-describedby:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run bottom-sheet-focus:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run browser-settle:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-disabled:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-fluid-sweep-firefox:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-fluid-sweep-webkit:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-layout-padding-webkit:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run carousel-ssr-preview:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run drawer-focus:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run drawer-modal-focus:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run heap-budgets-retention:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run layout-count:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run matrix:variants:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run prefix-m:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run react-ssr:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run react-types:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run react-types:floor` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run react:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run readme-browser:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run rtl:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run scaffold-webkit-zoom:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run shadow-host:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run solid-forms:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run solid-ssr:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run solid-ssr:floor` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run solid-types:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run solid-types:floor` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run solid:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run svelte-ssr:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run svelte-types:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run svelte-types:floor` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run svelte:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run touch-selection:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run vue-ssr:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run vue-ssr:floor` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run vue-types:check` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run vue-types:floor` | n/a: covered by Full CI 50707464547 | 0 |
| browser | `bun run vue:check` | n/a: covered by Full CI 50707464547 | 0 |

Engines: chromium firefox webkit
Size: 1,150,040 B packed (+11,824 B vs v3.20.2 1,138,216 B; unpacked 6,558,393 B / +62,420 B, 1,439 files / +26); packed all-js gzip 179,059 B (+3,060 B); component all gzip 178,649 B (+2,630 B); over-threshold component rows driven by #1966 rich tooltip subhead/actions (button-group deferred 14,628 B / +1,409 B, toolbar deferred 13,087 B / +1,391 B, snackbar deferred 12,921 B / +1,387 B, tooltip 9,141 B / +1,067 B, icon-button deferred 4,841 B / +1,043 B); CI/build PRs after #1966 (#2001, #2004) add 0 B.
Full CI: 50707464547
Result: pass
Total: 584 s

**Agent:** DeepSeek V4.1 Flash · implementer

