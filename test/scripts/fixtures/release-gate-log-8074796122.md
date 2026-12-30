<!-- material-gate-log v1 -->
Gate log v1
Head: 23880c3976fd54deeb83a3b8653800ef898e120b
Next: a46b2c349b4ce30381b7cdfe1470d20cec5b32e0
Lane: core
Full CI: 51835743800

| Gate | Command | Result | Seconds |
| --- | --- | --- | ---: |
| build | `bun run build` | pass | 62 |
| static | `bun run lint` | pass | 24 |
| static | `bun run ts:check` | pass | 34 |
| static | `bun run test:naming` | pass | 0 |
| static | `bun run test:types` | pass | 54 |
| package | `bun run tooling:check` | pass | 69 |
| package | `bun run size:check` | pass | 8 |
| static | `bun run ids:check` | pass | 0 |
| static | `bun run public-names:check` | pass | 1 |
| static | `bun run prefix:check` | pass | 0 |
| static | `bun run commit-messages:check a46b2c349b4ce30381b7cdfe1470d20cec5b32e0` | pass | 0 |
| static | `CHANGELOG_BASE=a46b2c349b4ce30381b7cdfe1470d20cec5b32e0 CHANGELOG_BASE_REF=main CHANGELOG_HEAD=23880c3976fd54deeb83a3b8653800ef898e120b bun run changelog:check` | pass | 0 |
| tests | `bun test test/build` | pass | 93 |
| static | `bun run scripts/generate-adapters.ts --check` | pass | 0 |
| browser | `bun run scaffold-app-bar-flow:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run sheet-overshoot-seam:check` | n/a: covered by Full CI 51835743800 | 0 |
| tests | `bun test test/scripts` | pass | 62 |
| tests | `bun test test/styles` | pass | 24 |
| package | `bun run styles-package:check` | pass | 13 |
| package | `bun run combined-stylesheet-pins:check` | pass | 1 |
| browser | `bun run forced-colors-edges:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run touch-selection:check` | n/a: covered by Full CI 51835743800 | 0 |
| package | `bun run dist-modules:check` | pass | 1 |
| package | `bun run syntax:check` | pass | 0 |
| package | `bun run typescale-defaults:check` | pass | 0 |
| package | `bun run elements-css:check` | pass | 1 |
| package | `MTRL_CATALOGUE_COMMIT=23880c3976fd54deeb83a3b8653800ef898e120b bun run tokens:catalogue:check` | pass | 2 |
| package | `bun run classes:check` | pass | 0 |
| package | `bun run ssr-comments:check` | pass | 0 |
| package | `bun run ssr-consumer:check` | pass | 5 |
| package | `bun run readme:check` | pass | 3 |
| package | `bun run notice:check` | pass | 1 |
| package | `bun run docs-imports:check` | pass | 2 |
| package | `bun run declaration-docs:check` | pass | 11 |
| package | `bun run declaration-exports:check` | pass | 11 |
| package | `bun run size` | pass | 6 |
| package | `bun run adapters:size` | pass | 31 |
| tests | `bun test test/build/ci-checks.test.ts` | pass | 4 |
| tests | `bun test test/components/search` | pass | 4 |
| tests | `bun test test/components/search/suggestion-highlight.test.ts` | pass | 0 |
| tests | `bun test test/styles/bottom-sheet.test.ts` | pass | 0 |
| tests | `bun test test/styles/sheet-motion.test.ts` | pass | 1 |
| static | `bun run matrix:provenance` | pass | 1 |
| browser | `MATRIX_BASE_SHA=a46b2c349b4ce30381b7cdfe1470d20cec5b32e0 bun run matrix:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run elements:check:a` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run elements:check:b` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run shadow-styles:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-deferred:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-container-space:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-item-checked:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run fab-menu-ripple:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run fab-menu-position:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run divider-sheet-conformance:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run md2:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run button-profile:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run segmented-button:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run segmented-button-keyboard:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run segmented-button-server:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run segmented-button-adapters:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run preupgrade:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run tokens:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run tokens:catalogue-browser:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run contrast-emit:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run theme-root-scope:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run theme-runtime:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run theme-roles:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run surface-tint-role:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run theme-origins:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run spring-tokens:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run base-lite:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run base-elements:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run typescale-consumers:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run component-sheets:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run density:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run ssr:check:a` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run ssr-nonce-csp:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run core:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run consumer:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run react:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run vue:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run svelte:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run svelte-ssr:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run vue-ssr:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run solid-ssr:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run solid:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run bottom-sheet-top-inset:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run split-button:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run button-disabled-container:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run tooltip-menu:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run drawer:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run drawer-pressed-layer:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run drawer-focus:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run select:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run select-popup:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run rtl:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run dialog-afteropen:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run bottom-sheet:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run bottom-sheet-focus:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run layout-grid:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run select-opening-keys:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run select-submenu-values:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run select-focus-ring:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run select-pressed-state:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-pending-keys:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run select-check-dense:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-density-pointer:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run tooltip:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run drawer-divider:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run drawer-label-weight:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run drawer-header:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run drawer-headline:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run drawer-modal-focus:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-context:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-focus-ring:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-submenu-state:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-setitems-listeners:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-drifts:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-role-name:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-section-label:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-opening-focus:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-horizontal:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-owned-icon-button:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-trailing-icon:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-m3-geometry:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-dense-padding:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-visible-startup:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run menu-item-inset:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run fab-menu-items:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run fab-menu-shadow:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run fab-list-escape:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run app-bar-conformance:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run app-bar-actions:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run top-app-bar:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run app-bar-flexible:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run app-bar-subtitle:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run bottom-app-bar-slots:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run app-bar-scroll-layout:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run compact-breakpoint-600px:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run material-compat:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run prefix-m:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run sheet-closed-focus:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run search-input-focus:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run search-pressed-state:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run search-zoom:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run zoom-shadow:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run search-trailing-space:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run search-focus-margins:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run toolbar-collapse-label:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `PROTOTYPE_BASE_SHA=a46b2c349b4ce30381b7cdfe1470d20cec5b32e0 bun run bottom-app-bar-toolbar:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run forced-colors-buttons:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run text-field-pressed-state:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run text-field-preupgrade:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run text-field-group:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run text-field-required-asterisk:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run text-field-input-dir:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run directional-icons:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run listbox:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-server:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-server-package:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-breakpoints:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-back-motion:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-region-height:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run adaptive-overlays:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-adapters:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-pane-bars:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-drag-handle:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-third-pane:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-split-pane:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-rail-regions:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-rulers:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-reflow:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-nav-swap:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-nested:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-containers:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run scaffold-custom-layout:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run upgrade-focus-rest:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run form-control-state:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run form-reconnect:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run ssr:check:b` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run ssr-upgrade:check` | n/a: covered by Full CI 51835743800 | 0 |
| browser | `bun run layout-count:check` | n/a: covered by Full CI 51835743800 | 0 |
| tests | `bun test` | pass | 397 |
| static | `bun run name:check` | pass | 1 |

Engines: chromium firefox webkit
Size: 1,213,234 B packed (+815 B since v3.23.5).
Result: pass
Total: 927 s

**Agent:** Gemini Neon 4 · reviewer
