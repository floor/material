import type { Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const cite = (token: string): SpecReference => {
  const spec = generatedTokenSpec("toolbar", token);
  if (!spec?.value) throw new Error(`toolbar citation missing for ${token}`);
  return spec;
};

/** A generated external-space row, cited from the pinned toolbar token. */
const css = (part: string, style: string): Probe => ({ part, style });

const cited = (
  token: string, property: string, aspect: RowSpec[2], fixtureCase: string, probe: Probe, variant?: string,
): RowSpec => [
  `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
  property, aspect, fixtureCase, probe, undefined, variant, token, cite(token),
];

// The floating toolbar sits inside the stage: horizontal on the bottom, vertical
// on the end. A sibling gap against that container is the far edge minus the
// stage origin. The margin is the inset on the placed edge.
const stageInset = (inset: "bottom" | "right"): Probe =>
  ({ part: "external-space", inset, relativeTo: "external-edge" });

export const toolbarCoverageSpecs: RowSpec[] = [
  cited(
    "md.comp.toolbar.floating.container.external-padding",
    "Container external padding",
    "spacing",
    "floating/standard/base/light",
    stageInset("bottom"),
  ),
  cited(
    "md.comp.toolbar.floating.horizontal.container.external-space",
    "Container external space",
    "spacing",
    "floating/standard/base/light",
    stageInset("bottom"),
  ),
  cited(
    "md.comp.toolbar.floating.vertical.container.external-space",
    "Container external space",
    "spacing",
    "floating/standard/vertical-icons/light",
    stageInset("right"),
  ),
  // The grammar reads "text" as a button variant, so the label colour is cited here.
  cited(
    "md.comp.toolbar.floating.vibrant.button.selected.text.color",
    "Selected label colour",
    "colour",
    "floating/vibrant/label/selected/rest/light",
    css("labelText", "color"),
    "vibrant",
  ),
  cited(
    "md.comp.toolbar.floating.vibrant.button.unselected.text.color",
    "Unselected label colour",
    "colour",
    "floating/vibrant/label/unselected/rest/light",
    css("labelText", "color"),
    "vibrant",
  ),
];
