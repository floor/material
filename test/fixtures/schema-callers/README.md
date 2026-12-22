# Schema Caller Fixtures (`#2102`)

Pure-data fixtures capturing real `createLayout` call shapes from `material-addons`
(`src/core/layout/schema.ts`, `src/core/layout/jsx.ts`, `src/core/layout/index.ts`,
`src/components/form/features/{layout,fields,controller,api}.ts`, and their tests),
measured in `jsdom` against `material-addons@4f4186695` (layout and number-field
sources identical to `5da199d70`) and `material@3.22.0`.

Each fixture records one call shape, its measured DOM (using `leafBoundary: true`
where a real component's internal subtree begins, and `$stub: true` where a test
stub creator is intentionally used), its named instances, and its teardown /
reveal expectations. Fixtures have no runtime dependency on `material-addons`.

## Coverage against the `#2102` schema surface

The planned `#2102` surface is intentionally smaller than `material-addons`'s
`createLayout`: `defineSchema`, `mountSchema` (returning typed `get()` and
`destroy()`), and `renderSchema`, supporting a closed set of structural boxes
(`div`, `section`, `article`, `aside`, `header`, `footer`, `main`, `nav`) with
safe attributes (`class`, `id`, `role`, `hidden`, `aria-*`, `data-*`) plus
prefix-mapped `m-*` material elements.

| Fixture ID | Real call shape | `#2102` coverage | Notes |
| --- | --- | --- | --- |
| `plain-boxes-array` | Nested array of plain elements, verbatim classes, `id`/`role`/`aria-*`/`data-*`, text | Partial | Structural boxes (`section`, `header`, `div`), safe attributes, text children, and `get(name)` are covered. Deprecated `className`/`rawClass` aliases and inline tags (`span`, `p`) are not in the closed structural box list unless widened. |
| `layout-vocabulary` | `layout` (`grid`/`stack`/`row`) and `layoutItem` (`width`/`md`/`span`/`align`) options | Partial | Rendered DOM is plain structural boxes (`div`, `aside`, `main`) with CSS classes, which the schema covers via `class`. The `layout`/`layoutItem` option shorthands and `mtrl-layout--*` class generator stay in the layout vocabulary / add-ons layer. |
| `object-schema-creators` | Object-map `{ element: { creator, options, children } }` (stub creators) | Out of scope | Object-map syntax and the **factory creator bridge** stay in the add-ons adapter. |
| `form-layout-with-factories` | `createForm` (`withLayout` into `<form>`, real `createTextField` / `createNumberField` / `createButton`, dotted `info.*` leaves, `cancel`/`submit` controls) | Partial | Outer structural boxes (`div.mtrl-body`, `div.user-section`, `footer.form-actions`) are covered. The **factory bridge**, dotted-name extraction into `form.ui` / `fields` / `controls`, and separate `layout.destroy()` vs `form.destroy()` lifecycles stay in the add-ons adapter. |
| `skeleton-and-reveal` | `createLayout(..., { skeleton: true })` with plain `div.panel` root and real `createButton` leaf | Out of scope | **`pending` / `reveal`** skeleton placeholders (`mtrl-skeleton-host`, `aria-busy="true"`, deferred creator invocation, in-place slot mutation); `panel` stays identical on `reveal()` (`updatesRootReference: false`). Stays in the add-ons adapter. |
| `skeleton-root-creator` | `createLayout([createButton, "save", ...], parent, { skeleton: true })` where the creator is the root | Out of scope | Single-component skeleton root retargets `result.element` and `result.layout.element` from `mtrl-skeleton-host` to `<button>` on `reveal()` (`updatesRootReference: true`). Stays in the add-ons adapter. |
| `jsx-h-element` | Direct `h("div", { className, style, onClick }, h("span", null, "Hi"))` | Out of scope | Returns a bare `HTMLElement` (no `LayoutResult` / `destroy()`); JSX `h()`, inline `style`, and `on*` handlers stay outside `#2102`. |
| `html-string-template` | `createLayout('<div class="tpl-root">...</div>')` | Out of scope | Raw HTML string input (exposes `element` only); excluded from data-only `#2102`. |
| `template-function-schema` | `createLayout(() => ["fromFn", ...])` | Out of scope | Function-valued schema (exposes `element` + `fromFn`); excluded from data-only `#2102`. |
| `inline-style-and-events` | Array schema item with inline `style` object and `events` map | Out of scope | No inline `style` or event attributes; callers attach listeners with `get(name).addEventListener(...)`. |
| `teardown-and-dedup` | `result.destroy()` deduplication, plain-element skip, error swallowing, root detachment (stub creators) | Partial | Detaching the mounted root/boundary and skipping plain elements aligns with `mountSchema().destroy()`. Calling `.destroy()` on arbitrary factory component objects stays in the add-ons adapter. |

## What stays out of `#2102` (kept in the add-ons adapter)

1. **`pending` / `reveal` (skeleton mode):** mounting `mtrl-skeleton-host`
   placeholders with `aria-busy="true"`, deferring component creation, mutating
   slot objects in place on `reveal()`, and retargeting `result.element` when
   the root itself is a skeleton slot.
2. **Factory / creator-function bridge:** passing arbitrary creator functions
   (such as `createTextField`, `createNumberField`, `createButton`) in place of
   `m-*` elements, which would break typed `get()`, SSR, and teardown ownership.
3. **Alternate input syntaxes & DOM escape hatches:** object-map schemas,
   `h()`/`Fragment` JSX, raw HTML strings, schema-returning functions, inline
   `style`, inline `events`/`on*` handlers, and deprecated `className`/`rawClass`/`prefix`.
4. **Form-specific registry conventions:** dotted field-name extraction
   (`info.*`, `data.*`, `file.*`), `submit`/`cancel` control wiring, and
   separate `layout.destroy()` vs `form.destroy()` teardown lifecycles.

## Observed tags in real callers

- Structural boxes (already in the closed list): `div`, `section`, `header`,
  `footer`, `aside`, `main`.
- Inline / text wrappers seen in tests: `span`, `p`.
- Mounted parent in Form: existing `<form>` element passed as the mount target.
