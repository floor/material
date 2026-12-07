import type { ComponentTables } from "../token-tables";

/**
 * The side sheet fixture renders the docked sheet at the start and end edges,
 * with the close button carrying the focus ring and the state layer. The
 * catalogue keeps the family in the token (`md.comp.sheet.side.…`, set `side`),
 * so until the generator strips the family segment every token here is manual.
 */
const tables: ComponentTables = {
  parts: {
    container: "surface",
    "label-text": "title",
    icon: "icon",
    "state-layer": "layer",
    "focus-visible.container": "close",
    "focus-visible.state-layer": "layer",
  },
  cases: [
    { match: { variant: "modal", state: "focus-visible" }, fixtureCase: "modal/focus/light" },
    { match: { variant: "modal", state: "hover" }, fixtureCase: "modal/hover/light" },
    { match: { variant: "modal", state: "pressed" }, fixtureCase: "modal/pressed/light" },
    { match: { variant: "modal", state: "rest" }, fixtureCase: "modal/ltr/end/light" },
    { match: { variant: "standard", state: "rest" }, fixtureCase: "standard/ltr/end/light" },
    { match: { state: "rest" }, fixtureCase: "standard/ltr/end/light" },
  ],
  manual: [
    { suffix: "docked.headline.type", reason: "The shared table has no headline type rule; the headline title's type is not bound by the fixture yet." },
    { suffix: "docked.headline.font", reason: "The shared table has no headline type rule; the headline title's type is not bound by the fixture yet." },
    { suffix: "docked.headline.weight", reason: "The shared table has no headline type rule; the headline title's type is not bound by the fixture yet." },
    { suffix: "docked.headline.size", reason: "The shared table has no headline type rule; the headline title's type is not bound by the fixture yet." },
    { suffix: "docked.headline.line-height", reason: "The shared table has no headline type rule; the headline title's type is not bound by the fixture yet." },
    { suffix: "docked.headline.tracking", reason: "The shared table has no headline type rule; the headline title's type is not bound by the fixture yet." },
    { suffix: "docked.headline.color", reason: "The shared table has no headline colour rule; the headline title's tone is read through the label-text part." },
    { suffix: "docked.action", reason: "The action-row paint is delegated to the buttons; the sheet exposes no action-part token probe." },
    { suffix: "docked.divider.color", reason: "The divider is not rendered by the fixture's sheet." },
  ],
};

export default tables;
