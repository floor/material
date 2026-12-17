import type { BoundPart } from "./real-theme-parts";
import type { ResolvedColours } from "./matrix-colours";
import type { MetricDetails } from "./matrix-metrics";

export type Aspect = "size" | "spacing" | "shape" | "colour" | "typography" | "elevation" | "focus" | "motion" | "density" | "other";
export type Status = "match" | "drift" | "no-value";

export type ReferenceDetails = ResolvedColours | MetricDetails;
export type SpecReference = { value: string | null; url: string; section: string; read: string; resolved?: ReferenceDetails };
export type ComposeReference = {
  value: string | null;
  file: string | null;
  symbol: string | null;
  line: number | null;
  url: string;
  resolved?: ReferenceDetails;
};
export type Override = {
  reason?: string;
  spec?: SpecReference;
  compose?: ComposeReference;
};

export type CornerProperty = "borderTopLeftRadius" | "borderTopRightRadius" | "borderBottomRightRadius" | "borderBottomLeftRadius";

type Box = "width" | "height" | "x" | "y";
export type Probe =
  | { part: string; box: Box }
  | { part: string; style: string; backgroundUnder?: string; resolveRadiusPercent?: boolean; corners?: readonly CornerProperty[]; shadowColour?: true; pill?: true; blendedOver?: { restCase: string; opacity: number }; requireFont?: string; typographyRole?: string; gradientLayer?: true }
  | { part: string; styles: readonly [string, string] }
  | { part: string; inset: "left" | "right" | "top" | "bottom"; relativeTo: string }
  | { part: string; outline: true }
  | { part: string; contentInset: "left" | "right" | "bottom"; relativeTo: string }
  | { part: string; gap: "right" | "bottom" | "vertical"; relativeTo: string }
  | { part: string; transitionDuration: string }
  | { part: string; read: "present" | "elevation" | "translateX" }
  | { part: string; read: "opacity"; paint?: string; opacityAncestor?: string; blendedOver?: { restCase: string; layerRole: string } }
  | { part: string; sideInsets: string }
  | { part: string; widthPair: string }
  | { part: string; heightPair: string }
  | { part: string; different: "width" | "height" | "aspectRatio"; relativeTo: string }
  | { part: string; ratio: "width" | "height"; relativeTo: string };

export type RowSpec = [key: string, property: string, aspect: Aspect, fixtureCase: string, probe: Probe, token?: string, variant?: string, m3Token?: string, spec?: SpecReference];

export type RowBinding = {
  /** Public id within its component, independent of the fixture case spelling. */
  key: string;
  property: string;
  aspect: Aspect;
  variant?: string;
  case: string;
  probe: Probe;
  token?: string;
  m3Token?: string;
  /** Tokens measured by this row where an approved row covers several M3 tokens. */
  m3Tokens?: readonly string[];
  spec?: SpecReference;
  boundPart?: BoundPart;
};

export type FixtureBinding = {
  fixture: string;
  id: string;
  name: string;
  rows: RowBinding[];
};
