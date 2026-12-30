<!-- material-gate-log v1 -->
Gate log v1
Head: f4a7e3c5ca05cd4fbcdba291c8c4278b87180eda
Next: 931e694cba154f664fd74bf9a585e43d4c010449
Lane: core

| Gate | Command | Result | Seconds |
| --- | --- | --- | ---: |
| build | `bun run build` | pass | 34 |
| static | `bun run lint` | pass | 19 |
| static | `bun run ts:check` | pass | 20 |
| static | `bun run test:naming` | pass | 0 |
| static | `bun run test:types` | pass | 63 |
| package | `bun run tooling:check` | pass | 52 |
| package | `bun run size:check` | pass | 6 |
| static | `bun run ids:check` | pass | 0 |
| static | `bun run public-names:check` | pass | 1 |
| static | `bun run prefix:check` | pass | 0 |
| static | `bun run commit-messages:check 931e694cba154f664fd74bf9a585e43d4c010449` | pass | 0 |
| static | `CHANGELOG_BASE=931e694cba154f664fd74bf9a585e43d4c010449 CHANGELOG_BASE_REF=next CHANGELOG_HEAD=f4a7e3c5ca05cd4fbcdba291c8c4278b87180eda bun run changelog:check` | pass | 0 |
| tests | `bun test test/build` | pass | 72 |
| static | `bun run scripts/generate-adapters.ts --check` | pass | 0 |
| browser | `bun run drawer-expand-on-active:check` | pass | 2 |
| browser | `bun run select-field-parity:check` | pass | 8 |
| tests | `bun test test/scripts` | pass | 43 |
| browser | `bun run touch-selection:check` | pass | 2 |
| package | `bun run dist-modules:check` | pass | 1 |
| package | `bun run syntax:check` | pass | 0 |
| package | `bun run typescale-defaults:check` | pass | 0 |
| package | `bun run elements-css:check` | pass | 0 |
| package | `MTRL_CATALOGUE_COMMIT=f4a7e3c5ca05cd4fbcdba291c8c4278b87180eda bun run tokens:catalogue:check` | pass | 2 |
| package | `bun run classes:check` | pass | 0 |
| package | `bun run ssr-comments:check` | pass | 0 |
| package | `bun run ssr-consumer:check` | pass | 4 |
| package | `bun run styles-package:check` | pass | 10 |
| package | `bun run readme:check` | pass | 2 |
| package | `bun run notice:check` | pass | 1 |
| package | `bun run docs-imports:check` | pass | 2 |
| package | `bun run declaration-docs:check` | pass | 8 |
| package | `bun run declaration-exports:check` | pass | 8 |
| package | `bun run size` | pass | 5 |
| package | `bun run adapters:size` | pass | 24 |
| tests | `bun test test/components/drawer` | pass | 2 |
| tests | `bun test test/components/drawer.test.ts` | pass | 1 |
| tests | `bun test test/components/loading-indicator` | pass | 0 |
| tests | `bun test test/core` | pass | 6 |
| tests | `bun test test/core/material-shapes.test.ts` | pass | 0 |
| tests | `bun test test/core/shape-morph.test.ts` | pass | 2 |
| tests | `bun test test/core/shapes.test.ts` | pass | 0 |
| tests | `bun test test/elements` | pass | 3 |
| tests | `bun test test/elements/drawer.test.ts` | pass | 0 |
| tests | `bun test test/fixtures/schema-callers/schema-callers.test.ts` | pass | 0 |
| tests | `bun test test/scripts/gate-log.test.ts` | pass | 2 |
| tests | `bun test test/scripts/gate-run-evidence.test.ts` | pass | 0 |
| tests | `bun test test/scripts/probe-resolver.test.ts` | pass | 0 |
| tests | `bun test test/scripts/probe-sweep.test.ts` | pass | 0 |
| tests | `bun test test/scripts/token-generator.test.ts` | pass | 0 |
| static | `bun run matrix:provenance` | pass | 1 |
| browser | `MATRIX_BASE_SHA=931e694cba154f664fd74bf9a585e43d4c010449 bun run matrix:check` | pass | 276 |
| tests | `bun test test/scripts/coverage-totals.test.ts` | pass | 0 |
| tests | `bun test test/scripts/matrix-appearance-coverage.test.ts` | pass | 0 |
| tests | `bun test test/scripts/matrix-font-family-rows.test.ts` | pass | 0 |
| tests | `bun test test/scripts/matrix-layout.test.ts` | pass | 0 |
| tests | `bun test test/scripts/matrix-live-export.test.ts` | pass | 1 |
| tests | `bun test test/scripts/md3io-export-totals.test.ts` | pass | 8 |
| browser | `bun run elements:check:a` | pass | 286 |
| browser | `bun run elements:check:b` | pass | 174 |
| browser | `bun run shadow-styles:check` | pass | 74 |
| browser | `bun run menu-deferred:check` | pass | 31 |
| browser | `bun run menu-container-space:check` | pass | 25 |
| browser | `bun run menu-item-checked:check` | pass | 3 |
| browser | `bun run fab-menu-ripple:check` | pass | 4 |
| browser | `bun run fab-menu-position:check` | pass | 13 |
| browser | `bun run divider-sheet-conformance:check` | pass | 3 |
| browser | `bun run md2:check` | pass | 3 |
| browser | `bun run button-profile:check` | pass | 13 |
| browser | `bun run segmented-button:check` | pass | 16 |
| browser | `bun run segmented-button-keyboard:check` | pass | 1 |
| browser | `bun run segmented-button-server:check` | pass | 6 |
| browser | `bun run segmented-button-adapters:check` | pass | 1 |
| browser | `bun run preupgrade:check` | pass | 118 |
| browser | `bun run tokens:check` | pass | 9 |
| browser | `bun run tokens:catalogue-browser:check` | pass | 2 |
| browser | `bun run contrast-emit:check` | pass | 2 |
| browser | `bun run theme-root-scope:check` | pass | 1 |
| browser | `bun run theme-runtime:check` | pass | 1 |
| browser | `bun run theme-roles:check` | pass | 1 |
| browser | `bun run surface-tint-role:check` | pass | 1 |
| browser | `bun run theme-origins:check` | pass | 2 |
| browser | `bun run spring-tokens:check` | pass | 9 |
| browser | `bun run base-lite:check` | pass | 1 |
| browser | `bun run base-elements:check` | pass | 25 |
| browser | `bun run typescale-consumers:check` | pass | 10 |
| browser | `bun run component-sheets:check` | pass | 1 |
| browser | `bun run density:check` | pass | 1 |
| browser | `bun run ssr:check:a` | pass | 78 |
| browser | `bun run ssr-nonce-csp:check` | pass | 1 |
| browser | `bun run core:check` | pass | 245 |
| browser | `bun run consumer:check` | pass | 78 |
| browser | `bun run svelte-ssr:check` | pass | 3 |
| browser | `bun run vue-ssr:check` | pass | 2 |
| browser | `bun run solid-ssr:check` | pass | 3 |
| browser | `bun run lines-fractional-zoom:check` | pass | 6 |
| browser | `bun run ssr-progress-first-frame:check` | pass | 5 |
| browser | `bun run drawer:check` | pass | 31 |
| browser | `bun run drawer-pressed-layer:check` | pass | 11 |
| browser | `bun run drawer-focus:check` | pass | 2 |
| browser | `bun run rtl:check` | pass | 33 |
| browser | `bun run theme-documents:check` | pass | 1 |
| browser | `bun run drawer-divider:check` | pass | 1 |
| browser | `bun run drawer-label-weight:check` | pass | 1 |
| browser | `bun run drawer-header:check` | pass | 6 |
| browser | `bun run drawer-headline:check` | pass | 1 |
| browser | `bun run drawer-modal-focus:check` | pass | 1 |
| browser | `bun run material-compat:check` | pass | 61 |
| browser | `bun run sheet-closed-focus:check` | pass | 11 |
| browser | `bun run sheet-overshoot-seam:check` | pass | 3 |
| browser | `bun run native-modal-scrims:check` | pass | 3 |
| browser | `bun run scaffold-region-height:check` | pass | 3 |
| browser | `bun run shape-logical-corners:check` | pass | 1 |
| browser | `bun run ssr:check:b` | pass | 209 |
| browser | `bun run ssr-upgrade:check` | pass | 133 |
| browser | `bun run layout-count:check` | pass | 8 |
| browser | `bun run menu-submenu-state:check` | pass | 64 |
| browser | `bun run search-input-focus:check` | pass | 22 |
| static | `bun run references:check` | pass | 7 |
| static | `bun run matrix:variants:check` | pass | 0 |

Engines: chromium firefox webkit
Size: 1,221,721 B packed (6,885,937 B unpacked, 1,494 files) at f4a7e3c5c over next 931e694cb.
Result: pass
Total: 2562 s

**Agent:** Gemini Neon 4 · reviewer
