# Breakpoints and adaptive controls

[Grids, spacing and density](grids-and-spacing.md) · [Right-to-left layouts](rtl.md)

A message list can be 420 px wide inside a 1,280 px window. The window has room for a list and a reading pane side by side. The list still needs its compact layout. Choose the width that limits the content.

| What changes? | Which width matters? | Use |
| --- | --- | --- |
| A second line of preview text | The nearest scaffold pane | A pane visibility class or `m.breakpoint(medium)` |
| The arrangement of panes | The whole scaffold | A scaffold layout or `m.breakpoint(medium, $of: frame)` |
| A page-wide navigation label | The viewport | A viewport visibility class |
| How much data a chart requests | The chart’s container | `observeSize(element)` |
| The surface for a single choice | The trigger’s window | `createAdaptiveSelection()` |

The [M3 breakpoint guide](https://m3.material.io/foundations/layout/breakpoints/overview) describes what to reveal, resize or swap as space changes. [Scaffold panes](https://m3.material.io/foundations/layout/scaffold/panes) let parts of the same screen adapt independently. All Material 3 links on this page were read on December 23, 2026.

## Start with the available width

The library maps M3’s width thresholds to CSS pixels. A threshold belongs to the wider class. At 599.75 px the layout is compact. At exactly 600 px it is medium.

| Class | Default width | Outer margin | Viewport alias |
| --- | --- | ---: | --- |
| [Compact](https://m3.material.io/foundations/layout/breakpoints/compact) | Below 600 px | 16 px | `xs` |
| [Medium](https://m3.material.io/foundations/layout/breakpoints/medium) | 600 to below 840 px | 24 px | `sm` |
| [Expanded](https://m3.material.io/foundations/layout/breakpoints/expanded) | 840 to below 1,200 px | 24 px | `md` |
| [Large](https://m3.material.io/foundations/layout/breakpoints/large-extra-large) | 1,200 to below 1,600 px | 24 px | `lg` |
| [Extra-large](https://m3.material.io/foundations/layout/breakpoints/large-extra-large) | 1,600 px and above | 24 px | `xl` |

Load the optional breakpoint utilities once. Add the scaffold sheet if you use scaffold panes. These examples assume the default `mtrl` prefix.

```js
import 'material/styles/base'
import 'material/styles/breakpoints'
import 'material/styles/scaffold'
```

For server rendering, include the corresponding built CSS in the document head so the browser can lay out the first frame. Render the same panes and initial selection on server and client. A reader who resizes the window should keep the message they opened.

## Show detail when the pane has room

A subject line identifies a message at every width. A preview is useful when there’s room. Place this markup inside the message-list pane. It follows [M3’s guidance on revealing content](https://m3.material.io/foundations/layout/breakpoints/overview).

```html
<article>
  <h2>Trip to Lyon</h2>
  <p class="mtrl-pane-hide-medium-down">The train leaves at 09:20.</p>
</article>
```

The preview disappears below 600 px **of pane width**. Widen the pane to 600 px and it returns, even if the window never changes size. Outside a scaffold pane, the class leaves the preview visible.

| Class example | Effect |
| --- | --- |
| `mtrl-pane-hide-medium-down` | Hide below medium in the nearest named pane. |
| `mtrl-pane-hide-expanded-up` | Hide at expanded and wider in that pane. |
| `mtrl-hide-medium-down` | Hide below medium in the viewport. |
| `mtrl-show-medium-down` | Display as a block below medium in the viewport and hide elsewhere. |

Substitute `medium`, `expanded`, `large` or `extra-large`. Use `up` for widths at or above the boundary and `down` for widths below it. The pane utilities only hide. For a flex or grid element, a hide class preserves its original display when visible. Put optional details behind these classes and keep the only copy of an essential action available.

## Choose a query in Sass

Use [the pane that contains your content](https://m3.material.io/foundations/layout/scaffold/panes) for a reusable layout. This example puts the date beside the subject when the pane is wide enough. Otherwise it sits below it.

```scss
@use 'material/src/styles/abstract/mixins' as m;

.message-heading {
  display: grid;
  gap: 0.5rem;

  @include m.breakpoint(medium) {
    grid-template-columns: minmax(0, 1fr) auto;
  }
}
```

The mixin queries the nearest named scaffold pane by default. An unnamed wrapper between the pane and the heading has no effect. If no pane matches, the single-column rule remains. Use `$of: panes` for the whole pane area, `$of: frame` for the scaffold, `$of: viewport` for the window or a specific container name for a container you own. Container queries take the five Material names. Viewport queries and `v.breakpoint()` also accept the aliases in the table.

## Keep the message readable

[Material recommends about 40–60 characters per line](https://m3.material.io/foundations/layout/breakpoints/overview). The optional breakpoint sheet includes a width cap for prose.

```html
<div class="mtrl-measure">
  <p>We’ll meet at the station entrance before boarding.</p>
</div>
```

The block can shrink to the available width and grows to at most 60ch. The actual character count varies with the font and language. For a shorter measure, set `--mtrl-measure: 52ch` on this block or an ancestor. In Sass, `@include m.measure(52ch)` sets a different fallback. Check both a narrow pane and enlarged text.

## Run code when the size class changes

Use CSS for presentation. If [adapting to the available space](https://m3.material.io/foundations/layout/layout-overview/adaptive-design) changes what your application does, attach an observer after mounting the element and loading its styles. For example, a chart might fetch a different level of detail once the pane is large enough.

```ts
import { observeSize, type Breakpoint } from 'material/core/breakpoints'

export function watchChart(
  container: HTMLElement,
  loadDetail: (size: Breakpoint) => void,
) {
  const size = observeSize(container)
  const unsubscribe = size.on('change', loadDetail)

  return () => {
    unsubscribe()
    size.destroy()
  }
}
```

Call the returned function when the chart unmounts. `get()` returns `null` until the first measurement. A listener registered immediately receives that sample and then only changes of class. An element uses its content box, so a visual transform does not change the result. `observeSize()` uses the current window. Pass another window explicitly to watch its viewport.

The observer is inert on the server or if created for a detached element. Create it after insertion. It reads the breakpoint profile when it attaches. If you replace that profile, destroy the observer and attach a new one.

## Keep the same choice across widths

The [M3 component swap examples](https://m3.material.io/foundations/layout/breakpoints/overview) pair a compact [bottom sheet](https://m3.material.io/components/bottom-sheets/guidelines) with a wider [menu](https://m3.material.io/components/menus/guidelines). Keep the trigger and the selected ID stable. This example starts with a button that can be rendered on the server.

```html
<button id="sort" type="button">Sort by newest first</button>
```

Run the following module after mounting the button. The helper connects its click handler.

```ts
import 'material/styles/menu'
import 'material/styles/bottom-sheet'
import 'material/styles/list'
import 'material/styles/radios'
import { createAdaptiveSelection } from 'material/components/menu/adaptive'

export function mountSort(opener: HTMLButtonElement, sortMessages: (id: string) => void) {
  const order = createAdaptiveSelection({
    opener,
    ariaLabel: 'Sort messages',
    items: [
      { id: 'newest', text: 'Newest first' },
      { id: 'oldest', text: 'Oldest first' },
    ],
    value: 'newest',
    onSelect(id) {
      opener.textContent = id === 'newest' ? 'Sort by newest first' : 'Sort by oldest first'
      sortMessages(id)
    },
  })

  return () => order.destroy()
}
```

Call `mountSort` with the button and your sorting function. Open the picker and cross the medium boundary. The presentation follows the button’s window, even in a narrow pane. Moving between surfaces does not commit another choice. Use `getValue()` to read the current ID. `setValue(id)` silently updates a known ID, so update your own label when setting the value programmatically.

For an interrupting task, use [a dialog](https://m3.material.io/components/dialogs/guidelines). Import `material/styles/dialog` and `createAdaptiveDialog` from `material/components/dialog/adaptive`. It keeps one dialog instance as the window changes. The default is full-screen at compact widths and a basic medium dialog from medium upward. Pass `compactSize: 'medium'` for a basic dialog at both sizes. Call `destroy()` when the task leaves the page.

## Change a width across the whole app

The [five M3 width classes](https://m3.material.io/foundations/layout/breakpoints/overview) are the defaults. If a custom build needs an expanded threshold of 900 px, configure the complete Sass map before loading the mixins or sheets.

```scss
@use 'material/src/styles/abstract/variables' as v with (
  $breakpoints: (
    compact: 0,
    medium: 600px,
    expanded: 900px,
    large: 1200px,
    extra-large: 1600px
  )
);
@use 'material/src/styles/breakpoints';
```

Use increasing pixel widths. A complete legacy map also works. If you supply both names for a boundary, their values must agree.

The compiled queries and the five read-only `--mtrl-breakpoint-*` values come from this map. The optional sheet publishes the values on the root or shadow host. The scaffold publishes its local values on the frame. For example, `--mtrl-breakpoint-expanded` gives the threshold, while `--mtrl-scaffold-size` gives the current class. Editing a custom property cannot rewrite a compiled media or container query.

Replace the previous utility sheet when deploying a new profile. For a custom scaffold build, generate its CSS and the matching server and client numeric defaults together from that same map. Rebuilding just the utilities leaves the scaffold defaults unchanged. Without a usable CSS profile the observer falls back to the generated defaults. Test both sides of 900 px with scripting disabled, then enable it and check that the selected message stays put.
