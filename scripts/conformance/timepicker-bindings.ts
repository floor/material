// Font and separator metrics the existing rows read as a size rather than the token property.
// Each citation is the pinned token table (time picker specs, read 2026-12-06).
import type { Aspect, Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const css = (part: string, style: string): Probe => ({ part, style });
const width = (part: string): Probe => ({ part, box: "width" });
const height = (part: string): Probe => ({ part, box: "height" });
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const opacity = (part: string): Probe => ({ part, read: "opacity" });
const scrollSpec = (token: string, value: string): SpecReference => ({
  value,
  url: "https://m3.material.io/components/scroll-fields/specs",
  section: `Tokens & specs · ${token}`,
  read: "2026-12-06",
});
const scrollRow = (
  key: string, property: string, aspect: Aspect, fixtureCase: string, probe: Probe, token: string, value: string,
): RowSpec => [key, property, aspect, fixtureCase, probe, undefined, "scroll", token, scrollSpec(token, value)];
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
  // M3 Scroll fields (https://m3.material.io/components/scroll-fields/specs, read 2026-12-06).
  scrollRow("probe/scroll-field/container-color", "Scroll field container colour", "colour", "input/scroll/light", css("scroll", "backgroundColor"), "md.comp.scroll-field.container.color", "SurfaceContainerLowest"),
  scrollRow("probe/scroll-field/container-shape", "Scroll field container shape", "shape", "input/scroll/light", corner("scroll"), "md.comp.scroll-field.container.shape", "CornerLarge"),
  scrollRow("probe/scroll-field/container-height", "Scroll field container height", "size", "input/scroll/light", height("scroll"), "md.comp.scroll-field.container.height", "200dp"),
  scrollRow("probe/scroll-field/container-min-height", "Scroll field container min height", "size", "input/scroll/light", height("scroll"), "md.comp.scroll-field.container.min-height", "120dp"),
  scrollRow("probe/scroll-field/container-2-digits-min-width", "Scroll field 2-digit min width", "size", "input/scroll/light", width("scroll"), "md.comp.scroll-field.container-2-digits.min-width", "100dp"),
  scrollRow("probe/scroll-field/items-gap", "Scroll field items gap", "spacing", "input/scroll/light", { part: "scrollSelectedItem", gap: "vertical", relativeTo: "scrollNextItem" }, "md.comp.scroll-field.items.gap", "16dp"),
  scrollRow("probe/scroll-field/item-selected-color", "Scroll field selected item colour", "colour", "input/scroll/light", css("scrollSelectedLabel", "color"), "md.comp.scroll-field.item.selected.color", "OnSurface"),
  scrollRow("probe/scroll-field/item-unselected-color", "Scroll field unselected item colour", "colour", "input/scroll/light", css("scrollUnselectedLabel", "color"), "md.comp.scroll-field.item.unselected.color", "Outline"),
  scrollRow("probe/scroll-field/item-selected-type", "Scroll field selected item typography", "typography", "input/scroll/light", css("scrollSelectedLabel", "fontSize"), "md.comp.scroll-field.item.selected.label-text.type", "DisplayLarge"),
  scrollRow("probe/scroll-field/item-unselected-type", "Scroll field unselected item typography", "typography", "input/scroll/light", css("scrollUnselectedPainted", "fontSize"), "md.comp.scroll-field.item.unselected.label-text.type", "DisplayMedium"),
  scrollRow("probe/scroll-field/focused-indicator-color", "Scroll field focus indicator colour", "focus", "input/scroll-focus/light", css("scroll", "outlineColor"), "md.comp.scroll-field.focused.indicator.color", "Secondary"),
  scrollRow("probe/scroll-field/focused-indicator-thickness", "Scroll field focus indicator thickness", "focus", "input/scroll-focus/light", css("scroll", "outlineWidth"), "md.comp.scroll-field.focused.indicator.thickness", "3dp"),
  scrollRow("probe/scroll-field/focused-indicator-offset", "Scroll field focus indicator outer offset", "focus", "input/scroll-focus/light", css("scroll", "outlineOffset"), "md.comp.scroll-field.focused.indicator.outline.outer-offset", "2dp"),
  scrollRow("probe/scroll-field/state-layer-color", "Scroll field hover state-layer colour", "colour", "input/scroll-hover/light", css("scroll", "backgroundColor"), "md.comp.scroll-field.state-layer.color", "OnSurface"),
  scrollRow("probe/scroll-field/hovered-state-layer-opacity", "Scroll field hover state-layer opacity", "colour", "input/scroll-hover/light", opacity("scroll"), "md.comp.scroll-field.hovered.state-layer.opacity", "0.08"),
  scrollRow("probe/scroll-field/focused-state-layer-opacity", "Scroll field focus state-layer opacity", "colour", "input/scroll-focus/light", opacity("scroll"), "md.comp.scroll-field.focused.state-layer.opacity", "0.1"),
  scrollRow("probe/scroll-field/active-caret-color", "Scroll field active caret colour", "colour", "input/scroll-active/light", css("hours", "caretColor"), "md.comp.scroll-field.active.caret.color", "Primary"),
  scrollRow("probe/scroll-field/active-item-selected-color", "Scroll field active selected item colour", "colour", "input/scroll-active/light", css("hours", "color"), "md.comp.scroll-field.active.item.selected.color", "Primary"),
  scrollRow("probe/scroll-field/active-container-outline-color", "Scroll field active container outline colour", "colour", "input/scroll-active/light", { part: "hours", style: "boxShadow", shadowColour: true }, "md.comp.scroll-field.active.container.outline.color", "Primary"),
  scrollRow("probe/scroll-field/active-container-outline-width", "Scroll field active container outline width", "size", "input/scroll-active/light", css("hours", "borderTopWidth"), "md.comp.scroll-field.active.container.outline.width", "2dp"),
  scrollRow("probe/scroll-field/container-disabled-opacity", "Scroll field disabled container opacity", "colour", "input/scroll-disabled/light", opacity("inlineScroll"), "md.comp.scroll-field.container.disabled.opacity", "0.38"),
  scrollRow("probe/scroll-field/item-disabled-opacity", "Scroll field disabled item opacity", "colour", "input/scroll-disabled/light", { part: "inlineScrollSelectedLabel", read: "opacity", paint: "color" }, "md.comp.scroll-field.item.disabled.opacity", "0.38"),
  scrollRow("probe/scroll-field/active-item-selected-disabled-color", "Scroll field active disabled item colour", "colour", "input/scroll-disabled/light", css("inlineScrollSelectedLabel", "color"), "md.comp.scroll-field.active.item.selected.disabled.color", "OnSurface"),
  scrollRow("probe/scroll-field/active-container-disabled-outline-color", "Scroll field active disabled outline colour", "colour", "input/scroll-active-disabled/light", { part: "inline", style: "boxShadow", shadowColour: true }, "md.comp.scroll-field.active.container.disabled.outline.color", "OnSurface"),
  scrollRow("probe/scroll-field/active-container-disabled-outline-opacity", "Scroll field active disabled outline opacity", "colour", "input/scroll-active-disabled/light", { part: "inline", read: "opacity", paint: "borderTopColor" }, "md.comp.scroll-field.active.container.disabled.outline.opacity", "0.38"),
];
