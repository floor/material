import type { ComponentTables, TokenState } from "../token-tables";

const states: ReadonlyArray<readonly [TokenState, string]> = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"], ["disabled", "disabled"],
];

const tables: ComponentTables = {
  parts: {
    icon: "icon",
    "icon.size": "icon svg",
    track: "track",
    handle: "thumb",
    "focus-visible.container": "track",
    "focus-visible.indicator.color": "track",
  },
  cases: [
    ...(["selected", "unselected"] as const).flatMap(toggle => states.map(([state, name]) => ({
      match: { toggle, state },
      fixtureCase: `${toggle}/${name}`,
    }))),
    ...states.map(([state, name]) => ({ match: { state }, fixtureCase: `selected/${name}` })),
    { match: { group: "with-icon", state: "rest" }, fixtureCase: "selected/rest" },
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
    { suffix: "focus.indicator.thickness", reason: "The 3px outline is measurable. Its published value is a state-token reference that the generator must resolve before comparison." },
    { suffix: "unselected.icon.color", reason: "The regular switch fixture mounts only the selected glyph, including in its disabled cases." },
    { suffix: "unselected.icon.size", reason: "The regular switch fixture mounts only the selected glyph." },
    { suffix: "unselected.icon.opacity", reason: "The regular switch fixture mounts only the selected glyph." },
    { suffix: "unselected.hover.icon.color", reason: "The unselected case has no visible glyph." },
    { suffix: "unselected.focus.icon.color", reason: "The unselected case has no visible glyph." },
    { suffix: "unselected.pressed.icon.color", reason: "The unselected case has no visible glyph." },
  ],
};

export default tables;
