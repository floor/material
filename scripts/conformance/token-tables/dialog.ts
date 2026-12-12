import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: {
    container: "dialog", headline: "title", subhead: "subhead", "supporting-text": "body",
    // These M3 subhead metrics refer to the basic dialog's HeadlineSmall
    // heading; the optional BodyMedium paragraph below it is not the subhead.
    "subhead.size": "title", "subhead.line-height": "title", "subhead.tracking": "title",
    action: "action", divider: "divider",
    "action.state-layer": "action.state-layer",
    "pressed.action.state-layer": "action.state-layer",
    header: "header", "header.headline": "title", "header.icon": "closeIcon",
    "action-bar": "footer", "action-bar.label-text": "action",
    "action-bar.state-layer": "action-bar.state-layer",
    "pressed.action-bar.state-layer": "action-bar.state-layer",
  },
  cases: [
    { match: { variant: "basic" }, fixtureCase: "900/medium/light/basic-geometry" },
    { match: { variant: "basic", scope: "with-subtitle" }, fixtureCase: "900/medium/light/subhead" },
    { match: { variant: "basic", scope: "with-divider" }, fixtureCase: "900/medium/light/rest" },
    { match: { variant: "basic", state: "hover" }, fixtureCase: "900/medium/light/hover" },
    { match: { variant: "basic", state: "focus-visible" }, fixtureCase: "900/medium/light/focus" },
    { match: { variant: "basic", state: "pressed" }, fixtureCase: "900/medium/light/pressed" },
    { match: { variant: "fullscreen" }, fixtureCase: "360/fullscreen/light/header" },
    { match: { variant: "fullscreen", scope: "with-divider" }, fixtureCase: "360/fullscreen/light/rest" },
    { match: { variant: "fullscreen", state: "hover" }, fixtureCase: "360/fullscreen/light/hover" },
    { match: { variant: "fullscreen", state: "focus-visible" }, fixtureCase: "360/fullscreen/light/focus" },
    { match: { variant: "fullscreen", state: "pressed" }, fixtureCase: "360/fullscreen/light/pressed" },
  ],
  approved: {
    "md.comp.dialog.container.color": "dialog/colour/basic",
    "md.comp.dialog.container.shape": "dialog/corner/basic",
    "md.comp.dialog.headline.color": "dialog/headline-colour/basic",
    "md.comp.dialog.supporting-text.tracking": "dialog/body-tracking/basic",
    "md.comp.dialog.with-divider.divider.height": "dialog/divider-height/basic",
    "md.comp.full-screen-dialog.header.icon.color": "dialog/close-icon-colour/full-screen/rest",
  },
  manual: [
    { suffix: "type", reason: "The pinned composite type has no comparison value. Its individual typography metrics remain distinct tokens." },
    { suffix: "with-icon.icon.color", reason: "The basic dialog fixture does not mount a leading icon." },
    { suffix: "with-icon.icon.size", reason: "The basic dialog fixture does not mount a leading icon." },
  ],
};

export default tables;
