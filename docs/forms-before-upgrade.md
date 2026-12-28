# Forms before custom elements upgrade

[Breakpoints and adaptive controls](breakpoints.md) · [Grids, spacing and density](grids-and-spacing.md) · [Right-to-left layouts](rtl.md)

A form submitted before our custom elements upgrade does not carry their values. This is HTML platform behaviour, not a bug, and matters on slow connections or when scripts are disabled.

## When this actually happens

An un-upgraded `<m-button type="submit">` does not submit its outer `<form>` on its own. `<m-button>` creates its inner `<button>` with `type="button"` inside a shadow root (`src/elements/button.ts`) and wires `type="submit"` only after upgrade; under the HTML standard, [form ownership](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#reset-the-form-owner) never crosses a shadow root boundary.

Pre-upgrade submission happens when a `<form>` contains `<m-*>` fields alongside one of:

- a plain `<button type="submit">` or `<input type="submit">`;
- a script calling `form.submit()` or `form.requestSubmit()`;
- pressing Enter in a plain `<input>` ([implicit submission](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#implicit-submission)).

## Why the values are missing

Under the HTML standard, an autonomous custom element becomes a [form-associated custom element](https://html.spec.whatwg.org/multipage/custom-elements.html#form-associated-custom-element) only after its definition runs and it upgrades (`static formAssociated = true` and `ElementInternals.setFormValue` in `src/elements/define.ts`).

Server rendering emits declarative shadow DOM (`<template shadowrootmode="open">`), and an inner `<input>` inside a shadow root never belongs to the outer `<form>` ([reset the form owner](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#reset-the-form-owner)). When the browser [constructs the entry list](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#constructing-the-form-data-set), neither the un-upgraded host nor its shadow-tree `<input>` is a submittable control owned by that form.

## What a page can do

### 1. Load the element script early

Define the form's elements as early as possible so they upgrade and register their values before a visitor submits:

```html
<script type="module">
  import 'material/styles/base';
  import 'material/elements/css/text-field';
  import 'material/elements/css/button';
  import { defineButton, defineTextField } from 'material/elements';
  defineTextField();
  defineButton();
</script>
```

### 2. Disable a plain submit button until the fields are defined

When a form uses a plain `<button type="submit">` beside `<m-*>` fields, keep the submit button `disabled` until [`customElements.whenDefined()`](https://html.spec.whatwg.org/multipage/custom-elements.html#dom-customelementregistry-whendefined) resolves for those fields:

```html
<form id="signup" method="post" action="/signup">
  <m-text-field name="email" type="email" label="Email" required></m-text-field>
  <button type="submit" disabled>Sign up</button>
</form>
<script type="module">
  await customElements.whenDefined('m-text-field');
  document.querySelector('#signup button[type="submit"]')?.removeAttribute('disabled');
</script>
```

### 3. Use a plain `<input>` when the form must work without script

For any form that must submit with scripts turned off, use native form controls directly:

```html
<form method="post" action="/signup">
  <label>Email <input name="email" type="email" required></label>
  <button type="submit">Sign up</button>
</form>
```
