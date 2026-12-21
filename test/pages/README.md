# Component test pages

One page per component, on the shared harness: the same toolbar (light/dark,
RTL, density, slow motion), the same section order (Variants & sizes →
States → Interaction → Edge cases), and one scenario block per item — title,
what to look for, the expected result, and an on-page measurement where one
exists.

## Open them

```sh
bun run build        # dist/ must exist: the pages load the factories from it
bun run test:pages   # serves /dist/ and /test/pages/ on http://127.0.0.1:<port>
```

Then open `http://127.0.0.1:<port>/` — it redirects to `/test/pages/`, and that
index links every page. A component page loads the sheet and its factory with
the same relative path the Sound slider uses (`../../../../dist/…` from
`test/pages/components/<name>/`), so what it shows is always the current build.
`/dist/` is the build and `/test/pages/` is this folder; `file://` blocks ESM
modules.

## Pages

- `components/split-button/` — sizes xs–xl in both directions; the chevron's painted centre readout, closed and open.
- `components/fab-menu/` — every placement; the long-list fit-then-shift readout.
- `components/carousel/` — drag, flick, trackpad overscroll; the scroll readout with ghost lines.
- `components/bottom-sheet/` — standard and modal; drag and settle with the state/offset readout.
- `components/side-sheet/` — standard and modal headline colours.
- `components/datepicker/` — docked, modal, modal-input and fullscreen calendar edges.
- `components/timepicker/` — dial names and AM/PM focus.
- `components/search/` — pointer and keyboard focus, docked zoom and forced-colours edges.
- `components/drawer/` — diagram paddings, child indent, chevron ink vs badge, density, the section reveal next to the menu (5x slow motion), and the divider's 16 px gap and 28 px side insets.
- `components/progress/` — buffer colour candidates; value scrubbing.
- `components/slider/` — the handle on the tick scale, pressed handle, ends readout, and the Sound demo (media and alarm volume) whose checks read this page.
- `components/radios/` — `ripple: false` still paints the keyboard focus ring and the focus layer.
- `components/switch/` — disabled track fill, outline and handle in light and dark.
- `components/solid-forms/` — live FormData for named Solid controls. The test server bundles this example from the local Solid peer and the built adapter.
- `components/scaffold/` — `<m-scaffold>` in a dashed frame that stands for the window, with width buttons: one or two panes with live size, panes and widths; the supporting pane and its side; opening a message and coming back with the request refused or not; a scaffold in a pane of another; feed.
- `components/select/` — the trailing arrow takes its colour with the field, and rotates 180° while the menu is open; a pressed option shows the ripple.
- `components/text-field-group/` — connected fields in a stack and a row, filled, outlined and dense, with an error and a select; the corners and gaps readout.
- `components/extended-fab/` — undefined variant and width match omitted ones; a defined global variant wins.
- `components/navigation-bar/` — the selected horizontal destination's colours; focus kept on a destination when the element is defined after the page was used (a countdown defines it); an icon-less destination declaration omitted with one development warning per host.
- `components/navigation-rail/` — expanded modal destinations, with live target and indicator widths; focus and scroll kept when the element is defined late; an icon-less destination declaration omitted with one development warning per host.
- `components/list/` — 12 px between the slots, 20 px segmented icons, the segmented trailing icon in on-surface, a selected icon that turns on-surface while hovered, focused, or pressed, and a list nested in a selected or disabled row that keeps its own unselected icon colour.
- `components/tabs/` — surface and label tokens, the previous appearance, and wide and narrow fixed rows.
- `components/toolbar/` — a collapsed icon item keeps its target, a shadow-wrapped item follows the toolbar, and an expanded nested toolbar keeps its label.
- `components/tooltip/` — an undefined variant matches an omitted one and a global default wins; the plain label stays to 1,400 ms after the pointer leaves and is gone after 1,500 ms plus its exit, and Escape closes it at once.
- `components/snackbar/` — default and compact close targets, with live glyph insets.

The bottom sheet, side sheet, date picker, time picker, search, tooltip, FAB
menu and card pages have live outline readouts under States. Enable forced
colours in the browser to see their system-colour edges.

## Harness

`shared/harness.js` builds the header (component name + the commit dist was
built from), the toolbar, the section/scenario scaffolding, and the slow
motion switch — `playbackRate 0.2` on every running transition in the
document and in each shadow root, re-armed on `transitionrun` and
`transitionstart` so closing transitions are slowed as they begin.

`shared/late-upgrade.js` shows an element that is still server markup: the
element's own tree in a declarative shadow root, with its stylesheets linked,
under a tag nothing defines yet. Its Start button counts down and then defines
the element, so the hands are free to put focus or scroll somewhere first.

The archived originals of these pages live outside the repo
(`docs/projects/material/tests/components/`); this folder is the source of
truth now.
