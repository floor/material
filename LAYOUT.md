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

## Reading measure

Load `material/styles/breakpoints` and add `class="mtrl-measure"` to a prose block. The utility caps its inline size at 60ch and lets it shrink to the available space. Override the cap in CSS with `--mtrl-measure`, or use `@include m.measure(50ch)` in Sass for a different fallback.

The Material guideline of around 40–60 characters per line is approximate. The `ch` unit scales with the font. [Material 3 Breakpoints](https://m3.material.io/foundations/layout/breakpoints/overview)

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

## Responsive visibility classes

Load `material/styles/breakpoints` to use `.mtrl-{hide|show}-{medium|expanded|large|extra-large}-{up|down}`. Each `up` class starts at its breakpoint. Each `down` class applies strictly below it, so `.mtrl-show-medium-down` shows content only at compact widths. The show classes switch between `block` and `none`. The hide classes apply `none` only within their range.

Use `.mtrl-pane-hide-{medium|expanded|large|extra-large}-{up|down}` inside a scaffold pane to query the closest pane by name. Both directions leave the element's display alone outside a pane.

If you configure a profile such as `expanded: 900px`, replace the previous utility build with the rebuilt sheets. Loading both profiles leaves competing rules. The `sm`–`xl` viewport aliases in the existing utilities read the same profile.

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
| `--mtrl-scaffold-content-1` | Each pane | Start of the usable content below the pane bars (`0px`) |
| `--mtrl-scaffold-content-2` | Each pane | One step from the start (`8px`, `16px`, or `24px` for 4, 8, or 12 frame columns) |
| `--mtrl-scaffold-content-3` | Each pane | Two steps from the start (`16px`, `32px`, or `48px`) |
| `--mtrl-scaffold-content-4` | Each pane | Three steps from the start (`24px`, `48px`, or `72px`) |

Use the same [content ruler](https://m3.material.io/foundations/layout/grids-spacing/grids) in adjacent panes to align content below equally tall bars. The scaffold sets the step from the frame’s column count so panes of different widths share the same offsets. For example, set `padding-block-start: var(--mtrl-scaffold-content-2)` on both content wrappers to start one step down.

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

## Adaptive dialogs and selections

After mount, import `createAdaptiveDialog` from `material/components/dialog/adaptive` to use a full-screen dialog at compact widths and a basic dialog at wider breakpoints. Load `material/styles/dialog` as for any dialog. Use `compactSize: "medium"` to prefer the basic dialog at compact widths too.

Import `createAdaptiveSelection` from `material/components/menu/adaptive` to attach a single choice to a button. It opens a modal radio sheet at compact widths or a menu at wider breakpoints. Load the menu, bottom sheet, list, and radios component styles. Give the button its own visible label. Read the selected ID with `getValue()`, set it silently with `setValue(id)`, and handle user choices with `onSelect`. Both helpers read the owner window's resolved profile and dispose their observers with `destroy()`. On the server their handles are inert and do not create or attach elements.

Material Design 3 guidance read December 23, 2026. [Dialogs](https://m3.material.io/components/dialogs/guidelines), [menus](https://m3.material.io/components/menus/guidelines), and [bottom sheets](https://m3.material.io/components/bottom-sheets/guidelines).

## Server rendering rule

The server does not know the client's viewport or container width. Therefore:

1. **Render every region and pane in the server markup.** Container queries in the stylesheet choose which regions and panes show at first paint, with no script deciding the initial layout (`renderScaffold` in `material/components/scaffold/server` upgrades in place).
2. **Never branch a server or initial client render on size class.** `material` intentionally exports no breakpoint hook or reactive store for rendering, because doing so causes hydration mismatches and a second paint.
3. **Use `getSize()` and `sizechange` only for behaviour after mount** (for example, analytics, focus adjustments, or imperative side effects once the element is live in the browser).

For imperative code outside Scaffold, call `observeSize()` from `material/core/breakpoints` after mount. Pass a mounted element to observe its content width, or pass its window to observe that viewport. The default is the current window. The observer reads the local breakpoint profile on attach. Its `get()` starts at `null`, and `on("change", listener)` reports the first sample and later class changes. Use the returned function to unsubscribe and call `destroy()` on teardown.

`renderScaffold`, `scaffoldTemplate`, and `scaffoldRoot` inline the scaffold stylesheet by default. To use external stylesheets, pass `{ styles: "link", cssBase: "/assets/material/elements/css" }` and serve the published `elements/css` files there. Each root links to `hosts/scaffold.css` and `scaffold.css`. With the default tag prefix and ordinary top slot, `renderScaffold` links the page rule from `scaffold-page.css` in the surrounding scope.

For custom layouts, explicit widths that generate CSS, named pane-top bars, or a custom tag prefix, also pass `stylesheetUrl(css, scope)`. The callback must publish the supplied CSS at an application URL and return that URL synchronously. Serve it as `text/css` from the same origin when using `Content-Security-Policy: style-src 'self'`. The `scope` argument is `"shadow"` for layout and width rules or `"page"` for rules that belong outside the shadow root. For example, an app can pass `stylesheetUrl: (css, scope) => assets.storeCss(css, scope)` where `storeCss` returns the public path and makes the exact supplied CSS available there. `renderElement` exposes the same callback as `scaffoldStylesheetUrl` for the scaffolds it renders. The renderer throws if it needs generated CSS and the callback is missing. Supply app-specific styling through external CSS under a strict policy.

Linked scaffolds use the default `mtrl-` class prefix and need both sheets for their styled layout before upgrade. Browsers can paint a declarative shadow root while its linked stylesheets are still loading. Keep inline mode for a custom class prefix or when the layout must be styled independently of stylesheet requests.

## Right-to-left (RTL) and LTR islands

Material components follow the nearest explicit HTML `dir` boundary (`dir="rtl"` or `dir="ltr"`) for direction-sensitive layout and interaction, using `core/dom/direction.ts` and the component stylesheets (with the M3 progress exceptions: Hebrew linear progress stays left-to-right and circular progress always sweeps clockwise).

For application content, use HTML direction boundaries where the content calls for them. On an RTL page, wrap an LTR chart, plot, or set of media controls in `<div dir="ltr">…</div>` and keep its surrounding titles and captions in the page direction. The same markup applies to RTL pages in Persian and Urdu. In an RTL sentence, set `dir="ltr"` on the individual span for an LTR phone number, URL, or code sample. [Material 3 Bidirectionality & RTL](https://m3.material.io/foundations/layout/bidirectionality-rtl)

```html
<p dir="rtl" lang="ar">
  للدعم الفني اتصل على <span dir="ltr">+971 50 123 4567</span> أو زر <code dir="ltr">https://example.com/help</code>.
</p>

<figure>
  <figcaption>عنوان المقطع الصوتي</figcaption>
  <div dir="ltr" class="media-controls">
    <!-- Media scrub slider and progress stay left-to-right inside an RTL page -->
    <m-slider min="0" max="100" value="35" aria-label="Playback position"></m-slider>
    <m-progress variant="linear" value="35" max="100"></m-progress>
  </div>
</figure>
```

- **No extra flag or class is needed:** the nearest explicit `[dir]` boundary governs both factories and custom elements, pre-upgrade after CSS loads and after hydration, including late mounts, moving nodes between roots, and nested RTL children inside an LTR island.
- Place the dial time picker's portal container inside the LTR island with the rest of the widget. For portal containers elsewhere in your page, set the intended text direction on the container in your application markup.
