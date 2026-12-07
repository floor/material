// src: navigation-drawer M3 token table (dsdb carbon 2026-12-01_23-50-07, read 2026-12-07).
// Each row maps to its md.comp token, named in the trailing comment; values and
// citations live in conformance/spec-values.json. State opacities read the painted
// alpha channel; single-style probes over roles that share metrics are left unbound.
import type { Probe, RowSpec } from "./matrix-types";

const css = (part: string, style: string): Probe => ({ part, style });
const width = (part: string): Probe => ({ part, box: "width" });
const colour = (part: string): Probe => css(part, "backgroundColor");
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const elevation = (part: string): Probe => ({ part, read: "elevation" });
const outline = (part: string): Probe => ({ part, outline: true });
const paintedOpacity = (part: string, paint: string): Probe => ({ part, read: "opacity", paint });

export const navigationDrawerCoverageSpecs: RowSpec[] = [
  ["indicator-corner", "Active indicator corner radius", "shape", "modal/light/ltr/selected/rest/0", corner("indicator"), undefined, "modal"], // md.comp.navigation-drawer.active-indicator.shape
  ["modal-container-colour", "Modal container tone", "colour", "modal/light/ltr/selected/rest/0", colour("container"), undefined, "modal"], // md.comp.navigation-drawer.modal.container.color
  ["modal-container-elevation", "Modal container elevation", "elevation", "modal/light/ltr/selected/rest/0", elevation("container"), undefined, "modal"], // md.comp.navigation-drawer.modal.container.elevation
  ["modal-container-corner", "Modal container end corner", "shape", "modal/light/ltr/selected/rest/0", css("container", "borderTopRightRadius"), undefined, "modal"], // md.comp.navigation-drawer.container.shape
  ["standard-container-colour", "Standard container tone", "colour", "standard/light/ltr/selected/rest/0", colour("container"), undefined, "standard"], // md.comp.navigation-drawer.standard.container.color
  ["standard-container-elevation", "Standard container elevation", "elevation", "standard/light/ltr/selected/rest/0", elevation("container"), undefined, "standard"], // md.comp.navigation-drawer.standard.container.elevation
  ["standard-container-corner", "Standard container end corner", "shape", "standard/light/ltr/selected/rest/0", css("container", "borderTopRightRadius"), undefined, "standard"], // md.comp.navigation-drawer.container.shape
  ["headline-colour", "Headline tone", "colour", "modal/light/ltr/selected/rest/0", css("headline", "color")], // md.comp.navigation-drawer.headline.color
  ["headline-weight", "Headline weight", "typography", "modal/light/ltr/selected/rest/0", css("headline", "fontWeight")], // md.comp.navigation-drawer.headline.weight
  ["icon-size", "Item icon size", "size", "modal/light/ltr/selected/rest/0", width("icon"), "NavigationDrawerTokens.IconSize"], // md.comp.navigation-drawer.icon.size
  ["active-icon-colour", "Active item icon tone", "colour", "modal/light/ltr/selected/rest/0", css("icon", "color")], // md.comp.navigation-drawer.active.icon.color
  ["active-label-colour", "Active item label tone", "colour", "modal/light/ltr/selected/rest/0", css("label", "color")], // md.comp.navigation-drawer.active.label-text.color
  ["inactive-icon-colour", "Inactive item icon tone", "colour", "modal/light/ltr/unselected/rest/0", css("icon", "color")], // md.comp.navigation-drawer.inactive.icon.color
  ["inactive-label-colour", "Inactive item label tone", "colour", "modal/light/ltr/unselected/rest/0", css("label", "color")], // md.comp.navigation-drawer.inactive.label-text.color
  ["inactive-label-weight", "Inactive item label weight", "typography", "modal/light/ltr/unselected/rest/0", css("label", "fontWeight")], // md.comp.navigation-drawer.label-text.weight
  ["badge-label-colour", "Badge label tone", "colour", "modal/light/ltr/selected/rest/0", css("badge", "color")], // md.comp.navigation-drawer.large-badge-label.color
  ["badge-label-weight", "Badge label weight", "typography", "modal/light/ltr/selected/rest/0", css("badge", "fontWeight")], // md.comp.navigation-drawer.large-badge-label.weight
  ["active-hover-layer-colour", "Active hover state layer tone", "colour", "modal/light/ltr/selected/hover/0", colour("layer")], // md.comp.navigation-drawer.active.hover.state-layer.color
  ["active-pressed-layer-colour", "Active pressed state layer tone", "colour", "modal/light/ltr/selected/pressed/0", colour("ripple")], // md.comp.navigation-drawer.active.pressed.state-layer.color
  ["active-hover-layer-opacity", "Active hover state layer opacity", "colour", "modal/light/ltr/selected/hover/0", paintedOpacity("layer", "backgroundColor")], // md.comp.navigation-drawer.hover.state-layer.opacity
  ["active-pressed-layer-opacity", "Active pressed state layer opacity", "colour", "modal/light/ltr/selected/pressed/0", paintedOpacity("ripple", "backgroundColor")], // md.comp.navigation-drawer.pressed.state-layer.opacity
  ["inactive-hover-layer-colour", "Inactive hover state layer tone", "colour", "modal/light/ltr/unselected/hover/0", colour("layer")], // md.comp.navigation-drawer.inactive.hover.state-layer.color
  ["inactive-pressed-layer-colour", "Inactive pressed state layer tone", "colour", "modal/light/ltr/unselected/pressed/0", colour("ripple")], // md.comp.navigation-drawer.inactive.pressed.state-layer.color
  ["inactive-hover-label-colour", "Inactive hover label tone", "colour", "modal/light/ltr/unselected/hover/0", css("label", "color")], // md.comp.navigation-drawer.inactive.hover.label-text.color
  ["inactive-pressed-label-colour", "Inactive pressed label tone", "colour", "modal/light/ltr/unselected/pressed/0", css("label", "color")], // md.comp.navigation-drawer.inactive.pressed.label-text.color
  ["inactive-hover-icon-colour", "Inactive hover icon tone", "colour", "modal/light/ltr/unselected/hover/0", css("icon", "color")], // md.comp.navigation-drawer.inactive.hover.icon.color
  ["inactive-pressed-icon-colour", "Inactive pressed icon tone", "colour", "modal/light/ltr/unselected/pressed/0", css("icon", "color")], // md.comp.navigation-drawer.inactive.pressed.icon.color
  ["focus-indicator-colour", "Focus indicator tone", "focus", "modal/light/ltr/selected/focus/0", outline("item")], // md.comp.navigation-drawer.focus.indicator.color
];
