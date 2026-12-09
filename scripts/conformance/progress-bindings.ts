import type { Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const height = (part: string): Probe => ({ part, box: "height" });
const canvasReading = (property: string): Probe => ({ part: "canvas", style: `--conformance-${property}` });

const cited = (token: string): SpecReference => {
  const spec = generatedTokenSpec("progress", token);
  if (!spec?.value) throw new Error(`progress: no generated spec for ${token}`);
  return spec;
};

const row = (
  key: string,
  property: string,
  aspect: RowSpec[2],
  fixtureCase: string,
  probe: Probe,
  variant: string,
  token: string,
): RowSpec => [key, property, aspect, fixtureCase, probe, undefined, variant, token, cited(token)];

// Thick samples already exist as thick-example. The flat circular size token is
// 52dp, which the 44px diagram case does not draw.
export const progressCoverageSpecs: RowSpec[] = [
  row("height/linear/thick", "Thick container height", "size", "linear/flat/thick-example", height("canvas"), "thick linear", "md.comp.progress-indicator.linear.thick.height"),
  row("wave-height/linear/thick", "Thick wavy indicator height", "size", "linear/wavy/thick-example", height("canvas"), "thick wavy linear", "md.comp.progress-indicator.linear.thick.with-wave.height"),
  row("active-thickness/linear/thick", "Thick active indicator thickness", "size", "linear/flat/thick-example", canvasReading("activeThickness"), "thick linear", "md.comp.progress-indicator.linear.thick.active-indicator.thickness"),
  row("track-thickness/linear/thick", "Thick track thickness", "size", "linear/flat/thick-example", canvasReading("trackThickness"), "thick linear", "md.comp.progress-indicator.linear.thick.track.thickness"),
  row("stop-size/linear/thick", "Thick stop indicator diameter", "size", "linear/flat/thick-example", canvasReading("stopSize"), "thick linear", "md.comp.progress-indicator.linear.thick.stop-indicator.size"),
  row("track-gap/linear/thick", "Thick active indicator to track gap", "spacing", "linear/flat/thick-example", canvasReading("trackGap"), "thick linear", "md.comp.progress-indicator.linear.thick.track-active-indicator-space"),
  row("stop-trailing-space/linear/thick", "Thick stop indicator trailing space", "spacing", "linear/flat/thick-example", canvasReading("stopTrailing"), "thick linear", "md.comp.progress-indicator.linear.thick.stop-indicator.trailing-space"),
  row("height/circular/thick", "Thick indicator diameter", "size", "circular/flat/thick-size", height("canvas"), "thick circular", "md.comp.progress-indicator.circular.thick.size"),
  row("active-thickness/circular/thick", "Thick active indicator thickness", "size", "circular/flat/thick-size", canvasReading("activeThickness"), "thick circular", "md.comp.progress-indicator.circular.thick.active-indicator.thickness"),
  row("track-thickness/circular/thick", "Thick track thickness", "size", "circular/flat/thick-size", canvasReading("trackThickness"), "thick circular", "md.comp.progress-indicator.circular.thick.track.thickness"),
  row("track-gap/circular/thick", "Thick active indicator to track gap", "spacing", "circular/flat/thick-size", canvasReading("trackGap"), "thick circular", "md.comp.progress-indicator.circular.thick.track-active-indicator-space"),
];
