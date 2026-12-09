// Dialog rows for the probe cases the basic and full-screen sets did not enter.
// Each citation is the pinned token table (dialogs specs, read 2026-12-06).
// The action state-layer and action label colours are not here: the landed
// fixture's own action-state cases bind those tokens, and a second case for
// the same variant and state would leave the generated row ambiguous.
import type { Probe, RowSpec } from "./matrix-types";

const css = (part: string, style: string): Probe => ({ part, style });

export const dialogCoverageSpecs: RowSpec[] = [
  ["probe/basic/subhead-font", "Subhead font", "typography", "probe/basic/subhead", css("subhead", "fontFamily"), undefined, "basic", "md.comp.dialog.subhead.font"],
  ["probe/basic/headline-font", "Headline font", "typography", "probe/basic/rest", css("headline", "fontFamily"), undefined, "basic", "md.comp.dialog.headline.font"],
  ["probe/basic/supporting-text-font", "Supporting text font", "typography", "probe/basic/rest", css("supporting-text", "fontFamily"), undefined, "basic", "md.comp.dialog.supporting-text.font"],
  ["probe/basic/action-label-font", "Action label font", "typography", "probe/basic/rest", css("action", "fontFamily"), undefined, "basic", "md.comp.dialog.action.label-text.font"],
  ["probe/fullscreen/header-headline-font", "Header headline font", "typography", "probe/fullscreen/rest", css("header.headline", "fontFamily"), undefined, "fullscreen", "md.comp.full-screen-dialog.header.headline.font"],
  ["probe/fullscreen/action-label-font", "Action bar label font", "typography", "probe/fullscreen/rest", css("action-bar.label-text", "fontFamily"), undefined, "fullscreen", "md.comp.full-screen-dialog.action-bar.label-text.font"],
];
