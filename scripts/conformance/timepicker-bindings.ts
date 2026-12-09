// Font and separator metrics the existing rows read as a size rather than the token property.
// Each citation is the pinned token table (time picker specs, read 2026-12-06).
import type { Aspect, Probe, RowSpec } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const css = (part: string, style: string): Probe => ({ part, style });
const width = (part: string): Probe => ({ part, box: "width" });
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const opacity = (part: string): Probe => ({ part, read: "opacity" });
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
  // Expressive focus indicator (scroll modal period button, :focus-visible).
  row("probe/expressive/focus-indicator-color", "Expressive focus indicator colour", "focus", "input/v3/scroll/focus", css("stateTarget", "outlineColor"), "expressive", "md.comp.time-pickers.focused.indicator.color"),
  row("probe/expressive/focus-indicator-thickness", "Expressive focus indicator thickness", "focus", "input/v3/scroll/focus", css("stateTarget", "outlineWidth"), "expressive", "md.comp.time-pickers.focused.indicator.thickness"),
  row("probe/expressive/focus-indicator-offset", "Expressive focus indicator offset", "focus", "input/v3/scroll/focus", css("stateTarget", "outlineOffset"), "expressive", "md.comp.time-pickers.focused.indicator.outline.offset"),
  // Expressive dial face, selector, and hour label tokens.
  row("probe/expressive/dial-track-color", "Expressive dial track colour", "colour", "dial/base/light", css("track", "backgroundColor"), "dial", "md.comp.time-pickers.dial.selector.track.color"),
  row("probe/expressive/dial-center-color", "Expressive dial centre colour", "colour", "dial/base/light", css("center", "backgroundColor"), "dial", "md.comp.time-pickers.dial.selector.center.container.color"),
  row("probe/expressive/dial-handle-color", "Expressive dial handle colour", "colour", "dial/base/light", css("handle", "backgroundColor"), "dial", "md.comp.time-pickers.dial.selector.handle.container.color"),
  row("probe/expressive/dial-track-width", "Expressive dial track width", "size", "dial/base/light", css("track", "width"), "dial", "md.comp.time-pickers.dial.selector.track.width"),
  row("probe/expressive/dial-center-size", "Expressive dial centre size", "size", "dial/base/light", width("center"), "dial", "md.comp.time-pickers.dial.selector.center.container.size"),
  row("probe/expressive/dial-handle-size", "Expressive dial handle size", "size", "dial/base/light", width("handle"), "dial", "md.comp.time-pickers.dial.selector.handle.container.size"),
  row("probe/expressive/dial-face-size", "Expressive dial face size", "size", "dial/base/light", width("dial"), "dial", "md.comp.time-pickers.dial.face.container.size"),
  row("probe/expressive/dial-face-color", "Expressive dial face colour", "colour", "dial/base/light", css("dial", "backgroundColor"), "dial", "md.comp.time-pickers.dial.face.container.color"),
  row("probe/expressive/dial-hour-selected-color", "Expressive dial selected hour label colour", "colour", "dial/base/light", css("dialSelected", "color"), "dial", "md.comp.time-pickers.dial.hour.selected.label-text.color"),
  row("probe/expressive/dial-hour-unselected-color", "Expressive dial unselected hour label colour", "colour", "dial/base/light", css("dialRest", "color"), "dial", "md.comp.time-pickers.dial.hour.unselected.label-text.color"),
  // Expressive modal container, period selector, gaps, and padding.
  row("probe/expressive/modal-shape", "Expressive modal container shape", "shape", "input/scroll", corner("surface"), "expressive", "md.comp.time-pickers.modal.container.shape"),
  row("probe/expressive/modal-color", "Expressive modal container colour", "colour", "input/scroll", css("surface", "backgroundColor"), "expressive", "md.comp.time-pickers.modal.container.color"),
  row("probe/expressive/modal-period-width", "Expressive modal period selector width", "size", "input/scroll", width("period"), "expressive", "md.comp.time-pickers.modal.period-selector.width"),
  row("probe/expressive/modal-period-selected-shape", "Expressive modal selected period shape", "shape", "input/scroll", corner("selectedPeriod"), "expressive", "md.comp.time-pickers.modal.period-selector.selected.shape"),
  row("probe/expressive/modal-period-unselected-shape", "Expressive modal unselected period shape", "shape", "input/scroll", corner("restPeriod"), "expressive", "md.comp.time-pickers.modal.period-selector.unselected.shape"),
  row("probe/expressive/period-selected-label-color", "Expressive selected period label colour", "colour", "input/scroll", css("selectedPeriod", "color"), "expressive", "md.comp.time-pickers.period-selector.selected.label-text.color"),
  row("probe/expressive/period-unselected-label-color", "Expressive unselected period label colour", "colour", "input/scroll", css("restPeriod", "color"), "expressive", "md.comp.time-pickers.period-selector.unselected.label-text.color"),
  row("probe/expressive/period-selected-container-color", "Expressive selected period container colour", "colour", "input/scroll", css("selectedPeriod", "backgroundColor"), "expressive", "md.comp.time-pickers.period-selector.selected.container.color"),
  row("probe/expressive/period-unselected-container-color", "Expressive unselected period container colour", "colour", "input/scroll", css("restPeriod", "backgroundColor"), "expressive", "md.comp.time-pickers.period-selector.unselected.container.color"),
  row("probe/expressive/gap-actions", "Expressive actions gap", "spacing", "input/scroll", css("actionButtons", "columnGap"), "expressive", "md.comp.time-pickers.gap.actions"),
  row("probe/expressive/period-gap", "Expressive period selector gap", "spacing", "input/scroll", css("period", "rowGap"), "expressive", "md.comp.time-pickers.period-selector.gap"),
  row("probe/expressive/gap-fields-periods", "Expressive fields-to-periods gap", "spacing", "input/scroll", css("period", "marginInlineStart"), "expressive", "md.comp.time-pickers.gap.fields-periods"),
  row("probe/expressive/padding-horizontal", "Expressive horizontal padding", "spacing", "input/scroll", css("content", "paddingInlineStart"), "expressive", "md.comp.time-pickers.padding.horizontal"),
  row("probe/inline/gap-periods-input-toggle", "Inline periods-to-toggle gap", "spacing", "input/inline", css("inlineSide", "rowGap"), "inline", "md.comp.time-pickers.inline.gap.periods-input-toggle"),
  // Baseline period-selector hover and pressed state-layer opacities (translucent fill on unselected period).
  row("probe/dial/period-hover-opacity", "Period hover state-layer opacity", "colour", "dial/period-unselected/hover/light", opacity("restPeriod"), "dial", "md.comp.time-picker.period-selector.hover.state-layer.opacity"),
  row("probe/dial/period-pressed-opacity", "Period pressed state-layer opacity", "colour", "dial/period-unselected/pressed/light", opacity("restPeriod"), "dial", "md.comp.time-picker.period-selector.pressed.state-layer.opacity"),
  row("probe/input/period-hover-opacity", "Period hover state-layer opacity", "colour", "input/period-unselected/hover/light", opacity("restPeriod"), "input", "md.comp.time-input.period-selector.hover.state-layer.opacity"),
  row("probe/input/period-pressed-opacity", "Period pressed state-layer opacity", "colour", "input/period-unselected/pressed/light", opacity("restPeriod"), "input", "md.comp.time-input.period-selector.pressed.state-layer.opacity"),
];
