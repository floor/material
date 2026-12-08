# Split-button residual fixtures

Fixture head `2958a6918b9858d36a98441deee316976128b411` on next `480e4fc3c`.
The roster grows from 237 to 244. The previous 237 case IDs and declared states compare unchanged.
Only the leading half supplies borrowed Button paint. The trailing half and chevron never enter these readings.

## Residues

The binder inventory contains seven residuals in this fixture's scope and 100 generic Button toggle IDs. Button implements toggle and initial selected state in `src/components/button/types.ts:137–156`. Those 100 IDs belong to Button's own coverage and carry no Split Button disposition.

**Cleared** 5 (four held-wave opacities and one shadow). **Review** 0. **Declared** 2 (filled and tonal have no shadow paint).

The trailing trigger has its own open state. The API sets `aria-expanded=true` on the trigger and `.mtrl-split-button--expanded` on the root (`src/components/split-button/api.ts:46–60`). In the separate filled-medium observation, Chromium and WebKit agreed that opening changed the inner radius from 4 px to 28 px and added a 10% white overlay over the same base fill. This is the trailing menu trigger's paint (`src/styles/components/_split-button.scss:158–170`).

Chromium verified all seven cases in both snapshots. The engine-specific stock reads agree on every value. Filled and tonal suppress the borrowed shadow by design at `src/styles/components/_split-button.scss:196–209`.

| Residue ID | Disposition | Evidence |
| --- | --- | --- |
| `md.comp.button.elevated.container.shadow-color` | Cleared · stock shadow | Chromium `rgba(0, 0, 0, 0.3) 0px 1px 2px 0px, rgba(0, 0, 0, 0.15) 0px 1px 3px 1px` / WebKit `rgba(0, 0, 0, 0.3) 0px 1px 2px 0px, rgba(0, 0, 0, 0.15) 0px 1px 3px 1px` |
| `md.comp.button.filled.container.shadow-color` | Declared · no shadow paint | Chromium `none` / WebKit `none` |
| `md.comp.button.filled.pressed.state-layer.opacity` | Cleared · held wave | Chromium `opacity 0.1`, `background-color rgb(255, 255, 255)` / WebKit `opacity 0.1`, `background-color rgb(255, 255, 255)` |
| `md.comp.button.tonal.container.shadow-color` | Declared · no shadow paint | Chromium `none` / WebKit `none` |
| `md.comp.button.tonal.pressed.state-layer.opacity` | Cleared · held wave | Chromium `opacity 0.1`, `background-color rgb(29, 25, 43)` / WebKit `opacity 0.1`, `background-color rgb(29, 25, 43)` |
| `md.comp.button.outlined.pressed.state-layer.opacity` | Cleared · held wave | Chromium `opacity 0.1`, `background-color rgb(73, 69, 79)` / WebKit `opacity 0.1`, `background-color rgb(73, 69, 79)` |
| `md.comp.button.elevated.pressed.state-layer.opacity` | Cleared · held wave | Chromium `opacity 0.1`, `background-color rgb(103, 80, 164)` / WebKit `opacity 0.1`, `background-color rgb(103, 80, 164)` |

## Receipts

SHA-256 for the 39-page binder report and the seven-case capture plan, the Chromium control and probe snapshots, and the Chromium and WebKit stock reads.

```text
2678ad91659ab2b445faa7bea0eb9f12c7b3f4da2f5700507da255e2079323f9  39-page/split-button.probe-report.json
003ab1c1a3ee8778e2f758e4a58ec0fd106690e9021f2145e217679bd1601459  plan.json
c23083b0a89ca384e922ce83076379111bf0d5c1c13b06943ef198e3724a95ed  control/split-button.json
398c948c7def7c5fce2a78d47c2d0dff5a4c2d3e3f53bee590436579baceabe6  probe/split-button.json
2cc268a4c0603134616d26810cdb71df70c493fd851b1726927c6872d77716b4  chromium.json
72aae6dd8bb6b60f6cf2b30a695471384288ad99b8de9d32a7da9ab03b361007  webkit.json
```

## Standalone Button inventory

These 100 IDs retain their standalone Button fixture references for hand-off.

| Button token ID | Standalone Button case |
| --- | --- |
| `md.comp.button.filled.selected.label-text.color` | `probe/toggle/filled/selected/rest` |
| `md.comp.button.filled.unselected.label-text.color` | `probe/toggle/filled/unselected/rest` |
| `md.comp.button.elevated.selected.label-text.color` | `probe/toggle/elevated/selected/rest` |
| `md.comp.button.elevated.unselected.label-text.color` | `probe/toggle/elevated/unselected/rest` |
| `md.comp.button.filled.unselected.container.color` | `probe/toggle/filled/unselected/rest` |
| `md.comp.button.filled.selected.container.color` | `probe/toggle/filled/selected/rest` |
| `md.comp.button.filled.unselected.icon.color` | `probe/toggle/filled/unselected/rest` |
| `md.comp.button.filled.selected.icon.color` | `probe/toggle/filled/selected/rest` |
| `md.comp.button.filled.unselected.hovered.state-layer.color` | `probe/toggle/filled/unselected/hover` |
| `md.comp.button.filled.selected.hovered.state-layer.color` | `probe/toggle/filled/selected/hover` |
| `md.comp.button.filled.unselected.hovered.label-text.color` | `probe/toggle/filled/unselected/hover` |
| `md.comp.button.filled.selected.hovered.label-text.color` | `probe/toggle/filled/selected/hover` |
| `md.comp.button.filled.unselected.hovered.icon.color` | `probe/toggle/filled/unselected/hover` |
| `md.comp.button.filled.selected.hovered.icon.color` | `probe/toggle/filled/selected/hover` |
| `md.comp.button.filled.unselected.focused.state-layer.color` | `probe/toggle/filled/unselected/focus` |
| `md.comp.button.filled.selected.focused.state-layer.color` | `probe/toggle/filled/selected/focus` |
| `md.comp.button.filled.unselected.focused.label-text.color` | `probe/toggle/filled/unselected/focus` |
| `md.comp.button.filled.selected.focused.label-text.color` | `probe/toggle/filled/selected/focus` |
| `md.comp.button.filled.unselected.focused.icon.color` | `probe/toggle/filled/unselected/focus` |
| `md.comp.button.filled.selected.focused.icon.color` | `probe/toggle/filled/selected/focus` |
| `md.comp.button.filled.unselected.pressed.state-layer.color` | `probe/toggle/filled/unselected/pressed` |
| `md.comp.button.filled.selected.pressed.state-layer.color` | `probe/toggle/filled/selected/pressed` |
| `md.comp.button.filled.unselected.pressed.label-text.color` | `probe/toggle/filled/unselected/pressed` |
| `md.comp.button.filled.selected.pressed.label-text.color` | `probe/toggle/filled/selected/pressed` |
| `md.comp.button.filled.unselected.pressed.icon.color` | `probe/toggle/filled/unselected/pressed` |
| `md.comp.button.filled.selected.pressed.icon.color` | `probe/toggle/filled/selected/pressed` |
| `md.comp.button.tonal.unselected.container.color` | `probe/toggle/tonal/unselected/rest` |
| `md.comp.button.tonal.selected.container.color` | `probe/toggle/tonal/selected/rest` |
| `md.comp.button.tonal.unselected.label-text.color` | `probe/toggle/tonal/unselected/rest` |
| `md.comp.button.tonal.selected.label-text.color` | `probe/toggle/tonal/selected/rest` |
| `md.comp.button.tonal.unselected.icon.color` | `probe/toggle/tonal/unselected/rest` |
| `md.comp.button.tonal.selected.icon.color` | `probe/toggle/tonal/selected/rest` |
| `md.comp.button.tonal.unselected.hovered.state-layer.color` | `probe/toggle/tonal/unselected/hover` |
| `md.comp.button.tonal.selected.hovered.state-layer.color` | `probe/toggle/tonal/selected/hover` |
| `md.comp.button.tonal.unselected.hovered.label-text.color` | `probe/toggle/tonal/unselected/hover` |
| `md.comp.button.tonal.selected.hovered.label-text.color` | `probe/toggle/tonal/selected/hover` |
| `md.comp.button.tonal.unselected.hovered.icon.color` | `probe/toggle/tonal/unselected/hover` |
| `md.comp.button.tonal.selected.hovered.icon.color` | `probe/toggle/tonal/selected/hover` |
| `md.comp.button.tonal.unselected.focused.state-layer.color` | `probe/toggle/tonal/unselected/focus` |
| `md.comp.button.tonal.selected.focused.state-layer.color` | `probe/toggle/tonal/selected/focus` |
| `md.comp.button.tonal.unselected.focused.label-text.color` | `probe/toggle/tonal/unselected/focus` |
| `md.comp.button.tonal.selected.focused.label-text.color` | `probe/toggle/tonal/selected/focus` |
| `md.comp.button.tonal.unselected.focused.icon.color` | `probe/toggle/tonal/unselected/focus` |
| `md.comp.button.tonal.selected.focused.icon.color` | `probe/toggle/tonal/selected/focus` |
| `md.comp.button.tonal.unselected.pressed.state-layer.color` | `probe/toggle/tonal/unselected/pressed` |
| `md.comp.button.tonal.selected.pressed.state-layer.color` | `probe/toggle/tonal/selected/pressed` |
| `md.comp.button.tonal.unselected.pressed.label-text.color` | `probe/toggle/tonal/unselected/pressed` |
| `md.comp.button.tonal.selected.pressed.label-text.color` | `probe/toggle/tonal/selected/pressed` |
| `md.comp.button.tonal.unselected.pressed.icon.color` | `probe/toggle/tonal/unselected/pressed` |
| `md.comp.button.tonal.selected.pressed.icon.color` | `probe/toggle/tonal/selected/pressed` |
| `md.comp.button.outlined.selected.container.color` | `probe/toggle/outlined/selected/rest` |
| `md.comp.button.outlined.unselected.label-text.color` | `probe/toggle/outlined/unselected/rest` |
| `md.comp.button.outlined.selected.label-text.color` | `probe/toggle/outlined/selected/rest` |
| `md.comp.button.outlined.unselected.icon.color` | `probe/toggle/outlined/unselected/rest` |
| `md.comp.button.outlined.selected.icon.color` | `probe/toggle/outlined/selected/rest` |
| `md.comp.button.outlined.unselected.hovered.state-layer.color` | `probe/toggle/outlined/unselected/hover` |
| `md.comp.button.outlined.selected.hovered.state-layer.color` | `probe/toggle/outlined/selected/hover` |
| `md.comp.button.outlined.unselected.hovered.outline.color` | `probe/toggle/outlined/unselected/hover` |
| `md.comp.button.outlined.unselected.hovered.label-text.color` | `probe/toggle/outlined/unselected/hover` |
| `md.comp.button.outlined.selected.hovered.label-text.color` | `probe/toggle/outlined/selected/hover` |
| `md.comp.button.outlined.unselected.hovered.icon.color` | `probe/toggle/outlined/unselected/hover` |
| `md.comp.button.outlined.selected.hovered.icon.color` | `probe/toggle/outlined/selected/hover` |
| `md.comp.button.outlined.unselected.focused.state-layer.color` | `probe/toggle/outlined/unselected/focus` |
| `md.comp.button.outlined.selected.focused.state-layer.color` | `probe/toggle/outlined/selected/focus` |
| `md.comp.button.outlined.unselected.focused.outline.color` | `probe/toggle/outlined/unselected/focus` |
| `md.comp.button.outlined.unselected.focused.label-text.color` | `probe/toggle/outlined/unselected/focus` |
| `md.comp.button.outlined.selected.focused.label-text.color` | `probe/toggle/outlined/selected/focus` |
| `md.comp.button.outlined.unselected.focused.icon.color` | `probe/toggle/outlined/unselected/focus` |
| `md.comp.button.outlined.selected.focused.icon.color` | `probe/toggle/outlined/selected/focus` |
| `md.comp.button.outlined.unselected.pressed.state-layer.color` | `probe/toggle/outlined/unselected/pressed` |
| `md.comp.button.outlined.selected.pressed.state-layer.color` | `probe/toggle/outlined/selected/pressed` |
| `md.comp.button.outlined.unselected.pressed.outline.color` | `probe/toggle/outlined/unselected/pressed` |
| `md.comp.button.outlined.unselected.pressed.label-text.color` | `probe/toggle/outlined/unselected/pressed` |
| `md.comp.button.outlined.selected.pressed.label-text.color` | `probe/toggle/outlined/selected/pressed` |
| `md.comp.button.outlined.unselected.pressed.icon.color` | `probe/toggle/outlined/unselected/pressed` |
| `md.comp.button.outlined.selected.pressed.icon.color` | `probe/toggle/outlined/selected/pressed` |
| `md.comp.button.outlined.unselected.disabled.outline.color` | `probe/toggle/outlined/unselected/disabled` |
| `md.comp.button.outlined.selected.disabled.container.color` | `probe/toggle/outlined/selected/disabled` |
| `md.comp.button.elevated.unselected.container.color` | `probe/toggle/elevated/unselected/rest` |
| `md.comp.button.elevated.selected.container.color` | `probe/toggle/elevated/selected/rest` |
| `md.comp.button.elevated.unselected.icon.color` | `probe/toggle/elevated/unselected/rest` |
| `md.comp.button.elevated.selected.icon.color` | `probe/toggle/elevated/selected/rest` |
| `md.comp.button.elevated.unselected.hovered.state-layer.color` | `probe/toggle/elevated/unselected/hover` |
| `md.comp.button.elevated.selected.hovered.state-layer.color` | `probe/toggle/elevated/selected/hover` |
| `md.comp.button.elevated.unselected.hovered.label-text.color` | `probe/toggle/elevated/unselected/hover` |
| `md.comp.button.elevated.selected.hovered.label-text.color` | `probe/toggle/elevated/selected/hover` |
| `md.comp.button.elevated.unselected.hovered.icon.color` | `probe/toggle/elevated/unselected/hover` |
| `md.comp.button.elevated.selected.hovered.icon.color` | `probe/toggle/elevated/selected/hover` |
| `md.comp.button.elevated.unselected.pressed.state-layer.color` | `probe/toggle/elevated/unselected/pressed` |
| `md.comp.button.elevated.selected.pressed.state-layer.color` | `probe/toggle/elevated/selected/pressed` |
| `md.comp.button.elevated.unselected.pressed.label-text.color` | `probe/toggle/elevated/unselected/pressed` |
| `md.comp.button.elevated.selected.pressed.label-text.color` | `probe/toggle/elevated/selected/pressed` |
| `md.comp.button.elevated.unselected.pressed.icon.color` | `probe/toggle/elevated/unselected/pressed` |
| `md.comp.button.elevated.selected.pressed.icon.color` | `probe/toggle/elevated/selected/pressed` |
| `md.comp.button.elevated.unselected.focused.state-layer.color` | `probe/toggle/elevated/unselected/focus` |
| `md.comp.button.elevated.selected.focused.state-layer.color` | `probe/toggle/elevated/selected/focus` |
| `md.comp.button.elevated.unselected.focused.label-text.color` | `probe/toggle/elevated/unselected/focus` |
| `md.comp.button.elevated.selected.focused.label-text.color` | `probe/toggle/elevated/selected/focus` |
| `md.comp.button.elevated.unselected.focused.icon.color` | `probe/toggle/elevated/unselected/focus` |
| `md.comp.button.elevated.selected.focused.icon.color` | `probe/toggle/elevated/selected/focus` |

**Agent:** GPT Sol 6.2 · builder
