# Scroll Field

A standalone Material 3 scroll field (`createScrollField` and `<m-scroll-field>`) for selecting values from a finite or looping list via vertical drag, wheel, keyboard navigation, or direct text input.

See [Material 3 Scroll Fields](https://m3.material.io/components/scroll-fields)

## Factory API

```ts
import { createScrollField } from "material/components/scroll-field";
import "material/styles/scroll-field";

const hours = createScrollField({
  label: "Hour",
  values: Array.from({ length: 24 }, (_, i) => i),
  value: 9,
  loop: true,
  size: "small",
  format: (v) => String(v).padStart(2, "0"),
  onChange: ({ value }) => console.log("Selected:", value),
});

document.body.append(hours.element);
```

### Configuration (`ScrollFieldConfig`)

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `values` | `readonly (ScrollFieldValue \| ScrollFieldOption)[]` | — | Ordered list of selectable values (numbers, decimals, strings, or `{ value, label, disabled }`) |
| `value` | `ScrollFieldValue` | first allowed | Initial selected value |
| `loop` | `boolean` | `false` | Whether the list wraps continuously from last to first |
| `size` | `"small" \| "medium" \| "large" \| "auto"` | `"auto"` | Minimum container width preset (`small` 100 dp, `medium` 120 dp, `large` 186 dp, or `auto`); the default width hugs the widest value plus padding above that minimum |
| `sizing` | `"hug" \| "fill" \| "fixed"` | `"hug"` | Hug the widest value plus padding above the size minimum, fill parent container, or fixed |
| `label` | `string` | `undefined` | Visible label rendered with the field |
| `labelPosition` | `"top" \| "bottom"` | `"top"` | Where the label sits relative to the field (above or below) |
| `labelAlign` | `"start" \| "center" \| "end"` | `"start"` | Label inline alignment; `start` and `end` follow the reading direction |
| `ariaLabel` | `string` | `label ?? "Scroll field"` | Accessible name for the spinbutton and input |
| `format` | `(value: ScrollFieldValue) => string` | `String(value)` | Display formatter for rows and text input |
| `text` / `valueText` | `(value: ScrollFieldValue) => string` | `format(value)` | Spoken label for `aria-valuetext` |
| `isAllowed` / `allowed` | `(value: ScrollFieldValue) => boolean` | `() => true` | Predicate disabling specific values |
| `textInput` | `boolean` | `true` | Enables clicking the active row or pressing Enter/Space to switch to text-input mode |
| `mode` | `"scroll" \| "input"` | `"scroll"` | Initial interaction mode |
| `inputMode` | `"text" \| "numeric" \| "decimal"` | inferred | Virtual keyboard hint in text-input mode |
| `disabled` | `boolean` | `false` | Disables interaction |
| `error` | `boolean \| string` | `false` | Error state and optional supporting error message |
| `onInput` | `(e: ScrollFieldEvent) => void` | `undefined` | Fired as the active row changes during scroll or typing |
| `onChange` | `(e: ScrollFieldEvent) => void` | `undefined` | Fired when a selection settles or is committed |
| `onSelect` | `(value: ScrollFieldValue, final: boolean) => void` | `undefined` | Fired on both live (`final: false`) and settled (`final: true`) changes |
| `onTyped` | `() => void` | `undefined` | Fired when a complete value has been typed |

### Methods (`ScrollFieldComponent`)

- `getValue()` / `setValue(value, { animate?, force? })` / `update(value)`
- `getIndex()` / `setIndex(index, { animate?, force? })`
- `getValues()` / `setValues(values)`
- `getMode()` / `setMode(mode)` / `toggleMode()`
- `isDisabled()` / `setDisabled(disabled)`
- `setError(error)`
- `setLabelPosition(position)` / `setLabelAlign(align)`
- `isMoving()` / `stop(finish?)`
- `syncBounds()`
- `focus()`
- `on(event, handler)` / `off(event, handler)`
- `destroy()`

## Custom element (`<m-scroll-field>`)

The element is in the element registry: `defineAll()` or `defineScrollField()` registers it, and its shadow stylesheet is opt-in.

```ts
import { defineScrollField } from "material/elements";
import "material/elements/css/scroll-field";

defineScrollField();
```

`material/components/scroll-field/element` re-exports the same `defineScrollField` and `scrollFieldElement` for existing imports. The generated React, Vue, Solid and Svelte adapters export the element as part of their registries.

```html
<m-scroll-field
  label="Size"
  values='["XS","S","M","L","XL"]'
  value="L"
  size="medium"
  label-position="top"
  label-align="start"
  loop
></m-scroll-field>
```

### Attributes

| Attribute | Type | Default | Description |
| --- | --- | --- | --- |
| `label` | `string` | — | Visible label |
| `label-position` | `"top" \| "bottom"` | `"top"` | Label above or below the field |
| `label-align` | `"start" \| "center" \| "end"` | `"start"` | Label inline alignment; start and end follow the reading direction |
| `aria-label` | `string` | — | Accessible name |
| `values` | JSON array or comma-separated string | `[]` | Selectable values |
| `value` | `string` | first allowed | Selected value; the live property reflects changes into this attribute, which is also the value `form.reset()` restores |
| `loop` | `boolean` | `false` | Wrap continuously at ends |
| `size` | `"small" \| "medium" \| "large" \| "auto"` | `"auto"` | Minimum width preset |
| `sizing` | `"hug" \| "fill" \| "fixed"` | `"hug"` | Width sizing mode (hug widest value plus padding, fill, or fixed) |
| `mode` | `"scroll" \| "input"` | `"scroll"` | Interaction mode |
| `input-mode` | `"text" \| "numeric" \| "decimal"` | inferred | Virtual keyboard hint in text-input mode |
| `allow-text-input` | boolean value | `true` | Allow switching to text-input mode; present is true, `allow-text-input="false"` is false |
| `disabled` | `boolean` | `false` | Disables the field |
| `required` | `boolean` | `false` | Reports `valueMissing` while no value is selected |
| `error` | `string` | — | Error state / message |

### Properties and methods

The live properties `value`, `values`, `mode`, `labelPosition` and `labelAlign` read the component and write their attributes; attribute changes move the live state. The `disabled` property reads and writes the element’s own `disabled` attribute. Before the first connection, reading `disabled` returns the pending value or `undefined`. A value set before connection is applied when the element connects. After upgrade, a later change to the attribute supersedes it; a value assigned before upgrade takes precedence over the markup. Use `isDisabled()` to include a disabled fieldset. Setting `value` or `values` before upgrade queues the state for the first build. The element methods are the component's: `getValue`, `setValue`, `update`, `getIndex`, `setIndex`, `getValues`, `setValues`, `getMode`, `setMode`, `toggleMode`, `isDisabled`, `setDisabled`, `setError`, `setLabelPosition`, `setLabelAlign`, `isMoving`, `stop`, `syncBounds` and `focus`.

### Label placement

Material 3 asks that scroll fields tracking different values, side by side, each carry a clear label ([Scroll Fields — Guidelines](https://m3.material.io/components/scroll-fields/guidelines), read 2026-12-17), and that label text is always visible and aligned with the leading edge of the field container ([Text Fields — Guidelines](https://m3.material.io/components/text-fields/guidelines), read 2026-12-17). The default therefore sits above the field and aligns to the inline start. `label-position="bottom"` moves the label below the field; `label-align="center"` and `"end"` place its text within the field width. Start and end follow the reading direction, so in right-to-left layouts `start` aligns right and `end` aligns left.

### Form association

`<m-scroll-field>` is form-associated. It submits its selected value under `name`, omits itself when disabled or inside a disabled fieldset, reports `valueMissing` validity when `required` and no value is available, and restores the default `value` attribute on `form.reset()`. A `<label for>` click focuses the field. `formDisabledCallback` disables interaction and clears validity without changing the host's `disabled` attribute.

## Events

The factory root element and `<m-scroll-field>` dispatch bubbling, composed `CustomEvent<ScrollFieldEvent>` events; the element dispatches each event once on the host.

- `input`: emitted live while scrolling or typing; `event.detail` has `{ value, index, mode, final: false }`.
- `change`: emitted on snap settle or text-input commit; `event.detail` has `{ value, index, mode, final: true }`.
- `mode`: emitted when toggling between `"scroll"` and `"input"`; it reports state beside the model and leaves the element clean.

## Keyboard

- `Tab`: move focus into and out of the field ([M3 Scroll Fields — Accessibility](https://m3.material.io/components/scroll-fields/accessibility)).
- `ArrowDown` / `ArrowUp`: step by one allowed item ([M3 Scroll Fields — Accessibility](https://m3.material.io/components/scroll-fields/accessibility)).
- `Enter` / `Space`: enter text-input mode when `textInput` is enabled ([M3 Scroll Fields — Accessibility](https://m3.material.io/components/scroll-fields/accessibility)); `Enter` inside input commits and returns to scroll mode; `Escape` cancels and restores the previous value.
- `PageDown` / `PageUp`: jump by 10 items (clamped below one turn on shorter lists).
- `Home` / `End`: jump to the first / last allowed item.
- Printable keys in scroll mode: incremental typeahead matching formatted labels or values.

## Material 3 specification alignment

### Specified by Material 3

- **Container sizes** ([Specs](https://m3.material.io/components/scroll-fields/specs)): `small` (1–2 digits, 100 dp), `large` (4 digits, 186 dp), and `medium` (3 digits, 120 dp via token `md.comp.scroll-field.container-3-digits.min-width`; note that the [Guidelines](https://m3.material.io/components/scroll-fields/guidelines) prose states 144 dp — the component follows the specs token table). The width hugs the widest formatted value plus padding above the preset minimum in scroll and input mode; the default height is the 120 dp minimum from the Specs measurements, so the neighbouring rows are cropped at the container edges ([Guidelines — Adaptive design](https://m3.material.io/components/scroll-fields/guidelines)).
- **States** ([Specs](https://m3.material.io/components/scroll-fields/specs)): enabled, hovered, focused, and disabled across inactive and active (text-input) states.
- **Error presentation** ([Guidelines](https://m3.material.io/components/scroll-fields/guidelines)): error message shown below the field, highlighting the invalid active value.
- **Keyboard & text-input keyboards** ([Accessibility](https://m3.material.io/components/scroll-fields/accessibility), [Guidelines](https://m3.material.io/components/scroll-fields/guidelines)): `Tab`, `Space`/`Enter`, `ArrowUp`/`ArrowDown`, and numeric/standard virtual keyboard hints (`inputMode`).
- **Labels** ([Scroll Fields — Guidelines](https://m3.material.io/components/scroll-fields/guidelines), [Text Fields — Guidelines](https://m3.material.io/components/text-fields/guidelines), read 2026-12-17): each scroll field tracking a different value carries a clear label, visible and aligned to the leading edge of its container. The default `top` position and `start` alignment follow the adjacent-label guidance; the label's colour and size changes are removed under `prefers-reduced-motion: reduce`.

### Beyond M3

The following are library additions not specified by Material 3:

- `label-position: "bottom"` and `label-align: "center"` / `"end"` (label placement outside the leading-edge default).
- Form association: value submission, `required` validity, `form.reset()` and disabled-fieldset handling.
- `size: "auto"` (automatic width selection from item labels).
- Per-value `disabled` / `isAllowed` filtering.
- Mouse wheel and trackpad scrolling.
- Continuous `loop` wrapping.
- `PageUp` / `PageDown` (10-item jumps), `Home` / `End`, `Escape` restoring the pre-edit value, and printable-key typeahead in scroll mode.
- Decimal numeric values.
- `role="spinbutton"` on the scroll container.

### Known differences from M3

- **Entering text-input mode:** this component allows clicking the active row or pressing `Enter`/`Space` directly on the field, whereas Material 3 pairs the field with a keyboard toggle button or separate text field.
- **Inline string autocomplete:** Material 3 describes string auto-complete on the first character in text-input mode; this is tracked for a follow-up.
