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

// The generator keeps the shared-font refusal. Each row records the computed
// family together with size, weight, line height and tracking.
const labelFont = (variant: "secondary" | "tertiary"): RowSpec => cited(
  `md.comp.extended-fab.${variant}.label-text.font`,
  `${variant === "secondary" ? "Secondary" : "Tertiary"} label font`,
  "typography",
  `${variant}/small/rest`,
  { part: "text", style: "fontFamily", requireFont: "Google Sans Text" },
  variant,
);

export const extendedFabFontBindings: RowSpec[] = [
  labelFont("secondary"),
  labelFont("tertiary"),
];
