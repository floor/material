Section: Fixed

**`<m-button>`, `<m-extended-fab>`, `<m-checkbox>`, and `<m-switch>` place late labels in place without rebuilding the inner component.** When parser-delivered text or a first `label` attribute or property arrives after connection, each host places its `<slot>` in place (`withText` on button and extended FAB, `withTextLabel` on checkbox and switch), preserves the first component and inner control identity, exposes `part="label"` synchronously, and observes `characterData` edits on slotted hosts so whitespace-only text nodes extended in place render their label.
