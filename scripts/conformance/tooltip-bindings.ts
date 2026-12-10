import type { Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const css = (part: string, style: string): Probe => ({ part, style });

const cite = (token: string): SpecReference => {
  const spec = generatedTokenSpec("tooltip", token);
  if (!spec?.value) throw new Error(`tooltip citation missing for ${token}`);
  return spec;
};

/** A row the generator leaves manual, cited from the pinned tooltip token. */
const cited = (
  token: string, property: string, aspect: RowSpec[2], fixtureCase: string, probe: Probe, variant?: string,
): RowSpec => [
  `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
  property, aspect, fixtureCase, probe, undefined, variant, token, cite(token),
];

export const tooltipCoverageSpecs: RowSpec[] = [
  // The citation is the family. The surface owns the text node, so the row reads its font.
  cited(
    "md.comp.plain-tooltip.supporting-text.font",
    "Supporting text font",
    "typography",
    "plain/short/light",
    css("supporting-text", "fontFamily"),
    "plain",
  ),
  cited(
    "md.comp.rich-tooltip.supporting-text.font",
    "Supporting text font",
    "typography",
    "rich/short/light",
    css("supporting-text", "fontFamily"),
    "rich",
  ),
];
