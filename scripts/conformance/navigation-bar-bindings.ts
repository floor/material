import type { Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const css = (part: string, style: string): Probe => ({ part, style });

const cite = (token: string): SpecReference => {
  const spec = generatedTokenSpec("navigation-bar", token);
  if (!spec?.value) throw new Error(`navigation bar citation missing for ${token}`);
  return spec;
};

/** A row the generator leaves manual, cited from the pinned navigation bar token. */
const cited = (
  token: string, property: string, aspect: RowSpec[2], fixtureCase: string, probe: Probe, variant?: string,
): RowSpec => [
  `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
  property, aspect, fixtureCase, probe, undefined, variant, token, cite(token),
];

export const navigationBarCoverageSpecs: RowSpec[] = [
  // LabelMedium is a type role, so the row reads font size and the role match uses the other metrics.
  cited(
    "md.comp.nav-bar.item.vertical.label-text.font",
    "Vertical item label font",
    "typography",
    "vertical/light/ltr/selected/rest/0",
    css("label", "fontSize"),
    "vertical",
  ),
];
