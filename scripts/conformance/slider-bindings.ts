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
const corner = (part: string, style: string): Probe => ({ part, style });

const sized = ["xs", "s", "m", "l", "xl"] as const;
const sizeWord = { xs: "xsmall", s: "small", m: "medium", l: "large", xl: "xlarge" } as const;

/** One outer corner. The track piece keeps a different radius at the handle gap. */
const cornerRow = (token: string, part: string, style: string, fixtureCase: string, variant?: string): RowSpec => [
  `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
  "Track outer corner",
  "shape",
  fixtureCase,
  corner(part, style),
  undefined,
  variant,
  token,
  cite(token),
];

export const sliderCoverageSpecs: RowSpec[] = [
  cornerRow("md.comp.slider.inactive.track.shape", "rest", "borderTopRightRadius", "xs/rest/light"),
  cornerRow("md.comp.slider.active.track.shape", "active", "borderTopLeftRadius", "xs/rest/light"),
  cornerRow("md.comp.slider.active.track.outer-corner.corner-size", "active", "borderTopLeftRadius", "xs/rest/light"),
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
];

const painted: ReadonlyArray<readonly [string, string, string]> = [
  ["handle.color", "container.color", "handleInk"],
  ["active.handle.color", "container.color", "handleInk"],
  ["handle.shape", "container.shape", "paintedHandle"],
  ["active.handle.shape", "container.shape", "paintedHandle"],
  ["handle.width", "container.width", "handleInk"],
  ["handle.height", "container.height", "handleInk"],
  ["active.handle.width", "container.width", "handleInk"],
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
  ["with-tick-marks.inactive.container.opacity", "container.opacity", "ticks"],
  ["with-tick-marks.active.container.opacity", "container.opacity", "activeTicks"],
  ["with-tick-marks.container.opacity", "container.opacity", "ticks"],
  ["value-indicator.container.color", "container.color", "bubble"],
  ["value-indicator.label.label-text.color", "label-text.color", "bubble"],
  ["value-indicator.label.label-text.size", "label-text.size", "bubble"],
  ["value-indicator.label.label-text.line-height", "label-text.line-height", "bubble"],
  ["value-indicator.label.label-text.tracking", "label-text.tracking", "bubble"],
  ["value-indicator.label.label-text.weight", "label-text.weight", "bubble"],
  ["label.label-text.color", "label-text.color", "externalLabel"],
  ["label.label-text.size", "label-text.size", "externalLabel"],
  ["label.label-text.font-size", "label-text.size", "externalLabel"],
  ["label.label-text.line-height", "label-text.line-height", "externalLabel"],
  ["label.label-text.tracking", "label-text.tracking", "externalLabel"],
  ["label.label-text.weight", "label-text.weight", "externalLabel"],
];

const labelTails = painted.filter(([tail]) => tail.startsWith("label.label-text.")).map(([tail]) => tail);
const valueTails = painted.filter(([tail]) => tail.startsWith("value-indicator.")).map(([tail]) => tail);
const tickRestTails = [
  "with-tick-marks.inactive.container.color",
  "with-tick-marks.active.container.color",
  "with-tick-marks.inactive.container.opacity",
  "with-tick-marks.active.container.opacity",
];
const tickDisabledTails = ["with-tick-marks.container.color", "with-tick-marks.container.opacity"];

export const sliderProbeTable: Pick<ComponentTables, "parts" | "cases" | "propertyAliases" | "manual"> = {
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
    { match: { state: "rest" }, fixtureCase: "xs/label/light", properties: labelTails },
    { match: { state: "rest" }, fixtureCase: "xs/focus/light", properties: valueTails },
    { match: { state: "rest" }, fixtureCase: "xs/discrete/light", properties: tickRestTails },
    { match: { state: "disabled" }, fixtureCase: "xs/discrete-disabled/light", properties: tickDisabledTails },
    { match: { state: "hover" }, fixtureCase: "xs/discrete-hover/light", properties: ["stop.color"] },
    { match: { state: "focus-visible" }, fixtureCase: "xs/discrete-focus/light", properties: ["stop.color"] },
    { match: { state: "pressed" }, fixtureCase: "xs/discrete-pressed/light", properties: ["stop.color"] },
  ],
  manual: [
    { suffix: "state-layer.color", reason: "The slider paints the handle itself and has no independent interaction state layer." },
    { suffix: "state-layer.opacity", reason: "The slider paints the handle itself and has no independent interaction state layer." },
    { suffix: "state-layer.size", reason: "The slider paints the handle itself and has no independent interaction state layer." },
    { suffix: "label.container.color", reason: "The slider label has no painted container." },
    { suffix: "label.container.height", reason: "The slider label has no painted container." },
    { suffix: "label.container.elevation", reason: "The slider label has no painted container." },
    { suffix: "label.label-text.font", reason: "Font-family comparison needs a shared font contract." },
    { suffix: "label.label-text.type", reason: "The token has no resolved M3 value." },
    { suffix: "value-indicator.label.label-text.font", reason: "Font-family comparison needs a shared font contract." },
    { suffix: "handle.shadow-color", reason: "The handle does not paint an independent shadow colour." },
    { suffix: "handle.elevation", reason: "Elevation level uses the stock shadow reading." },
    { suffix: "track.elevation", reason: "Elevation level uses the stock shadow reading." },
    { suffix: "active.track.inner-corner.corner-size", reason: "The token has no resolved M3 value." },
    { suffix: "icon.padding", reason: "The inset icon is placed by a script offset, not a padding box." },
    { suffix: "value-indicator.active.bottom-space", reason: "Measurement has no probe helper." },
    { suffix: "stop-indicator.trailing-space", reason: "Measurement has no probe helper." },
    { suffix: "active.handle.padding", reason: "Measurement has no probe helper." },
    { suffix: "active.handle.trailing-space", reason: "Measurement has no probe helper." },
    { suffix: "active.handle.leading-space", reason: "Measurement has no probe helper." },
    { suffix: "with-tick-marks.container.shape", reason: "Tick shape is the round stroke linecap, not a border radius." },
  ],
};
