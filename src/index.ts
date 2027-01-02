// src/index.ts
/**
 * Main mtrl library exports
 *
 * The root is the components and the few helpers an app configures them with.
 * The rest of core is at its subpath (`material/core/compose`, `material/core/dom`, ...):
 * material 3.0.0 removed it from the root, and scripts/fixtures/root-exports.md
 * says where each name went. The list is pinned by scripts/fixtures/root-exports.json:
 * `bun run root-exports:update`.
 *
 * @packageDocumentation
 */

export * from "./components";
export { createScaffold } from "./components/scaffold";
export type {
  LayoutBreakpoint,
  LayoutDefinition,
  LayoutInput,
  LayoutPaneAdapt,
  LayoutPaneDefinition,
  LayoutPaneWidth,
  LayoutShows,
  PresetLayoutDefinition,
  ScaffoldComponent,
  ScaffoldConfig,
  ScaffoldEvents,
  ScaffoldLayout,
  ScaffoldMargins,
  ScaffoldPane,
  ScaffoldPaneBarEdge,
  ScaffoldPaneBarSlot,
  ScaffoldPaneRequest,
  ScaffoldPaneResizeDetail,
  ScaffoldRegion,
  ScaffoldResizeMode,
  ScaffoldResizeToggle,
  ScaffoldRulers,
  ScaffoldSize,
  ScaffoldSnapAnchor,
} from "./components/scaffold";

// The public root beyond the components
export { setComponentDefaults, getComponentDefaults, setGlobalDefaults, clearGlobalDefaults, setIcons, getIcon, EXPAND_MORE_ICON, schemeToTokens, THEME_ROLES, configureHTML, setPrefix, getPrefix } from "./core";
export type { ThemeRole, SchemeRoles, SchemeToTokensOptions, ThemeTokens, ComponentConfigMap, HTMLPolicy, HTMLInput, TrustedHTMLLike, IconName, IconOverrides } from "./core";

// NOTE: Constants are no longer exported from the main entry point
// to enable proper tree-shaking. Import constants directly from
// component paths:
//
//   import { BUTTON_VARIANTS } from 'material/components/button/constants'
//
// The constants subpath is the one place every component's constants are
// exported from: most component indexes do not re-export them.
