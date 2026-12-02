Section: Fixed

**`<m-button>` and `<m-extended-fab>` place late labels in place without rebuilding the inner component.** When parser-delivered text or a first `label` attribute or property arrives after connection, the host places its `<slot>` through the existing text feature, preserves the first component and inner `<button>` identity, exposes `part="label"` synchronously, and observes `characterData` edits on slotted hosts so whitespace-only text nodes extended in place render their label.
