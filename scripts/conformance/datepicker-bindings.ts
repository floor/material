// src: datepicker M3 token table (dsdb carbon 2026-12-01_23-50-07, read 2026-12-06).
// Each row maps to its md.comp token, named in the trailing comment; values and
// citations live in conformance/spec-values.json.
import type { Probe, RowSpec } from "./matrix-types";

const css = (part: string, style: string): Probe => ({ part, style });
const colour = (part: string): Probe => css(part, "backgroundColor");
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const elevation = (part: string): Probe => ({ part, read: "elevation" });

export const datePickerCoverageSpecs: RowSpec[] = [
  ["modal/container-width", "Container width", "size", "modal/single/day/light", { part: "surface", box: "width" }, "DatePickerModalTokens.ContainerWidth"], // md.comp.date-picker.modal.container.width
  ["modal/container-height", "Container height", "size", "modal/single/day/light", { part: "surface", box: "height" }, "DatePickerModalTokens.ContainerHeight"], // md.comp.date-picker.modal.container.height
  ["modal/container-corner", "Container shape", "shape", "modal/single/day/light", corner("surface"), "DatePickerModalTokens.ContainerShape"], // md.comp.date-picker.modal.container.shape
  ["modal/container-colour", "Container color", "colour", "modal/single/day/light", colour("surface"), "DatePickerModalTokens.ContainerColor"], // md.comp.date-picker.modal.container.color
  ["modal/container-elevation", "Container elevation", "elevation", "modal/single/day/light", elevation("surface"), "DatePickerModalTokens.ContainerElevation"], // md.comp.date-picker.modal.container.elevation
  ["modal/header-height", "Header container height", "size", "modal/single/day/light", { part: "header", box: "height" }, "DatePickerModalTokens.HeaderContainerHeight"], // md.comp.date-picker.modal.header.container.height
  ["modal/header-width", "Header container width", "size", "modal/single/day/light", { part: "header", box: "width" }, "DatePickerModalTokens.HeaderContainerWidth"], // md.comp.date-picker.modal.header.container.width
  ["modal/headline-colour", "Header headline color", "colour", "modal/single/day/light", css("headline", "color")], // md.comp.date-picker.modal.header.headline.color
  ["modal/headline-size", "Header headline size", "typography", "modal/single/day/light", css("headline", "fontSize")], // md.comp.date-picker.modal.header.headline.size
  ["modal/headline-line-height", "Header headline line height", "typography", "modal/single/day/light", css("headline", "lineHeight")], // md.comp.date-picker.modal.header.headline.line-height
  ["modal/headline-tracking", "Header headline tracking", "typography", "modal/single/day/light", css("headline", "letterSpacing")], // md.comp.date-picker.modal.header.headline.tracking
  ["modal/headline-weight", "Header headline weight", "typography", "modal/single/day/light", css("headline", "fontWeight")], // md.comp.date-picker.modal.header.headline.weight
  ["modal/support-colour", "Header supporting text color", "colour", "modal/single/day/light", css("support", "color")], // md.comp.date-picker.modal.header.supporting-text.color
  ["modal/support-size", "Header supporting text size", "typography", "modal/single/day/light", css("support", "fontSize")], // md.comp.date-picker.modal.header.supporting-text.size
  ["modal/support-line-height", "Header supporting text line height", "typography", "modal/single/day/light", css("support", "lineHeight")], // md.comp.date-picker.modal.header.supporting-text.line-height
  ["modal/support-tracking", "Header supporting text tracking", "typography", "modal/single/day/light", css("support", "letterSpacing")], // md.comp.date-picker.modal.header.supporting-text.tracking
  ["modal/support-weight", "Header supporting text weight", "typography", "modal/single/day/light", css("support", "fontWeight")], // md.comp.date-picker.modal.header.supporting-text.weight
  ["modal/range-headline-size", "Range selection header headline size", "typography", "modal/range/day/light", css("headline", "fontSize")], // md.comp.date-picker.modal.range-selection.header.headline.size
  ["modal/range-headline-line-height", "Range selection header headline line height", "typography", "modal/range/day/light", css("headline", "lineHeight")], // md.comp.date-picker.modal.range-selection.header.headline.line-height
  ["modal/range-headline-tracking", "Range selection header headline tracking", "typography", "modal/range/day/light", css("headline", "letterSpacing")], // md.comp.date-picker.modal.range-selection.header.headline.tracking
  ["modal/range-headline-weight", "Range selection header headline weight", "typography", "modal/range/day/light", css("headline", "fontWeight")], // md.comp.date-picker.modal.range-selection.header.headline.weight
  ["modal/range-header-height", "Range selection header container height", "size", "modal/range/day/light", { part: "header", box: "height" }, "DatePickerModalTokens.RangeSelectionHeaderContainerHeight"], // md.comp.date-picker.modal.range-selection.header.container.height
  ["modal/date-container-width", "Date container width", "size", "modal/single/day/light", { part: "dayLayer", box: "width" }, "DatePickerModalTokens.DateContainerWidth"], // md.comp.date-picker.modal.date.container.width
  ["modal/date-container-height", "Date container height", "size", "modal/single/day/light", { part: "dayLayer", box: "height" }, "DatePickerModalTokens.DateContainerHeight"], // md.comp.date-picker.modal.date.container.height
  ["modal/date-container-corner", "Date container shape", "shape", "modal/single/day/light", corner("dayLayer"), "DatePickerModalTokens.DateContainerShape"], // md.comp.date-picker.modal.date.container.shape
  ["modal/date-selected-container-colour", "Date selected container color", "colour", "modal/single/day/light", colour("selectedInk"), "DatePickerModalTokens.DateSelectedContainerColor"], // md.comp.date-picker.modal.date.selected.container.color
  ["modal/date-today-outline-colour", "Date today container outline color", "colour", "modal/single/day/light", css("todayInk", "borderTopColor")], // md.comp.date-picker.modal.date.today.container.outline.color
  ["modal/date-today-outline-width", "Date today container outline width", "size", "modal/single/day/light", css("todayInk", "borderTopWidth"), "DatePickerModalTokens.DateTodayContainerOutlineWidth"], // md.comp.date-picker.modal.date.today.container.outline.width
  ["modal/date-selected-label-colour", "Date selected label text color", "colour", "modal/single/day/light", css("selected", "color")], // md.comp.date-picker.modal.date.selected.label-text.color
  ["modal/date-today-label-colour", "Date today label text color", "colour", "modal/single/day/light", css("today", "color")], // md.comp.date-picker.modal.date.today.label-text.color
  ["modal/date-unselected-label-colour", "Date unselected label text color", "colour", "modal/single/day/light", css("day", "color")], // md.comp.date-picker.modal.date.unselected.label-text.color
  ["modal/date-label-size", "Date label text size", "typography", "modal/single/day/light", css("day", "fontSize")], // md.comp.date-picker.modal.date.label-text.size
  ["modal/date-label-line-height", "Date label text line height", "typography", "modal/single/day/light", css("day", "lineHeight")], // md.comp.date-picker.modal.date.label-text.line-height
  ["modal/date-label-tracking", "Date label text tracking", "typography", "modal/single/day/light", css("day", "letterSpacing")], // md.comp.date-picker.modal.date.label-text.tracking
  ["modal/date-label-weight", "Date label text weight", "typography", "modal/single/day/light", css("day", "fontWeight")], // md.comp.date-picker.modal.date.label-text.weight
  ["modal/date-state-layer-width", "Date state layer width", "size", "modal/single/day/light", { part: "dayLayer", box: "width" }, "DatePickerModalTokens.DateStateLayerWidth"], // md.comp.date-picker.modal.date.state-layer.width
  ["modal/date-state-layer-height", "Date state layer height", "size", "modal/single/day/light", { part: "dayLayer", box: "height" }, "DatePickerModalTokens.DateStateLayerHeight"], // md.comp.date-picker.modal.date.state-layer.height
  ["modal/date-state-layer-corner", "Date state layer shape", "shape", "modal/single/day/light", corner("dayLayer"), "DatePickerModalTokens.DateStateLayerShape"], // md.comp.date-picker.modal.date.state-layer.shape
  ["modal/date-hover-layer-colour", "Date unselected hover state layer color", "colour", "modal/hover", colour("dayLayer")], // md.comp.date-picker.modal.date.unselected.hover.state-layer.color
  ["modal/date-focus-layer-colour", "Date unselected focus state layer color", "colour", "modal/focus", colour("dayLayer")], // md.comp.date-picker.modal.date.unselected.focus.state-layer.color
  ["modal/date-pressed-layer-colour", "Date unselected pressed state layer color", "colour", "modal/pressed", colour("dayLayer")], // md.comp.date-picker.modal.date.unselected.pressed.state-layer.color
  ["modal/date-hover-layer-opacity", "Date hover state layer opacity", "colour", "modal/hover", css("dayLayer", "opacity")], // md.comp.date-picker.modal.date.hover.state-layer.opacity
  ["modal/date-focus-layer-opacity", "Date focus state layer opacity", "colour", "modal/focus", css("dayLayer", "opacity")], // md.comp.date-picker.modal.date.focus.state-layer.opacity
  ["modal/date-pressed-layer-opacity", "Date pressed state layer opacity", "colour", "modal/pressed", css("dayLayer", "opacity")], // md.comp.date-picker.modal.date.pressed.state-layer.opacity
  ["modal/weekdays-label-colour", "Weekdays label text color", "colour", "modal/single/day/light", css("weekday", "color")], // md.comp.date-picker.modal.weekdays.label-text.color
  ["modal/weekdays-label-size", "Weekdays label text size", "typography", "modal/single/day/light", css("weekday", "fontSize")], // md.comp.date-picker.modal.weekdays.label-text.size
  ["modal/weekdays-label-line-height", "Weekdays label text line height", "typography", "modal/single/day/light", css("weekday", "lineHeight")], // md.comp.date-picker.modal.weekdays.label-text.line-height
  ["modal/weekdays-label-tracking", "Weekdays label text tracking", "typography", "modal/single/day/light", css("weekday", "letterSpacing")], // md.comp.date-picker.modal.weekdays.label-text.tracking
  ["modal/weekdays-label-weight", "Weekdays label text weight", "typography", "modal/single/day/light", css("weekday", "fontWeight")], // md.comp.date-picker.modal.weekdays.label-text.weight
  ["modal/year-container-width", "Year selection year container width", "size", "modal/single/year/light", { part: "year", box: "width" }, "DatePickerModalTokens.SelectionYearContainerWidth"], // md.comp.date-picker.modal.year-selection.year.container.width
  ["modal/year-container-height", "Year selection year container height", "size", "modal/single/year/light", { part: "year", box: "height" }, "DatePickerModalTokens.SelectionYearContainerHeight"], // md.comp.date-picker.modal.year-selection.year.container.height
  ["modal/year-selected-container-colour", "Year selection year selected container color", "colour", "modal/single/year/light", colour("selectedYear"), "DatePickerModalTokens.SelectionYearSelectedContainerColor"], // md.comp.date-picker.modal.year-selection.year.selected.container.color
  ["modal/year-selected-label-colour", "Year selection year selected label text color", "colour", "modal/single/year/light", css("selectedYear", "color")], // md.comp.date-picker.modal.year-selection.year.selected.label-text.color
  ["modal/year-unselected-label-colour", "Year selection year unselected label text color", "colour", "modal/single/year/light", css("year", "color")], // md.comp.date-picker.modal.year-selection.year.unselected.label-text.color
  ["modal/year-label-size", "Year selection year label text size", "typography", "modal/single/year/light", css("year", "fontSize")], // md.comp.date-picker.modal.year-selection.year.label-text.size
  ["modal/year-label-line-height", "Year selection year label text line height", "typography", "modal/single/year/light", css("year", "lineHeight")], // md.comp.date-picker.modal.year-selection.year.label-text.line-height
  ["modal/year-label-tracking", "Year selection year label text tracking", "typography", "modal/single/year/light", css("year", "letterSpacing")], // md.comp.date-picker.modal.year-selection.year.label-text.tracking
  ["modal/year-label-weight", "Year selection year label text weight", "typography", "modal/single/year/light", css("year", "fontWeight")], // md.comp.date-picker.modal.year-selection.year.label-text.weight
  ["modal/year-state-layer-width", "Year selection year state layer width", "size", "modal/single/year/light", { part: "year", box: "width" }, "DatePickerModalTokens.SelectionYearStateLayerWidth"], // md.comp.date-picker.modal.year-selection.year.state-layer.width
  ["modal/year-state-layer-height", "Year selection year state layer height", "size", "modal/single/year/light", { part: "year", box: "height" }, "DatePickerModalTokens.SelectionYearStateLayerHeight"], // md.comp.date-picker.modal.year-selection.year.state-layer.height
  ["modal/year-state-layer-corner", "Year selection year state layer shape", "shape", "modal/single/year/light", corner("year"), "DatePickerModalTokens.SelectionYearStateLayerShape"], // md.comp.date-picker.modal.year-selection.year.state-layer.shape
  ["modal/range-indicator-colour", "Range selection active indicator container color", "colour", "modal/range/day/light", colour("rangeContinuation"), "DatePickerModalTokens.RangeSelectionActiveIndicatorContainerColor"], // md.comp.date-picker.modal.range-selection.active-indicator.container.color
  ["modal/range-indicator-height", "Range selection active indicator container height", "size", "modal/range/day/light", { part: "rangeContinuation", box: "height" }, "DatePickerModalTokens.RangeSelectionActiveIndicatorContainerHeight"], // md.comp.date-picker.modal.range-selection.active-indicator.container.height
  ["modal/range-indicator-corner", "Range selection active indicator container shape", "shape", "modal/range/day/light", corner("rangeContinuation"), "DatePickerModalTokens.RangeSelectionActiveIndicatorContainerShape"], // md.comp.date-picker.modal.range-selection.active-indicator.container.shape
  ["modal/range-container-elevation", "Range selection container elevation", "elevation", "modal/range/day/light", elevation("surface"), "DatePickerModalTokens.RangeSelectionContainerElevation"], // md.comp.date-picker.modal.range-selection.container.elevation
  ["modal/range-container-corner", "Range selection container shape", "shape", "modal/range/day/light", corner("surface"), "DatePickerModalTokens.RangeSelectionContainerShape"], // md.comp.date-picker.modal.range-selection.container.shape
  ["modal/range-in-range-label-colour", "Range selection date in range label text color", "colour", "modal/range/day/light", css("rangeLabel", "color")], // md.comp.date-picker.modal.range-selection.date.in-range.label-text.color
  ["modal/range-subhead-colour", "Range selection month subhead color", "colour", "modal/range/day/light", css("subhead", "color")], // md.comp.date-picker.modal.range-selection.month.subhead.color
  ["modal/range-subhead-size", "Range selection month subhead size", "typography", "modal/range/day/light", css("subhead", "fontSize")], // md.comp.date-picker.modal.range-selection.month.subhead.size
  ["modal/range-subhead-line-height", "Range selection month subhead line height", "typography", "modal/range/day/light", css("subhead", "lineHeight")], // md.comp.date-picker.modal.range-selection.month.subhead.line-height
  ["modal/range-subhead-tracking", "Range selection month subhead tracking", "typography", "modal/range/day/light", css("subhead", "letterSpacing")], // md.comp.date-picker.modal.range-selection.month.subhead.tracking
  ["modal/range-subhead-weight", "Range selection month subhead weight", "typography", "modal/range/day/light", css("subhead", "fontWeight")], // md.comp.date-picker.modal.range-selection.month.subhead.weight
  ["docked/container-width", "Container width", "size", "docked/single/day/light", { part: "surface", box: "width" }], // md.comp.date-picker.docked.container.width
  ["docked/container-height", "Container height", "size", "docked/single/day/light", { part: "surface", box: "height" }], // md.comp.date-picker.docked.container.height
  ["docked/container-corner", "Container shape", "shape", "docked/single/day/light", corner("surface")], // md.comp.date-picker.docked.container.shape
  ["docked/container-colour", "Container color", "colour", "docked/single/day/light", colour("surface")], // md.comp.date-picker.docked.container.color
  ["docked/container-elevation", "Container elevation", "elevation", "docked/single/day/light", elevation("surface")], // md.comp.date-picker.docked.container.elevation
  ["docked/header-height", "Header height", "size", "docked/single/day/light", { part: "navigation", box: "height" }], // md.comp.date-picker.docked.header.height
  ["docked/date-container-width", "Date container width", "size", "docked/single/day/light", { part: "dayLayer", box: "width" }], // md.comp.date-picker.docked.date.container.width
  ["docked/date-container-height", "Date container height", "size", "docked/single/day/light", { part: "dayLayer", box: "height" }], // md.comp.date-picker.docked.date.container.height
  ["docked/date-container-corner", "Date container shape", "shape", "docked/single/day/light", corner("dayLayer")], // md.comp.date-picker.docked.date.container.shape
  ["docked/date-selected-container-colour", "Date selected container color", "colour", "docked/single/day/light", colour("selectedInk")], // md.comp.date-picker.docked.date.selected.container.color
  ["docked/date-today-outline-colour", "Date today container outline color", "colour", "docked/single/day/light", css("todayInk", "borderTopColor")], // md.comp.date-picker.docked.date.today.container.outline.color
  ["docked/date-today-outline-width", "Date today container outline width", "size", "docked/single/day/light", css("todayInk", "borderTopWidth")], // md.comp.date-picker.docked.date.today.container.outline.width
  ["docked/date-selected-label-colour", "Date selected label text color", "colour", "docked/single/day/light", css("selected", "color")], // md.comp.date-picker.docked.date.selected.label-text.color
  ["docked/date-today-label-colour", "Date today label text color", "colour", "docked/single/day/light", css("today", "color")], // md.comp.date-picker.docked.date.today.label-text.color
  ["docked/date-unselected-label-colour", "Date unselected label text color", "colour", "docked/single/day/light", css("day", "color")], // md.comp.date-picker.docked.date.unselected.label-text.color
  ["docked/date-outside-label-colour", "Date unselected outside month label text color", "colour", "docked/single/day/light", css("outside", "color")], // md.comp.date-picker.docked.date.unselected.outside-month.label-text.color
  ["docked/date-outside-label-opacity", "Date unselected outside month label text opacity", "colour", "docked/single/day/light", css("outside", "opacity")], // md.comp.date-picker.docked.date.unselected.outside-month.label-text.opacity
  ["docked/date-label-size", "Date label text size", "typography", "docked/single/day/light", css("day", "fontSize")], // md.comp.date-picker.docked.date.label-text.size
  ["docked/date-label-line-height", "Date label text line height", "typography", "docked/single/day/light", css("day", "lineHeight")], // md.comp.date-picker.docked.date.label-text.line-height
  ["docked/date-label-tracking", "Date label text tracking", "typography", "docked/single/day/light", css("day", "letterSpacing")], // md.comp.date-picker.docked.date.label-text.tracking
  ["docked/date-label-weight", "Date label text weight", "typography", "docked/single/day/light", css("day", "fontWeight")], // md.comp.date-picker.docked.date.label-text.weight
  ["docked/date-state-layer-width", "Date state layer width", "size", "docked/single/day/light", { part: "dayLayer", box: "width" }], // md.comp.date-picker.docked.date.state-layer.width
  ["docked/date-state-layer-height", "Date state layer height", "size", "docked/single/day/light", { part: "dayLayer", box: "height" }], // md.comp.date-picker.docked.date.state-layer.height
  ["docked/date-state-layer-corner", "Date state layer shape", "shape", "docked/single/day/light", corner("dayLayer")], // md.comp.date-picker.docked.date.state-layer.shape
  ["docked/date-hover-layer-colour", "Date unselected hover state layer color", "colour", "docked/hover", colour("dayLayer")], // md.comp.date-picker.docked.date.unselected.hover.state-layer.color
  ["docked/date-focus-layer-colour", "Date unselected focus state layer color", "colour", "docked/focus", colour("dayLayer")], // md.comp.date-picker.docked.date.unselected.focus.state-layer.color
  ["docked/date-pressed-layer-colour", "Date unselected pressed state layer color", "colour", "docked/pressed", colour("dayLayer")], // md.comp.date-picker.docked.date.unselected.pressed.state-layer.color
  ["docked/date-hover-layer-opacity", "Date hover state layer opacity", "colour", "docked/hover", css("dayLayer", "opacity")], // md.comp.date-picker.docked.date.hover.state-layer.opacity
  ["docked/date-focus-layer-opacity", "Date focus state layer opacity", "colour", "docked/focus", css("dayLayer", "opacity")], // md.comp.date-picker.docked.date.focus.state-layer.opacity
  ["docked/date-pressed-layer-opacity", "Date pressed state layer opacity", "colour", "docked/pressed", css("dayLayer", "opacity")], // md.comp.date-picker.docked.date.pressed.state-layer.opacity
  ["docked/weekdays-label-colour", "Weekdays label text color", "colour", "docked/single/day/light", css("weekday", "color")], // md.comp.date-picker.docked.weekdays.label-text.color
  ["docked/weekdays-label-size", "Weekdays label text size", "typography", "docked/single/day/light", css("weekday", "fontSize")], // md.comp.date-picker.docked.weekdays.label-text.size
  ["docked/weekdays-label-line-height", "Weekdays label text line height", "typography", "docked/single/day/light", css("weekday", "lineHeight")], // md.comp.date-picker.docked.weekdays.label-text.line-height
  ["docked/weekdays-label-tracking", "Weekdays label text tracking", "typography", "docked/single/day/light", css("weekday", "letterSpacing")], // md.comp.date-picker.docked.weekdays.label-text.tracking
  ["docked/weekdays-label-weight", "Weekdays label text weight", "typography", "docked/single/day/light", css("weekday", "fontWeight")], // md.comp.date-picker.docked.weekdays.label-text.weight
  ["docked/menu-button-height", "Menu button container height", "size", "docked/single/day/light", { part: "monthSelector", box: "height" }], // md.comp.date-picker.docked.menu-button.container.height
  ["docked/menu-button-corner", "Menu button container shape", "shape", "docked/single/day/light", corner("monthSelector")], // md.comp.date-picker.docked.menu-button.container.shape
  ["docked/menu-button-icon-colour", "Menu button icon color", "colour", "docked/single/day/light", css("monthSelector", "color")], // md.comp.date-picker.docked.menu-button.icon.color
  ["docked/menu-button-icon-size", "Menu button icon size", "size", "docked/single/day/light", { part: "monthSelectorIcon", box: "width" }], // md.comp.date-picker.docked.menu-button.icon.size
  ["docked/menu-button-label-colour", "Menu button label text color", "colour", "docked/single/day/light", css("monthSelector", "color")], // md.comp.date-picker.docked.menu-button.label-text.color
  ["docked/menu-button-label-size", "Menu button label text size", "typography", "docked/single/day/light", css("monthSelector", "fontSize")], // md.comp.date-picker.docked.menu-button.label-text.size
  ["docked/menu-button-label-tracking", "Menu button label text tracking", "typography", "docked/single/day/light", css("monthSelector", "letterSpacing")], // md.comp.date-picker.docked.menu-button.label-text.tracking
  ["docked/menu-list-item-height", "Menu list item container height", "size", "docked/single/month/light", { part: "monthItem", box: "height" }], // md.comp.date-picker.docked.menu.list-item.container.height
  ["docked/menu-list-item-label-colour", "Menu list item label text color", "colour", "docked/single/month/light", css("monthItem", "color")], // md.comp.date-picker.docked.menu.list-item.label-text.color
  ["docked/menu-list-item-label-size", "Menu list item label text size", "typography", "docked/single/month/light", css("monthItem", "fontSize")], // md.comp.date-picker.docked.menu.list-item.label-text.size
  ["docked/menu-list-item-label-tracking", "Menu list item label text tracking", "typography", "docked/single/month/light", css("monthItem", "letterSpacing")], // md.comp.date-picker.docked.menu.list-item.label-text.tracking
  ["docked/menu-list-item-selected-colour", "Menu list item selected container color", "colour", "docked/single/month/light", colour("selectedMonth")], // md.comp.date-picker.docked.menu.list-item.selected.container.color
  ["docked/menu-list-item-icon-colour", "Menu list item selected leading icon color", "colour", "docked/single/year/light", css("monthItem", "color")], // md.comp.date-picker.docked.menu.list-item.selected.leading-icon.color
  ["docked/menu-list-item-icon-size", "Menu list item selected leading icon size", "size", "docked/single/year/light", { part: "yearLeadingIcon", box: "width" }], // md.comp.date-picker.docked.menu.list-item.selected.leading-icon.size
  ["input/container-width", "Container width", "size", "modal-input/single/day/light", { part: "surface", box: "width" }, "DateInputModalTokens.ContainerWidth"], // md.comp.date-input.modal.container.width
  ["input/container-height", "Container height", "size", "modal-input/single/day/light", { part: "surface", box: "height" }, "DateInputModalTokens.ContainerHeight"], // md.comp.date-input.modal.container.height
  ["input/container-corner", "Container shape", "shape", "modal-input/single/day/light", corner("surface"), "DateInputModalTokens.ContainerShape"], // md.comp.date-input.modal.container.shape
  ["input/container-colour", "Container color", "colour", "modal-input/single/day/light", colour("surface"), "DateInputModalTokens.ContainerColor"], // md.comp.date-input.modal.container.color
  ["input/container-elevation", "Container elevation", "elevation", "modal-input/single/day/light", elevation("surface"), "DateInputModalTokens.ContainerElevation"], // md.comp.date-input.modal.container.elevation
  ["input/header-height", "Header container height", "size", "modal-input/single/day/light", { part: "header", box: "height" }, "DateInputModalTokens.HeaderContainerHeight"], // md.comp.date-input.modal.header.container.height
  ["input/header-width", "Header container width", "size", "modal-input/single/day/light", { part: "header", box: "width" }, "DateInputModalTokens.HeaderContainerWidth"], // md.comp.date-input.modal.header.container.width
  ["input/headline-colour", "Header headline color", "colour", "modal-input/single/day/light", css("headline", "color")], // md.comp.date-input.modal.header.headline.color
  ["input/headline-size", "Header headline size", "typography", "modal-input/single/day/light", css("headline", "fontSize")], // md.comp.date-input.modal.header.headline.size
  ["input/headline-line-height", "Header headline line height", "typography", "modal-input/single/day/light", css("headline", "lineHeight")], // md.comp.date-input.modal.header.headline.line-height
  ["input/headline-tracking", "Header headline tracking", "typography", "modal-input/single/day/light", css("headline", "letterSpacing")], // md.comp.date-input.modal.header.headline.tracking
  ["input/headline-weight", "Header headline weight", "typography", "modal-input/single/day/light", css("headline", "fontWeight")], // md.comp.date-input.modal.header.headline.weight
  ["input/support-colour", "Header supporting text color", "colour", "modal-input/single/day/light", css("support", "color")], // md.comp.date-input.modal.header.supporting-text.color
  ["input/support-size", "Header supporting text size", "typography", "modal-input/single/day/light", css("support", "fontSize")], // md.comp.date-input.modal.header.supporting-text.size
  ["input/support-line-height", "Header supporting text line height", "typography", "modal-input/single/day/light", css("support", "lineHeight")], // md.comp.date-input.modal.header.supporting-text.line-height
  ["input/support-tracking", "Header supporting text tracking", "typography", "modal-input/single/day/light", css("support", "letterSpacing")], // md.comp.date-input.modal.header.supporting-text.tracking
  ["input/support-weight", "Header supporting text weight", "typography", "modal-input/single/day/light", css("support", "fontWeight")], // md.comp.date-input.modal.header.supporting-text.weight,
];
