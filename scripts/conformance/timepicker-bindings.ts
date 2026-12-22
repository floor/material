// Font and separator metrics the existing rows read as a size rather than the token property.
// Each citation is the pinned token table (time picker specs, read 2026-12-06).
import type { Aspect, Probe, RowSpec } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const css = (part: string, style: string): Probe => ({ part, style });
const width = (part: string): Probe => ({ part, box: "width" });
const height = (part: string): Probe => ({ part, box: "height" });
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const opacity = (part: string): Probe => ({ part, read: "opacity" });
const scrollRow = (
  key: string, property: string, aspect: Aspect, fixtureCase: string, probe: Probe, token: string,
): RowSpec => [key, property, aspect, fixtureCase, probe, undefined, "scroll", token, generatedTokenSpec("timepicker", token)];
const blendedColour = (part: string, restCase: string, level: number): Probe =>
  ({ part, style: "backgroundColor", blendedOver: { restCase, opacity: level } });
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
  ["probe/input/field-font", "Time field font", "typography", "input/base/light", css("inputTypography", "fontFamily"), undefined, "input", "md.comp.time-input.time-input-field.label-text.font"],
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
  row("probe/expressive/padding-vertical", "Expressive vertical padding", "spacing", "input/scroll", css("actions", "paddingBottom"), "expressive", "md.comp.time-pickers.padding.vertical"),
  row("probe/inline/gap-periods-input-toggle", "Inline periods-to-toggle gap", "spacing", "input/inline", css("inlineSide", "rowGap"), "inline", "md.comp.time-pickers.inline.gap.periods-input-toggle"),
  // Baseline period-selector hover and pressed state-layer opacities (translucent fill on unselected period).
  row("probe/dial/period-hover-opacity", "Period hover state-layer opacity", "colour", "dial/period-unselected/hover/light", opacity("restPeriod"), "dial", "md.comp.time-picker.period-selector.hover.state-layer.opacity"),
  row("probe/dial/period-pressed-opacity", "Period pressed state-layer opacity", "colour", "dial/period-unselected/pressed/light", opacity("restPeriod"), "dial", "md.comp.time-picker.period-selector.pressed.state-layer.opacity"),
  row("probe/input/period-hover-opacity", "Period hover state-layer opacity", "colour", "input/period-unselected/hover/light", opacity("restPeriod"), "input", "md.comp.time-input.period-selector.hover.state-layer.opacity"),
  row("probe/input/period-pressed-opacity", "Period pressed state-layer opacity", "colour", "input/period-unselected/pressed/light", opacity("restPeriod"), "input", "md.comp.time-input.period-selector.pressed.state-layer.opacity"),
  // M3 Scroll fields (https://m3.material.io/components/scroll-fields/specs, read 2026-12-06).
  scrollRow("probe/scroll-field/container-color", "Scroll field container colour", "colour", "input/scroll/light", css("scroll", "backgroundColor"), "md.comp.scroll-field.container.color"),
  scrollRow("probe/scroll-field/container-shape", "Scroll field container shape", "shape", "input/scroll/light", corner("scroll"), "md.comp.scroll-field.container.shape"),
  scrollRow("probe/scroll-field/container-height", "Scroll field container height", "size", "standalone/scroll-field/light", height("standaloneScroll"), "md.comp.scroll-field.container.height"),
  scrollRow("probe/scroll-field/container-min-height", "Scroll field container min height", "size", "input/scroll/light", css("scroll", "minHeight"), "md.comp.scroll-field.container.min-height"),
  scrollRow("probe/scroll-field/container-2-digits-min-width", "Scroll field 2-digit min width", "size", "input/scroll/light", width("scroll"), "md.comp.scroll-field.container-2-digits.min-width"),
  scrollRow("probe/scroll-field/container-3-digits-min-width", "Scroll field 3-digit min width", "size", "standalone/scroll-field-medium/light", width("standaloneScroll"), "md.comp.scroll-field.container-3-digits.min-width"),
  scrollRow("probe/scroll-field/container-4-digits-min-width", "Scroll field 4-digit min width", "size", "standalone/scroll-field-large/light", width("standaloneScroll"), "md.comp.scroll-field.container-4-digits.min-width"),
  scrollRow("probe/scroll-field/items-gap", "Scroll field items gap", "spacing", "input/scroll/light", { part: "scrollSelectedItem", gap: "vertical", relativeTo: "scrollNextItem" }, "md.comp.scroll-field.items.gap"),
  scrollRow("probe/scroll-field/item-selected-color", "Scroll field selected item colour", "colour", "input/scroll/light", css("scrollSelectedLabel", "color"), "md.comp.scroll-field.item.selected.color"),
  scrollRow("probe/scroll-field/item-unselected-color", "Scroll field unselected item colour", "colour", "input/scroll/light", css("scrollUnselectedLabel", "color"), "md.comp.scroll-field.item.unselected.color"),
  scrollRow("probe/scroll-field/item-selected-type", "Scroll field selected item typography", "typography", "input/scroll/light", { part: "scrollSelectedLabel", style: "fontSize", requireFont: "Google Sans" }, "md.comp.scroll-field.item.selected.label-text.type"),
  scrollRow("probe/scroll-field/item-unselected-type", "Scroll field unselected item typography", "typography", "input/scroll/light", { part: "scrollUnselectedPainted", style: "fontSize", requireFont: "Google Sans" }, "md.comp.scroll-field.item.unselected.label-text.type"),
  scrollRow("probe/scroll-field/focused-indicator-color", "Scroll field focus indicator colour", "focus", "input/v3/scroll/field-focus", css("stateTarget", "outlineColor"), "md.comp.scroll-field.focused.indicator.color"),
  scrollRow("probe/scroll-field/focused-indicator-thickness", "Scroll field focus indicator thickness", "focus", "input/v3/scroll/field-focus", css("stateTarget", "outlineWidth"), "md.comp.scroll-field.focused.indicator.thickness"),
  scrollRow("probe/scroll-field/focused-indicator-offset", "Scroll field focus indicator outer offset", "focus", "input/v3/scroll/field-focus", css("stateTarget", "outlineOffset"), "md.comp.scroll-field.focused.indicator.outline.outer-offset"),
  scrollRow("probe/scroll-field/state-layer-color", "Scroll field hover state-layer colour", "colour", "input/scroll-hover/light", blendedColour("scroll", "input/scroll/light", 0.08), "md.comp.scroll-field.state-layer.color"),
  scrollRow("probe/scroll-field/hovered-state-layer-opacity", "Scroll field hover state-layer opacity", "colour", "input/scroll-hover/light", blendedOpacity("scroll", "input/scroll/light", "OnSurface"), "md.comp.scroll-field.hovered.state-layer.opacity"),
  scrollRow("probe/scroll-field/focused-state-layer-opacity", "Scroll field focus state-layer opacity", "colour", "input/v3/scroll/field-focus", blendedOpacity("stateTarget", "input/scroll/light", "OnSurface"), "md.comp.scroll-field.focused.state-layer.opacity"),
  scrollRow("probe/scroll-field/active-caret-color", "Scroll field active caret colour", "colour", "input/scroll-active/light", css("hours", "caretColor"), "md.comp.scroll-field.active.caret.color"),
  scrollRow("probe/scroll-field/active-item-selected-color", "Scroll field active selected item colour", "colour", "input/scroll-active/light", css("hours", "color"), "md.comp.scroll-field.active.item.selected.color"),
  scrollRow("probe/scroll-field/active-container-outline-color", "Scroll field active container outline colour", "colour", "input/scroll-active/light", css("hours", "borderTopColor"), "md.comp.scroll-field.active.container.outline.color"),
  scrollRow("probe/scroll-field/active-container-outline-width", "Scroll field active container outline width", "size", "input/scroll-active/light", css("hours", "borderTopWidth"), "md.comp.scroll-field.active.container.outline.width"),
  scrollRow("probe/scroll-field/container-disabled-opacity", "Scroll field disabled container opacity", "colour", "input/scroll-disabled/light", opacity("inlineScroll"), "md.comp.scroll-field.container.disabled.opacity"),
  scrollRow("probe/scroll-field/item-disabled-opacity", "Scroll field disabled item opacity", "colour", "input/scroll-disabled/light", { part: "inlineScrollSelectedLabel", read: "opacity", paint: "color" }, "md.comp.scroll-field.item.disabled.opacity"),
  scrollRow("probe/scroll-field/active-item-selected-disabled-color", "Scroll field active disabled item colour", "colour", "input/scroll-disabled/light", css("inlineScrollSelectedLabel", "color"), "md.comp.scroll-field.active.item.selected.disabled.color"),
  scrollRow("probe/scroll-field/active-container-disabled-outline-color", "Scroll field active disabled outline colour", "colour", "input/scroll-active-disabled/light", css("inline", "borderTopColor"), "md.comp.scroll-field.active.container.disabled.outline.color"),
  scrollRow("probe/scroll-field/active-container-disabled-outline-opacity", "Scroll field active disabled outline opacity", "colour", "input/scroll-active-disabled/light", { part: "inline", read: "opacity", paint: "borderTopColor" }, "md.comp.scroll-field.active.container.disabled.outline.opacity"),
  // Resolved composite typography (.type) tokens: all 5 metrics (font-family, size, weight, line-height, tracking) recorded and verified.
  row("probe/expressive/period-unselected-type", "Expressive unselected period label typography", "typography", "input/scroll", { part: "restPeriod", style: "fontSize", requireFont: "Google Sans Text" }, "expressive", "md.comp.time-pickers.period-selector.unselected.label-text.type"),
  row("probe/expressive/period-selected-type", "Expressive selected period label typography", "typography", "input/scroll", { part: "selectedPeriod", style: "fontSize", requireFont: "Google Sans Text" }, "expressive", "md.comp.time-pickers.period-selector.selected.label-text.type"),
  row("probe/expressive/separator-type", "Expressive separator label typography", "typography", "input/scroll", { part: "separator", style: "fontSize", requireFont: "Google Sans" }, "expressive", "md.comp.time-pickers.separator.label-text.type"),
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
  // M3 Expressive dial, vertical layout (md.comp.time-pickers.dial.*;
  // https://m3.material.io/components/time-pickers/specs, read 2026-12-16).
  row("probe/expressive-dial/face-color", "Expressive dial face colour", "colour", "expressive-dial/vertical/light", css("dial", "backgroundColor"), "expressive", "md.comp.time-pickers.dial.face.container.color"),
  row("probe/expressive-dial/face-size", "Expressive dial face size", "size", "expressive-dial/vertical/light", width("dial"), "expressive", "md.comp.time-pickers.dial.face.container.size"),
  row("probe/expressive-dial/gap-vertical", "Expressive dial display-to-dial gap", "spacing", "expressive-dial/vertical/light", css("content", "rowGap"), "expressive", "md.comp.time-pickers.dial.gap.vertical"),
  row("probe/expressive-dial/hour-selected-color", "Expressive dial selected hour colour", "colour", "expressive-dial/vertical/light", css("dialSelected", "color"), "expressive", "md.comp.time-pickers.dial.hour.selected.label-text.color"),
  row("probe/expressive-dial/hour-unselected-color", "Expressive dial unselected hour colour", "colour", "expressive-dial/vertical/light", css("dialRest", "color"), "expressive", "md.comp.time-pickers.dial.hour.unselected.label-text.color"),
  row("probe/expressive-dial/hour-type", "Expressive dial hour label typography", "typography", "expressive-dial/vertical/light", { part: "dialRest", style: "fontSize", requireFont: "Google Sans Text" }, "expressive", "md.comp.time-pickers.dial.hour.label-text.type"),
  row("probe/expressive-dial/center-color", "Expressive dial centre colour", "colour", "expressive-dial/vertical/light", css("center", "backgroundColor"), "expressive", "md.comp.time-pickers.dial.selector.center.container.color"),
  row("probe/expressive-dial/center-size", "Expressive dial centre size", "size", "expressive-dial/vertical/light", width("center"), "expressive", "md.comp.time-pickers.dial.selector.center.container.size"),
  row("probe/expressive-dial/handle-color", "Expressive dial handle colour", "colour", "expressive-dial/vertical/light", css("handle", "backgroundColor"), "expressive", "md.comp.time-pickers.dial.selector.handle.container.color"),
  row("probe/expressive-dial/handle-size", "Expressive dial handle size", "size", "expressive-dial/vertical/light", width("handle"), "expressive", "md.comp.time-pickers.dial.selector.handle.container.size"),
  row("probe/expressive-dial/handle-layer-color", "Expressive dial selected state-layer colour", "colour", "expressive-dial/vertical/light", css("handleLayer", "backgroundColor"), "expressive", "md.comp.time-pickers.dial.selector.selected.state-layer.color"),
  row("probe/expressive-dial/track-color", "Expressive dial track colour", "colour", "expressive-dial/vertical/light", css("track", "backgroundColor"), "expressive", "md.comp.time-pickers.dial.selector.track.color"),
  row("probe/expressive-dial/track-width", "Expressive dial track width", "size", "expressive-dial/vertical/light", css("track", "width"), "expressive", "md.comp.time-pickers.dial.selector.track.width"),
  row("probe/expressive-dial/vertical-field-width", "Expressive dial vertical field width", "size", "expressive-dial/vertical-24h/light", width("hours"), "expressive", "md.comp.time-pickers.dial.vertical.scroll-field.container.width"),
  // M3 Expressive dial, horizontal layout.
  row("probe/expressive-dial/horizontal-fields-periods-gap", "Expressive dial horizontal fields-to-periods gap", "spacing", "expressive-dial/horizontal/light", css("inputContainer", "rowGap"), "expressive", "md.comp.time-pickers.dial.horizontal.gap.fields-periods"),
  row("probe/expressive-dial/horizontal-gap", "Expressive dial horizontal display-to-dial gap", "spacing", "expressive-dial/horizontal/light", css("content", "columnGap"), "expressive", "md.comp.time-pickers.dial.horizontal.gap.horizontal"),
  row("probe/expressive-dial/horizontal-gap-vertical", "Expressive dial horizontal vertical gap", "spacing", "expressive-dial/horizontal/light", css("surface", "rowGap"), "expressive", "md.comp.time-pickers.dial.horizontal.gap.vertical"),
  row("probe/expressive-dial/horizontal-padding-horizontal", "Expressive dial horizontal padding", "spacing", "expressive-dial/horizontal/light", css("surface", "paddingInlineStart"), "expressive", "md.comp.time-pickers.dial.horizontal.padding.horizontal"),
  row("probe/expressive-dial/horizontal-padding-vertical", "Expressive dial horizontal vertical padding", "spacing", "expressive-dial/horizontal/light", css("surface", "paddingBlockStart"), "expressive", "md.comp.time-pickers.dial.horizontal.padding.vertical"),
  row("probe/expressive-dial/horizontal-period-gap", "Expressive dial horizontal period gap", "spacing", "expressive-dial/horizontal/light", css("period", "columnGap"), "expressive", "md.comp.time-pickers.dial.horizontal.period-selector.gap"),
  row("probe/expressive-dial/horizontal-period-shape", "Expressive dial horizontal selected period shape", "shape", "expressive-dial/horizontal/light", corner("selectedPeriod"), "expressive", "md.comp.time-pickers.dial.horizontal.period-selector.selected.shape"),
  row("probe/expressive-dial/horizontal-period-width", "Expressive dial horizontal period width", "size", "expressive-dial/horizontal/light", width("selectedPeriod"), "expressive", "md.comp.time-pickers.dial.horizontal.period-selector.width"),
  // Inline scroll-field and period-selector layout.
  row("probe/inline/period-shape", "Inline selected period shape", "shape", "input/inline", corner("inlineSelectedPeriod"), "inline", "md.comp.time-pickers.inline.period-selector.selected.shape"),
  row("probe/inline/period-width", "Inline period width", "size", "input/inline", width("inlinePeriod"), "inline", "md.comp.time-pickers.inline.period-selector.width"),
  row("probe/inline/scroll-field-items-gap", "Inline scroll field items gap", "spacing", "input/inline-scroll", { part: "inlineScrollSelectedItem", gap: "vertical", relativeTo: "inlineScrollNextItem" }, "inline", "md.comp.time-pickers.inline.scroll-field.items.gap"),
];
