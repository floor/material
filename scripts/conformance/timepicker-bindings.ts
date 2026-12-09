// Font and separator metrics the existing rows read as a size rather than the token property.
// Each citation is the pinned token table (time picker specs, read 2026-12-06).
import type { Aspect, Probe, RowSpec } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const css = (part: string, style: string): Probe => ({ part, style });
const blendedColour = (part: string, restCase: string, opacity: number): Probe =>
  ({ part, style: "backgroundColor", blendedOver: { restCase, opacity } });
const blendedOpacity = (part: string, restCase: string, layerRole: string): Probe =>
  ({ part, read: "opacity", blendedOver: { restCase, layerRole } });
const row = (key: string, property: string, aspect: Aspect, fixtureCase: string, probe: Probe, variant: string, token: string): RowSpec => [
  key, property, aspect, fixtureCase, probe, undefined, variant, token, generatedTokenSpec("timepicker", token),
];

const separator = (variant: "dial" | "input", token: string, property: string, style: string): RowSpec => [
  `probe/${variant}/separator-${property}`,
  `Separator ${property}`,
  "typography",
  `${variant}/base/light`,
  css("separator", style),
  undefined,
  variant,
  token,
];

export const timePickerCoverageSpecs: RowSpec[] = [
  ["probe/dial/headline-font", "Headline font", "typography", "dial/base/light", css("title", "fontFamily"), undefined, "dial", "md.comp.time-picker.headline.font"],
  ["probe/input/headline-font", "Headline font", "typography", "input/base/light", css("title", "fontFamily"), undefined, "input", "md.comp.time-input.headline.font"],
  ["probe/dial/period-font", "Period label font", "typography", "dial/base/light", css("selectedPeriod", "fontFamily"), undefined, "dial", "md.comp.time-picker.period-selector.label-text.font"],
  ["probe/input/period-font", "Period label font", "typography", "input/base/light", css("selectedPeriod", "fontFamily"), undefined, "input", "md.comp.time-input.period-selector.label-text.font"],
  ["probe/dial/selector-font", "Time selector font", "typography", "dial/base/light", css("hours", "fontFamily"), undefined, "dial", "md.comp.time-picker.time-selector.label-text.font"],
  ["probe/dial/clock-label-font", "Dial number font", "typography", "dial/base/light", css("dialRest", "fontFamily"), undefined, "dial", "md.comp.time-picker.clock-dial.label-text.font"],
  ["probe/input/field-font", "Time field font", "typography", "input/base/light", css("hours", "fontFamily"), undefined, "input", "md.comp.time-input.time-input-field.label-text.font"],
  ["probe/input/supporting-font", "Supporting text font", "typography", "input/base/light", css("inputLabel", "fontFamily"), undefined, "input", "md.comp.time-input.time-input-field.supporting-text.font"],
  separator("dial", "md.comp.time-picker.time-selector.separator.font", "font", "fontFamily"),
  separator("dial", "md.comp.time-picker.time-selector.separator.weight", "weight", "fontWeight"),
  separator("dial", "md.comp.time-picker.time-selector.separator.size", "size", "fontSize"),
  separator("dial", "md.comp.time-picker.time-selector.separator.line-height", "line-height", "lineHeight"),
  separator("dial", "md.comp.time-picker.time-selector.separator.tracking", "tracking", "letterSpacing"),
  separator("input", "md.comp.time-input.time-input-field.separator.font", "font", "fontFamily"),
  separator("input", "md.comp.time-input.time-input-field.separator.weight", "weight", "fontWeight"),
  separator("input", "md.comp.time-input.time-input-field.separator.size", "size", "fontSize"),
  separator("input", "md.comp.time-input.time-input-field.separator.line-height", "line-height", "lineHeight"),
  separator("input", "md.comp.time-input.time-input-field.separator.tracking", "tracking", "letterSpacing"),
  // Resolved composite typography (.type) tokens (all 5 typescale metrics verified via measureMetric).
  row("probe/expressive/period-unselected-type", "Expressive unselected period label typography", "typography", "input/scroll", css("restPeriod", "fontSize"), "expressive", "md.comp.time-pickers.period-selector.unselected.label-text.type"),
  // Expressive modal vertical padding (actions bottom padding = 12px = space150).
  row("probe/expressive/padding-vertical", "Expressive vertical padding", "spacing", "input/scroll", css("actions", "paddingBottom"), "expressive", "md.comp.time-pickers.padding.vertical"),
  // Blended sRGB-over state layers: dial time-selector (hover 8%, focus 10%, pressed 10%).
  row("probe/dial/selector-hover-opacity", "Time selector hover state-layer opacity", "colour", "dial/hours/hover/light", blendedOpacity("hours", "dial/hours-rest/light", "OnPrimaryContainer"), "dial", "md.comp.time-picker.time-selector.hover.state-layer.opacity"),
  row("probe/dial/selector-focus-opacity", "Time selector focus state-layer opacity", "colour", "dial/hours/focus/light", blendedOpacity("hours", "dial/hours-rest/light", "OnPrimaryContainer"), "dial", "md.comp.time-picker.time-selector.focus.state-layer.opacity"),
  row("probe/dial/selector-pressed-opacity", "Time selector pressed state-layer opacity", "colour", "dial/hours/pressed/light", blendedOpacity("hours", "dial/hours-rest/light", "OnPrimaryContainer"), "dial", "md.comp.time-picker.time-selector.pressed.state-layer.opacity"),
  row("probe/dial/selector-selected-hover-color", "Selected time selector hover state-layer colour", "colour", "dial/hours/hover/light", blendedColour("hours", "dial/hours-rest/light", 0.08), "dial", "md.comp.time-picker.time-selector.selected.hover.state-layer.color"),
  row("probe/dial/selector-unselected-hover-color", "Unselected time selector hover state-layer colour", "colour", "dial/minutes/hover/light", blendedColour("mins", "dial/base/light", 0.08), "dial", "md.comp.time-picker.time-selector.unselected.hover.state-layer.color"),
  row("probe/dial/selector-selected-focus-color", "Selected time selector focus state-layer colour", "colour", "dial/hours/focus/light", blendedColour("hours", "dial/hours-rest/light", 0.10), "dial", "md.comp.time-picker.time-selector.selected.focus.state-layer.color"),
  row("probe/dial/selector-unselected-focus-color", "Unselected time selector focus state-layer colour", "colour", "dial/minutes/focus/light", blendedColour("mins", "dial/base/light", 0.10), "dial", "md.comp.time-picker.time-selector.unselected.focus.state-layer.color"),
  row("probe/dial/selector-selected-pressed-color", "Selected time selector pressed state-layer colour", "colour", "dial/hours/pressed/light", blendedColour("hours", "dial/hours-rest/light", 0.10), "dial", "md.comp.time-picker.time-selector.selected.pressed.state-layer.color"),
  row("probe/dial/selector-unselected-pressed-color", "Unselected time selector pressed state-layer colour", "colour", "dial/minutes/pressed/light", blendedColour("mins", "dial/base/light", 0.10), "dial", "md.comp.time-picker.time-selector.unselected.pressed.state-layer.color"),
  // Blended sRGB-over state layers: baseline period-selector (dial & input).
  row("probe/dial/period-selected-hover-color", "Selected period hover state-layer colour", "colour", "dial/period-selected/hover/light", blendedColour("selectedPeriod", "dial/base/light", 0.08), "dial", "md.comp.time-picker.period-selector.selected.hover.state-layer.color"),
  row("probe/input/period-selected-hover-color", "Selected period hover state-layer colour", "colour", "input/period-selected/hover/light", blendedColour("selectedPeriod", "input/base/light", 0.08), "input", "md.comp.time-input.period-selector.selected.hover.state-layer.color"),
  row("probe/dial/period-selected-focus-color", "Selected period focus state-layer colour", "colour", "dial/period-selected/focus/light", blendedColour("selectedPeriod", "dial/base/light", 0.10), "dial", "md.comp.time-picker.period-selector.selected.focus.state-layer.color"),
  row("probe/input/period-selected-focus-color", "Selected period focus state-layer colour", "colour", "input/period-selected/focus/light", blendedColour("selectedPeriod", "input/base/light", 0.10), "input", "md.comp.time-input.period-selector.selected.focus.state-layer.color"),
  row("probe/dial/period-selected-pressed-color", "Selected period pressed state-layer colour", "colour", "dial/period-selected/pressed/light", blendedColour("selectedPeriod", "dial/base/light", 0.10), "dial", "md.comp.time-picker.period-selector.selected.pressed.state-layer.color"),
  row("probe/input/period-selected-pressed-color", "Selected period pressed state-layer colour", "colour", "input/period-selected/pressed/light", blendedColour("selectedPeriod", "input/base/light", 0.10), "input", "md.comp.time-input.period-selector.selected.pressed.state-layer.color"),
  row("probe/dial/period-unselected-focus-color", "Unselected period focus state-layer colour", "colour", "dial/period-unselected/focus/light", blendedColour("restPeriod", "dial/base/light", 0.10), "dial", "md.comp.time-picker.period-selector.unselected.focus.state-layer.color"),
  row("probe/input/period-unselected-focus-color", "Unselected period focus state-layer colour", "colour", "input/period-unselected/focus/light", blendedColour("restPeriod", "input/base/light", 0.10), "input", "md.comp.time-input.period-selector.unselected.focus.state-layer.color"),
  row("probe/dial/period-focus-opacity", "Period focus state-layer opacity", "colour", "dial/period-selected/focus/light", blendedOpacity("selectedPeriod", "dial/base/light", "OnTertiaryContainer"), "dial", "md.comp.time-picker.period-selector.focus.state-layer.opacity"),
  row("probe/input/period-focus-opacity", "Period focus state-layer opacity", "colour", "input/period-selected/focus/light", blendedOpacity("selectedPeriod", "input/base/light", "OnTertiaryContainer"), "input", "md.comp.time-input.period-selector.focus.state-layer.opacity"),
  // Input time-input-field hover state layer.
  row("probe/input/field-hover-color", "Time input field hover state-layer colour", "colour", "input/hours/hover/light", blendedColour("hours", "input/hours-rest/light", 0.08), "input", "md.comp.time-input.time-input-field.hover.state-layer.color"),
  row("probe/input/field-hover-opacity", "Time input field hover state-layer opacity", "colour", "input/hours/hover/light", blendedOpacity("hours", "input/hours-rest/light", "OnSurface"), "input", "md.comp.time-input.time-input-field.hover.state-layer.opacity"),
  // Expressive modal period-selector blended state layers.
  row("probe/expressive/hovered-opacity", "Expressive hovered state-layer opacity", "colour", "input/scroll-period-selected/hover", blendedOpacity("selectedPeriod", "input/scroll", "OnPrimaryContainer"), "expressive", "md.comp.time-pickers.hovered.state-layer.opacity"),
  row("probe/expressive/focused-opacity", "Expressive focused state-layer opacity", "colour", "input/scroll-period-selected/focus", blendedOpacity("selectedPeriod", "input/scroll", "OnPrimaryContainer"), "expressive", "md.comp.time-pickers.focused.state-layer.opacity"),
  row("probe/expressive/pressed-opacity", "Expressive pressed state-layer opacity", "colour", "input/scroll-period-selected/pressed", blendedOpacity("selectedPeriod", "input/scroll", "OnPrimaryContainer"), "expressive", "md.comp.time-pickers.pressed.state-layer.opacity"),
  row("probe/expressive/modal-period-selected-state-layer-color", "Expressive selected period state-layer colour", "colour", "input/scroll-period-selected/hover", blendedColour("selectedPeriod", "input/scroll", 0.08), "expressive", "md.comp.time-pickers.modal.period-selector.selected.state-layer.color"),
  row("probe/expressive/modal-period-unselected-state-layer-color", "Expressive unselected period state-layer colour", "colour", "input/scroll-period-unselected/hover", blendedColour("restPeriod", "input/scroll", 0.08), "expressive", "md.comp.time-pickers.modal.period-selector.unselected.state-layer.color"),
];
