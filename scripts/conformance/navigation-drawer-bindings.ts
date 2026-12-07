import type { Aspect, Probe, RowSpec } from "./matrix-types";

// The navigation drawer's CSS-measurable tokens, bound against M3's own
// navigation drawer token table (the "Navigation drawers (baseline)" set on
// the navigation-drawer specs page, read 2026-12-07; every row's M3 token name
// is cited in conformance/spec-values.json) and against the Compose
// NavigationDrawerTokens file at the conformance pin. The focus indicator's
// thickness and inner offset state M3 system tokens with no per-component
// Compose symbol, so those rows keep an M3-only reference.

type DrawerRow = [
  key: string, property: string, aspect: Aspect, fixture: string,
  probe: Probe, token?: string, variant?: string,
];
const css = (part: string, style: string): Probe => ({ part, style });
const width = (part: string): Probe => ({ part, box: "width" });
const height = (part: string): Probe => ({ part, box: "height" });
const colour = (part: string): Probe => css(part, "backgroundColor");
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const elevation = (part: string): Probe => ({ part, read: "elevation" });
const gap = (part: string, relativeTo: string, edge: "bottom"): Probe => ({ part, gap: edge, relativeTo });
const sideInsets = (part: string, relativeTo: string): Probe => ({ part, sideInsets: relativeTo });

const selected = (state: string) => `standard/light/ltr/selected/${state}/0`;
const unselected = (state: string) => `standard/light/ltr/unselected/${state}/0`;
const modalSelected = (state: string) => `modal/light/ltr/selected/${state}/0`;

const rows: DrawerRow[] = [
  // Placement and the geometry rows the matrix already published.
  ["divider-side-inset/standard/rest", "Divider side insets", "spacing", selected("rest"), sideInsets("divider", "container")],
  ["divider-top-space/standard/rest", "Gap before divider", "spacing", selected("rest"), gap("second", "divider", "bottom")],
  ["divider-side-inset/modal/rest", "Divider side insets", "spacing", modalSelected("rest"), sideInsets("divider", "container")],
  ["divider-top-space/modal/rest", "Gap before divider", "spacing", modalSelected("rest"), gap("second", "divider", "bottom")],
  ["indicator-width/standard/selected", "Standard selected pill width", "size", selected("rest"), width("indicator"),
    "NavigationDrawerTokens.ActiveIndicatorWidth", "standard"],
  ["label-weight/standard/selected", "Selected label weight", "typography", selected("rest"), css("label", "fontWeight"),
    "NavigationDrawerTokens.LabelTextFont", "standard, selected"],
  ["container-width/modal", "Container width", "size", modalSelected("rest"), width("container"),
    "NavigationDrawerTokens.ContainerWidth", "modal"],
  ["indicator-height", "Indicator height", "size", modalSelected("rest"), height("indicator"),
    "NavigationDrawerTokens.ActiveIndicatorHeight"],
  ["indicator-width", "Indicator width", "size", modalSelected("rest"), width("indicator"),
    "NavigationDrawerTokens.ActiveIndicatorWidth"],
  ["indicator-colour", "Indicator tone", "colour", modalSelected("rest"), colour("indicatorFill"),
    "NavigationDrawerTokens.ActiveIndicatorColor"],

  // Container: the modal tone and elevation, the standard tone and elevation.
  ["container-colour/modal", "Modal container tone", "colour", modalSelected("rest"), colour("container"),
    "NavigationDrawerTokens.ModalContainerColor", "modal"],
  ["container-elevation/modal", "Modal container elevation", "elevation", modalSelected("rest"), elevation("container"),
    "NavigationDrawerTokens.ModalContainerElevation", "modal"],
  ["container-colour/standard", "Standard container tone", "colour", selected("rest"), colour("container"),
    "NavigationDrawerTokens.StandardContainerColor", "standard"],
  ["container-elevation/standard", "Standard container elevation", "elevation", selected("rest"), elevation("container"),
    "NavigationDrawerTokens.StandardContainerElevation", "standard"],

  // Active and inactive item paint, one row per interaction state.
  ["icon-colour/active/rest", "Active icon tone", "colour", selected("rest"), css("icon", "color"),
    "NavigationDrawerTokens.ActiveIconColor", "active, rest"],
  ["label-colour/active/rest", "Active label tone", "colour", selected("rest"), css("label", "color"),
    "NavigationDrawerTokens.ActiveLabelTextColor", "active, rest"],
  ["icon-colour/active/hover", "Active icon tone", "colour", selected("hover"), css("icon", "color"),
    "NavigationDrawerTokens.ActiveHoverIconColor", "active, hover"],
  ["label-colour/active/hover", "Active label tone", "colour", selected("hover"), css("label", "color"),
    "NavigationDrawerTokens.ActiveHoverLabelTextColor", "active, hover"],
  ["icon-colour/active/focus", "Active icon tone", "colour", selected("focus"), css("icon", "color"),
    "NavigationDrawerTokens.ActiveFocusIconColor", "active, focus"],
  ["label-colour/active/focus", "Active label tone", "colour", selected("focus"), css("label", "color"),
    "NavigationDrawerTokens.ActiveFocusLabelTextColor", "active, focus"],
  ["icon-colour/active/pressed", "Active icon tone", "colour", selected("pressed"), css("icon", "color"),
    "NavigationDrawerTokens.ActivePressedIconColor", "active, pressed"],
  ["label-colour/active/pressed", "Active label tone", "colour", selected("pressed"), css("label", "color"),
    "NavigationDrawerTokens.ActivePressedLabelTextColor", "active, pressed"],
  ["icon-colour/inactive/rest", "Inactive icon tone", "colour", unselected("rest"), css("icon", "color"),
    "NavigationDrawerTokens.InactiveIconColor", "inactive, rest"],
  ["label-colour/inactive/rest", "Inactive label tone", "colour", unselected("rest"), css("label", "color"),
    "NavigationDrawerTokens.InactiveLabelTextColor", "inactive, rest"],
  ["icon-colour/inactive/hover", "Inactive icon tone", "colour", unselected("hover"), css("icon", "color"),
    "NavigationDrawerTokens.InactiveHoverIconColor", "inactive, hover"],
  ["label-colour/inactive/hover", "Inactive label tone", "colour", unselected("hover"), css("label", "color"),
    "NavigationDrawerTokens.InactiveHoverLabelTextColor", "inactive, hover"],
  ["icon-colour/inactive/focus", "Inactive icon tone", "colour", unselected("focus"), css("icon", "color"),
    "NavigationDrawerTokens.InactiveFocusIconColor", "inactive, focus"],
  ["label-colour/inactive/focus", "Inactive label tone", "colour", unselected("focus"), css("label", "color"),
    "NavigationDrawerTokens.InactiveFocusLabelTextColor", "inactive, focus"],
  ["icon-colour/inactive/pressed", "Inactive icon tone", "colour", unselected("pressed"), css("icon", "color"),
    "NavigationDrawerTokens.InactivePressedIconColor", "inactive, pressed"],
  ["label-colour/inactive/pressed", "Inactive label tone", "colour", unselected("pressed"), css("label", "color"),
    "NavigationDrawerTokens.InactivePressedLabelTextColor", "inactive, pressed"],

  // Headline, badge and icon geometry.
  ["headline-colour", "Headline tone", "colour", selected("rest"), css("headline", "color"),
    "NavigationDrawerTokens.HeadlineColor"],
  // Title Small and Label Large share their metrics, so the type role is not
  // unique; measure the size and the weight apart.
  ["headline-size", "Headline type size", "size", selected("rest"), css("headline", "fontSize"), undefined, "selected"],
  ["headline-weight", "Headline type weight", "typography", selected("rest"), css("headline", "fontWeight"),
    "NavigationDrawerTokens.HeadlineFont", "selected"],
  ["badge-colour", "Large badge label tone", "colour", selected("rest"), css("badge", "color"),
    "NavigationDrawerTokens.LargeBadgeLabelColor"],
  ["badge-size", "Large badge label size", "size", selected("rest"), css("badge", "fontSize"), undefined, "selected"],
  ["badge-weight", "Large badge label weight", "typography", selected("rest"), css("badge", "fontWeight"),
    "NavigationDrawerTokens.LargeBadgeLabelFont", "selected"],
  ["indicator-shape", "Indicator shape", "shape", selected("rest"), corner("indicator"),
    "NavigationDrawerTokens.ActiveIndicatorShape"],
  ["icon-size", "Icon size", "size", selected("rest"), width("icon"),
    "NavigationDrawerTokens.IconSize"],

  // The focus indicator on the item: colour through Compose, thickness and
  // inner offset from M3's system tokens.
  ["focus-indicator-colour", "Focus indicator tone", "colour", unselected("focus"), css("item", "outlineColor"),
    "NavigationDrawerTokens.FocusIndicatorColor", "focus"],
  ["focus-indicator-thickness", "Focus indicator thickness", "focus", unselected("focus"), css("item", "outlineWidth"), undefined, "focus"],
  ["focus-indicator-offset", "Focus indicator inner offset", "focus", unselected("focus"), css("item", "outlineOffset"), undefined, "focus"],
];

export const navigationDrawerCoverageSpecs: RowSpec[] = rows.map(([key, property, aspect, fixture, probe, token, variant]) =>
  [key, property, aspect, fixture, probe, token, variant]);
