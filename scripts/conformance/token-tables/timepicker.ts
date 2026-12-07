import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: {
    container: "surface",
    "focus-visible.indicator.color": "selectedPeriod",
  },
  cases: [
    { match: {}, fixtureCase: "dial/base/light" },
    { match: { state: "focus-visible" }, fixtureCase: "input/period-selected/focus/light" },
  ],
  approved: {
    "md.comp.time-picker.clock-dial.selector.center.container.size": "timepicker/dial-centre-size",
    "md.comp.time-picker.clock-dial.selector.handle.container.size": "timepicker/dial-handle-size",
    "md.comp.time-picker.clock-dial.selector.track.container.width": "timepicker/dial-track-width",
    "md.comp.time-picker.clock-dial.container.size": "timepicker/dial-diameter",
    "md.comp.time-picker.container.color": "timepicker/dialog-colour/dial",
    "md.comp.time-picker.container.shape": "timepicker/dialog-corner/dial",
    "md.comp.time-picker.period-selector.horizontal.container.height": "timepicker/period-height/dial-horizontal",
    "md.comp.time-picker.period-selector.horizontal.container.width": "timepicker/period-width/dial-horizontal",
    "md.comp.time-picker.period-selector.vertical.container.height": "timepicker/period-height/dial-vertical",
    "md.comp.time-picker.period-selector.vertical.container.width": "timepicker/period-width/dial-vertical",
    "md.comp.time-picker.period-selector.label-text.tracking": "timepicker/period-tracking/dial",
    "md.comp.time-picker.time-selector.container.height": "timepicker/time-selector-height/dial-vertical",
    "md.comp.time-picker.time-selector.container.width": "timepicker/time-selector-width/dial-vertical",
    "md.comp.time-picker.time-selector.24h-vertical.container.width": "timepicker/time-selector-width/dial-vertical-24h",
    "md.comp.time-input.container.shape": "timepicker/dialog-corner/input",
    "md.comp.time-input.period-selector.container.height": "timepicker/period-height/input",
    "md.comp.time-input.period-selector.container.width": "timepicker/period-width/input",
    "md.comp.time-input.time-input-field.container.height": "timepicker/time-field-height/input",
    "md.comp.time-input.time-input-field.container.width": "timepicker/time-field-width/input",
    "md.comp.time-input.focus.indicator.outline.offset": "timepicker/focus-indicator/input/period-focus",
    "md.comp.time-input.focus.indicator.thickness": "timepicker/focus-indicator/input/period-focus",
    "md.comp.time-input.focus.indicator.color": "timepicker/focus-indicator/input/period-focus",
  },
  manual: [
    ...["color", "elevation", "shape"].map(property => ({
      suffix: `md.comp.time-input.container.${property}`,
      reason: "The input surface needs its own case. The shared parser currently gives dial and input container tokens the same match.",
    })),
    { suffix: "surface-tint-layer.color", reason: "The fixture reads the completed surface paint without isolating an elevation tint layer." },
    { suffix: "indicator.thickness", reason: "The outline width is measurable once the shared generator resolves the pinned focus-thickness reference." },
    { suffix: "indicator.outline.offset", reason: "The outline offset is measurable once the shared generator resolves the pinned focus-offset reference." },
  ],
};

export default tables;
