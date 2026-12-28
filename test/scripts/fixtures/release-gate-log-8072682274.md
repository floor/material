<!-- material-gate-log v1 -->
Gate log v1
Head: 8e0f201674cc06500f990ece65af95f00d17e824
Next: 57e0329595eaeb6aa4cf88dfca98c5c2a07e713d
Lane: core
Full CI: 51822430942

| Gate | Command | Result | Seconds |
| --- | --- | --- | ---: |
| build | `bun run build` | pass | 58 |
| static | `bun run lint` | pass | 25 |
| static | `bun run ts:check` | pass | 37 |
| static | `bun run test:naming` | pass | 0 |
| static | `bun run test:types` | pass | 42 |
| package | `bun run tooling:check` | pass | 79 |
| package | `bun run size:check` | pass | 8 |
| static | `bun run ids:check` | pass | 0 |
| static | `bun run public-names:check` | pass | 1 |
| static | `bun run prefix:check` | pass | 0 |
| static | `bun run commit-messages:check 57e0329595eaeb6aa4cf88dfca98c5c2a07e713d` | pass | 0 |
| static | `CHANGELOG_BASE=57e0329595eaeb6aa4cf88dfca98c5c2a07e713d CHANGELOG_BASE_REF=main CHANGELOG_HEAD=8e0f201674cc06500f990ece65af95f00d17e824 bun run changelog:check` | pass | 0 |
| tests | `bun test test/build` | pass | 86 |
| static | `bun run scripts/generate-adapters.ts --check` | pass | 0 |
| browser | `bun run side-sheet-modal-corners:check` | n/a: covered by Full CI 51822430942 | 0 |
| tests | `bun test test/scripts` | pass | 52 |
| tests | `bun test test/styles` | pass | 21 |
| package | `bun run styles-package:check` | pass | 11 |
| package | `bun run combined-stylesheet-pins:check` | pass | 1 |
| browser | `bun run forced-colors-edges:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run touch-selection:check` | n/a: covered by Full CI 51822430942 | 0 |
| package | `bun run dist-modules:check` | pass | 1 |
| package | `bun run syntax:check` | pass | 0 |
| package | `bun run typescale-defaults:check` | pass | 0 |
| package | `bun run elements-css:check` | pass | 1 |
| package | `MTRL_CATALOGUE_COMMIT=8e0f201674cc06500f990ece65af95f00d17e824 bun run tokens:catalogue:check` | pass | 2 |
| package | `bun run classes:check` | pass | 0 |
| package | `bun run ssr-comments:check` | pass | 0 |
| package | `bun run ssr-consumer:check` | pass | 5 |
| package | `bun run readme:check` | pass | 2 |
| package | `bun run notice:check` | pass | 1 |
| package | `bun run docs-imports:check` | pass | 2 |
| package | `bun run declaration-docs:check` | pass | 10 |
| package | `bun run declaration-exports:check` | pass | 10 |
| package | `bun run size` | pass | 6 |
| package | `bun run adapters:size` | pass | 27 |
| tests | `bun test test/styles/sheet-motion.test.ts` | pass | 0 |
| tests | `bun test test/styles/side-sheet-detached.test.ts` | pass | 0 |
| tests | `bun test test/styles/side-sheet.test.ts` | pass | 0 |
| static | `bun run matrix:provenance` | pass | 1 |
| browser | `MATRIX_BASE_SHA=57e0329595eaeb6aa4cf88dfca98c5c2a07e713d bun run matrix:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run elements:check:a` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run elements:check:b` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run shadow-styles:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-deferred:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-container-space:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-item-checked:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run fab-menu-ripple:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run fab-menu-position:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run divider-sheet-conformance:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run md2:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run button-profile:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run segmented-button:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run segmented-button-keyboard:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run segmented-button-server:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run segmented-button-adapters:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run preupgrade:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tokens:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tokens:catalogue-browser:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run contrast-emit:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run theme-root-scope:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run theme-runtime:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run theme-roles:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run surface-tint-role:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run theme-origins:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run spring-tokens:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run base-lite:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run base-elements:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run typescale-consumers:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run component-sheets:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run density:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run ssr:check:a` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run ssr-nonce-csp:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run core:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run consumer:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run svelte-ssr:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run vue-ssr:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run solid-ssr:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run rtl:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run sheet-closed-focus:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run side-sheet-detached:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run side-sheet-divider:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run side-sheet-pressed-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run close-icon-button-ripple:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-region-height:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-third-pane:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run ssr:check:b` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run ssr-upgrade:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run layout-count:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run heap-budgets:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run heap-budgets-retention:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run react:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run react-ssr:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run vue:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run svelte:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run solid:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run solid-ssr:floor` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run vue-ssr:floor` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run react-types:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run vue-types:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run solid-types:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run svelte-types:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run react-types:floor` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run vue-types:floor` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run solid-types:floor` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run svelte-types:floor` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run a11y-svg:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run dialog-small-viewport:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run bottom-sheet-top-inset:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run input-chip-selection:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run chip-avatar-shape:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run chip-expressive:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run shape-clip:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run split-button:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run chip-hit-target:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-behaviour-a:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-behaviour-b:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-behaviour-keys-firefox:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-behaviour-keys-webkit:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-engine:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-iframe-drag:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-compare:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-reference:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-layout-padding-chromium:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-layout-padding-webkit-ltr:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-layout-padding-webkit-rtl:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-uncontained-widths:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-loop-inset:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-size-stability:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-ssr-preview:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-wheel-snap:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-click-retarget:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-ax-tree:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-offscreen-sliver:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-clipped-corners:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-fullscreen-focus-ring:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-outlined:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-disabled:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-fluid-sweep:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-fluid-sweep-firefox:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run carousel-fluid-sweep-webkit:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run progress-updates:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run ssr-progress-first-frame:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run button-group-pressed-corner:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run button-group-coupled:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run button-group-equal-width:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run button-selected-square:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run button-disabled-container:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tabs-fixed-row:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tabs-divider-hit-target:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tabs-badge:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tabs-scrollable:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run timepicker-scroll:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scroll-field:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scroll-field-border:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scroll-field-sizing:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scroll-field-element:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tabs:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tooltip-menu:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run drawer:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run drawer-pressed-layer:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run drawer-focus:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run navigation-bar:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run toolbar-card:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run select:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run select-popup:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run datepicker-deferred:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run readme-browser:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run progress:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run progress-context-retry:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run progress-hebrew-rtl:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run dialog-afteropen:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run dialog-reduced-motion:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run segmented-button-aria-label:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run switch-transition:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run bottom-sheet:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run bottom-sheet-focus:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run snackbar-conformance:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run snackbar-close-state-layer:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run aria-describedby:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run theme-documents:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run m3-breakpoints:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run breakpoint-visibility:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run minified-breakpoint-bounds:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run space-tokens:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run layout-grid:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run navigation-rail:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run navigation-rail-pressed-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run select-opening-keys:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run select-submenu-values:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run select-focus-ring:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run select-pressed-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-pending-keys:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run select-check-dense:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-density-pointer:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tooltip-hide-delay:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tooltip-zoom:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tooltip:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run icon-button-tooltip:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run icon-button-spring-motion:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run tooltip-rtl:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run drawer-divider:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run drawer-label-weight:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run drawer-header:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run drawer-headline:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run drawer-modal-focus:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run slider:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run slider-overlap:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-context:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-focus-ring:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-submenu-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-setitems-listeners:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-drifts:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-role-name:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-section-label:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-opening-focus:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-horizontal:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-owned-icon-button:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-trailing-icon:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-m3-geometry:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-dense-padding:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-visible-startup:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run menu-item-inset:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run fab-menu-items:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run fab-menu-shadow:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run fab-list-escape:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run fab-baseline-options:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run fab-surface:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run fab-branded-variant:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run extended-fab-baseline-typography:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run extended-fab-branded-variant:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run app-bar-conformance:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run app-bar-actions:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run top-app-bar:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run app-bar-flexible:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run app-bar-subtitle:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run bottom-app-bar-slots:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run app-bar-scroll-layout:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run compact-breakpoint-600px:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run material-compat:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run prefix-m:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run closed-surfaces:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run list-conformance:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run list-item-trailing-slot:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run list-drifts:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run list-trailing-gap:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run list-row-targets:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run list-selected-state-layer:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run search-input-focus:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run search-pressed-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run search-zoom:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run zoom-shadow:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run ripple-zoom:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run datepicker-menu-buttons:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run datepicker-pressed-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run search-trailing-space:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run search-focus-margins:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run matrix:variants:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run toolbar-collapse-label:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run toolbar-vibrant-selected-button:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `PROTOTYPE_BASE_SHA=57e0329595eaeb6aa4cf88dfca98c5c2a07e713d bun run bottom-app-bar-toolbar:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run forced-colors-buttons:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run forced-colors-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run radio-pressed-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-pressed-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run checkbox-selected-outline:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-preupgrade:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-suggestions:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-expressive:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-layouts:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-group:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-counter-a11y:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-error-alert:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-required-asterisk:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-submit-invalid:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run text-field-input-dir:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run rtl-ltr-island:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run directional-icons:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run modal-focus-trap:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run shadow-host:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run button-part-position:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run segmented-button-focus:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run listbox:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-package:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-server:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-server-package:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-breakpoints:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-back-motion:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run observe-size:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run adaptive-overlays:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-adapters:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-pane-bars:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-drag-handle:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-split-pane:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-rail-regions:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-rulers:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-reflow:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-nav-swap:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-nested:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-webkit-zoom:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-containers:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run scaffold-custom-layout:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run timepicker-element-motion:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run timepicker-dialog-targets:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run timepicker-inline-targets:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run timepicker-keyboard:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run timepicker-input-focus-border:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run timepicker-focus-ring:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run timepicker-dial-targets:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run upgrade-focus:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run upgrade-focus-rest:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run upgrade-checked-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run upgrade-text-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run upgrade-control-focus:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run form-control-state:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run solid-forms:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run boolean-value-default:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run form-reconnect:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run card-state-layers:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run card-names:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run card-actions-gap:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run card-link:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run card-last-region:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run card-vertical-actions:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run browser-settle:check` | n/a: covered by Full CI 51822430942 | 0 |
| browser | `bun run measure:check` | n/a: covered by Full CI 51822430942 | 0 |
| tests | `bun test` | pass | 387 |
| static | `bun run name:check` | pass | 1 |

Engines: chromium firefox webkit
Size: 1,212,419 B packed (-400 B since v3.23.4).
Result: pass
Total: 877 s

**Agent:** GPT Sol 6.2 · builder
