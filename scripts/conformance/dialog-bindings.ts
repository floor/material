// Dialog rows for the probe cases the basic and full-screen sets did not enter.
// Each citation is the pinned token table (dialogs specs, read 2026-12-06).
import type { Probe, RowSpec } from "./matrix-types";

const css = (part: string, style: string): Probe => ({ part, style });
const colour = (part: string): Probe => css(part, "backgroundColor");

export const dialogCoverageSpecs: RowSpec[] = [
  ["probe/basic/subhead-font", "Subhead font", "typography", "probe/basic/subhead", css("subhead", "fontFamily"), undefined, "basic", "md.comp.dialog.subhead.font"],
  ["probe/basic/headline-font", "Headline font", "typography", "probe/basic/rest", css("headline", "fontFamily"), undefined, "basic", "md.comp.dialog.headline.font"],
  ["probe/basic/supporting-text-font", "Supporting text font", "typography", "probe/basic/rest", css("supporting-text", "fontFamily"), undefined, "basic", "md.comp.dialog.supporting-text.font"],
  ["probe/basic/action-label-font", "Action label font", "typography", "probe/basic/rest", css("action", "fontFamily"), undefined, "basic", "md.comp.dialog.action.label-text.font"],
  ["probe/fullscreen/header-headline-font", "Header headline font", "typography", "probe/fullscreen/rest", css("header.headline", "fontFamily"), undefined, "fullscreen", "md.comp.full-screen-dialog.header.headline.font"],
  ["probe/fullscreen/action-label-font", "Action bar label font", "typography", "probe/fullscreen/rest", css("action-bar.label-text", "fontFamily"), undefined, "fullscreen", "md.comp.full-screen-dialog.action-bar.label-text.font"],
  ["probe/basic/action-hover-layer", "Action hover state layer", "colour", "probe/basic/hover", colour("action.state-layer"), undefined, "basic", "md.comp.dialog.action.hover.state-layer.color"],
  ["probe/basic/action-focus-layer", "Action focus state layer", "colour", "probe/basic/focus", colour("action.state-layer"), undefined, "basic", "md.comp.dialog.action.focus.state-layer.color"],
  ["probe/basic/action-pressed-layer", "Action pressed state layer", "colour", "probe/basic/pressed", colour("action.state-layer"), undefined, "basic", "md.comp.dialog.action.pressed.state-layer.color"],
  ["probe/fullscreen/action-hover-label", "Action bar hover label", "colour", "probe/fullscreen/hover", css("action-bar.label-text", "color"), undefined, "fullscreen", "md.comp.full-screen-dialog.action-bar.hover.label-text.color"],
  ["probe/fullscreen/action-focus-label", "Action bar focus label", "colour", "probe/fullscreen/focus", css("action-bar.label-text", "color"), undefined, "fullscreen", "md.comp.full-screen-dialog.action-bar.focus.label-text.color"],
  ["probe/fullscreen/action-pressed-label", "Action bar pressed label", "colour", "probe/fullscreen/pressed", css("action-bar.label-text", "color"), undefined, "fullscreen", "md.comp.full-screen-dialog.action-bar.pressed.label-text.color"],
  ["probe/fullscreen/action-hover-layer", "Action bar hover state layer", "colour", "probe/fullscreen/hover", colour("action-bar.state-layer"), undefined, "fullscreen", "md.comp.full-screen-dialog.action-bar.hover.state-layer.color"],
  ["probe/fullscreen/action-focus-layer", "Action bar focus state layer", "colour", "probe/fullscreen/focus", colour("action-bar.state-layer"), undefined, "fullscreen", "md.comp.full-screen-dialog.action-bar.focus.state-layer.color"],
  ["probe/fullscreen/action-pressed-layer", "Action bar pressed state layer", "colour", "probe/fullscreen/pressed", colour("action-bar.state-layer"), undefined, "fullscreen", "md.comp.full-screen-dialog.action-bar.pressed.state-layer.color"],
];
