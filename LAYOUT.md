# Layout

Material 3 layout in `material` uses one source of breakpoint widths (`$breakpoints`), two CSS primitives (`m.breakpoint()` and named scaffold containers), and one layout component (`createScaffold` / `<m-scaffold>`).

References (read 2026-12-22):
- [Material 3 breakpoints overview](https://m3.material.io/foundations/layout/breakpoints/overview)
- [Material 3 breakpoints: compact](https://m3.material.io/foundations/layout/breakpoints/compact), [medium](https://m3.material.io/foundations/layout/breakpoints/medium), [expanded](https://m3.material.io/foundations/layout/breakpoints/expanded), [large and extra-large](https://m3.material.io/foundations/layout/breakpoints/large-extra-large)
- [Material 3 scaffold panes](https://m3.material.io/foundations/layout/scaffold/panes)

## Sass layout values

`material/src/styles/abstract/variables` exposes the M3 layout measurements as `!default` Sass variables and lookup functions (used by `_scaffold.scss` and available to Sass consumers):

| Symbol | Values | M3 source (read 2026-12-22) |
| --- | --- | --- |
| `$layout-margins` / `layout-margin($size)` | `compact`: `16px`, `medium` / `expanded` / `large` / `extra-large`: `24px` | [Breakpoints: compact](https://m3.material.io/foundations/layout/breakpoints/compact), [medium](https://m3.material.io/foundations/layout/breakpoints/medium), [expanded](https://m3.material.io/foundations/layout/breakpoints/expanded), [large & extra-large](https://m3.material.io/foundations/layout/breakpoints/large-extra-large) |
| `$pane-spacer` | `24px` | [Breakpoints: medium](https://m3.material.io/foundations/layout/breakpoints/medium), [expanded](https://m3.material.io/foundations/layout/breakpoints/expanded), [large & extra-large](https://m3.material.io/foundations/layout/breakpoints/large-extra-large) |
| `$pane-fixed-widths` / `pane-fixed-width($size)` | `expanded`: `360px`, `large` / `extra-large`: `412px` | [Breakpoints: expanded](https://m3.material.io/foundations/layout/breakpoints/expanded), [large & extra-large](https://m3.material.io/foundations/layout/breakpoints/large-extra-large) |

## Material spacing tokens

`v.$space` holds the 18 Material spacing steps. `v.space(125)` returns `10px` and an unknown step raises a Sass error. Material ships these tokens for Compose. This library maps the values to CSS pixels. [Material spacing tokens](https://m3.material.io/styles/spacing/tokens)

Import `material/styles/space` to publish `--mtrl-space-0` through `--mtrl-space-900` on the document root or a shadow host. For server-rendered pages, link the built `space.css` in the head. In Sass, `@use 'material/src/styles/space'` emits the same properties. Configure `material/src/styles/config` first to change the prefix, or include `m.space-tokens()` on a selector to publish the scale locally.

```scss
@use 'material/src/styles/abstract/variables' as v;

.card {
  --card-padding: var(--mtrl-space-125, #{v.space(125)});
  padding: var(--card-padding);
}

.card--roomy {
  --card-padding: var(--mtrl-space-200, #{v.space(200)});
}
```

The deprecated `v.$spacing-scale` and `v.spacing('1')` retain the legacy keys and pixel sizes.

## Spacing utilities

`material/styles/spacing` includes the token sheet and classes for all 18 steps. Use `mtrl-margin-100` or `mtrl-padding-100` for all sides, or add `leading`, `trailing`, `inline`, `block`, `top` or `bottom` before the step. The leading and trailing classes follow the computed writing direction. Margins also accept `auto`. Use `mtrl-gap-100`, `mtrl-row-gap-100` and `mtrl-column-gap-100` with flex or grid. [Material layout spacing](https://m3.material.io/foundations/layout/grids-spacing/spacing)

`m.spacing($property, $step)` sets a property with the token and its pixel fallback. Remap a token on a component or one of its ancestors to change spacing in that scope. Combine it with `m.breakpoint` when the spacing follows a container or viewport width.

```scss
@use 'material/src/styles/abstract/mixins' as m;

.card {
  @include m.spacing(padding-inline, 100);

  @include m.breakpoint(expanded) {
    --mtrl-space-100: var(--mtrl-space-200, 16px);
  }
}
```

Legacy classes from `material/styles/utilities` keep their values and responsive variants. For example, `mtrl-ml-2` is a physical left margin of `8px` in both writing directions, and `mtrl-md:m-4` still applies `16px` at the legacy `md` breakpoint.

## Breakpoint mixin (`m.breakpoint`)

`@mixin m.breakpoint($class, $of: pane)` in `material/src/styles/abstract/mixins` reads `$breakpoints` from `abstract/_variables.scss` and wraps `@content` in a width query (distinct from `v.breakpoint()` value lookup and the legacy viewport-only `m.breakpoint-up`/`m.breakpoint-down` mixins):

```scss
@use 'material/src/styles/abstract/mixins' as m;

// Default ($of: pane): queries the scaffold pane by name so two ~400 px panes
// in an expanded window each lay out as compact, and an unnamed container
// (such as a card) in between does not intercept the query. With no pane above,
// nothing matches and the compact form applies.
.card-grid {
  display: grid;
  grid-template-columns: 1fr;

  @include m.breakpoint(medium) {
    grid-template-columns: repeat(2, 1fr);
  }
}

// Frame form ($of: frame): query the scaffold frame explicitly from inside a pane.
.banner {
  @include m.breakpoint(expanded, $of: frame) {
    display: flex;
  }
}

// Viewport form ($of: viewport): @media (width >= ...) for layouts without a container root.
.page-shell {
  @include m.breakpoint(large, $of: viewport) {
    max-width: 1200px;
  }
}
```

- **Default (`$of: pane`)**: emits `@container mtrl-scaffold-pane (width >= <width>)` (`m-scaffold-pane` under `$prefix: 'm'`).
- **Frame / pane area (`$of: frame` / `$of: panes`)**: emits `@container mtrl-scaffold-frame (...)` or `@container mtrl-scaffold-panes (...)`.
- **Custom named container (`$of: <name>`)**: emits `@container <name> (width >= <width>)`.
- **Viewport (`$of: viewport`)**: emits `@media (width >= <width>)`. Accepts both the five M3 names and the legacy `xs`/`sm`/`md`/`lg`/`xl` viewport aliases. Use only where there is no layout container root.
- Container queries accept only the five M3 size classes (`compact`, `medium`, `expanded`, `large`, `extra-large`); passing `xs`/`sm`/`md`/`lg`/`xl` or `$of: container` is a compile-time `@error`.

## Named scaffold containers

The scaffold stylesheet (`material/styles/scaffold`) establishes three named `inline-size` containers with the same names at every depth (including nested scaffolds):

| Element | Container name (default prefix) | Container name (`$prefix: 'm'`) | `container-type` |
| --- | --- | --- | --- |
| Scaffold frame (`.mtrl-scaffold`) | `mtrl-scaffold-frame` | `m-scaffold-frame` | `inline-size` (overridable via `--mtrl-scaffold-frame-container-type`) |
| Pane area (`.mtrl-scaffold__panes`) | `mtrl-scaffold-panes` | `m-scaffold-panes` | `inline-size` |
| Every pane (`.mtrl-scaffold__pane`) | `mtrl-scaffold-pane` | `m-scaffold-pane` | `inline-size` |

Because the names stay identical at every depth, `@container mtrl-scaffold-pane (...)` inside a nested scaffold queries the inner pane, not the outer pane.

**Enclosing frame contract:** When an app supplies its own enclosing frame and sets `--mtrl-scaffold-frame-container-type: normal` on the scaffold, that enclosing element must be an `inline-size` container named `mtrl-scaffold-frame` (`m-scaffold-frame` under `$prefix: 'm'`), because both the stock stylesheet and generated `paneWidthRules` eligibility queries target that container name.

## Layouts as data

`material/components/scaffold` exports `defineLayout`, `serializeLayout`, and the five frozen preset definitions alongside the kebab-case string names:

| Preset export | Kebab attribute name | Panes |
| --- | --- | --- |
| `listDetail` | `"list-detail"` | `list`, `detail` |
| `supportingPane` | `"supporting-pane"` | `main`, `supporting` |
| `splitPane` | `"split-pane"` | `primary`, `secondary` |
| `feed` | `"feed"` | `feed` |
| `singlePane` | `"single-pane"` | `main` |

- `createScaffold({ layout })`, `<m-scaffold>`, `renderScaffold`, and the React/Vue/Solid/Svelte wrappers accept either a kebab-case preset name or a `LayoutDefinition` value.
- The `<m-scaffold layout="...">` HTML attribute accepts kebab-case preset names and the normalised JSON returned by `serializeLayout(def)` for custom layouts. Serialising a preset returns its kebab-case name.
- `defineLayout(input)` validates definitions without coercion. It accepts the five presets and [custom fixed-and-flexible pairs](#custom-two-pane-layouts).

## Public ruler custom properties

The scaffold publishes its layout rulers as CSS custom properties on its frame, regions, and panes. Under the opt-in `m-` prefix (`$prefix: 'm'`), replace `--mtrl-scaffold-` with `--m-scaffold-`.

| Custom property | Scope | Meaning |
| --- | --- | --- |
| `--mtrl-scaffold-margin-start` | Frame regions & area | Leading inline margin (`16px` compact, `24px` medium+ by default; `margins: "compact"` and `"wide"` are library density steps) |
| `--mtrl-scaffold-margin-end` | Frame regions & area | Trailing inline margin |
| `--mtrl-scaffold-spacer` | Frame | Gap between adjacent panes (`24px`) |
| `--mtrl-scaffold-columns` | Frame regions & area | Frame column count (`4`, `8`, or `12`) |
| `--mtrl-scaffold-size` | Area | Active frame size class (`compact`, `medium`, `expanded`, `large`, `extra-large`) |
| `--mtrl-scaffold-pane-columns` | Each pane | Column count allocated to that pane |
| `--mtrl-scaffold-content-gutter` | Each pane | Gutter width inside the pane (defaults to `--mtrl-scaffold-spacer`) |
| `--mtrl-scaffold-safe-top`, `-bottom`, `-left`, `-right` | Frame | Physical safe-area insets (read override inputs below, falling back to `env(safe-area-inset-*, 0px)`) |
| `--mtrl-scaffold-safe-area-top`, `-bottom`, `-left`, `-right` | Input (inherited) | App-supplied overrides for the physical safe-area rulers |
| `--mtrl-scaffold-safe-start`, `-end` | Frame (`measureRulers: true`) | Measured logical inline safe-area insets |
| `--mtrl-scaffold-bar-top`, `-bottom` | Frame (`measureRulers: true`) | Measured heights of the full-width top and bottom bars |
| `--mtrl-scaffold-rail-edge` | Frame (`measureRulers: true`) | Measured leading rail width; use `var(--mtrl-scaffold-rail-edge, 0px)` before the first sample |
| `--mtrl-scaffold-title-ruler` | Frame regions & area | `calc(var(--mtrl-scaffold-rail-edge, 0px) + var(--mtrl-scaffold-margin-start))` |
| `--mtrl-scaffold-pane-width` | Each pane (`measureRulers: true`) | Measured pane inline width in CSS pixels |

## What the scaffold owns and leaves alone

**What the scaffold owns:**
- The grid of regions (`top`, `bottom`, `leading`, `trailing`, `top-rail`, `bottom-rail`) and pane-scoped bars (`paneBars` / `setPaneBar`).
- How many panes show (1 to 3) and which pane is visible when fewer fit.
- Focus movement when a visible pane hides.
- The opt-in drag handle (`resizable`), snap anchors, and resize modes (the library stores nothing).
- Safe-area insets (`safeAreas`) and publishing the ruler custom properties above.

**What the scaffold leaves alone:**
- Content adaptation inside each pane: use `m.breakpoint()` / `@container` against the pane container.
- Navigation components: bars and rails sit in regions as children; only the opt-in `createAdaptiveNavigation` subpath imports them.
- Drawers and overlays: the scaffold has no drawer region; a modal navigation rail or sheet floats over the frame.
- Application state and persistence: the app owns routing history and any persisted pane width.

## Custom two-pane layouts

Use `defineLayout()` with two panes in reading order, one fixed and one flexible. The fixed pane accepts a whole CSS pixel width or `"fixed"`, which uses 360px below the large frame breakpoint and 412px from large onward. Pane names become slots and are inferred for the factory's `panes`, `pane`, and `show()` API.

```ts
import { createScaffold, defineLayout } from "material/components/scaffold"

const layout = defineLayout({
  panes: [
    { name: "inbox", width: 248, label: "Inbox", adapt: "hide" },
    { name: "message", width: "flex", label: "Message" },
  ],
  home: "inbox",
  shows: { two: "medium" },
})

const scaffold = createScaffold({ layout, panes: { inbox, message }, resizable: true })
scaffold.show("message")
```

`shows.two` sets the minimum frame width. Both panes appear side by side once the pane area can also fit the fixed width, a 24px gap and 320px for the flexible pane. With `navigation="auto"`, a medium frame switches to the bottom bar once it meets the frame minimum and the same fit plus 48px for the standard margins.

When only one pane fits beside the navigation, `home` is selected by default and `dismiss()` selects it again. A pane with `adapt: "reflow"` stays visible below or above the selected pane according to reading order. `adapt: "hide"` hides that pane when it is unselected. Omitted `adapt` follows the scaffold's `reflow` option. The selected pane always renders. Use `<pane>-top` and `<pane>-bottom` for each pane's bars.

The element's `layout` property, the scaffold adapters and `renderScaffold({ layout }, children)` accept the same definition. Use `serializeLayout(layout)` when authoring the attribute yourself. Changing the definition preserves a selection that still exists and otherwise selects the new `home`. Matching pane slots keep their cells, so changing a label or `home` can preserve focus and scroll.

In TypeScript, use `ScaffoldElement<typeof layout.home>` from `material/components/scaffold/element` for an element that uses a custom definition. Its `visible` panes, ruler keys and `show()` arguments follow the definition. The default `ScaffoldElement` accepts preset names and preset definitions, and reading its `layout` returns the preset name.

React and Solid infer custom pane names from `layout={layout}` in JSX. When extracting props with an adapter's `ComponentProps` helper, specialize the component first so the props retain the custom pane names. Use the same specialization for Vue's `h()` and Svelte's `mount()`.

| Adapter | TypeScript usage with the custom `layout` above |
| --- | --- |
| React | `React.ComponentProps<typeof Scaffold<typeof layout.home>>` |
| Solid | `ComponentProps<typeof Scaffold<typeof layout.home>>` from `solid-js` |
| Vue | `h(MScaffold<typeof layout.home>, { layout })` |
| Svelte | `mount(Scaffold<typeof layout.home>, { target, props: { layout } })` |

For markup without a server-rendered root, the pre-upgrade rules arrange panes for the default layout, `list-detail`, and `split-pane`. For `supporting-pane`, they arrange panes when the host has `extra-open` or `reflow`, or when pane-bar content is slotted into the host. A custom layout uses its definition at first paint when `renderScaffold()` writes the root, and on upgrade when the element creates the root.

## Server rendering rule

The server does not know the client's viewport or container width. Therefore:

1. **Render every region and pane in the server markup.** Container queries in the stylesheet choose which regions and panes show at first paint, with no script deciding the initial layout (`renderScaffold` in `material/components/scaffold/server` upgrades in place).
2. **Never branch a server or initial client render on size class.** `material` intentionally exports no breakpoint hook or reactive store for rendering, because doing so causes hydration mismatches and a second paint.
3. **Use `getSize()` and `sizechange` only for behaviour after mount** (for example, analytics, focus adjustments, or imperative side effects once the element is live in the browser).

`renderScaffold`, `scaffoldTemplate`, and `scaffoldRoot` inline the scaffold stylesheet by default. For pages with many scaffolds, pass `{ styles: "link", cssBase: "/assets/material/elements/css" }` as the render options and serve the published `elements/css` files there. Each root links to `hosts/scaffold.css` and `scaffold.css`. The generated rules for a custom layout or explicit pane widths stay in its root. `renderScaffold` still writes the page rule for the scaffold's outer slots.

Linked scaffolds use the default `mtrl-` class prefix and need both sheets for their styled layout before upgrade. Browsers can paint a declarative shadow root while its linked stylesheets are still loading. Keep inline mode for a custom class prefix or when the layout must be styled independently of stylesheet requests.
