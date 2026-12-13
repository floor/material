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
| `size` | `"small" \| "medium" \| "large" \| "auto"` | `"auto"` | Container width preset (`small` 100 dp, `medium` 120 dp, `large` 186 dp, or `auto`) |
| `sizing` | `"hug" \| "fill" \| "fixed"` | `"hug"` | Hug intrinsic width, fill parent container, or fixed |
| `label` | `string` | `undefined` | Visible label rendered above the field |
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
- `isMoving()` / `stop(finish?)`
- `syncBounds()`
- `focus()`
- `on(event, handler)` / `off(event, handler)`
- `destroy()`

## Custom element (`<m-scroll-field>`)

The field is opt-in. Import its shadow styles and register it explicitly.

```ts
import { defineScrollField } from "material/components/scroll-field/element";
import "material/elements/css/scroll-field";

defineScrollField();
```

```html
<m-scroll-field
  label="Size"
  values='["XS","S","M","L","XL"]'
  value="L"
  size="medium"
  loop
></m-scroll-field>
```

### Attributes

| Attribute | Type | Default | Description |
| --- | --- | --- | --- |
| `label` | `string` | — | Visible label |
| `aria-label` | `string` | — | Accessible name |
| `values` | JSON array or comma-separated string | `[]` | Selectable values |
| `value` | `string` | — | Current selected value |
| `loop` | `boolean` | `false` | Wrap continuously at ends |
| `size` | `"small" \| "medium" \| "large" \| "auto"` | `"auto"` | Width preset |
| `sizing` | `"hug" \| "fill"` | `"hug"` | Width sizing mode |
| `mode` | `"scroll" \| "input"` | `"scroll"` | Interaction mode |
| `allow-text-input` | `boolean` | `true` | Allow switching to text-input mode |
| `disabled` | `boolean` | `false` | Disables the field |
| `error` | `string` | — | Error state / message |

## Events

Both the factory root element and `<m-scroll-field>` dispatch bubbling `CustomEvent<ScrollFieldEvent>` events:

- `input`: emitted live while scrolling or typing; `event.detail` has `{ value, index, mode, final: false }`.
- `change`: emitted on snap settle or text-input commit; `event.detail` has `{ value, index, mode, final: true }`.
- `mode`: emitted when toggling between `"scroll"` and `"input"`.

## Keyboard

- `ArrowDown` / `ArrowUp`: step by one allowed item.
- `PageDown` / `PageUp`: jump by 10 items.
- `Home` / `End`: jump to first / last allowed item.
- `Enter` / `Space`: enter text-input mode (when `allowTextInput` is enabled); `Enter` inside input commits and returns to scroll mode; `Escape` cancels and restores the previous value.
- Printable keys in scroll mode: incremental typeahead matching formatted labels or values.
