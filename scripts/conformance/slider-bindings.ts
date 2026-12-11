// Slider coverage for the rows the probe cannot place on its own.
// Citations come from generatedTokenSpec: value, url, section and read.
import type { Probe, RowSpec } from "./matrix-types";
import type { ComponentTables } from "./token-tables";
import { generatedTokenSpec } from "./token-generator";

const cite = (token: string) => {
  const reference = generatedTokenSpec("slider", token);
  if (!reference?.value) throw new Error(`No resolved slider token ${token}`);
  return reference;
};

const css = (part: string, style: string): Probe => ({ part, style });
const corner = (part: string, style: string, pill = false): Probe =>
  pill ? { part, style, pill: true } : { part, style };
const elevation = (part: string): Probe => ({ part, read: "elevation" });
const gap = (part: string, relativeTo: string, edge: "vertical" | "right"): Probe => ({ part, relativeTo, gap: edge });
const inset = (part: string, relativeTo: string, edge: "left" | "right"): Probe => ({ part, relativeTo, inset: edge });

/** A row the generator leaves manual, cited from the pinned slider token. */
const cited = (
  token: string, property: string, aspect: RowSpec[2], fixtureCase: string, probe: Probe, variant?: string,
): RowSpec => [
  `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
  property, aspect, fixtureCase, probe, undefined, variant, token, cite(token),
];

const sized = ["xs", "s", "m", "l", "xl"] as const;
const sizeWord = { xs: "xsmall", s: "small", m: "medium", l: "large", xl: "xlarge" } as const;

/** One outer corner. The track piece keeps a different radius at the handle gap. */
const cornerRow = (token: string, part: string, style: string, fixtureCase: string, variant?: string, pill = false): RowSpec => [
  `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
  "Track outer corner",
  "shape",
  fixtureCase,
  corner(part, style, pill),
  undefined,
  variant,
  token,
  cite(token),
];

/** The painted handle bar. The host box is 14px wide; the bar is the ::before width. */
const handleWidth = (token: string, fixtureCase: string): RowSpec => [
  `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
  "Handle width",
  "size",
  fixtureCase,
  css("handleInk", "width"),
  undefined,
  undefined,
  token,
  cite(token),
];

export const sliderCoverageSpecs: RowSpec[] = [
  cornerRow("md.comp.slider.inactive.track.shape", "rest", "borderTopRightRadius", "xs/rest/light", undefined, true),
  cornerRow("md.comp.slider.active.track.shape", "active", "borderTopLeftRadius", "xs/rest/light", undefined, true),
  cornerRow("md.comp.slider.active.track.outer-corner.corner-size", "active", "borderTopLeftRadius", "xs/rest/light", undefined, true),
  handleWidth("md.comp.slider.handle.width", "xs/rest/light"),
  handleWidth("md.comp.slider.active.handle.width", "xs/rest/light"),
  handleWidth("md.comp.slider.hover.handle.width", "xs/hover/light"),
  handleWidth("md.comp.slider.focus.handle.width", "xs/focus/light"),
  handleWidth("md.comp.slider.pressed.handle.width", "xs/pressed/light"),
  handleWidth("md.comp.slider.disabled.handle.width", "xs/disabled/light"),
  ...sized.flatMap((size): RowSpec[] => [
    cornerRow(
      `md.comp.slider.${sizeWord[size]}.inactive.track.shape.trailing`,
      "rest", "borderTopRightRadius", `${size}/rest/light`, `size ${size}`,
    ),
    cornerRow(
      `md.comp.slider.${sizeWord[size]}.active.track.shape.leading`,
      "active", "borderTopLeftRadius", `${size}/rest/light`, `size ${size}`,
    ),
  ]),
  [
    "m3/slider/with-tick-marks/container/size",
    "Tick mark size",
    "size",
    "xs/discrete/light",
    css("tickStroke", "strokeWidth"),
    undefined,
    undefined,
    "md.comp.slider.with-tick-marks.container.size",
    cite("md.comp.slider.with-tick-marks.container.size"),
  ],
  // Both fonts are read on the value bubble. The citation is the pinned family.
  // The typography metric also identifies the role from size, weight, line height
  // and tracking. The label token names label-medium; the bubble is label-large.
  cited("md.comp.slider.label.label-text.font", "Label text font", "typography", "xs/focus/light", css("bubble", "fontFamily")),
  cited("md.comp.slider.value-indicator.label.label-text.font", "Value indicator font", "typography", "xs/focus/light", css("bubble", "fontFamily")),
  // The handle and the track paint no shadow, so the reading is Level0.
  cited("md.comp.slider.handle.elevation", "Handle elevation", "elevation", "xs/rest/light", elevation("handleInk")),
  cited("md.comp.slider.track.elevation", "Track elevation", "elevation", "xs/rest/light", elevation("track")),
  cited("md.comp.slider.disabled.handle.elevation", "Disabled handle elevation", "elevation", "xs/disabled/light", elevation("handleInk")),
  // The bubble sits 12px above the painted handle, using the published handle height.
  cited("md.comp.slider.value-indicator.active.bottom-space", "Value indicator gap above the handle", "spacing", "xs/focus/light", gap("paintedHandle", "bubble", "vertical")),
  // The controller places the icon 10px from the start of the active track.
  cited("md.comp.slider.medium.icon.padding", "Inset icon padding", "spacing", "m/rest/light", inset("insetIcon", "active", "left"), "size m"),
  cited("md.comp.slider.large.icon.padding", "Inset icon padding", "spacing", "l/rest/light", inset("insetIcon", "active", "left"), "size l"),
  cited("md.comp.slider.xlarge.icon.padding", "Inset icon padding", "spacing", "xl/rest/light", inset("insetIcon", "active", "left"), "size xl"),
  // The stop is 4px wide and its start is 8px in, so the trailing edge is 4dp from the track end.
  cited("md.comp.slider.stop-indicator.trailing-space", "Stop indicator trailing space", "spacing", "xs/rest/light", inset("dot", "track", "right")),
  // The inactive track is on the trailing side. The gap is the same 6dp ThumbTrackGapSize as leading-space.
  cited(
    "md.comp.slider.active.handle.trailing-space",
    "Trailing gap from the handle to the inactive track",
    "spacing",
    "xs/discrete/light",
    gap("paintedHandle", "rest", "right"),
    "size xs",
  ),
];

const painted: ReadonlyArray<readonly [string, string, string]> = [
  ["handle.color", "container.color", "handleInk"],
  ["active.handle.color", "container.color", "handleInk"],
  ["handle.shape", "container.shape", "paintedHandle"],
  ["active.handle.shape", "container.shape", "paintedHandle"],
  ["handle.height", "container.height", "handleInk"],
  ["active.handle.height", "container.height", "handleInk"],
  ["handle.opacity", "container.opacity", "handleInk"],
  ["active.track.color", "container.color", "active"],
  ["inactive.track.color", "container.color", "rest"],
  ["active.track.height", "container.height", "active"],
  ["inactive.track.height", "container.height", "rest"],
  ["active.track.opacity", "container.opacity", "active"],
  ["inactive.track.opacity", "container.opacity", "rest"],
  ["active.container.opacity", "container.opacity", "active"],
  ["inactive.container.opacity", "container.opacity", "rest"],
  ["stop-indicator.color", "container.color", "dot"],
  ["stop-indicator.shape", "container.shape", "dot"],
  ["stop-indicator.size", "container.size", "dot"],
  ["stop-indicator.container.color", "container.color", "dot"],
  ["stop-indicator.container.opacity", "container.opacity", "dot"],
  ["inactive.stop-indicator.container.color", "container.color", "dot"],
  ["inactive.stop-indicator.container.opacity", "container.opacity", "dot"],
  ["stop.color", "icon.color", "ticks"],
  ["with-tick-marks.inactive.container.color", "icon.color", "ticks"],
  ["with-tick-marks.active.container.color", "icon.color", "activeTicks"],
  ["with-tick-marks.container.color", "icon.color", "ticks"],
  ["with-tick-marks.inactive.container.opacity", "icon.opacity", "ticks"],
  ["with-tick-marks.active.container.opacity", "icon.opacity", "activeTicks"],
  ["with-tick-marks.container.opacity", "icon.opacity", "ticks"],
  ["value-indicator.container.color", "container.color", "bubble"],
  ["value-indicator.label.label-text.color", "label-text.color", "bubble"],
  ["value-indicator.label.label-text.size", "label-text.size", "bubble"],
  ["value-indicator.label.label-text.line-height", "label-text.line-height", "bubble"],
  ["value-indicator.label.label-text.tracking", "label-text.tracking", "bubble"],
  ["value-indicator.label.label-text.weight", "label-text.weight", "bubble"],
  ["label.label-text.color", "label-text.color", "bubble"],
  ["label.label-text.size", "label-text.size", "bubble"],
  ["label.label-text.font-size", "label-text.size", "bubble"],
  ["label.label-text.line-height", "label-text.line-height", "bubble"],
  ["label.label-text.tracking", "label-text.tracking", "bubble"],
  ["label.label-text.weight", "label-text.weight", "bubble"],
];

const bubbleTails = painted
  .filter(([tail]) => tail.startsWith("value-indicator.") || tail.startsWith("label.label-text."))
  .map(([tail]) => tail);
const tickRestTails = [
  "with-tick-marks.inactive.container.color",
  "with-tick-marks.active.container.color",
  "with-tick-marks.inactive.container.opacity",
  "with-tick-marks.active.container.opacity",
];
const tickDisabledTails = ["with-tick-marks.container.color", "with-tick-marks.container.opacity"];

export const sliderProbeTable: Pick<ComponentTables, "parts" | "cases" | "propertyAliases" | "manual" | "declared"> = {
  parts: {
    icon: "insetIcon",
    container: "root",
    ...Object.fromEntries(painted.map(([tail, , part]) => [tail, part])),
  },
  propertyAliases: Object.fromEntries(painted.map(([tail, rule]) => [tail, rule])),
  cases: [
    ...sized.map(size => ({ match: { size }, fixtureCase: `${size}/rest/light` })),
    { match: { state: "hover" }, fixtureCase: "xs/hover/light" },
    { match: { state: "focus-visible" }, fixtureCase: "xs/focus/light" },
    { match: { state: "pressed" }, fixtureCase: "xs/pressed/light" },
    { match: { state: "disabled" }, fixtureCase: "xs/disabled/light" },
    { match: { state: "rest" }, fixtureCase: "xs/rest/light" },
    { match: { state: "rest" }, fixtureCase: "xs/focus/light", properties: bubbleTails },
    { match: { state: "rest" }, fixtureCase: "xs/discrete/light", properties: tickRestTails },
    { match: { state: "disabled" }, fixtureCase: "xs/discrete-disabled/light", properties: tickDisabledTails },
    { match: { state: "hover" }, fixtureCase: "xs/discrete-hover/light", properties: ["stop.color"] },
    { match: { state: "focus-visible" }, fixtureCase: "xs/discrete-focus/light", properties: ["stop.color"] },
    { match: { state: "pressed" }, fixtureCase: "xs/discrete-pressed/light", properties: ["stop.color"] },
  ],
  declared: [
    { suffix: "state-layer.color", reason: "The slider paints the handle itself and has no independent interaction state layer." },
    { suffix: "state-layer.opacity", reason: "The slider paints the handle itself and has no independent interaction state layer." },
    { suffix: "state-layer.size", reason: "The slider paints the handle itself and has no independent interaction state layer." },
    { suffix: "label.container.color", reason: "The slider label has no painted container." },
    { suffix: "label.container.height", reason: "The slider label has no painted container." },
    { suffix: "label.container.elevation", reason: "The slider label has no painted container." },
    { suffix: "handle.shadow-color", reason: "The handle does not paint an independent shadow colour." },
    { suffix: "active.handle.padding", reason: "The handle paints no padding box. The 6dp thumb-to-track gap is active.handle.leading-space." },
    { suffix: "with-tick-marks.container.shape", reason: "Tick shape is the round stroke linecap, and the tick container paints no corner." },
  ],
  manual: [
    // The published gap row already measures this. The generator has no probe for the token name.
    { suffix: "active.handle.leading-space", reason: "Measurement has no probe helper." },
  ],
};
