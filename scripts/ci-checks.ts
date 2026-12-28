// scripts/ci-checks.ts
//
// Which browser checks a run of CI needs. A pull request runs the fast tier:
// the checks of the components its diff touches, and a small smoke set. The
// full matrix runs where a merge is decided: in the merge queue
// (`merge_group`), on a push to main, nightly, and on a pull request that
// carries the `full-ci` label. The fast tier is off until the repository
// variable CI_FAST_TIER is `1`: before that every pull request runs the full
// matrix, as it always did.
//
// The browser matrix lives here, not in the workflow: the `changes` job runs
// `bun scripts/ci-checks.ts select` and hands the result to the `browser` job
// as its matrix. Each component's coverage lives in its own manifest,
// scripts/ci-checks/<component>.json, merged here at read time;
// test/build/ci-checks.test.ts keeps them whole: every check is known to
// GROUPS, and every folder of src/components has a manifest.
//
// When in doubt the answer is the full matrix: a path this file does not
// know, a change to shared code, a component with no check of its own.
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import type { Engine as BrowserEngine } from "../browser-checks/named-engines";
import { manifestPlacementFailures, mergeCheckManifests, readCheckManifests, unknownManifestChecks, type CheckManifest } from "./ci-check-manifests";
import { isMatrixInputFile } from "./ci-check-plan";
import { entries as conformanceEntries } from "./conformance/entries";
import { parseText as parseReadmeBlocks } from "./readme-blocks";
import { isHotPath } from "./release-scope";

export interface Group {
  /** The job's name: `browser (<group>)`. */
  group: string;
  /** The engines the job installs. */
  browsers: string;
  /** The package.json scripts the job runs, in order. */
  checks: readonly string[];
  /** Arguments passed to every script of the group. */
  args?: string;
}

// Keep split groups in their existing shard. Each group has its own deadline.
const SHARDS: Readonly<Record<string, readonly string[]>> = {
  "components-a": ["components-a", "components-a-interactions"],
  "ssr-upgrade": ["ssr-upgrade"],
  "ssr-upgrade-webkit": ["ssr-upgrade-webkit"],
  // These existing carousel checks each take more than the merged-shard budget.
  "carousel-behaviour-keys-firefox": ["carousel-behaviour-keys-firefox"],
  "carousel-behaviour-keys-webkit": ["carousel-behaviour-keys-webkit"],
  "carousel-behaviour-a": ["carousel-behaviour-a"],
  "carousel-behaviour-b": ["carousel-behaviour-b"],
  "carousel-layout-padding-chromium": ["carousel-layout-padding-chromium"],
  "carousel-layout-padding-webkit-ltr": ["carousel-layout-padding-webkit-ltr"],
  "carousel-layout-padding-webkit-rtl": ["carousel-layout-padding-webkit-rtl"],
  "container-07": ["search-zoom", "app-bar-conformance", "card-state-layers", "drawer-divider", "tooltip-hide-delay", "tooltip-rtl", "button-group-pressed-corner", "form-reconnect", "drawer-headline", "list-conformance", "list-row-refresh-focus", "list-element-controls", "drawer-section-height-motion"],
  "container-06": ["upgrade-focus", "carousel-keyboard", "search-input-focus", "button-group-coupled", "rtl-ltr-island", "directional-icons"],
  "container-03": ["components-b", "components-b-interactions", "datepicker-menu-buttons"],
  "ssr-b": ["ssr-b"],
  "scaffold-a": ["scaffold-a"],
  "observe-size": ["observe-size"],
  "adaptive-overlays": ["adaptive-overlays"],
  "container-02": ["scaffold-pane-interactions", "scaffold-b"],
  "container-05": ["menu-submenu-state", "menu-focus-ring", "closed-surfaces", "card-vertical-actions"],
  "container-04": ["select-opening-keys", "select-menu-keyboard", "slider", "wrapper-values", "listbox"],
  "forced-colors-edges": ["forced-colors-edges", "forced-colors-control-states"],
  "forced-colors-edges-firefox": ["forced-colors-edges-firefox"],
  "timepicker-scroll": ["timepicker-scroll"],
  "container-01": ["form-control-state", "timepicker-dial-targets", "timepicker-toggle-ripple", "text-field-preupgrade", "text-field-expressive", "text-field-error-alert", "text-field-submit-invalid", "text-field-input-dir", "modal-focus-trap", "chip-hit-target", "shadow-host"],
  "host-01": ["elements-a", "ssr-a", "button-profile"],
  "host-02": ["elements-b", "styles", "divider-sheet-conformance", "md2"],
  "container-09": ["carousel-compare"],
  "conformance-matrix": ["conformance-matrix"],
  "menu-context": ["menu-context", "search-fullscreen-jump"],
  "timepicker-element-motion": ["timepicker-element-motion"],
  // Keep the expensive FAB menu cases in a separate shard from navigation-rail and material-compat.
  "container-08": [
    "navigation-rail", "navigation-rail-toggle-ripple", "zoom-shadow", "material-compat", "tabs-scrollable", "tabs-fixed-row",
    "ripple-zoom", "settle-helper", "shape-logical-corners", "boolean-value-default", "forced-colors-buttons", "toolbar-collapse-label",
    "carousel-reference", "carousel-uncontained-widths", "carousel-loop-inset", "carousel-size-stability", "scroll-field",
  ],
  "container-11": [
    "fab-menu-items", "search-trailing-space", "card-last-region", "progress-updates",
    "theme-documents", "list-drifts", "carousel-ax-tree", "close-icon-button-ripple", "bottom-sheet-motion",
  ],
  // The sweep measures three engines over three fixtures; each engine runs in
  // its own shard so full CI wall time stays around ~10 minutes.
  "carousel-fluid": ["carousel-fluid"],
  "carousel-fluid-firefox": ["carousel-fluid-firefox"],
  "carousel-fluid-webkit": ["carousel-fluid-webkit"],
  "host-03": ["shadow-styles", "menu-deferred", "fab-menu-position", "menu-item-checked", "fab-menu-ripple", "segmented-button"],
  "container-10": ["carousel-engine", "menu-drifts"],
  "adapters": ["adapters"],
  "bottom-app-bar-toolbar": ["bottom-app-bar-toolbar"],
  "layout-count": ["layout-count"],
  "measure": ["measure"],
  "heap-budgets": ["heap-budgets"],
  "heap-budgets-retention": ["heap-budgets-retention"],
};

export function hostGroups(): Group[] {
  const members = new Set(
    Object.entries(SHARDS)
      .filter(([name]) => name.startsWith("host-"))
      .flatMap(([, groupNames]) => groupNames),
  );
  return GROUPS.filter((group) => members.has(group.group)).map((group) => ({ ...group }));
}

export function browserShards(selected: readonly Group[]) {
  const groups = new Map(selected.map(group => [group.group, group]));
  const shards = Object.entries(SHARDS).flatMap(([group, members]) => {
    const active: Group[] = [];
    for (const member of members) {
      const match = groups.get(member);
      if (!match) continue;
      active.push(match);
      groups.delete(member);
    }
    if (!active.length) return [];
    const browsers = [...new Set(active.flatMap(member => member.browsers.split(" ")))].sort().join(" ");
    return [{ group, groups: active, browsers }];
  });
  if (groups.size) throw new Error(`Browser groups without a shard: ${[...groups.keys()].join(", ")}`);
  return shards;
}

// A run takes as long as its slowest group, so a check that grows moves to a
// group of its own rather than making one group longer. Every check is in
// exactly one group. The `:floor` commands run a check again on the lowest
// peer version package.json allows, and put the installed version back before
// they return (scripts/check-at-peer-floor.ts), so their place in a group
// does not matter.
export const GROUPS: readonly Group[] = [
  { group: "elements-a", browsers: "chromium", checks: ["elements:check:a"] },
  { group: "elements-b", browsers: "chromium", checks: ["elements:check:b", "a11y-name-role-a:check", "a11y-wrapper-opt-in:check", "a11y-name-role-e:check", "a18-card-actions:check"] },
  { group: "shadow-styles", browsers: "chromium", checks: ["shadow-styles:check"] },
  { group: "heap-budgets", browsers: "chromium", checks: ["heap-budgets:check"] },
  { group: "heap-budgets-retention", browsers: "chromium", checks: ["heap-budgets-retention:check"] },
  { group: "adapters", browsers: "chromium", checks: ["react:check", "react-ssr:check", "vue:check", "svelte:check", "svelte-ssr:check", "vue-ssr:check", "solid-ssr:check", "solid:check", "solid-ssr:floor", "vue-ssr:floor", "react-types:check", "vue-types:check", "solid-types:check", "svelte-types:check", "react-types:floor", "vue-types:floor", "solid-types:floor", "svelte-types:floor"] },
  { group: "components-a", browsers: "chromium firefox webkit", checks: ["core:check", "direction-late-mount:check", "keyboard-focus:check", "timepicker-transitions:check", "timepicker-seconds-width:check", "icon-button-shape-default:check"] },
  { group: "components-a-interactions", browsers: "chromium firefox webkit", checks: ["carousel:check", "a11y-svg:check", "dialog-small-viewport:check", "dialog-divider-paint:check", "bottom-sheet-top-inset:check", "input-chip-selection:check", "chip-avatar-shape:check", "chip-expressive:check", "shape-clip:check", "split-button:check", "lines-fractional-zoom:check"] },
  { group: "chip-hit-target", browsers: "chromium firefox webkit", checks: ["chip-hit-target:check"] },
  { group: "carousel-behaviour-a", browsers: "chromium", checks: ["carousel-behaviour-a:check"] },
  { group: "carousel-behaviour-b", browsers: "chromium", checks: ["carousel-behaviour-b:check"] },
  { group: "carousel-behaviour-keys-firefox", browsers: "firefox", checks: ["carousel-behaviour-keys-firefox:check"] },
  { group: "carousel-behaviour-keys-webkit", browsers: "webkit", checks: ["carousel-behaviour-keys-webkit:check"] },
  { group: "carousel-engine", browsers: "chromium firefox webkit", checks: ["carousel-engine:check", "carousel-iframe-drag:check"] },
  { group: "carousel-compare", browsers: "chromium firefox webkit", checks: ["carousel-compare:check"] },
  { group: "carousel-reference", browsers: "chromium webkit", checks: ["carousel-reference:check"] },
  // Keep the 408-second WebKit check under budget by separating directions.
  { group: "carousel-layout-padding-chromium", browsers: "chromium", checks: ["carousel-layout-padding-chromium:check"] },
  { group: "carousel-layout-padding-webkit-ltr", browsers: "webkit", checks: ["carousel-layout-padding-webkit-ltr:check"] },
  { group: "carousel-layout-padding-webkit-rtl", browsers: "webkit", checks: ["carousel-layout-padding-webkit-rtl:check"] },
  { group: "carousel-uncontained-widths", browsers: "chromium firefox webkit", checks: ["carousel-uncontained-widths:check"] },
  { group: "carousel-loop-inset", browsers: "chromium firefox webkit", checks: ["carousel-loop-inset:check"] },
  { group: "carousel-size-stability", browsers: "chromium webkit", checks: ["carousel-size-stability:check", "carousel-ssr-preview:check", "carousel-wheel-snap:check", "carousel-click-retarget:check"] },
  { group: "carousel-ax-tree", browsers: "chromium webkit", checks: ["carousel-ax-tree:check", "carousel-offscreen-sliver:check", "carousel-clipped-corners:check", "carousel-fullscreen-focus-ring:check", "carousel-outlined:check", "carousel-disabled:check"] },
  { group: "carousel-fluid", browsers: "chromium", checks: ["carousel-fluid-sweep:check"] },
  { group: "carousel-fluid-firefox", browsers: "firefox", checks: ["carousel-fluid-sweep-firefox:check"] },
  { group: "carousel-fluid-webkit", browsers: "webkit", checks: ["carousel-fluid-sweep-webkit:check"] },
  { group: "progress-updates", browsers: "chromium firefox webkit", checks: ["progress-updates:check", "ssr-progress-first-frame:check"] },
  { group: "button-group-pressed-corner", browsers: "chromium webkit", checks: ["button-group-pressed-corner:check"] },
  { group: "button-group-coupled", browsers: "chromium firefox webkit", checks: ["button-group-coupled:check", "button-group-equal-width:check", "button-selected-square:check", "button-disabled-container:check", "undefined-defaults:check", "button-group-selected-label-motion:check"] },
  { group: "tabs-fixed-row", browsers: "chromium firefox webkit", checks: ["tabs-fixed-row:check", "tabs-divider-hit-target:check", "tabs-badge:check"] },
  { group: "tabs-scrollable", browsers: "chromium firefox webkit", checks: ["tabs-scrollable:check"] },
  { group: "timepicker-scroll", browsers: "chromium firefox webkit", checks: ["timepicker-scroll:check", "timepicker-throw:check", "timepicker-capture-loss:check", "timepicker-scroll-bounds:check", "drift-822:check", "scroll-field-focus-ring:check"] },
  { group: "scroll-field", browsers: "chromium webkit", checks: ["scroll-field:check", "scroll-field-border:check", "scroll-field-sizing:check", "scroll-field-element:check"] },
  { group: "components-b", browsers: "chromium webkit", checks: ["consumer:check", "tabs:check", "tooltip-menu:check", "drawer:check", "drawer-pressed-layer:check", "drawer-focus:check", "navigation-bar:check", "toolbar-card:check", "select:check", "select-popup:check"] },
  { group: "components-b-interactions", browsers: "chromium webkit", checks: ["datepicker-deferred:check", "readme-browser:check", "rtl:check", "touch-selection:check", "progress:check", "progress-context-retry:check", "progress-hebrew-rtl:check", "dialog-afteropen:check", "dialog-reduced-motion:check", "segmented-button-aria-label:check", "switch-transition:check", "bottom-sheet:check", "bottom-sheet-focus:check", "snackbar-conformance:check", "snackbar-close-state-layer:check", "aria-describedby:check"] },
  { group: "bottom-sheet-motion", browsers: "chromium firefox webkit", checks: ["bottom-sheet-motion:check"] },
  { group: "theme-documents", browsers: "chromium firefox webkit", checks: ["theme-documents:check", "m3-breakpoints:check", "breakpoint-visibility:check", "minified-breakpoint-bounds:check", "space-tokens:check", "layout-grid:check"] },
  { group: "navigation-rail", browsers: "chromium webkit", checks: ["navigation-rail:check", "navigation-rail-pressed-state:check"] },
  { group: "select-opening-keys", browsers: "chromium firefox webkit", checks: ["select-opening-keys:check", "select-submenu-values:check", "select-focus-ring:check", "select-pressed-state:check"] },
  { group: "select-menu-keyboard", browsers: "chromium firefox webkit", checks: ["menu-pending-keys:check", "select-check-dense:check", "menu-density-pointer:check"] },
  { group: "wrapper-values", browsers: "chromium firefox webkit", checks: ["wrapper-values:check"] },
  { group: "tooltip-hide-delay", browsers: "chromium webkit", checks: ["tooltip-hide-delay:check", "tooltip-zoom:check", "tooltip:check", "icon-button-tooltip:check", "icon-button-spring-motion:check"] },
  { group: "tooltip-rtl", browsers: "chromium firefox webkit", checks: ["tooltip-rtl:check"] },
  { group: "drawer-divider", browsers: "chromium firefox webkit", checks: ["drawer-divider:check", "drawer-label-weight:check", "drawer-header:check"] },
  { group: "drawer-headline", browsers: "chromium firefox webkit", checks: ["drawer-headline:check", "drawer-modal-focus:check"] },
  { group: "slider", browsers: "chromium firefox webkit", checks: ["slider:check", "slider-overlap:check"] },
  { group: "menu-context", browsers: "chromium firefox webkit", checks: ["menu-context:check", "menu-opener-zoom:check"] },
  { group: "menu-deferred", browsers: "chromium webkit", checks: ["menu-deferred:check", "menu-container-space:check"] },
  { group: "menu-item-checked", browsers: "chromium", checks: ["menu-item-checked:check"] },
  { group: "menu-focus-ring", browsers: "chromium webkit", checks: ["menu-focus-ring:check"] },
  { group: "menu-submenu-state", browsers: "chromium firefox webkit", checks: ["menu-submenu-state:check", "menu-setitems-listeners:check"] },
  { group: "menu-drifts", browsers: "chromium webkit", checks: ["menu-drifts:check", "menu-role-name:check", "menu-section-label:check", "menu-opening-focus:check", "menu-horizontal:check", "menu-owned-icon-button:check", "menu-trailing-icon:check", "menu-m3-geometry:check", "menu-dense-padding:check", "menu-visible-startup:check", "menu-item-inset:check"] },
  { group: "fab-menu-ripple", browsers: "chromium", checks: ["fab-menu-ripple:check"] },
  { group: "fab-menu-position", browsers: "chromium", checks: ["fab-menu-position:check"] },
  { group: "fab-menu-items", browsers: "chromium webkit", checks: ["fab-menu-items:check", "fab-menu-shadow:check", "fab-list-escape:check", "fab-baseline-options:check", "fab-surface:check", "fab-branded-variant:check", "extended-fab-baseline-typography:check", "extended-fab-branded-variant:check"] },
  { group: "app-bar-conformance", browsers: "chromium firefox webkit", checks: ["app-bar-conformance:check", "app-bar-actions:check", "top-app-bar:check", "app-bar-flexible:check", "app-bar-subtitle:check", "bottom-app-bar-slots:check", "app-bar-scroll-layout:check", "compact-breakpoint-600px:check"] },
  { group: "material-compat", browsers: "chromium webkit", checks: ["material-compat:check", "prefix-m:check"] },
  { group: "closed-surfaces", browsers: "chromium firefox webkit", checks: ["closed-surfaces:check", "sheet-closed-focus:check", "sheet-overshoot-seam:check", "side-sheet-detached:check", "side-sheet-divider:check", "side-sheet-modal-corners:check", "side-sheet-pressed-state:check"] },
  { group: "close-icon-button-ripple", browsers: "chromium webkit", checks: ["close-icon-button-ripple:check"] },
  { group: "divider-sheet-conformance", browsers: "chromium", checks: ["divider-sheet-conformance:check"] },
  { group: "list-conformance", browsers: "chromium webkit", checks: ["list-conformance:check", "list-item-trailing-slot:check"] },
  { group: "list-row-refresh-focus", browsers: "chromium firefox webkit", checks: ["list-row-refresh-focus:check"] },
  { group: "list-element-controls", browsers: "chromium firefox webkit", checks: ["list-element-controls:check"] },
  { group: "list-drifts", browsers: "chromium webkit", checks: ["list-drifts:check", "list-trailing-gap:check", "list-row-targets:check", "list-selected-state-layer:check"] },
  { group: "search-input-focus", browsers: "chromium firefox webkit", checks: ["search-input-focus:check", "search-pressed-state:check"] },
  { group: "search-fullscreen-jump", browsers: "chromium firefox webkit", checks: ["search-fullscreen-jump:check"] },
  { group: "search-zoom", browsers: "chromium firefox webkit", checks: ["search-zoom:check", "native-modal-scrims:check"] },
  { group: "zoom-shadow", browsers: "chromium firefox webkit", checks: ["zoom-shadow:check"] },
  { group: "ripple-zoom", browsers: "chromium firefox webkit", checks: ["ripple-zoom:check"] },
  { group: "navigation-rail-toggle-ripple", browsers: "chromium firefox webkit", checks: ["navigation-rail-toggle-ripple:check"] },
  { group: "datepicker-menu-buttons", browsers: "chromium firefox webkit", checks: ["datepicker-menu-buttons:check", "datepicker-mouse-open-focus:check", "datepicker-pressed-state:check"] },
  { group: "search-trailing-space", browsers: "chromium webkit", checks: ["search-trailing-space:check", "search-focus-margins:check"] },
  { group: "conformance-matrix", browsers: "chromium firefox webkit", checks: ["matrix:check", "matrix:variants:check"] },
  { group: "toolbar-collapse-label", browsers: "chromium firefox webkit", checks: ["toolbar-collapse-label:check", "toolbar-vibrant-selected-button:check"] },
  { group: "bottom-app-bar-toolbar", browsers: "chromium", checks: ["bottom-app-bar-toolbar:check"] },
  { group: "md2", browsers: "chromium webkit", checks: ["md2:check"] },
  { group: "button-profile", browsers: "chromium", checks: ["button-profile:check"] },
  { group: "forced-colors-buttons", browsers: "chromium firefox webkit", checks: ["forced-colors-buttons:check"] },
  { group: "forced-colors-edges", browsers: "chromium", checks: ["forced-colors-edges:check"] },
  { group: "forced-colors-edges-firefox", browsers: "firefox", checks: ["forced-colors-edges-firefox:check"] },
  { group: "forced-colors-control-states", browsers: "chromium firefox webkit", checks: ["forced-colors-state:check", "radio-pressed-state:check", "text-field-pressed-state:check", "checkbox-selected-outline:check"] },
  { group: "text-field-preupgrade", browsers: "chromium webkit", checks: ["text-field-preupgrade:check", "text-field-suggestions:check"] },
  { group: "text-field-expressive", browsers: "chromium webkit", checks: ["text-field-expressive:check", "text-field-layouts:check", "text-field-group:check"] },
  { group: "text-field-error-alert", browsers: "chromium firefox webkit", checks: ["text-field-counter-a11y:check", "text-field-error-alert:check", "text-field-required-asterisk:check"] },
  { group: "text-field-submit-invalid", browsers: "chromium firefox webkit", checks: ["text-field-submit-invalid:check"] },
  { group: "text-field-input-dir", browsers: "chromium firefox webkit", checks: ["text-field-input-dir:check"] },
  { group: "rtl-ltr-island", browsers: "chromium firefox webkit", checks: ["rtl-ltr-island:check"] },
  { group: "directional-icons", browsers: "chromium firefox webkit", checks: ["directional-icons:check"] },
  { group: "modal-focus-trap", browsers: "chromium firefox webkit", checks: ["modal-focus-trap:check"] },
  { group: "shadow-host", browsers: "chromium firefox webkit", checks: ["shadow-host:check", "button-part-position:check", "segmented-button-focus:check"] },
  { group: "listbox", browsers: "chromium firefox webkit", checks: ["listbox:check"] },
  { group: "scaffold-a", browsers: "chromium firefox webkit", checks: ["scaffold:check", "scaffold-package:check", "scaffold-server:check", "scaffold-server-package:check", "scaffold-breakpoints:check", "scaffold-back-motion:check", "scaffold-region-height:check", "scaffold-app-bar-flow:check"] },
  { group: "observe-size", browsers: "chromium firefox webkit", checks: ["observe-size:check"] },
  { group: "adaptive-overlays", browsers: "chromium firefox webkit", checks: ["adaptive-overlays:check"] },
  {
    group: "scaffold-pane-interactions", browsers: "chromium firefox webkit",
    checks: ["scaffold-adapters:check", "scaffold-pane-bars:check", "scaffold-drag-handle:check", "scaffold-third-pane:check"],
  },
  {
    group: "scaffold-b", browsers: "chromium firefox webkit",
    checks: ["scaffold-split-pane:check", "scaffold-rail-regions:check", "scaffold-rulers:check", "scaffold-reflow:check", "scaffold-nav-swap:check", "scaffold-nested:check", "scaffold-webkit-zoom:check", "scaffold-containers:check", "scaffold-custom-layout:check"],
  },
  { group: "segmented-button", browsers: "chromium webkit", checks: ["segmented-button:check", "segmented-button-keyboard:check", "segmented-button-server:check", "segmented-button-adapters:check"] },
  { group: "timepicker-element-motion", browsers: "chromium firefox webkit", checks: ["timepicker-element-motion:check", "picker-scrim-motion:check", "timepicker-dialog-targets:check", "timepicker-inline-targets:check", "timepicker-keyboard:check", "timepicker-input-focus-border:check", "timepicker-focus-ring:check"] },
  { group: "drawer-section-height-motion", browsers: "chromium firefox webkit", checks: ["drawer-section-height-motion:check"] },
  { group: "timepicker-dial-targets", browsers: "chromium webkit", checks: ["timepicker-dial-targets:check"] },
  { group: "timepicker-toggle-ripple", browsers: "chromium firefox webkit", checks: ["timepicker-toggle-ripple:check"] },
  { group: "upgrade-focus", browsers: "chromium firefox webkit", checks: ["upgrade-focus:check", "upgrade-focus-rest:check", "upgrade-checked-state:check", "upgrade-text-state:check", "upgrade-control-focus:check", "adapter-hydration-edits:check"] },
  { group: "form-control-state", browsers: "chromium firefox webkit", checks: ["form-control-state:check", "solid-forms:check"] },
  { group: "boolean-value-default", browsers: "chromium firefox webkit", checks: ["boolean-value-default:check"] },
  { group: "form-reconnect", browsers: "chromium firefox webkit", checks: ["form-reconnect:check"] },
  { group: "card-state-layers", browsers: "chromium webkit", checks: ["card-state-layers:check", "card-names:check", "card-actions-gap:check", "card-link:check"] },
  { group: "card-last-region", browsers: "chromium firefox webkit", checks: ["card-last-region:check"] },
  { group: "card-vertical-actions", browsers: "chromium firefox webkit", checks: ["card-vertical-actions:check"] },
  { group: "settle-helper", browsers: "chromium webkit", checks: ["browser-settle:check"] },
  { group: "shape-logical-corners", browsers: "chromium firefox webkit", checks: ["shape-logical-corners:check"] },
  { group: "styles", browsers: "chromium", checks: ["preupgrade:check", "tokens:check", "tokens:catalogue-browser:check", "contrast-emit:check", "theme-root-scope:check", "theme-runtime:check", "theme-roles:check", "surface-tint-role:check", "theme-origins:check", "spring-tokens:check", "base-lite:check", "base-elements:check", "typescale-consumers:check", "component-sheets:check", "density:check"] },
  { group: "ssr-a", browsers: "chromium", checks: ["ssr:check:a", "ssr-nonce-csp:check"] },
  { group: "ssr-b", browsers: "firefox webkit", checks: ["ssr:check:b"] },
  { group: "ssr-upgrade", browsers: "chromium", checks: ["ssr-upgrade:check"] },
  { group: "ssr-upgrade-webkit", browsers: "webkit", checks: ["ssr-upgrade-webkit:check"] },
  { group: "measure", browsers: "chromium firefox webkit", checks: ["measure:check"] },
  { group: "layout-count", browsers: "chromium", checks: ["layout-count:check"] },
];

/**
 * The check manifests, merged at read time. Each manifest
 * (scripts/ci-checks/<component>.json) lists the checks that cover that
 * component, so parallel pull requests edit their own component's file.
 */
const checkManifests = readCheckManifests(resolve(import.meta.dir, ".."));
const unknownManifest = unknownManifestChecks(checkManifests, new Set(GROUPS.flatMap((group) => [...group.checks])));
if (unknownManifest.length > 0) {
  throw new Error(`scripts/ci-checks manifests name checks not in GROUPS: ${unknownManifest.join(", ")}`);
}
const mergedManifests = mergeCheckManifests(checkManifests);

/**
 * The components a check covers, tagged by hand for the component's own checks.
 * A check not listed here is mapped by `checkExercises`, derived from the code:
 * it runs for a component change when it explicitly names the component (an
 * import, a stylesheet, a test page, an element tag, a fixture). A check that
 * reaches components only through the library/elements index, or names none at
 * all, runs in the full matrix only (next, nightly, pre-cut).
 */
export const COVERS: Readonly<Record<string, readonly string[]>> = mergedManifests.covers;

export type NonGroupEvent = "release:prepare" | "nightly" | "dispatch";

export interface NonGroupCheck {
  readonly event: NonGroupEvent;
  readonly reason: string;
}

/**
 * Checks that intentionally run only on release preparation / publish, not in a
 * browser GROUP on every PR. Enforced by test/build/check-coverage.test.ts.
 */
export const RELEASE_ONLY: Readonly<Record<string, NonGroupCheck>> = {
  "check:dist-tags": { event: "release:prepare", reason: "Verifies npm next/latest dist-tags during publish.yml release verification." },
  "scripts/check-dist-tags.ts": { event: "release:prepare", reason: "Verifies npm next/latest dist-tags during publish.yml release verification." },
  "combined-stylesheet-pins:check": { event: "release:prepare", reason: "Runs on release candidates in ci.yml package job, publish.yml, and combined-stylesheet-pins.yml." },
  "scripts/check-combined-stylesheet-pins.ts": { event: "release:prepare", reason: "Runs on release candidates in ci.yml package job, publish.yml, and combined-stylesheet-pins.yml." },
};

/**
 * Checks that intentionally run only on the nightly schedule, not in a browser
 * GROUP on every PR. Enforced by test/build/check-coverage.test.ts.
 */
export const NIGHTLY_ONLY: Readonly<Record<string, NonGroupCheck>> = {
  "conformance-firefox:check": { event: "nightly", reason: "Runs in ci.yml browser conformance-matrix job on the nightly schedule." },
  "conformance-rtl:check": { event: "nightly", reason: "Runs in ci.yml browser conformance-matrix job on the nightly schedule." },
  "matrix:determinism": { event: "nightly", reason: "Runs in ci.yml browser conformance-matrix job on the nightly schedule." },
  "release-sync:check": { event: "nightly", reason: "Runs in ci.yml static job on the nightly schedule." },
  "scripts/check-release-sync.ts": { event: "nightly", reason: "Runs in ci.yml static job on the nightly schedule." },
};

/**
 * Standalone / on-demand check commands and historical repro scripts run by
 * explicit dispatch rather than a CI browser GROUP. New checks belong in GROUPS
 * (or RELEASE_ONLY / NIGHTLY_ONLY) unless explicitly justified here.
 */
export const DISPATCH_ONLY: Readonly<Record<string, NonGroupCheck>> = {
  "themes:origins:check": { event: "dispatch", reason: "On-demand theme origins regeneration check; browser theme-origins:check runs in GROUPS." },
  "browser-checks/fixtures.pw.ts": { event: "dispatch", reason: "Exercises Playwright's browser fixtures when validating the runner itself." },
  "browser-checks/on-demand/a11y-series-c.pw.ts": { event: "dispatch", reason: "Historical browser accessibility repro check for menu/listbox/submenu series C, run on demand." },
  "browser-checks/on-demand/badge-announcement.pw.ts": { event: "dispatch", reason: "Helper/repro check for badge announcements invoked on demand." },
  "browser-checks/on-demand/bottom-app-bar-hidden-inert.pw.ts": { event: "dispatch", reason: "Historical browser repro check for hidden bottom app bar inertness, run on demand." },
  "browser-checks/on-demand/button-group-xs-density.pw.ts": { event: "dispatch", reason: "Historical #820 xs button-group density repro check; density:check and preupgrade:check run in GROUPS." },
  "browser-checks/on-demand/carousel-layout-count.pw.ts": { event: "dispatch", reason: "On-demand #1103 200-instance carousel layout-count benchmark script." },
  "browser-checks/on-demand/chip-icon-swap.pw.ts": { event: "dispatch", reason: "Historical chip icon-swap browser repro script, run on demand." },
  "browser-checks/on-demand/colour-probe-theme.pw.ts": { event: "dispatch", reason: "On-demand runtime colour probe verification script." },
  "browser-checks/on-demand/datepicker-family.pw.ts": { event: "dispatch", reason: "Historical datepicker conformance family repro script (#1068-#1075), run on demand." },
  "browser-checks/on-demand/direction-connect.pw.ts": { event: "dispatch", reason: "On-demand connect-time direction scheduling check against built dist." },
  "browser-checks/on-demand/direction-growth.pw.ts": { event: "dispatch", reason: "On-demand direction-growth ratio benchmark against built dist." },
  "browser-checks/on-demand/drift-1040.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for select family (#1040-#1048), run on demand." },
  "browser-checks/on-demand/drift-1049.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for progress circular geometry (#1049), run on demand." },
  "browser-checks/on-demand/drift-1052.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for wavy progress stop indicator (#1052), run on demand." },
  "browser-checks/on-demand/drift-1054.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for input chip close target (#1054), run on demand." },
  "browser-checks/on-demand/drift-1055.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for chip label tracking (#1055), run on demand." },
  "browser-checks/on-demand/drift-1061.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for dragged chip icons (#1061), run on demand." },
  "browser-checks/on-demand/drift-1073.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script (#1073), run on demand." },
  "browser-checks/on-demand/drift-1082.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for slider stop indicator colour (#1082), run on demand." },
  "browser-checks/on-demand/drift-1086.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for dialog divider colour (#1086), run on demand." },
  "browser-checks/on-demand/drift-1087.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for tabs divider colour (#1087), run on demand." },
  "browser-checks/on-demand/drift-1122.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for carousel fluid SSR reduced motion (#1122), run on demand." },
  "browser-checks/on-demand/drift-1130.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for button-group lazy press motion (#1130), run on demand." },
  "browser-checks/on-demand/drift-1215.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for navigation-bar tokens (#1215), run on demand." },
  "browser-checks/on-demand/drift-1217.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for menu tokens (#1217), run on demand." },
  "browser-checks/on-demand/drift-1218.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for app-bar scroll elevation (#1218), run on demand." },
  "browser-checks/on-demand/drift-1221.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for button disabled colour (#1221), run on demand." },
  "browser-checks/on-demand/drift-1222.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for bottom-sheet wide margins (#1222), run on demand." },
  "browser-checks/on-demand/drift-1223.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for drawer active label weight (#1223), run on demand." },
  "browser-checks/on-demand/drift-1224.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for tooltip max-width (#1224), run on demand." },
  "browser-checks/on-demand/drift-827.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for timepicker spinbutton input (#827), run on demand." },
  "browser-checks/on-demand/drift-875.pw.ts": { event: "dispatch", reason: "Historical M3 drift repro script for dialog scale animation (#875), run on demand." },
  "scripts/check-focus-ring-m3.ts": { event: "dispatch", reason: "On-demand M3 keyboard focus ring conformance audit script." },
  "browser-checks/on-demand/focus-visibility-source.pw.ts": { event: "dispatch", reason: "Source-mode focus visibility runner for local red/green measurements; packed elements run in GROUPS." },
  "browser-checks/on-demand/list-aria-children.pw.ts": { event: "dispatch", reason: "Historical #1189 list ARIA children repro script, run on demand." },
  "browser-checks/on-demand/list-segmented-rows.pw.ts": { event: "dispatch", reason: "Historical segmented list row height repro script, run on demand." },
  "browser-checks/on-demand/parsed-label.pw.ts": { event: "dispatch", reason: "On-demand parsed-label shadow-tree equality gate script." },
  "browser-checks/on-demand/progress-layout-count.pw.ts": { event: "dispatch", reason: "On-demand #1098 200-instance progress layout-count benchmark script." },
  "browser-checks/on-demand/search-avatar.pw.ts": { event: "dispatch", reason: "Helper/repro check for search avatar layout invoked on demand." },
  "browser-checks/on-demand/select-flipped-option.pw.ts": { event: "dispatch", reason: "Historical select flip-above selected-option repro script, run on demand." },
  "browser-checks/on-demand/select-menu-flip.pw.ts": { event: "dispatch", reason: "Historical #1035 select menu flip-above repro script, run on demand." },
  "browser-checks/on-demand/text-field-ssr-counter.pw.ts": { event: "dispatch", reason: "Historical text-field SSR upgrade counter repro script, run on demand." },
};

/**
 * Components with no browser check of their own (a manifest with
 * `"noCheckOfItsOwn": true`). A change to one of them runs the full matrix:
 * only the checks of the whole library exercise it. A new folder of
 * src/components adds its manifest under scripts/ci-checks/.
 */
export const NO_CHECK_OF_ITS_OWN: readonly string[] = mergedManifests.noCheckOfItsOwn;

/** Run in the fast tier whenever library code changed: the core's own check and a consumer's build. */
export const SMOKE: readonly string[] = [
  "core:check",
  "direction-late-mount:check",
  "keyboard-focus:check",
  "timepicker-transitions:check",
  "timepicker-seconds-width:check",
  "icon-button-shape-default:check",
  "consumer:check",
];

/** A pull request with this label runs the full matrix. */
export const FULL_LABEL = "full-ci";

/** Pin fixtures and tooling covered by the package and unit checks. */
const NEUTRAL = new Set(["scripts/pins-update.ts", "scripts/fixtures/sass-config-baseline.json", "scripts/fixtures/type-shapes.json"]);

export interface Selection {
  /** The whole matrix, the comparators included. */
  full: boolean;
  /**
   * The pull request asked for the full matrix with the label: every browser
   * and comparator job runs, whatever the diff touches, a documents-only
   * change included.
   */
  forced: boolean;
  /** Why, in one line, for the job's log. */
  reason: string;
  /** The checks to run; every check when `full`. */
  checks: string[];
  /** The browser job's matrix: the groups that keep at least one check. */
  matrix: Group[];
}

const everyCheck = (): string[] => GROUPS.flatMap((group) => [...group.checks]);

/**
 * The machine mode's list: the same checks the human output names, each
 * package script once, sorted. `select --json` prints it as one line.
 */
export const selectionPicks = ({ checks }: Pick<Selection, "checks">): string[] => [...new Set(checks)].sort();

/**
 * What the machine mode prints when the diff picks no browser check. The list
 * is never empty: TeamCLI refuses an empty list, and these three static
 * checks are worth a run on any change, so a documents- or fragment-only
 * diff gets this baseline instead.
 */
export const NO_BROWSER_BASELINE = ["changelog:check", "ids:check", "public-names:check"] as const;

const matrixOf = (checks: ReadonlySet<string>): Group[] =>
  GROUPS.map((group) => ({ ...group, checks: group.checks.filter((check) => checks.has(check)) })).filter((group) => group.checks.length > 0);

const whole = (reason: string, forced = false): Selection =>
  ({ full: true, forced, reason, checks: everyCheck(), matrix: GROUPS.map((group) => ({ ...group })) });

/** The branch the merge queue protects: only a pull request into it takes the fast tier. */
export const QUEUED_BRANCH = "main";

/** The checks whose package.json command names a script file. */
export const checksOfScript = (file: string, scripts: Readonly<Record<string, string>>): string[] =>
  everyCheck().filter((check) => (scripts[check] ?? "").split(/\s+/).includes(file));

/**
 * What one changed file asks for: nothing (a document, a unit test, a pin
 * another job verifies), some checks, a component, or the full matrix.
 */
export const classify = (file: string, components: ReadonlySet<string>, scripts: Readonly<Record<string, string>>, elements?: ElementIndex):
  { kind: "none" } | { kind: "full"; why: string } | { kind: "component"; name: string } | { kind: "checks"; checks: string[] } => {
  if (NEUTRAL.has(file)) return { kind: "none" };
  // README.md holds examples a browser check runs.
  if (file === "README.md") return { kind: "checks", checks: ["readme-browser:check"] };
  if (file.endsWith(".md") || file.startsWith("docs/") || file.startsWith(".changes/") || file.startsWith(".github/ISSUE_TEMPLATE/")) return { kind: "none" };
  // Unit tests run whole in their own job.
  if (file.startsWith("test/")) return { kind: "none" };
  // A component's own folder, its stylesheet and its custom element
  // (src/elements/<name>.ts, mapped through the element index). Every check
  // exercising the component — including the whole-library ones — is picked.
  const element = /^src\/elements\/[^/]+\.ts$/.exec(file);
  if (element && elements) {
    const name = elements.byFile.get(file);
    if (name) return { kind: "component", name };
  }
  const component = /^src\/components\/([^/]+)\//.exec(file) ?? /^src\/styles\/components\/_([^/]+)\.scss$/.exec(file);
  if (component && components.has(component[1]!)) return { kind: "component", name: component[1]! };
  const checkFiles = file === "scripts/preupgrade-score.ts"
    ? ["scripts/check-preupgrade.ts", "browser-checks/preupgrade.pw.ts"]
    : [file];
  if (checkFiles.some((path) => /^scripts\/check-[\w.-]+\.ts$|^browser-checks\/(?:on-demand\/)?[\w.-]+\.pw\.ts$/.test(path))) {
    const checks = [...new Set(checkFiles.flatMap((path) => checksOfScript(path, scripts)))];
    if (checks.length) return { kind: "checks", checks };
  }
  // The conformance matrix: its data and the modules that measure each component.
  if (file.startsWith("conformance/") || file.startsWith("scripts/conformance/")) {
    return { kind: "checks", checks: [CONFORMANCE, "matrix:variants:check"] };
  }
  // Element stylesheets feed the pre-upgrade sheet. A change there runs the
  // styles group rather than the full matrix.
  if (file.startsWith("src/styles/elements/")) {
    const styles = GROUPS.find((group) => group.group === "styles");
    if (styles) return { kind: "checks", checks: [...styles.checks] };
  }
  return { kind: "full", why: file };
};

/** The check that re-measures the conformance matrix. */
const CONFORMANCE = "matrix:check";

/** For each component folder, the component folders it imports directly; `"*"` stands for the components' barrel. */
export type Imports = ReadonlyMap<string, ReadonlySet<string>>;

/** The stylesheets a Sass file loads: `@use`/`@forward`/`@import`, and `meta.load-css` with a literal path. */
const sassImportSpecs = (text: string): string[] => {
  const specs: string[] = [];
  for (const match of text.matchAll(/@(?:use|forward|import)\s+["']([^"']+)["']/g)) specs.push(match[1]!);
  for (const match of text.matchAll(/@include\s+meta\.load-css\(\s*["']([^"']+)["']\s*(?:,|\))/g)) {
    if (!match[1]!.includes("#{")) specs.push(match[1]!);
  }
  return specs;
};

/**
 * Reads the imports between component folders from the source, so a change to
 * one component also selects the components built on it. TypeScript: every
 * `from "…"`, `import "…"` and `import("…")` under src/components/<name>/.
 * Sass: every `@use`, `@forward` and `@import` between the stylesheets of
 * src/styles/components.
 */
export const componentImports = async (components: ReadonlySet<string>): Promise<Map<string, Set<string>>> => {
  const imports = new Map<string, Set<string>>();
  const add = (from: string, to: string): void => {
    if (from === to) return;
    let set = imports.get(from);
    if (!set) imports.set(from, (set = new Set()));
    set.add(to);
  };
  for await (const file of new Bun.Glob("**/*.{ts,tsx}").scan({ cwd: "src/components" })) {
    const owner = file.split("/")[0]!;
    if (!components.has(owner)) continue;
    const text = await Bun.file(join("src/components", file)).text();
    for (const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g)) {
      const specifier = match[1]!;
      if (!specifier.startsWith(".")) continue;
      const target = posix.normalize(posix.join("src/components", posix.dirname(file), specifier));
      if (target === "src/components" || target === "src/components/index" || target === "src/components/index.ts") add(owner, "*");
      const folder = /^src\/components\/([^/]+)/.exec(target)?.[1];
      if (folder && components.has(folder)) add(owner, folder);
    }
  }
  for await (const file of new Bun.Glob("_*.scss").scan({ cwd: "src/styles/components" })) {
    const owner = file.replace(/^_|\.scss$/g, "");
    if (!components.has(owner)) continue;
    const text = await Bun.file(join("src/styles/components", file)).text();
    for (const spec of sassImportSpecs(text)) {
      const name = posix.basename(spec).replace(/^_|\.scss$/g, "");
      // Only a sibling stylesheet: `../abstract/…` and `sass:…` are not components.
      if (/^\.?\/?_?[\w-]+(?:\.scss)?$/.test(spec) && components.has(name)) add(owner, name);
    }
  }
  return imports;
};

/**
 * The custom element tags to the component they wrap, read from src/elements:
 * each element file maps its tags (`"m-carousel"`) to its class and its spec's
 * create function names the component it wraps (`../components/carousel/…`).
 * `byFile` keys `src/elements/<name>.ts`.
 */
export interface ElementIndex {
  byTag: ReadonlyMap<string, string>;
  byFile: ReadonlyMap<string, string>;
}

const stripElementComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[ \t])\/\/[^\n]*/g, "$1");

const elementEscape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The index of the closing bracket matching the one at `start`, or -1. */
const elementBalancedEnd = (text: string, start: number, open: string, close: string): number => {
  let depth = 0;
  let quote: string | undefined;
  for (let index = start; index < text.length; index++) {
    const char = text[index]!;
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = undefined;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === open) depth++;
    else if (char === close && --depth === 0) return index;
  }
  return -1;
};

/** A top-level `name: value` property of an object body (without its braces). */
const elementProperty = (objectBody: string, name: string): string | undefined => {
  let depth = 0;
  let quote: string | undefined;
  for (let index = 0; index < objectBody.length; index++) {
    const char = objectBody[index]!;
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = undefined;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") depth++;
    else if (char === ")" || char === "]" || char === "}") depth--;
    else if (depth === 0 && objectBody.startsWith(`${name}:`, index) && !/[\w$]/.test(objectBody[index - 1] ?? "")) {
      const start = index + name.length + 1;
      let inner = 0;
      let innerQuote: string | undefined;
      let end = objectBody.length;
      for (let at = start; at < objectBody.length; at++) {
        const innerChar = objectBody[at]!;
        if (innerQuote) {
          if (innerChar === "\\") at++;
          else if (innerChar === innerQuote) innerQuote = undefined;
          continue;
        }
        if (innerChar === '"' || innerChar === "'" || innerChar === "`") {
          innerQuote = innerChar;
          continue;
        }
        if (innerChar === "(" || innerChar === "[" || innerChar === "{") inner++;
        else if (innerChar === ")" || innerChar === "]" || innerChar === "}") inner--;
        else if (innerChar === "," && inner === 0) {
          end = at;
          break;
        }
      }
      return objectBody.slice(start, end).trim();
    }
  }
  return undefined;
};

/** The initializer of a local const/let declaration, or a local function body. */
const elementLocalDefinition = (text: string, name: string): string | undefined => {
  const escaped = elementEscape(name);
  const declaration = new RegExp(`\\b(?:const|let)\\s+${escaped}\\b`).exec(text);
  if (declaration) {
    let index = declaration.index + declaration[0].length;
    let depth = 0;
    let quote: string | undefined;
    for (; index < text.length; index++) {
      const char = text[index]!;
      if (quote) {
        if (char === "\\") index++;
        else if (char === quote) quote = undefined;
        continue;
      }
      if (char === '"' || char === "'" || char === "`") quote = char;
      else if (char === "(" || char === "[" || char === "{") depth++;
      else if (char === ")" || char === "]" || char === "}") depth--;
      else if (char === "=" && depth === 0 && text[index + 1] !== ">") {
        index++;
        break;
      }
    }
    if (index >= text.length) return undefined;
    while (/\s/.test(text[index] ?? "")) index++;
    const start = index;
    depth = 0;
    quote = undefined;
    for (; index < text.length; index++) {
      const char = text[index]!;
      if (quote) {
        if (char === "\\") index++;
        else if (char === quote) quote = undefined;
        continue;
      }
      if (char === '"' || char === "'" || char === "`") quote = char;
      else if (char === "(" || char === "[" || char === "{") depth++;
      else if (char === ")" || char === "]" || char === "}") depth--;
      else if (char === ";" && depth === 0) return text.slice(start, index);
    }
    return text.slice(start);
  }
  const fn = new RegExp(`\\bfunction\\s+${escaped}\\s*\\(`).exec(text);
  if (!fn) return undefined;
  const paren = text.indexOf("(", fn.index);
  const parenEnd = elementBalancedEnd(text, paren, "(", ")");
  if (parenEnd < 0) return undefined;
  const brace = text.indexOf("{", parenEnd);
  if (brace < 0) return undefined;
  const braceEnd = elementBalancedEnd(text, brace, "{", "}");
  return braceEnd < 0 ? undefined : text.slice(brace, braceEnd + 1);
};

/** The `create` expression of the first object literal in `text` that has one. */
const elementObjectWithCreate = (text: string): string | undefined => {
  let quote: string | undefined;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = undefined;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    if (char !== "{") continue;
    const end = elementBalancedEnd(text, index, "{", "}");
    if (end < 0) continue;
    const expression = elementProperty(text.slice(index + 1, end), "create");
    if (expression !== undefined) return expression;
  }
  return undefined;
};

interface ElementImports {
  /** Local value name to the component folder it is imported from. */
  bindings: Map<string, string>;
  /** Local name to the `./` element module it is imported from. */
  localModules: Map<string, string>;
}

const elementImports = (text: string, components: ReadonlySet<string>): ElementImports => {
  const bindings = new Map<string, string>();
  const localModules = new Map<string, string>();
  for (const match of text.matchAll(/(?:^|\n)\s*import\s+([^;]*?)\s+from\s+["']([^"']+)["']\s*;/g)) {
    const clause = match[1]!.trim();
    const specifier = match[2]!;
    if (/^type\s/.test(clause)) continue;
    const names: string[] = [];
    if (!clause.startsWith("{") && !clause.startsWith("*")) names.push(clause.split(",")[0]!.trim());
    const braces = /\{([^}]*)\}/.exec(clause);
    if (braces) {
      for (const part of braces[1]!.split(",")) {
        const item = part.trim();
        if (!item || /^type\s/.test(item)) continue;
        names.push(item.split(/\s+as\s+/).at(-1)!.trim());
      }
    }
    const folder = specifier.startsWith("../components/") ? /^\.\.\/components\/([^/]+)/.exec(specifier)?.[1] : undefined;
    for (const name of names) {
      if (!name) continue;
      if (folder && components.has(folder)) bindings.set(name, folder);
      else if (specifier.startsWith("./")) localModules.set(name, specifier);
    }
  }
  return { bindings, localModules };
};

const ELEMENT_CALL_KEYWORDS = new Set(["if", "for", "while", "switch", "function", "return", "typeof", "new", "await", "catch", "super"]);

/** Component folders whose create functions the expression calls, following local helpers. */
const elementCalledComponents = (
  expression: string,
  text: string,
  imports: ElementImports,
  seen = new Set<string>(),
  depth = 0,
): string[] => {
  const found: string[] = [];
  if (depth > 8) return found;
  for (const match of expression.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?:<[^>();]*>)?\s*\(/g)) {
    const name = match[1]!;
    if (ELEMENT_CALL_KEYWORDS.has(name)) continue;
    const bound = imports.bindings.get(name);
    if (bound) {
      if (!found.includes(bound)) found.push(bound);
      continue;
    }
    if (seen.has(name)) continue;
    seen.add(name);
    const definition = elementLocalDefinition(text, name);
    if (!definition) continue;
    for (const candidate of elementCalledComponents(definition, text, imports, seen, depth + 1)) {
      if (!found.includes(candidate)) found.push(candidate);
    }
  }
  return found;
};

/** The spec identifier passed to `defineElement`, including nested generic arguments. */
const defineElementSpecName = (text: string): string | undefined => {
  for (const match of text.matchAll(/\bdefineElement\b/g)) {
    let index = match.index + match[0].length;
    while (/\s/.test(text[index] ?? "")) index++;
    if (text[index] === "<") {
      let depth = 0;
      let quote: string | undefined;
      for (; index < text.length; index++) {
        const char = text[index]!;
        if (quote) {
          if (char === "\\") index++;
          else if (char === quote) quote = undefined;
          continue;
        }
        if (char === '"' || char === "'" || char === "`") quote = char;
        else if (char === "<") depth++;
        else if (char === ">" && --depth === 0) {
          index++;
          break;
        }
      }
      while (/\s/.test(text[index] ?? "")) index++;
    }
    if (text[index] !== "(") continue;
    index++;
    while (/\s/.test(text[index] ?? "")) index++;
    const name = /^[A-Za-z_$][\w$]*/.exec(text.slice(index))?.[0];
    if (name) return name;
  }
  return undefined;
};

const elementSpecCreate = async (
  path: string,
  text: string,
  specName: string,
  components: ReadonlySet<string>,
  readText: (path: string) => string | Promise<string>,
): Promise<{ text: string; expression: string } | undefined> => {
  const resolveIn = (moduleText: string, name: string): { text: string; expression: string } | undefined => {
    const initializer = elementLocalDefinition(moduleText, name);
    if (!initializer) return undefined;
    const direct = elementObjectWithCreate(initializer);
    if (direct !== undefined) return { text: moduleText, expression: direct };
    const call = /^\s*([A-Za-z_$][\w$]*)\s*\(/.exec(initializer);
    if (!call) return undefined;
    const local = elementLocalDefinition(moduleText, call[1]!);
    if (!local) return undefined;
    const expression = elementObjectWithCreate(local);
    return expression === undefined ? undefined : { text: moduleText, expression };
  };
  const own = resolveIn(text, specName);
  if (own) return own;
  const initializer = elementLocalDefinition(text, specName);
  const call = initializer ? /^\s*([A-Za-z_$][\w$]*)\s*\(/.exec(initializer) : null;
  if (!call) return undefined;
  const imported = elementImports(text, components).localModules.get(call[1]!);
  if (!imported) return undefined;
  const relative = imported.replace(/^\.\//, "");
  const sibling = `src/elements/${relative.endsWith(".ts") ? relative : `${relative}.ts`}`;
  if (sibling === path) return undefined;
  return resolveIn(stripElementComments(await readText(sibling)), call[1]!);
};

/**
 * The component one element source wraps: the folder whose create function the
 * spec's create calls (following local create wrappers and sibling spec
 * factories), narrowed by the file name when it names a component folder. A
 * helper module without a spec is not an element and returns undefined; an
 * element whose create function stays ambiguous throws with the candidates.
 */
export const elementComponentOf = async (
  path: string,
  source: string,
  components: ReadonlySet<string>,
  readText: (path: string) => string | Promise<string> = file => Bun.file(file).text(),
): Promise<string | undefined> => {
  const text = stripElementComments(source);
  const stem = path.replace(/^.*\//, "").replace(/\.ts$/, "");
  const fileComponent = components.has(stem) ? stem : undefined;
  const specName = defineElementSpecName(text);
  if (!specName) return fileComponent;
  const spec = await elementSpecCreate(path, text, specName, components, readText);
  const candidates = spec
    ? [...new Set(elementCalledComponents(spec.expression, spec.text, elementImports(spec.text, components)))]
    : [];
  if (candidates.length === 0) {
    if (fileComponent) return fileComponent;
    throw new Error(`${path}: cannot tell which component the element wraps: its spec create function names no component and the file name is not a component folder`);
  }
  if (candidates.length === 1) {
    if (fileComponent && fileComponent !== candidates[0]) {
      throw new Error(`${path}: ambiguous component: the spec create function uses "${candidates[0]}", the file name names "${fileComponent}"`);
    }
    return candidates[0];
  }
  if (fileComponent && candidates.includes(fileComponent)) return fileComponent;
  throw new Error(`${path}: ambiguous component: the spec create function uses ${candidates.map(candidate => `"${candidate}"`).join(", ")}${fileComponent ? `; the file name names "${fileComponent}"` : " and the file name is not a component folder"}`);
};

export const elementIndex = async (
  components: ReadonlySet<string>,
  readText: (path: string) => string | Promise<string> = path => Bun.file(path).text(),
): Promise<ElementIndex> => {
  const byTag = new Map<string, string>();
  const byFile = new Map<string, string>();
  for await (const file of new Bun.Glob("*.ts").scan({ cwd: "src/elements" })) {
    if (file === "index.ts") continue;
    const path = `src/elements/${file}`;
    const source = await readText(path);
    const component = await elementComponentOf(path, source, components, readText);
    if (!component) continue;
    byFile.set(path, component);
    for (const match of source.matchAll(/["'](m-[a-z0-9-]+)["']/g)) byTag.set(match[1]!, component);
  }
  return { byTag, byFile };
};

/**
 * The components each check exercises, derived from the code rather than listed
 * by hand. A check's package.json command names its scripts; those scripts and
 * every module under scripts/ they import, bundle or spawn (check-*.ts,
 * *-entry.ts, fixtures) are scanned for:
 *  - component imports `src/components/<name>/…` and built `dist/components/<name>/…`
 *  - component stylesheets `src/styles/components/_<name>.scss`
 *  - test pages `test/pages/components/<name>/…`
 *  - element tags `m-<name>`, resolved through the element index
 *
 * A check that reaches a component only through the library or elements index
 * (the barrel every element is registered in) exercises the library as a whole:
 * it is NOT picked per pull request — it runs in the full sweep on next,
 * nightly and before every cut. Only explicit references count.
 */
/**
 * Scripts that are whole-library barrels, build/size tooling, or metadata
 * registries rather than component checks/fixtures. Scanning them would pull
 * in every component (or unrelated check scripts cited as documentation/hash
 * inputs) instead of the components a check explicitly exercises.
 */
const SKIP_EXERCISE_MODULES = new Set([
  "scripts/fixtures/elements.ts",
  "scripts/build.ts",
  "scripts/build-styles.ts",
  "scripts/style-manifest.ts",
  "scripts/size.ts",
  "scripts/generate-token-catalogue.ts",
  "scripts/generate-adapters.ts",
  "scripts/token-catalogue/checks.ts",
  "scripts/conformance/matrix-inputs.ts",
]);

export const checkExercises = async (
  scripts: Readonly<Record<string, string>>,
  components: ReadonlySet<string>,
  elements: ElementIndex,
): Promise<Map<string, ReadonlySet<string>>> => {
  // Per scripts/ file, the components it names explicitly.
  const refsOfFile = new Map<string, Set<string>>();
  const refsOf = async (rawPath: string): Promise<Set<string>> => {
    const path = posix.normalize(rawPath);
    // Only modules under scripts/, browser-checks/ and test/fixtures/ are
    // scanned; a src/ or dist/ reference is a component ref, already collected
    // by the patterns above.
    if (SKIP_EXERCISE_MODULES.has(path) || !(path.startsWith("scripts/") || path.startsWith("browser-checks/") || path.startsWith("test/fixtures/")) || !path.endsWith(".ts") || !existsSync(path)) {
      return new Set();
    }
    let refs = refsOfFile.get(path);
    if (!refs) {
      refs = new Set();
      refsOfFile.set(path, refs); // set before recursing: cycles stop here
      const text = await Bun.file(path).text();
      for (const match of text.matchAll(/(?:src|dist)\/components\/([a-z0-9-]+)\//g)) if (components.has(match[1]!)) refs.add(match[1]!);
      for (const match of text.matchAll(/src\/styles\/(?:components|elements)\/_([a-z0-9-]+)\.scss/g)) if (components.has(match[1]!)) refs.add(match[1]!);
      for (const match of text.matchAll(/dist\/(?:styles|elements\/css|elements)\/([a-z0-9-]+)\.(?:css|js)/g)) {
        const name = match[1]!;
        const component = components.has(name) ? name : elements.byFile.get(`src/elements/${name}.ts`);
        if (component) refs.add(component);
      }
      for (const match of text.matchAll(/test\/pages\/components\/([a-z0-9-]+)\//g)) if (components.has(match[1]!)) refs.add(match[1]!);
      for (const match of text.matchAll(/(?<![a-z0-9_-])m-([a-z0-9-]+)/g)) {
        const component = elements.byTag.get(`m-${match[1]!}`);
        if (component) refs.add(component);
      }
      // Local modules: relative imports (extension optional), root-relative
      // script references, and spawned scripts named through a template
      // (`scripts/check-ssr-${part}.ts` → every scripts/check-ssr-*.ts).
      // Their refs merge into this file's: the memoized object is complete
      // when this call returns, cycles see the partial one.
      const locals: string[] = [];
      for (const match of text.matchAll(/(?:from\s*|import\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
        const target = posix.join(posix.dirname(path), match[1]!);
        locals.push(target.endsWith(".ts") ? target : `${target}.ts`);
      }
      for (const match of text.matchAll(/["'](scripts\/[\w./-]+\.ts)["']/g)) locals.push(match[1]!);
      for (const match of text.matchAll(/["'](test\/fixtures\/[\w./-]+?)(?:\.ts)?["']/g)) {
        const target = match[1]!;
        locals.push(target.endsWith(".ts") ? target : `${target}.ts`);
      }
      for (const match of text.matchAll(/scripts\/([\w.-]+)\$\{[^}]*\}\.ts/g)) {
        for await (const file of new Bun.Glob(`scripts/${match[1]!}*.ts`).scan({ cwd: "." })) locals.push(file);
      }
      for (const target of locals) {
        for (const name of await refsOf(target)) refs.add(name);
      }
    }
    return refs;
  };
  const exercises = new Map<string, ReadonlySet<string>>();
  for (const check of everyCheck()) {
    const covered = new Set<string>();
    for (const match of (scripts[check] ?? "").matchAll(/((?:scripts|browser-checks)\/[\w./-]+\.ts)((?:[ \t]+[^\s&|;]+)*)/g)) {
      const file = match[1]!;
      const rest = match[2]!.trim().split(/\s+/);
      // The case a run names: a script's first argument, or the tag that ends
      // a spec's -g (--grep) pattern, as in `-g '@card-actions-gap$'`.
      const grep = rest.findIndex((word) => word === "-g" || word === "--grep");
      const arg = file.startsWith("browser-checks/")
        ? grep >= 0 ? /@([\w-]+)/.exec(rest[grep + 1] ?? "")?.[1] : undefined
        : /^[a-z0-9-]+/.exec(rest[0] ?? "")?.[0];
      // Single-case invocations of scripts/check-elements.ts (menu-opening-focus,
      // menu-dense-padding, card-actions-gap), or of its spec, run only that
      // named case (tagged in COVERS), not the full check-elements suite.
      if ((file === "scripts/check-elements.ts" || file === "browser-checks/elements.pw.ts") && arg && arg !== "a" && arg !== "b") continue;
      for (const name of await refsOf(file)) covered.add(name);
    }
    if (covered.size) exercises.set(check, covered);
  }
  return exercises;
};

/** The components that import any of `names`, directly or through other components. */
export const dependentsOf = (names: ReadonlySet<string>, imports: Imports): Set<string> => {
  const reached = new Set(names);
  for (let grew = true; grew;) {
    grew = false;
    for (const [component, imported] of imports) {
      if (reached.has(component)) continue;
      if (imported.has("*") || [...imported].some((name) => reached.has(name))) {
        reached.add(component);
        grew = true;
      }
    }
  }
  for (const name of names) reached.delete(name);
  return reached;
};

export interface SelectInput {
  /** The changed files, or undefined when the run is not a pull request's. */
  files?: readonly string[];
  /** The GitHub Actions event name (`push`, `pull_request`, `merge_group`, `schedule`). */
  event?: string;
  /** The Git ref (`refs/heads/main`, `refs/heads/next`, …). */
  ref?: string;
  /** The pull request's labels. */
  labels?: readonly string[];
  /** The workflow already decided to run everything (a release, a base that could not be read). */
  runAll?: boolean;
  /** The fast tier is switched on for the repository. Off, every pull request runs the full matrix. */
  fastTier?: boolean;
  /** The branch the pull request targets. Only `main` has a merge queue to run the full matrix before a merge. */
  base?: string;
  /** Release PR scope (`minor`, `patch`, `docs`), set for `release/*` PRs into `main`. */
  releaseType?: "minor" | "patch" | "docs";
  /** True when `package.json` changed only its `version` field. */
  packageJsonVersionOnly?: boolean;
  /** Release check and component dependencies by source file. */
  hotPathImporters?: ReleaseImporters;
  /** Optional COVERS override when evaluating against an explicit checkout root. */
  covers?: Readonly<Record<string, readonly string[]>>;
  /** Optional NO_CHECK_OF_ITS_OWN override when evaluating against an explicit checkout root. */
  noCheckOfItsOwn?: readonly string[];
  components: ReadonlySet<string>;
  scripts: Readonly<Record<string, string>>;
  /** The imports between component folders, from `componentImports`. */
  imports: Imports;
  /** The element tags/files to their component, from `elementIndex`. */
  elements?: ElementIndex;
  /** The components each check exercises, from `checkExercises`. */
  exercises?: ReadonlyMap<string, ReadonlySet<string>>;
}

const NO_ELEMENTS: ElementIndex = { byTag: new Map(), byFile: new Map() };
const NO_EXERCISES: ReadonlyMap<string, ReadonlySet<string>> = new Map();
const THEME_GENERATOR = "scripts/generate-themes.ts";

export const select = ({ files, event, ref, labels = [], runAll = false, fastTier = false, base, releaseType, packageJsonVersionOnly = false, hotPathImporters, covers = COVERS, noCheckOfItsOwn = NO_CHECK_OF_ITS_OWN, components, scripts, imports, elements = NO_ELEMENTS, exercises = NO_EXERCISES }: SelectInput): Selection => {
  if (!files) {
    if (event === "push" && ref === "refs/heads/next") {
      const matrix = hostGroups();
      const checks = matrix.flatMap((group) => [...group.checks]);
      return {
        full: false,
        forced: false,
        reason: `push to next: host-* browser groups (${checks.length} of ${everyCheck().length} checks)`,
        checks,
        matrix,
      };
    }
    return whole("not a pull request: the full matrix");
  }
  // The label first: it forces every job, whether or not the fast tier is on.
  if (labels.includes(FULL_LABEL)) return whole(`the pull request carries the ${FULL_LABEL} label`, true);
  if (releaseType === "docs") {
    return {
      full: false,
      forced: false,
      reason: "docs-only or changelog-only release: no browser checks",
      checks: [],
      matrix: [],
    };
  }
  const scopedPatch = releaseType === "patch" && base === QUEUED_BRANCH;
  if (!fastTier && !scopedPatch) return whole(`the fast tier is not switched on (the repository variable ${FAST_TIER_VARIABLE})`);
  if (base !== QUEUED_BRANCH) return whole(`the pull request targets ${base ?? "an unknown branch"}: only ${QUEUED_BRANCH} has a merge queue to run the full matrix before a merge`);
  if (!files.length) return whole("an empty diff: nothing says what to leave out");
  if (runAll) return whole("the workflow asked for every check");
  const checks = new Set<string>();
  const changed = new Set<string>();
  const sharedInputs: string[] = [];
  for (const file of files) {
    if (scopedPatch && file === "package.json" && packageJsonVersionOnly) continue;
    const affected = scopedPatch ? hotPathImporters?.components.get(file) : undefined;
    const directChecks = scopedPatch ? hotPathImporters?.checks.get(file) : undefined;
    for (const component of affected ?? []) changed.add(component);
    for (const check of directChecks ?? []) checks.add(check);
    if (scopedPatch && file.startsWith("src/styles/elements/")) {
      checks.add("preupgrade:check");
      if (!affected?.size && !directChecks?.size) sharedInputs.push(file);
      continue;
    }
    const asked = classify(file, components, scripts, elements);
    if (asked.kind === "full") {
      if (!scopedPatch) return whole(`${asked.why} is shared, or unknown to scripts/ci-checks.ts`);
      if (!affected?.size && !directChecks?.size) sharedInputs.push(file);
    }
    if (asked.kind === "checks") for (const check of asked.checks) checks.add(check);
    if (asked.kind === "component") changed.add(asked.name);
  }
  if (sharedInputs.length) {
    return whole(`every check depends on ${sharedInputs.join(", ")}`);
  }
  // A component that imports a changed one can break with it: it is touched too.
  const dependents = dependentsOf(changed, imports);
  const touched = new Set([...changed, ...dependents]);
  for (const name of touched) {
    if (scopedPatch || !noCheckOfItsOwn.includes(name)) continue;
    return whole(changed.has(name)
      ? `the ${name} component has no browser check of its own`
      : `${name}, which is built on a changed component, has no browser check of its own`);
  }
  if (scopedPatch && hotPathImporters) {
    for (const name of touched) {
      for (const check of hotPathImporters.componentChecks.get(name) ?? []) checks.add(check);
    }
  }
  for (const [check, covered] of Object.entries(covers)) {
    if (covered.some((name) => touched.has(name))) checks.add(check);
  }
  // The checks that explicitly exercise a touched component, derived from
  // the code. Checks that reach components only through the library or elements
  // index stay in the full sweep (next, nightly, pre-cut), not per PR.
  for (const [check, covered] of exercises) {
    if ([...covered].some((name) => touched.has(name))) checks.add(check);
  }
  if (touched.size) for (const check of SMOKE) checks.add(check);
  const names = [...changed].sort().join(", ");
  const built = dependents.size ? `, and ${[...dependents].sort().join(", ")} built on ${changed.size > 1 ? "them" : "it"}` : "";
  const reason = `the fast tier${names ? ` for ${names}${built}` : ""}`;
  return {
    full: false,
    forced: false,
    reason: checks.size ? `${reason}: ${checks.size} of ${everyCheck().length} checks` : "no browser check: nothing the diff touches is run in a browser",
    checks: everyCheck().filter((check) => checks.has(check)),
    matrix: matrixOf(checks),
  };
};

const ELEMENT_HELPER_FILES = new Set([
  "src/elements/adapter.ts",
  "src/elements/define.ts",
  "src/elements/floating-placement.ts",
  "src/elements/form-button.ts",
  "src/elements/index.ts",
  "src/elements/keep-checked.ts",
  "src/elements/keep-declarations.ts",
  "src/elements/keep-text.ts",
  "src/elements/keep.ts",
  "src/elements/lifecycle.ts",
  "src/elements/menu-entry.ts",
  "src/elements/sheet.ts",
  "src/elements/styles.ts",
]);

const ELEMENT_COMPONENT_ALIASES: Readonly<Record<string, string>> = {
  "src/elements/app-bar.ts": "top-app-bar",
  "src/elements/navigation-drawer.ts": "drawer",
  "src/elements/text-field-group.ts": "text-field",
};

/** Minimal selection context derived from changed paths, for callers without a checkout. */
export const selectionContextFromFiles = (
  files: readonly string[],
  scripts: Readonly<Record<string, string>>,
): {
  components: Set<string>;
  scripts: Readonly<Record<string, string>>;
  imports: Imports;
  elements: ElementIndex;
  exercises: ReadonlyMap<string, ReadonlySet<string>>;
} => {
  const components = new Set<string>();
  const byFile = new Map<string, string>();
  for (const file of files) {
    const component = /^src\/components\/([^/]+)\//.exec(file)?.[1];
    if (component) components.add(component);
    const style = /^src\/styles\/components\/_([^/]+)\.scss$/.exec(file)?.[1];
    if (style) components.add(style);
    const element = /^src\/elements\/[^/]+\.ts$/.exec(file)?.[0];
    if (element && !ELEMENT_HELPER_FILES.has(element)) {
      const name = ELEMENT_COMPONENT_ALIASES[element] ?? element.slice("src/elements/".length, -".ts".length);
      components.add(name);
      byFile.set(element, name);
    }
  }
  return {
    components,
    scripts,
    imports: new Map<string, ReadonlySet<string>>(),
    elements: { byFile, byTag: new Map() },
    exercises: new Map<string, ReadonlySet<string>>(),
  };
};

/**
 * Raised when a fail-closed verifier (`merge-evidence.ts`) cannot load the
 * trusted component check manifests or repository selection context. Callers
 * must refuse rather than silently falling back to a shorter check list.
 */
export class MissingSelectionContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingSelectionContextError";
  }
}

/**
 * The gate-log and merge-evidence question: does the fast-tier selector, asked
 * about these changed files as guard-checks asks it, return the whole matrix?
 * The release/docs cases are the caller's policy; this answers the file
 * classification only.
 */
export const selectionRequiresFullGroups = (input: {
  files: readonly string[];
  scripts?: Readonly<Record<string, string>>;
  components?: ReadonlySet<string>;
  imports?: Imports;
  elements?: ElementIndex;
  exercises?: ReadonlyMap<string, ReadonlySet<string>>;
  labels?: readonly string[];
  /** Fail closed with `MissingSelectionContextError` if manifests or checkout context are absent. */
  requireContext?: boolean;
  /** Trusted repository root for reading manifests and selection context. */
  root?: string;
}): { full: boolean; reason: string } => {
  const scripts = input.scripts ?? {};
  const root = input.root ?? resolve(import.meta.dir, "..");
  const hasExplicitContext = Boolean(input.components && input.imports && input.elements);
  let covers: Readonly<Record<string, readonly string[]>> = COVERS;
  let noCheckOfItsOwn: readonly string[] = NO_CHECK_OF_ITS_OWN;
  let checkout: SyncCheckoutContext | null = null;
  if (!hasExplicitContext) {
    if (input.requireContext) {
      const loaded = requireTrustedSelectionContext(root);
      checkout = loaded.checkout;
      covers = loaded.covers;
      noCheckOfItsOwn = loaded.noCheckOfItsOwn;
    } else {
      checkout = checkoutSelectionContextSync(root);
    }
  }
  const inferred = selectionContextFromFiles(input.files, scripts);
  const selection = select({
    files: [...input.files],
    labels: input.labels ?? [],
    fastTier: true,
    base: QUEUED_BRANCH,
    covers,
    noCheckOfItsOwn,
    components: input.components ?? checkout?.components ?? inferred.components,
    scripts,
    imports: input.imports ?? checkout?.imports ?? inferred.imports,
    elements: input.elements ?? checkout?.elements ?? inferred.elements,
    exercises: input.exercises ?? inferred.exercises,
  });
  return { full: selection.full, reason: selection.reason };
};

interface SyncCheckoutContext {
  components: Set<string>;
  imports: Map<string, Set<string>>;
  elements: ElementIndex;
}

const syncContextCache = new Map<string, SyncCheckoutContext | null>();
const manifestsCache = new Map<string, {
  manifests: Map<string, CheckManifest>;
  covers: Readonly<Record<string, readonly string[]>>;
  noCheckOfItsOwn: readonly string[];
}>();

function loadManifestsSync(root: string): {
  manifests: Map<string, CheckManifest>;
  covers: Readonly<Record<string, readonly string[]>>;
  noCheckOfItsOwn: readonly string[];
} {
  const cached = manifestsCache.get(root);
  if (cached) return cached;
  const manifests = readCheckManifests(root);
  const merged = mergeCheckManifests(manifests);
  const entry = { manifests, covers: merged.covers, noCheckOfItsOwn: merged.noCheckOfItsOwn };
  manifestsCache.set(root, entry);
  return entry;
}

function requireTrustedSelectionContext(root: string): {
  checkout: SyncCheckoutContext;
  covers: Readonly<Record<string, readonly string[]>>;
  noCheckOfItsOwn: readonly string[];
} {
  const checkout = checkoutSelectionContextSync(root);
  if (!checkout || checkout.components.size === 0 || checkout.elements.byFile.size === 0) {
    throw new MissingSelectionContextError(
      "trusted repository selection context (src/components/, src/styles/components/, src/elements/) is missing; refusing to fall back to a shorter check list",
    );
  }
  const loaded = loadManifestsSync(root);
  if (loaded.manifests.size === 0) {
    throw new MissingSelectionContextError(
      "component check manifests under scripts/ci-checks/ are missing (0 manifests found); refusing to fall back to a shorter check list",
    );
  }
  const placementFailures = manifestPlacementFailures(checkout.components, loaded.manifests);
  if (placementFailures.length > 0) {
    throw new MissingSelectionContextError(
      `incomplete component check manifests under scripts/ci-checks/: ${placementFailures.join("; ")}; refusing to fall back to a shorter check list`,
    );
  }
  return { checkout, covers: loaded.covers, noCheckOfItsOwn: loaded.noCheckOfItsOwn };
}

function walkTsFilesSync(rootDir: string, prefix = "", out: string[] = []): string[] {
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = join(rootDir, entry.name);
    if (entry.isDirectory()) walkTsFilesSync(full, rel, out);
    else if (/\.(?:ts|tsx)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

function checkoutSelectionContextSync(root: string): SyncCheckoutContext | null {
  if (syncContextCache.has(root)) return syncContextCache.get(root)!;
  const componentsDir = join(root, "src/components");
  const stylesDir = join(root, "src/styles/components");
  const elementsDir = join(root, "src/elements");
  if (!existsSync(componentsDir) || !existsSync(stylesDir) || !existsSync(elementsDir)) {
    syncContextCache.set(root, null);
    return null;
  }
  const components = new Set<string>();
  for (const entry of readdirSync(componentsDir, { withFileTypes: true })) {
    if (entry.isDirectory()) components.add(entry.name);
  }
  if (components.size === 0) {
    syncContextCache.set(root, null);
    return null;
  }
  const imports = new Map<string, Set<string>>();
  const addImport = (from: string, to: string): void => {
    if (from === to) return;
    let set = imports.get(from);
    if (!set) imports.set(from, (set = new Set()));
    set.add(to);
  };
  for (const file of walkTsFilesSync(componentsDir)) {
    const owner = file.split("/")[0]!;
    if (!components.has(owner)) continue;
    const text = readFileSync(join(componentsDir, file), "utf8");
    for (const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g)) {
      const specifier = match[1]!;
      if (!specifier.startsWith(".")) continue;
      const target = posix.normalize(posix.join("src/components", posix.dirname(file), specifier));
      if (target === "src/components" || target === "src/components/index" || target === "src/components/index.ts") addImport(owner, "*");
      const folder = /^src\/components\/([^/]+)/.exec(target)?.[1];
      if (folder && components.has(folder)) addImport(owner, folder);
    }
  }
  for (const entry of readdirSync(stylesDir, { withFileTypes: true })) {
    if (!entry.isFile() || !/^_.*\.scss$/.test(entry.name)) continue;
    const owner = entry.name.replace(/^_|\.scss$/g, "");
    if (!components.has(owner)) continue;
    const text = readFileSync(join(stylesDir, entry.name), "utf8");
    for (const spec of sassImportSpecs(text)) {
      const name = posix.basename(spec).replace(/^_|\.scss$/g, "");
      if (/^\.?\/?_?[\w-]+(?:\.scss)?$/.test(spec) && components.has(name)) addImport(owner, name);
    }
  }
  const byTag = new Map<string, string>();
  const byFile = new Map<string, string>();
  for (const entry of readdirSync(elementsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts") || entry.name === "index.ts") continue;
    const rel = `src/elements/${entry.name}`;
    const text = readFileSync(join(elementsDir, entry.name), "utf8");
    const component = /["']\.\.\/components\/([^/"']+)(?:\/|["'])/.exec(text)?.[1];
    if (!component || !components.has(component)) continue;
    byFile.set(rel, component);
    for (const match of text.matchAll(/["'](m-[a-z0-9-]+)["']/g)) byTag.set(match[1]!, component);
  }
  if (byFile.size === 0) {
    syncContextCache.set(root, null);
    return null;
  }
  const ctx: SyncCheckoutContext = { components, imports, elements: { byTag, byFile } };
  syncContextCache.set(root, ctx);
  return ctx;
}

/**
 * Single-engine checks that only run when their browser engine is requested by
 * a `browser:<engine>` label (or when the check itself is explicitly edited).
 */
export const FIXED_BROWSER_ENGINES: ReadonlyMap<string, BrowserEngine> = new Map<string, BrowserEngine>([
  ["carousel-layout-padding-chromium:check", "chromium"],
  ["carousel-layout-padding-webkit:check", "webkit"],
  ["carousel-layout-padding-webkit-ltr:check", "webkit"],
  ["carousel-layout-padding-webkit-rtl:check", "webkit"],
  ["carousel-behaviour-keys-firefox:check", "firefox"],
  ["carousel-behaviour-keys-webkit:check", "webkit"],
  ["carousel-fluid-sweep-firefox:check", "firefox"],
  ["carousel-fluid-sweep-webkit:check", "webkit"],
  ["conformance-firefox:check", "firefox"],
  ["scaffold-webkit-zoom:check", "webkit"],
]);

/** Single-engine split checks that run on every matching diff without a browser:* label. */
export const ALWAYS_SINGLE_ENGINE_CHECKS: ReadonlyMap<string, BrowserEngine> = new Map<string, BrowserEngine>([
  ["forced-colors-edges-firefox:check", "firefox"],
  ["ssr-upgrade-webkit:check", "webkit"],
]);

/**
 * Browser checks that run multiple fixed engines inside a single command
 * (not dispatched per-engine by the Playwright planner), so merge-evidence
 * requires ONE row for the command while still requiring every declared engine
 * on the gate log's `Engines:` line.
 */
export const SELF_CONTAINED_MULTI_ENGINE_CHECKS: ReadonlySet<string> = new Set([
  "matrix:check",
  "matrix:variants:check",
  "chip-expressive:check",
  "shape-clip:check",
  "carousel-engine:check",
  "carousel-compare:check",
  "menu-setitems-listeners:check",
  "scaffold:check",
  "scaffold-package:check",
  "scaffold-server:check",
  "scaffold-server-package:check",
  "scaffold-adapters:check",
  "segmented-button:check",
  "ssr:check:b",
  "split-button:check",
  "select-check-dense:check",
  "slider:check",
  "material-compat:check",
  "timepicker-input-focus-border:check",
  "upgrade-focus:check",
]);

export const requestedEngines = (labels: readonly string[]): BrowserEngine[] =>
  ["chromium", ...(["firefox", "webkit"] as const).filter((engine) => labels.includes(`browser:${engine}`))];

/** Resolve the execution engines for a browser check under `labels` and `scripts`. */
export const enginesForBrowserCheck = (
  check: string,
  labels: readonly string[] = [],
  scripts: Readonly<Record<string, string>> = {},
): BrowserEngine[] => {
  const fixed = FIXED_BROWSER_ENGINES.get(check) ?? ALWAYS_SINGLE_ENGINE_CHECKS.get(check);
  const required = [...(scripts[check] ?? "").matchAll(/\s--project=(chromium|firefox|webkit)(?=\s|$)/g)]
    .map(([, engine]) => engine as BrowserEngine);
  return [...new Set([...(fixed ? [fixed] : requestedEngines(labels)), ...required])];
};

export const isStylesheetChange = (file: string): boolean =>
  file.startsWith("src/styles/") ||
  file.endsWith(".scss") ||
  file.endsWith(".css") ||
  file === "scripts/build-styles.ts" ||
  file === "scripts/style-manifest.ts";

export const STYLESHEET_CHECKS: readonly string[] = [
  "bun test test/styles",
  "styles-package:check",
  "combined-stylesheet-pins:check",
  "forced-colors-edges:check",
  "forced-colors-edges-firefox:check",
];

export const isTouchSelectionInput = (file: string): boolean =>
  file.startsWith("src/components/") ||
  file.startsWith("src/elements/") ||
  file.startsWith("src/styles/");

export const isSelectTextFieldDriftInput = (file: string): boolean =>
  /^src\/components\/(?:select|text-field)\//.test(file) ||
  /^src\/styles\/components\/_(?:select|text-field)\.scss$/.test(file) ||
  /^src\/styles\/elements\/_(?:select|text-field)(?:-group)?\.scss$/.test(file) ||
  file === "src/styles/abstract/_text-field-baseline.scss";

/**
 * The gate's core set for shared/wide changes: the host browser groups plus
 * the smoke checks (43 checks). A full matrix runs on nightly and on
 * release candidates, not on every shared PR.
 */
export function coreSetChecks(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const group of hostGroups()) {
    for (const check of group.checks) {
      if (seen.has(check)) continue;
      seen.add(check);
      out.push(check);
    }
  }
  for (const check of SMOKE) {
    if (seen.has(check)) continue;
    seen.add(check);
    out.push(check);
  }
  return out;
}

const summarizeDiffFiles = (files: readonly string[]): string => {
  const unique = [...new Set(files)].sort();
  if (unique.length <= 3) return unique.join(", ");
  return `${unique.slice(0, 3).join(", ")} +${unique.length - 3} more`;
};

export interface DiffCheckPick {
  check: string;
  reasons: string[];
}

export interface DiffCheckSelectionInput {
  /** Diff files to evaluate (already narrowed by guard-checks when applicable). */
  files: readonly string[];
  /** Raw changed files (for direct explicit check matching); defaults to `files`. */
  rawFiles?: readonly string[];
  labels?: readonly string[];
  scripts?: Readonly<Record<string, string>>;
  components?: ReadonlySet<string>;
  imports?: Imports;
  elements?: ElementIndex;
  exercises?: ReadonlyMap<string, ReadonlySet<string>>;
  matrixInputs?: ReadonlySet<string>;
  styleImporters?: ReadonlyMap<string, ReadonlySet<string>>;
  /** Include `coreSetChecks()` when `select()` returns `full` (true for guard-checks, false for merge-evidence where full-groups coverage is handled separately). */
  includeCoreSetOnFull?: boolean;
  /** Additional explicitly named checks (e.g. from narrowed package.json or ci-checks diffs). */
  explicitlyNamed?: ReadonlySet<string>;
  /** Fail closed with `MissingSelectionContextError` if manifests or checkout context are absent. */
  requireContext?: boolean;
  /** Repo root for synchronous checkout context discovery when components/imports/elements are omitted. */
  root?: string;
}

/**
 * Shared diff-check selection used by both `scripts/guard-checks.ts` and
 * `scripts/merge-evidence.ts` so both agree on stylesheet checks, matrix
 * inputs, touch-selection, select/text-field drift, and fast-tier `select()`
 * picks (including split rows) from one single source of truth.
 */
export function selectDiffChecks(input: DiffCheckSelectionInput): {
  checks: DiffCheckPick[];
  stylesheetFiles: string[];
  explicitlyNamed: Set<string>;
} {
  const files = input.files;
  const rawFiles = input.rawFiles ?? files;
  const scripts = input.scripts ?? {};
  const root = input.root ?? resolve(import.meta.dir, "..");
  const hasExplicitContext = Boolean(input.components && input.imports && input.elements);
  let covers: Readonly<Record<string, readonly string[]>> = COVERS;
  let noCheckOfItsOwn: readonly string[] = NO_CHECK_OF_ITS_OWN;
  let checkout: SyncCheckoutContext | null = null;
  if (!hasExplicitContext) {
    if (input.requireContext) {
      const loaded = requireTrustedSelectionContext(root);
      checkout = loaded.checkout;
      covers = loaded.covers;
      noCheckOfItsOwn = loaded.noCheckOfItsOwn;
    } else {
      checkout = checkoutSelectionContextSync(root);
    }
  }
  const inferred = selectionContextFromFiles(files, scripts);
  const components = input.components ?? checkout?.components ?? inferred.components;
  const imports = input.imports ?? checkout?.imports ?? inferred.imports;
  const elements = input.elements ?? checkout?.elements ?? inferred.elements;
  const exercises = input.exercises;

  const ordered: DiffCheckPick[] = [];
  const byCheck = new Map<string, DiffCheckPick>();
  const add = (check: string, reason: string): void => {
    let entry = byCheck.get(check);
    if (!entry) {
      entry = { check, reasons: [] };
      byCheck.set(check, entry);
      ordered.push(entry);
    }
    if (!entry.reasons.includes(reason)) entry.reasons.push(reason);
  };

  const stylesheetFiles = files.filter(isStylesheetChange);
  if (stylesheetFiles.length > 0) {
    const reason = `stylesheet change (${summarizeDiffFiles(stylesheetFiles)})`;
    for (const check of STYLESHEET_CHECKS) add(check, reason);
  }

  const touchSelectionFiles = files.filter(isTouchSelectionInput);
  if (touchSelectionFiles.length > 0) {
    add("touch-selection:check", `touch-selection (${summarizeDiffFiles(touchSelectionFiles)})`);
  }

  const driftFiles = files.filter(isSelectTextFieldDriftInput);
  if (driftFiles.length > 0) {
    add("scripts/check-drift-1040.ts", `select/text-field drift (${summarizeDiffFiles(driftFiles)})`);
  }

  const matrixFiles = files.filter((file) => isMatrixInputFile(file, input.matrixInputs));
  if (matrixFiles.length > 0) {
    const reason = `conformance matrix input (${summarizeDiffFiles(matrixFiles)})`;
    add("matrix:provenance", reason);
    add("matrix:check", reason);
  }

  if (files.length > 0 || rawFiles.length === 0) {
    const ci = select({
      files: [...files],
      fastTier: true,
      base: QUEUED_BRANCH,
      covers,
      noCheckOfItsOwn,
      components,
      scripts,
      imports,
      elements,
      exercises,
    });
    if (ci.full) {
      if (input.includeCoreSetOnFull) {
        for (const check of coreSetChecks()) add(check, `core set (${ci.reason})`);
      }
      const componentFiles = files.filter((file) => {
        const compMatch = /^src\/components\/([^/]+)\//.exec(file);
        if (compMatch) return components.has(compMatch[1]!);
        const styleMatch = /^src\/styles\/components\/_([^/]+)\.scss$/.exec(file);
        if (styleMatch) return components.has(styleMatch[1]!);
        return elements.byFile.has(file);
      });
      if (componentFiles.length > 0) {
        const componentCi = select({
          files: componentFiles,
          fastTier: true,
          base: QUEUED_BRANCH,
          covers,
          noCheckOfItsOwn,
          components,
          scripts,
          imports,
          elements,
          exercises,
        });
        if (!componentCi.full) {
          for (const check of componentCi.checks) add(check, "changed component beside a shared file");
        }
      }
      if (stylesheetFiles.length > 0 && input.styleImporters) {
        const affected = new Set<string>();
        for (const file of stylesheetFiles) {
          const users = input.styleImporters.get(file);
          if (!users) continue;
          for (const component of users) affected.add(component);
        }
        if (affected.size > 0) {
          const reason = `shared style importer (${summarizeDiffFiles(stylesheetFiles)})`;
          for (const [check, covered] of Object.entries(covers)) {
            if (covered.some((c) => affected.has(c))) add(check, reason);
          }
        }
      }
    } else {
      for (const check of ci.checks) add(check, `ci-checks (${ci.reason})`);
    }
  }

  const explicitlyNamed = new Set<string>(input.explicitlyNamed ?? []);
  for (const file of rawFiles) {
    for (const check of checksOfScript(file, scripts)) explicitlyNamed.add(check);
    for (const check of FIXED_BROWSER_ENGINES.keys()) {
      if (!(scripts[check] ?? "").split(/\s+/).includes(file)) continue;
      explicitlyNamed.add(check);
      add(check, file);
    }
  }

  return { checks: ordered, stylesheetFiles, explicitlyNamed };
}

/** Shared slow-check and fixed-engine filter applied by both guard-checks and merge-evidence. */
export function filterSelectedChecks<T extends { check: string }>(
  checks: readonly T[],
  options: {
    labels?: readonly string[];
    scripts?: Readonly<Record<string, string>>;
    stylesheetFiles: readonly string[];
    explicitlyNamed: ReadonlySet<string>;
  },
): T[] {
  const engines = requestedEngines(options.labels ?? []);
  const scripts = options.scripts ?? {};
  return checks.filter(({ check }) => {
    const engine = FIXED_BROWSER_ENGINES.get(check);
    if (engine && !engines.includes(engine) && !options.explicitlyNamed.has(check)) return false;
    if (check.startsWith("bun test test/benchmarks/") || /(?:^|\s)MTRL_BENCH=1(?:\s|$)/.test(scripts[check] ?? "")) return false;
    if (check === "matrix:variants:check" && !options.explicitlyNamed.has(check)) return false;
    if (
      (check === "forced-colors-edges:check" || check === "forced-colors-edges-firefox:check")
      && options.stylesheetFiles.length === 0
      && !options.explicitlyNamed.has(check)
    ) return false;
    return true;
  });
}

/** The repository variable that switches the fast tier on, when it is `1`. */
export const FAST_TIER_VARIABLE = "CI_FAST_TIER";

/** The folders of src/components, read from the checkout. */
export const componentFolders = async (): Promise<Set<string>> => {
  const names = new Set<string>();
  for await (const path of new Bun.Glob("*/").scan({ cwd: "src/components", onlyFiles: false })) names.add(path.replace(/\/$/, ""));
  return names;
};

interface ReleaseImporters {
  components: ReadonlyMap<string, ReadonlySet<string>>;
  checks: ReadonlyMap<string, ReadonlySet<string>>;
  componentChecks: ReadonlyMap<string, ReadonlySet<string>>;
  derived: {
    theme: ReadonlySet<string>;
    ssr: ReadonlySet<string>;
    badge: ReadonlySet<string>;
  };
}

/**
 * For hot-path patches (`src/core/`, `src/elements/`, `src/theme/`, `src/styles/`),
 * maps each hot-path source file to the set of components that transitively
 * import it (via TS relative imports or Sass `@use`/`@forward`/`@import`).
 */
export const collectHotPathImporters = (
  root: string,
  components: ReadonlySet<string>,
  elements: ElementIndex,
): ReleaseImporters => {
  const importers = new Map<string, Set<string>>();
  const checks = new Map<string, Set<string>>();
  const componentChecks = new Map<string, Set<string>>();
  const record = (target: string, comp: string): void => {
    let set = importers.get(target);
    if (!set) importers.set(target, (set = new Set()));
    set.add(comp);
  };

  // 1. TypeScript relative import graph from components and component elements.
  const resolveTs = (fromFile: string, spec: string): string | null => {
    if (!spec.startsWith(".")) return null;
    const base = posix.normalize(posix.join(posix.dirname(fromFile), spec));
    const candidates = /\.[jt]sx?$/.test(base)
      ? [base]
      : [`${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.js`];
    for (const c of candidates) {
      if (existsSync(join(root, c))) return c;
    }
    return null;
  };
  const tsDepsCache = new Map<string, string[]>();
  const tsDepsOf = (file: string): string[] => {
    let deps = tsDepsCache.get(file);
    if (deps) return deps;
    deps = [];
    tsDepsCache.set(file, deps);
    const full = join(root, file);
    if (!existsSync(full)) return deps;
    const text = readFileSync(full, "utf8");
    for (const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g)) {
      const target = resolveTs(file, match[1]!);
      if (target) deps.push(target);
    }
    return deps;
  };
  const filesUnder = (dir: string, extension: RegExp, out: string[]): void => {
    const abs = join(root, dir);
    if (!existsSync(abs)) return;
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) filesUnder(rel, extension, out);
      else if (extension.test(entry.name)) out.push(rel);
    }
  };
  const walkSource = (entries: readonly string[], visit: (file: string) => void): void => {
    const seen = new Set<string>();
    const queue = [...entries];
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      visit(file);
      for (const dep of tsDepsOf(file)) queue.push(dep);
    }
  };
  const walkFrom = (startFile: string, comp: string): void => {
    walkSource([startFile], (file) => {
      if (isHotPath(file)) record(file, comp);
    });
  };
  for (const comp of components) {
    const compFiles: string[] = [];
    filesUnder(`src/components/${comp}`, /\.tsx?$/, compFiles);
    for (const f of compFiles) walkFrom(f, comp);
  }
  for (const [elFile, comp] of elements.byFile) {
    record(elFile, comp);
    walkFrom(elFile, comp);
  }

  // The barrel affects the element definitions it imports. Adapter and SSR
  // checks also consume that barrel through their own source entry points.
  const elementBarrel = "src/elements/index.ts";
  walkSource([elementBarrel], (file) => {
    const comp = elements.byFile.get(file);
    if (comp) record(elementBarrel, comp);
  });
  const registerBridgeChecks = (dir: string, commands: readonly string[]): void => {
    const files: string[] = [];
    filesUnder(dir, /\.tsx?$/, files);
    walkSource(files, (file) => {
      if (!isHotPath(file) && !file.startsWith(`${dir}/`)) return;
      let mapped = checks.get(file);
      if (!mapped) checks.set(file, (mapped = new Set()));
      for (const command of commands) mapped.add(command);
    });
  };
  const adapterChecks = GROUPS.find(({ group }) => group === "adapters")?.checks ?? [];
  for (const adapter of ["react", "vue", "solid", "svelte"]) {
    registerBridgeChecks(`src/${adapter}`, adapterChecks.filter((check) => check.startsWith(adapter)));
  }
  registerBridgeChecks("src/ssr", GROUPS.filter(({ group }) => group.startsWith("ssr-")).flatMap(({ checks }) => checks));

  // 2. Sass @use/@forward/@import graph from src/styles/components/_<comp>.scss.
  const resolveSass = (fromFile: string, spec: string): string | null => {
    if (!spec || spec.startsWith("sass:")) return null;
    const clean = spec.replace(/\.scss$/, "");
    const bases = [posix.normalize(posix.join(posix.dirname(fromFile), clean)), posix.normalize(posix.join("src/styles", clean))];
    for (const base of bases) {
      const dir = posix.dirname(base);
      const name = posix.basename(base);
      for (const c of [`${dir}/_${name}.scss`, `${base}.scss`, `${base}/_index.scss`, `${base}/index.scss`]) {
        const norm = posix.normalize(c);
        if (norm.startsWith("src/styles/") && existsSync(join(root, norm))) return norm;
      }
    }
    return null;
  };
  const stripComments = (text: string): string =>
    text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[ \t])\/\/[^\n]*/g, "$1");
  const sassInputs = new Map<string, string[]>();
  const sassDepsOf = (file: string): string[] => {
    let inputs = sassInputs.get(file);
    if (!inputs) {
      inputs = sassImportSpecs(stripComments(readFileSync(join(root, file), "utf8")))
        .map((spec) => resolveSass(file, spec))
        .filter((target) => target !== null);
      sassInputs.set(file, inputs);
    }
    return inputs;
  };
  const walkSass = (entry: string, visit: (file: string) => void): void => {
    const seen = new Set<string>();
    const queue = [entry];
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      visit(file);
      for (const target of sassDepsOf(file)) queue.push(target);
    }
  };
  const stylesheetOwners = new Map<string, Set<string>>();
  for (const comp of components) {
    const entry = `src/styles/components/_${comp}.scss`;
    if (existsSync(join(root, entry))) stylesheetOwners.set(entry, new Set([comp]));
  }

  // Element pre-upgrade sheets are compiled as their own entry and are not
  // imported by component sheets. Map each to its component from the real
  // references: the element source imports its component folder and names the
  // tags its specs declare; the sheet names those tags (c.host/tag/...) and
  // shared element partials are reached through its Sass imports.
  const elementSpecs = new Map<string, string>();
  const elementsSourceDir = join(root, "src/elements");
  if (existsSync(elementsSourceDir)) {
    for (const entry of readdirSync(elementsSourceDir)) {
      if (!entry.endsWith(".ts") || entry === "index.ts") continue;
      const text = stripComments(readFileSync(join(elementsSourceDir, entry), "utf8"));
      let component: string | undefined;
      for (const match of text.matchAll(/["']\.\.\/components\/([^/"']+)(?:\/|["'])/g)) {
        if (components.has(match[1]!)) {
          component = match[1]!;
          break;
        }
      }
      if (!component) continue;
      for (const match of text.matchAll(/\bname:\s*["']([a-z0-9-]+)["']/g)) elementSpecs.set(match[1]!, component);
      for (const match of text.matchAll(/\bcreate[A-Za-z0-9_]*Spec\(\s*["']([a-z0-9-]+)["']/g)) elementSpecs.set(match[1]!, component);
    }
  }
  const elementStylesDir = join(root, "src/styles/elements");
  const elementSheets = existsSync(elementStylesDir)
    ? readdirSync(elementStylesDir).filter((entry) => /^_.*\.scss$/.test(entry)).map((entry) => `src/styles/elements/${entry}`)
    : [];
  for (const sheet of elementSheets) {
    const text = stripComments(readFileSync(join(root, sheet), "utf8"));
    const owners = new Set<string>();
    for (const match of text.matchAll(/\b(?:host|declarations|overlay|tag)\(\s*["']([a-z0-9-]+)["']\s*\)/g)) {
      const comp = elementSpecs.get(match[1]!);
      if (comp) owners.add(comp);
    }
    if (owners.size) stylesheetOwners.set(sheet, owners);
  }
  for (const [sheet, owners] of stylesheetOwners) {
    walkSass(sheet, (file) => {
      for (const comp of owners) record(file, comp);
    });
  }

  // An aggregate entry (such as elements/_index.scss) affects the components
  // whose owned sheets it loads. Record the closure on that entry only, so a
  // change to one of the imported sheets keeps its own narrower scope.
  const stylesheets: string[] = [];
  filesUnder("src/styles", /\.scss$/, stylesheets);
  for (const sheet of stylesheets) {
    if (stylesheetOwners.has(sheet)) continue;
    walkSass(sheet, (file) => {
      for (const comp of stylesheetOwners.get(file) ?? []) record(sheet, comp);
    });
  }

  // Theme sheets emit the tokens read by the Sass color helpers. The
  // runtime theme entry emits the same tokens, and the generator also
  // supplies metadata to the core theme API.
  const themeConsumers = new Set([
    ...(importers.get("src/styles/abstract/_theme.scss") ?? []),
    ...(importers.get("src/core/theme/index.ts") ?? []),
  ]);
  const themeSheets = stylesheets.filter((sheet) => sheet.startsWith("src/styles/themes/"));
  const themeSources: string[] = [];
  filesUnder("src/theme", /\.[jt]sx?$/, themeSources);
  for (const comp of themeConsumers) {
    for (const sheet of themeSheets) record(sheet, comp);
    for (const file of themeSources) record(file, comp);
    walkFrom("src/theme/index.ts", comp);
    if (existsSync(join(root, THEME_GENERATOR))) {
      record(THEME_GENERATOR, comp);
      walkFrom(THEME_GENERATOR, comp);
    }
  }

  // One shared transitive-import walker used to derive theme, ssr, and badge
  // checks directly from what each browser check's script (and its transitive
  // relative imports / quoted fixture scripts inside scripts/) loads.
  const pkgPath = join(root, "package.json");
  const pkgJson = existsSync(pkgPath)
    ? (JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string; scripts?: Record<string, string> })
    : {};
  const pkgScripts = pkgJson.scripts ?? {};
  const pkgPrefix = (pkgJson.name ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const strippedScriptCache = new Map<string, string>();
  const readStripped = (file: string): string => {
    let text = strippedScriptCache.get(file);
    if (text !== undefined) return text;
    text = stripComments(readFileSync(join(root, file), "utf8"));
    strippedScriptCache.set(file, text);
    return text;
  };
  const checkScriptFilesCache = new Map<string, string[]>();
  const scriptFilesOfCheck = (check: string): string[] => {
    const found = checkScriptFilesCache.get(check);
    if (found) return found;
    const command = pkgScripts[check] ?? "";
    const queue = [...command.matchAll(/(?:scripts|browser-checks)\/[a-zA-Z0-9_./-]+\.ts/g)].map((m) => m[0]);
    const seen = new Set<string>();
    const collected: string[] = [];
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      if (!existsSync(join(root, file))) continue;
      collected.push(file);
      if (!file.startsWith("scripts/") && !file.startsWith("browser-checks/")) continue;
      for (const dep of tsDepsOf(file)) {
        if (dep.startsWith("scripts/") || dep.startsWith("browser-checks/")) queue.push(dep);
        else if (!seen.has(dep)) {
          seen.add(dep);
          collected.push(dep);
        }
      }
      const text = readStripped(file);
      for (const match of text.matchAll(/["'`](?:\.?\/)?((?:scripts\/)?(?:fixtures\/|conformance\/)?[a-zA-Z0-9_./-]+\.[jt]sx?)["'`]/g)) {
        const raw = match[1]!;
        const candidates = raw.startsWith("scripts/")
          ? [raw]
          : [posix.normalize(posix.join(posix.dirname(file), raw)), `scripts/${raw}`];
        for (const c of candidates) {
          if (c.startsWith("scripts/") && existsSync(join(root, c))) {
            queue.push(c);
            break;
          }
        }
      }
      for (const match of text.matchAll(/["'`](?:\.?\/)?([a-zA-Z0-9_./-]+\.md)["'`]/g)) {
        const raw = posix.normalize(match[1]!);
        if (!raw.startsWith("..") && existsSync(join(root, raw)) && !seen.has(raw)) {
          seen.add(raw);
          collected.push(raw);
        }
      }
    }
    checkScriptFilesCache.set(check, collected);
    return collected;
  };
  const markdownRunnableCache = new Map<string, string>();
  const readRunnableMarkdown = (file: string): string => {
    let text = markdownRunnableCache.get(file);
    if (text !== undefined) return text;
    try {
      const doc = parseReadmeBlocks(file, readFileSync(join(root, file), "utf8"));
      text = doc.blocks.filter((block) => block.shows !== undefined).map((block) => block.code).join("\n");
    } catch {
      text = "";
    }
    markdownRunnableCache.set(file, text);
    return text;
  };
  const checksLoading = (
    predicate: (file: string, text: string) => boolean,
  ): Set<string> => {
    const matched = new Set<string>();
    for (const check of everyCheck()) {
      for (const file of scriptFilesOfCheck(check)) {
        const text = file.startsWith("scripts/") || file.startsWith("browser-checks/")
          ? readStripped(file)
          : file.endsWith(".md")
            ? readRunnableMarkdown(file)
            : "";
        if (predicate(file, text)) {
          matched.add(check);
          break;
        }
      }
    }
    return matched;
  };
  const recordCheck = (target: string, check: string): void => {
    let mapped = checks.get(target);
    if (!mapped) checks.set(target, (mapped = new Set()));
    mapped.add(check);
  };

  // 1. SSR checks: every browser check whose script (or transitive import)
  // reads src/ssr, dist/ssr, or the package's /ssr subpath, alongside the
  // ssr-* groups.
  const ssrLoadPattern = new RegExp(
    `(?:src/ssr\\b|dist/ssr\\b${pkgPrefix ? `|${pkgPrefix}/ssr\\b` : ""})`,
  );
  const ssrChecks = checksLoading((file, text) => file.startsWith("src/ssr/") || ssrLoadPattern.test(text));
  if (ssrChecks.size) registerBridgeChecks("src/ssr", [...ssrChecks]);

  // 2. Theme checks: every browser check whose script (or transitive import)
  // loads theme Sass, packed theme CSS, built stylesheets compiled from
  // themes (dist/styles.css, dist/styles/), or src/theme/**. Checks using
  // synthetic tokens (such as theme-documents:check) are not matched.
  const themeLoadPattern = new RegExp(
    `(?:src/styles/themes/|dist/themes/|dist/styles\\.css\\b|dist/styles/|@use\\s+["']themes(?:/|["'])|compile\\(\\s*["'\`]themes/|src/theme/|dist/theme\\b|dist/core/theme\\b${pkgPrefix ? `|${pkgPrefix}/themes\\b|${pkgPrefix}/theme\\b|${pkgPrefix}/styles(?:/|\\b)` : ""})`,
  );
  const themeChecks = checksLoading((file, text) => file.startsWith("src/theme/") || themeLoadPattern.test(text));
  for (const check of themeChecks) {
    for (const sheet of themeSheets) recordCheck(sheet, check);
    for (const file of themeSources) recordCheck(file, check);
    if (existsSync(join(root, THEME_GENERATOR))) {
      recordCheck(THEME_GENERATOR, check);
      walkSource([THEME_GENERATOR], (file) => {
        if (isHotPath(file)) recordCheck(file, check);
      });
    }
  }

  const recordComponentCheck = (comp: string, check: string): void => {
    let mapped = componentChecks.get(comp);
    if (!mapped) componentChecks.set(comp, (mapped = new Set()));
    mapped.add(check);
  };

  // 3. No-check-of-its-own components (e.g. badge): build the derived loader
  // set from each entry's name in NO_CHECK_OF_ITS_OWN and apply it both on
  // direct file changes and whenever the component is reached in `touched`.
  let badgeChecks = new Set<string>();
  for (const name of NO_CHECK_OF_ITS_OWN) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const camel = name.replace(/(^|-)([a-z])/g, (_, __, ch: string) => ch.toUpperCase());
    const loadPattern = new RegExp(
      `(?:components/${escaped}\\b|elements/${escaped}\\b|styles/${escaped}\\b${pkgPrefix ? `|${pkgPrefix}/components/${escaped}\\b|${pkgPrefix}/elements/${escaped}\\b` : ""}|\\bcreate${camel}\\b|<m-${escaped}\\b|["'\`]m-${escaped}["'\`]|conformance/${escaped}\\.ts)`,
    );
    const derived = checksLoading(
      (file, text) =>
        file.startsWith(`src/components/${name}/`) ||
        file === `src/elements/${name}.ts` ||
        loadPattern.test(text),
    );
    if (name === "badge") badgeChecks = derived;
    const compFiles: string[] = [];
    filesUnder(`src/components/${name}`, /\.[jt]sx?$/, compFiles);
    for (const extra of [`src/elements/${name}.ts`, `src/styles/components/_${name}.scss`, `src/styles/elements/_${name}.scss`]) {
      if (existsSync(join(root, extra))) compFiles.push(extra);
    }
    for (const check of derived) {
      for (const file of compFiles) recordCheck(file, check);
      recordComponentCheck(name, check);
    }
  }

  // 4. Conformance matrix coverage: every component with a module under
  // scripts/conformance/ (from scripts/conformance/entries.ts) runs
  // matrix:check whenever that component is reached in a patch closure.
  for (const [entryName, moduleName] of conformanceEntries) {
    let comp: string | undefined = components.has(entryName)
      ? entryName
      : components.has(moduleName)
        ? moduleName
        : components.has(`${entryName}s`)
          ? `${entryName}s`
          : undefined;
    if (!comp) {
      const modPath = `scripts/conformance/${moduleName}.ts`;
      if (existsSync(join(root, modPath))) {
        const text = readStripped(modPath);
        const pathMatch = text.match(/(?:src|dist)\/components\/([a-z0-9-]+)\//);
        if (pathMatch && components.has(pathMatch[1]!)) comp = pathMatch[1]!;
        if (!comp) {
          for (const tagMatch of text.matchAll(/(?<![a-z0-9_-])m-([a-z0-9-]+)/g)) {
            const byTag = elements.byTag.get(`m-${tagMatch[1]!}`);
            if (byTag) {
              comp = byTag;
              break;
            }
          }
        }
        if (!comp) {
          const classMatch = text.match(/\.mtrl-([a-z0-9-]+)/);
          if (classMatch && components.has(classMatch[1]!)) comp = classMatch[1]!;
        }
      }
    }
    if (comp) {
      recordComponentCheck(comp, CONFORMANCE);
      recordComponentCheck(comp, "matrix:variants:check");
    }
  }

  return { components: importers, checks, componentChecks, derived: { theme: themeChecks, ssr: ssrChecks, badge: badgeChecks } };
};

// `bun scripts/ci-checks.ts select`: reads the changed files from the file
// named by CI_CHANGED_FILES (one per line; unset or missing when the run is
// not a pull request's), CI_EVENT_NAME and CI_REF, the labels from CI_LABELS
// (space separated), CI_RUN_ALL, CI_FAST_TIER and CI_BASE_REF, and writes to
// GITHUB_OUTPUT: `full`, `forced` (the label asked for every job), `browser`
// (whether any browser check runs) and `browser_matrix`.
if (import.meta.main && process.argv[2] === "select") {
  const list = process.env.CI_CHANGED_FILES;
  const files = list && existsSync(list) ? readFileSync(list, "utf8").split("\n").filter(Boolean) : undefined;
  const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
  const components = await componentFolders();
  const elements = await elementIndex(components);
  const releaseTypeEnv = process.env.CI_RELEASE_TYPE;
  const releaseType = releaseTypeEnv === "minor" || releaseTypeEnv === "patch" || releaseTypeEnv === "docs" ? releaseTypeEnv : undefined;
  const labels = (process.env.CI_LABELS ?? "").split(/\s+/).filter(Boolean);
  const event = process.env.CI_EVENT_NAME || undefined;
  const runAll = process.env.CI_RUN_ALL === "true";
  const fastTier = process.env.CI_FAST_TIER === "1";
  const imports = await componentImports(components);
  const exercises = await checkExercises(scripts, components, elements);
  const result = select({
    files,
    event,
    ref: process.env.CI_REF || undefined,
    labels,
    runAll,
    fastTier,
    base: process.env.CI_BASE_REF || undefined,
    releaseType,
    packageJsonVersionOnly: process.env.CI_PACKAGE_JSON_VERSION_ONLY === "true",
    hotPathImporters: releaseType === "patch" ? collectHotPathImporters(".", components, elements) : undefined,
    components,
    scripts,
    imports,
    elements,
    exercises,
  });
  // Machine mode: exactly one line, the picks the human output names, sorted
  // and unique. TeamCLI reads it, and refuses an empty list, so a diff that
  // picks no browser check prints the static baseline instead. When verified
  // comparison refs (`CI_BASE_SHA` and `CI_HEAD_SHA`) are provided, also emit
  // `commands` with the exact canonical prefixed commands from `ci-check-plan`.
  if (process.argv.includes("--json")) {
    const selected = selectionPicks(result);
    const picks = selected.length ? selected : [...NO_BROWSER_BASELINE];
    const baseSha = process.env.CI_BASE_SHA?.trim();
    const headSha = process.env.CI_HEAD_SHA?.trim();
    if (baseSha && headSha) {
      const { formatPlanCommands } = await import("./ci-check-plan");
      const commands = formatPlanCommands(picks, {
        base: baseSha,
        branch: process.env.CI_BASE_REF?.trim() || "next",
        head: headSha,
      });
      console.log(JSON.stringify({ picks, commands }));
    } else {
      console.log(JSON.stringify({ picks }));
    }
  } else {
    console.log(result.reason);
    for (const group of result.matrix) console.log(`  ${group.group} [${group.browsers}]: ${group.checks.join(" ")}`);
  }
  // The workflow's matrix wants each group's checks as one string, and `args` always present.
  const matrix = browserShards(result.matrix).map(({ group, browsers, groups }) => ({ group, browsers, groups: JSON.stringify(groups) }));
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `full=${result.full}\nforced=${result.forced}\nbrowser=${matrix.length > 0}\nbrowser_matrix=${JSON.stringify(matrix)}\n`);
  }
}
