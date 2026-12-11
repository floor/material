import type { ComponentTables } from "../token-tables";

/**
 * Segmented button. Fill and outline are painted on each segment's `::before`
 * ("paint"); the state layer is its `::after`; the focus ring is drawn on the
 * segment itself. The shared rest cases name the selected and unselected parts
 * separately (first/middle, selected label/label), so a token whose only
 * difference is the toggle cannot be placed at rest; it is listed as manual.
 */
const tables: ComponentTables = {
  parts: {
    container: "paint",
    "rest.container": "middle paint",
    "focus-visible.container": "segment",
    "label-text": "label",
    // The measured type metrics follow the selected label, the state the M3
    // specs publish them in (m3.material.io/components/segmented-buttons/specs,
    // read 2026-12-10).
    "label-text.font": "selected label",
    "label-text.line-height": "selected label",
    "label-text.size": "selected label",
    "label-text.tracking": "selected label",
    "label-text.weight": "selected label",
    icon: "icon",
    "rest.icon": "icon",
    "state-layer": "state layer",
    "hover.state-layer": "state layer",
    "focus.state-layer": "state layer",
    "pressed.state-layer": "state layer",
    "disabled.state-layer": "state layer",
  },
  cases: [
    { match: { state: "hover", toggle: "selected" }, fixtureCase: "single/hover (selected)" },
    { match: { state: "hover", toggle: "unselected" }, fixtureCase: "single/hover (unselected)" },
    { match: { state: "focus-visible", toggle: "selected" }, fixtureCase: "single/focus (selected)" },
    { match: { state: "focus-visible", toggle: "unselected" }, fixtureCase: "single/focus (unselected)" },
    { match: { state: "pressed", toggle: "selected" }, fixtureCase: "single/pressed (selected)" },
    { match: { state: "pressed", toggle: "unselected" }, fixtureCase: "single/pressed (unselected)" },
    { match: { state: "disabled", toggle: "selected" }, fixtureCase: "single/disabled (selected)" },
    { match: { state: "disabled", toggle: "unselected" }, fixtureCase: "single/disabled (unselected)" },
    { match: { state: "hover" }, fixtureCase: "single/hover (selected)" },
    { match: { state: "focus-visible" }, fixtureCase: "single/focus (selected)" },
    { match: { state: "pressed" }, fixtureCase: "single/pressed (selected)" },
    { match: { state: "disabled" }, fixtureCase: "single/disabled (selected)" },
    { match: { state: "rest", group: "with-icon", toggle: "unselected" }, fixtureCase: "single/icons" },
    // The five computed type properties are read from the selected label of
    // the single-select rest fixture.
    { match: { state: "rest" }, fixtureCase: "single/rest",
      onlyProperties: ["label-text.font", "label-text.line-height", "label-text.size", "label-text.tracking", "label-text.weight"] },
    { match: { state: "rest", toggle: "unselected" }, fixtureCase: "single/rest" },
    { match: { state: "rest", group: "with-icon" }, fixtureCase: "single/icons" },
    { match: { state: "rest" }, fixtureCase: "single/rest" },
  ],
  approved: {
    "md.comp.outlined-segmented-button.shape": "segmented-button/corner",
    "md.comp.outlined-segmented-button.container.height": "segmented-button/container-height",
    "md.comp.outlined-segmented-button.outline.width": "segmented-button/outline-width",
    "md.comp.outlined-segmented-button.outline.color": "segmented-button/outline-colour",
    "md.comp.outlined-segmented-button.with-icon.icon.size": "segmented-button/icon-size",
    "md.comp.outlined-segmented-button.selected.with-icon.icon.color": "segmented-button/selected-icon-colour",
    "md.comp.outlined-segmented-button.selected.container.color": "segmented-button/selected-container-colour/single",
    "md.comp.outlined-segmented-button.selected.label-text.color": "segmented-button/selected-label-colour",
    "md.comp.outlined-segmented-button.unselected.label-text.color": "segmented-button/unselected-label-colour",
  },
  manual: [
    { suffix: "md.comp.outlined-segmented-button.selected.container.color", reason: "approved segmented-button/selected-container-colour/single reads the selected fill; the shared rest cases name the selected and unselected paints separately" },
    { suffix: "md.comp.outlined-segmented-button.selected.label-text.color", reason: "approved segmented-button/selected-label-colour reads the selected label; the shared rest cases name the selected and unselected labels separately" },
  ],
};

export default tables;
