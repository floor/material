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
    "rest.label-text": "label",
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
    { match: { state: "rest", toggle: "unselected" }, fixtureCase: "single/rest" },
    { match: { state: "rest", group: "with-icon" }, fixtureCase: "single/icons" },
    { match: { state: "rest" }, fixtureCase: "single/rest" },
  ],
  approved: {
    "md.comp.outlined-segmented-button.container.height": "segmented-button/container-height",
    "md.comp.outlined-segmented-button.outline.width": "segmented-button/outline-width",
    "md.comp.outlined-segmented-button.outline.color": "segmented-button/outline-colour",
    "md.comp.outlined-segmented-button.with-icon.icon.size": "segmented-button/icon-size",
    "md.comp.outlined-segmented-button.selected.container.color": "segmented-button/selected-container-colour/single",
    "md.comp.outlined-segmented-button.selected.label-text.color": "segmented-button/selected-label-colour",
    "md.comp.outlined-segmented-button.unselected.label-text.color": "segmented-button/unselected-label-colour",
  },
  manual: [
    { suffix: "md.comp.outlined-segmented-button.shape", reason: "approved segmented-button/corner reads the one-segment case; a middle rest segment carries square inner corners" },
    { suffix: "md.comp.outlined-segmented-button.selected.container.color", reason: "approved segmented-button/selected-container-colour/single reads the selected fill; the shared rest cases name the selected and unselected paints separately" },
    { suffix: "md.comp.outlined-segmented-button.selected.label-text.color", reason: "approved segmented-button/selected-label-colour reads the selected label; the shared rest cases name the selected and unselected labels separately" },
    { suffix: "md.comp.outlined-segmented-button.selected.with-icon.icon.color", reason: "the shared rest cases name the selected and unselected icons distinctly; the part lookup cannot qualify by toggle" },
  ],
};

export default tables;
