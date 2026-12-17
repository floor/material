import type { ComponentTables } from "../token-tables";

const variants = ["dial", "input"] as const;
const toggles = ["selected", "unselected"] as const;
const interactions = [["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"]] as const;

const metrics = ["size", "weight", "line-height", "tracking"];
const textMetrics = (part: string) => metrics.map(metric => `${part}.${metric}`);

const tables: ComponentTables = {
  parts: {
    container: "surface", headline: "title",
    "focus-visible.indicator.color": "selectedPeriod",
    "focus-visible.indicator.thickness": "selectedPeriod",
    "focus-visible.indicator.outline.offset": "selectedPeriod",
    "period-selector.container": "period", "period-selector.label-text": "restPeriod",
    "selected.period-selector.container": "selectedPeriod", "selected.period-selector.label-text": "selectedPeriod",
    "unselected.period-selector.label-text": "restPeriod",
    "unselected.period-selector.hover.state-layer": "restPeriod",
    "unselected.period-selector.pressed.state-layer": "restPeriod",
    "time-selector.container": "hours", "time-selector.label-text": "hours",
    "unselected.time-selector.container": "mins", "unselected.time-selector.label-text": "mins",
    "time-input-field.container": "hours", "time-input-field.label-text": "hours", "time-input-field.supporting-text": "inputLabel",
    ...Object.fromEntries(textMetrics("time-input-field.label-text").map(property => [property, "inputTypography"])),
    "time-selector.separator": "separator", "time-input-field.separator": "separator",
    "clock-dial": "dial", "clock-dial.label-text": "dialRest", "selected.clock-dial.label-text": "dialSelected",
    "clock-dial.selector.center": "center", "clock-dial.selector.handle": "handle", "clock-dial.selector.track": "track",
    "scroll-field": "scroll", separator: "separator",
  },
  cases: [
    { match: { variant: "dial" }, onlyProperties: [...textMetrics("headline"), ...textMetrics("clock-dial.label-text")],
      fixtureCase: "dial/base/light" },
    { match: { variant: "input" }, onlyProperties: textMetrics("headline"), fixtureCase: "input/base/light" },
    ...variants.map(variant => ({
      match: { variant, group: "period-selector" }, onlyProperties: textMetrics("label-text"),
      fixtureCase: `${variant}/base/light`,
    })),
    { match: { variant: "dial", group: "time-selector" }, onlyProperties: textMetrics("label-text"),
      fixtureCase: "dial/base/light" },
    { match: { variant: "input", group: "time-input-field" },
      onlyProperties: [...textMetrics("label-text"), ...textMetrics("supporting-text")], fixtureCase: "input/base/light" },
    ...variants.flatMap(variant => [
      // The base fixture is the unselected period at rest. A token with no toggle does not use it.
      { match: { variant, state: "focus-visible" as const }, fixtureCase: `${variant}/period-selected/focus/light` },
      { match: { variant, orientation: "horizontal" as const, group: "period-selector" }, fixtureCase: `${variant}/horizontal/light` },
      ...toggles.flatMap(toggle => [
        { match: { variant, group: "period-selector", toggle }, fixtureCase: `${variant}/base/light` },
        ...interactions.map(([state, fixture]) => ({
          match: { variant, group: "period-selector", toggle, state }, fixtureCase: `${variant}/period-${toggle}/${fixture}/light`,
        })),
      ]),
    ]),
    // Selected time-selector at rest uses the blurred case: dial/base/light
    // keeps focus on the active hour, whose 10% focus layer tints the
    // selected container (#1318 candidates).
    ...toggles.map(toggle => ({
      match: { variant: "dial", group: "time-selector", toggle },
      fixtureCase: toggle === "selected" ? "dial/hours-rest/light" : "dial/base/light",
    })),
    ...interactions.flatMap(([state, fixture]) => [
      { match: { variant: "dial", group: "time-selector", toggle: "selected" as const, state }, fixtureCase: `dial/hours/${fixture}/light` },
      { match: { variant: "dial", group: "time-selector", toggle: "unselected" as const, state }, fixtureCase: `dial/minutes/${fixture}/light` },
      ...(fixture !== "pressed" ? [{ match: { variant: "input", group: "time-input-field", state }, fixtureCase: `input/hours/${fixture}/light` }] : []),
    ]),
    ...toggles.map(toggle => ({ match: { variant: "dial", toggle }, fixtureCase: "dial/base/light" })),
    { match: { variant: "dial", group: "time-selector", scope: "24h", orientation: "vertical" }, fixtureCase: "dial/24h/light" },
    { match: { variant: "scroll" }, fixtureCase: "input/scroll" },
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
    { suffix: "surface-tint-layer.color", reason: "The rendered surface does not expose a separate elevation tint layer." },
  ],
};

export default tables;
