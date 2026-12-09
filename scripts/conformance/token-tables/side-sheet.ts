import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: {
    container: "surface",
    "label-text": "title", headline: "title",
    icon: "icon",
    "state-layer": "layer",
    "focus-visible.container": "close",
    "focus-visible.state-layer": "layer",
  },
  cases: [
    { match: { state: "focus-visible" }, fixtureCase: "modal/focus/light" },
    { match: { variant: "modal", state: "focus-visible" }, fixtureCase: "modal/focus/light" },
    { match: { variant: "modal", state: "hover" }, fixtureCase: "modal/hover/light" },
    { match: { variant: "modal", state: "pressed" }, fixtureCase: "modal/pressed/light" },
    { match: { variant: "modal", state: "rest" }, fixtureCase: "modal/ltr/end/light" },
    { match: { variant: "standard", state: "rest" }, fixtureCase: "standard/ltr/end/light" },
    { match: { state: "rest" }, fixtureCase: "standard/ltr/end/light" },
  ],
  manual: [
    { suffix: "detached.container.shape", reason: "The detached fixture does not mount a detached surface. Its painted geometry is still docked." },
    { suffix: "docked.headline.type", reason: "The composite type has no pinned comparison value. Its individual metrics are measurable." },
    { suffix: "docked.divider.color", reason: "The docked sheet does not paint a divider. The fixture declares that gap and has no binding row." },
  ],
};

export default tables;
