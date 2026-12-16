# Text field suggestions

Pass a local list to a filled or outlined single-line field. Strings serve as
both label and value. An object can supply a different value or disable a row.

```ts
const field = createTextField({
  label: "City",
  autocomplete: "address-level2",
  suggestions: ["Paris", { text: "London", value: "London, UK" }],
})
```

For an element, set its `suggestions` property. Replace the array to update
the choices. Setting it to `undefined` removes the menu.

```ts
const city = document.querySelector("m-text-field")!
city.suggestions = ["Paris", "London"]
```

The field still accepts free text. The native `autocomplete` attribute keeps
its usual meaning. The optional factory filter `filter(row, query)` replaces
the default case-insensitive substring match. The menu shows the first 50
matches and announces the total. Type more to narrow the results.

Up and Down move the highlight past disabled options. Enter accepts the
highlighted suggestion. Without a highlight, Enter retains its normal form
behaviour. Escape and Tab dismiss the menu and preserve typed text.
Selection sends an `input` event when the text changes and commits the
change on blur. The suggestions controller loads on first use.

[Material 3 text field specifications](https://m3.material.io/components/text-fields/specs)
