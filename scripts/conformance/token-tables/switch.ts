import type { ComponentTables, TokenState } from "../token-tables";

const states: ReadonlyArray<readonly [TokenState, string]> = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"], ["disabled", "disabled"],
];

const tables: ComponentTables = {
  parts: {
    icon: "icon", track: "track", handle: "thumb",
    "state-layer": "layer", "pressed.state-layer": "layer",
    "focus-visible.indicator.thickness": "track", "focus-visible.indicator.offset": "track",
    "icon.size": "icon svg",
    "focus-visible.indicator.color": "track",
  },
  cases: [
    { match: { state: "rest" }, fixtureCase: "unselected/rest" },
    { match: { state: "disabled" }, fixtureCase: "unselected/disabled" },
    { match: { state: "pressed" }, fixtureCase: "selected/pressed" },
    ...states.map(([state, name]) => ({
      match: { toggle: "unselected" as const, state },
      properties: ["icon.color", "icon.size", "icon.opacity"],
      fixtureCase: `with-unselected-icon/${name}`,
    })),
    ...(["selected", "unselected"] as const).flatMap(toggle => states.map(([state, name]) => ({
      match: { toggle, state },
      fixtureCase: `${toggle}/${name}`,
    }))),
    { match: { state: "rest", group: "with-icon" }, fixtureCase: "selected/rest" },
    { match: { state: "focus-visible" }, fixtureCase: "selected/focus" },
  ],
  approved: {
    "md.comp.switch.selected.handle.color": "switch/handle-colour/selected/rest",
    "md.comp.switch.unselected.handle.color": "switch/handle-colour/unselected/rest",
    "md.comp.switch.handle.shape": "switch/handle-corner/selected/rest",
    "md.comp.switch.selected.handle.height": "switch/handle-height/selected/rest",
    "md.comp.switch.unselected.handle.height": "switch/handle-height/unselected/rest",
    "md.comp.switch.unselected.handle.width": "switch/handle-width/unselected/rest",
    "md.comp.switch.disabled.selected.handle.color": "switch/selected-disabled-handle-colour",
    "md.comp.switch.selected.handle.width": "switch/selected-handle-width",
    "md.comp.switch.selected.track.color": "switch/selected-track-colour",
    "md.comp.switch.disabled.unselected.track.color": "switch/track-colour/unselected/disabled",
    "md.comp.switch.track.height": "switch/track-height",
    "md.comp.switch.disabled.track.opacity": "switch/track-opacity/unselected/disabled",
    "md.comp.switch.track.width": "switch/track-width",
  },
  manual: [
    { suffix: "handle.shadow-color", reason: "The handle at rest has no elevation shadow paint." },
    {
      suffix: "md.comp.switch.handle.width",
      reason: "Common handle token (20dp) paints no documented handle state; per-state handle tokens cover the measured sizes.",
    },
    {
      suffix: "md.comp.switch.handle.height",
      reason: "Common handle token (20dp) paints no documented handle state; per-state handle tokens cover the measured sizes.",
    },
    {
      suffix: "md.comp.switch.handle.elevation",
      reason: "Common handle token (Level1) paints no documented handle state; per-state handle tokens cover the measured states.",
    },
  ],
};

export default tables;
