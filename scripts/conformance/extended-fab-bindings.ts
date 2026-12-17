import type { Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const cite = (token: string): SpecReference => {
  const spec = generatedTokenSpec("extended-fab", token);
  if (!spec?.value) throw new Error(`extended fab citation missing for ${token}`);
  return spec;
};

/** A row the generator leaves manual, cited from the pinned extended FAB token. */
const cited = (
  token: string, property: string, aspect: RowSpec[2], fixtureCase: string, probe: Probe, variant?: string,
): RowSpec => [
  `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
  property, aspect, fixtureCase, probe, undefined, variant, token, cite(token),
];

// The generator keeps the shared-font refusal. Each row binds the variant's
// LabelLarge metrics — the Material 3 baseline extended FAB (`size: "baseline"`,
// not recommended in Expressive) for the baseline variants and the branded
// style for branded — and records the computed family together with size,
// weight, line height and tracking. The composite role row is identified from
// the LabelLarge declaration in the token profile; the family rows keep the
// Google Sans Text contract.
const labelFont = (variant: "primary" | "secondary" | "tertiary" | "surface" | "branded"): RowSpec => cited(
  `md.comp.extended-fab.${variant}.label-text.font`,
  `${variant[0]!.toUpperCase()}${variant.slice(1)} label font`,
  "typography",
  variant === "branded" ? "branded/small/rest" : `${variant}/baseline/rest`,
  { part: "text", style: "fontFamily", requireFont: "Google Sans Text" },
  variant,
);

export const extendedFabFontBindings: RowSpec[] = [
  cited(
    "md.comp.extended-fab.label-text",
    "Label text",
    "typography",
    "size/baseline/rest",
    { part: "text", style: "fontSize" },
    "baseline",
  ),
  labelFont("primary"),
  labelFont("secondary"),
  labelFont("tertiary"),
  labelFont("surface"),
  labelFont("branded"),
];
