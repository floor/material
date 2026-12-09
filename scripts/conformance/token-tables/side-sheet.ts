import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: {
    container: "surface",
    "label-text": "title", headline: "title",
    icon: "icon",
    "state-layer": "layer",
    "focus-visible.container": "close",
    "focus-visible.state-layer": "layer",
    action: "action",
    "action.label-text": "action",
    "action.state-layer": "action.state-layer",
    "pressed.action.state-layer": "action.state-layer",
    "action.focus-visible.state-layer": "action.state-layer",
  },
  cases: [
    { match: { variant: "modal", state: "focus-visible" }, fixtureCase: "modal/focus/light" },
    { match: { variant: "modal", state: "hover" }, fixtureCase: "modal/hover/light" },
    { match: { variant: "modal", state: "pressed" }, fixtureCase: "modal/pressed/light" },
    { match: { variant: "modal", state: "rest" }, fixtureCase: "modal/ltr/end/light" },
    { match: { variant: "standard", state: "rest" }, fixtureCase: "standard/ltr/end/light" },
    { match: { state: "hover" }, fixtureCase: "standard/probe/action/hover" },
    { match: { state: "focus-visible" }, properties: ["action.label-text.color", "action.state-layer.opacity", "action.state-layer.color"], fixtureCase: "standard/probe/action/focus" },
    { match: { state: "focus-visible" }, fixtureCase: "modal/focus/light" },
    { match: { state: "pressed" }, fixtureCase: "standard/probe/action/pressed" },
    { match: { state: "rest" }, fixtureCase: "standard/ltr/end/light" },
  ],
  approved: {
    "md.comp.sheet.side.docked.divider.color": "side-sheet/m3/sheet/side/docked/divider/color",
  },
  manual: [
    { suffix: "detached.container.shape", reason: "The detached fixture does not mount a detached surface. Its painted geometry is still docked." },
    { suffix: "docked.headline.type", reason: "The composite type has no pinned comparison value. Its individual metrics are measurable." },
  ],
};

export default tables;
