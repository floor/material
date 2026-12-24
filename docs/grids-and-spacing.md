# Grids, spacing and density

[Breakpoints and adaptive controls](breakpoints.md) · [Right-to-left layouts](rtl.md)

In a mailbox, use a grid to put the subject and date on the same line, spacing to keep the sender close to the subject, and density to fit more choices in the sort menu. Each decision can change independently.

[Material 3 grids and spacing](https://m3.material.io/foundations/layout/grids-spacing/overview) explains the three decisions. All Material 3 links on this page were read on December 23, 2026. Examples use the default `mtrl` prefix.

## Choose a spacing step

[Material’s spacing scale](https://m3.material.io/styles/spacing/overview) uses an 8dp base. The library maps [the recommended steps](https://m3.material.io/styles/spacing/tokens) to CSS pixels. A step is a percentage of 8px, so step 125 gives you 10px.

| Step | CSS px | Step | CSS px | Step | CSS px |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 0 | 150 | 12 | 450 | 36 |
| 25 | 2 | 175 | 14 | 500 | 40 |
| 50 | 4 | 200 | 16 | 600 | 48 |
| 75 | 6 | 250 | 20 | 700 | 56 |
| 100 | 8 | 300 | 24 | 800 | 64 |
| 125 | 10 | 400 | 32 | 900 | 72 |

Load `material/styles/space` for custom properties alone. Load `material/styles/spacing` for both the properties and the utility classes. You can also use the numeric Sass lookup `v.space(125)` from `material/src/styles/abstract/variables`. An unknown step fails at compile time.

## Space a message row

[Group related information](https://m3.material.io/foundations/layout/grids-spacing/spacing) with a small gap. Use the larger padding to separate the row from the edges of its container.

```js
import 'material/styles/base'
import 'material/styles/spacing'
```

```html
<div class="message mtrl-padding-inline-200 mtrl-padding-block-100 mtrl-gap-100">
  <strong>Rosa</strong>
  <span>Trip to Lyon</span>
  <time class="mtrl-margin-leading-auto" datetime="09:20">09:20</time>
</div>
```

```css
.message {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
}
```

The gap is 8px. The time moves to the trailing edge because its leading margin absorbs spare space. In an RTL layout that puts the time on the left.

| Need | Example | Effect |
| --- | --- | --- |
| All sides | `mtrl-padding-100` | 8px on each side |
| One side | `mtrl-margin-leading-50` | 4px at inline start |
| A pair of sides | `mtrl-padding-inline-200` | 16px at both inline edges |
| Separate rows and columns | `mtrl-row-gap-100 mtrl-column-gap-200` | 8px between rows and 16px between columns |

Margin and padding support `leading`, `trailing`, `inline`, `block`, `top` and `bottom`. Margins also accept `auto`. Gaps need a layout such as grid or flex.

### Change one component’s spacing

[Applying spacing](https://m3.material.io/styles/spacing/applying-spacing) describes adapting space to context. Use the mixin to emit a token with a pixel fallback. Here the padding increases when the surrounding scaffold pane becomes expanded.

```scss
@use 'material/src/styles/abstract/mixins' as m;

.message-body {
  @include m.spacing(padding-inline, 100);

  @include m.breakpoint(expanded) {
    --mtrl-space-100: var(--mtrl-space-200, 16px);
  }
}
```

The override also reaches descendants that use step 100. If only the padding should change, call `m.spacing(padding-inline, 200)` inside the query instead. Spacing stays fixed when text scales, so let labels wrap.

**Migrating an existing layout.** The short utilities keep their old units. For example, `mtrl-m-2` and `mtrl-margin-100` both give 8px. The legacy `ml`, `mr`, `pl` and `pr` classes still use physical sides. Switch to leading and trailing when the space should follow reading direction.

## Fit a grid to its container

The [M3 grids guide](https://m3.material.io/foundations/layout/grids-spacing/grids) shows how columns adapt. With `material/styles/layout-grid`, choose the box that determines the column count.

```js
import 'material/styles/layout-grid'
```

```html
<section class="mtrl-layout-container" aria-label="Inbox">
  <div class="mtrl-layout-grid mtrl-layout-grid--container">
    <h2 class="mtrl-col-span-full">Today</h2>
    <article class="mtrl-col-span-4">Trip to Lyon</article>
    <article class="mtrl-col-span-4">Booking confirmation</article>
  </div>
</section>
```

At a container width of 420px, each article takes a full row. At 760px the two share a row. Resize the section with the window held still to see the difference.

| Available width | Columns | Default inline margin | Default gap |
| --- | ---: | ---: | ---: |
| Compact | 4 | 16px | 24px |
| Medium or expanded | 8 | 24px | 24px |
| Large or extra-large | 12 | 24px | 24px |

- Use `mtrl-layout-grid` alone to follow the viewport.
- Add `mtrl-layout-grid--container` inside a separate `mtrl-layout-container` to follow that container.
- Add `mtrl-layout-grid--pane` inside a [scaffold pane](https://m3.material.io/foundations/layout/scaffold/panes) to follow its width. The pane already supplies the inset, so the grid adds none.

Spans from `mtrl-col-span-1` through `mtrl-col-span-12` stop at the available column count. Use `mtrl-col-span-full` for a heading that always spans every column. The library uses the pane spacer for the default gap and reduces horizontal gaps in very narrow boxes. The older `mtrl-layout--grid` still fits items by minimum width.

In Sass, use `@include m.layout-grid()` for the viewport or `@include m.layout-grid($of: pane)` for a pane. The grid exposes `--mtrl-grid-columns`, `--mtrl-grid-margin` and `--mtrl-grid-gap`.

## Align headings across panes

[Material’s content rulers](https://m3.material.io/foundations/layout/grids-spacing/grids) give neighboring panes common alignment lines. The scaffold publishes four block offsets below the pane bars. They share the **frame’s** rhythm, so equally headed panes with different widths can still line up.

| Frame columns | `--mtrl-scaffold-content-1` | `-2` | `-3` | `-4` |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 0px | 8px | 16px | 24px |
| 8 | 0px | 16px | 32px | 48px |
| 12 | 0px | 24px | 48px | 72px |

These offsets are library defaults. Load `material/styles/scaffold` and place the following class on each pane’s content wrapper, starting at its usable top edge.

```css
.pane-content {
  padding-block-start: var(--mtrl-scaffold-content-2, 0px);
}
.pane-content > h2:first-child {
  margin-block-start: 0;
}
```

Choose one offset from the same origin in each pane. Adding the first three offsets together would put the heading past the third line. The variables supply distances and leave placement to your CSS.

## Fit more choices without losing the target

[Material recommends 48×48 CSS px targets](https://m3.material.io/foundations/layout/grids-spacing/density). Keep default-sized controls available to change density. The library lets a [menu](https://m3.material.io/components/menus/guidelines) or a select popup opt into shorter rows independently of the rest of the page.

```ts
import 'material/styles/select'
import { createSelect } from 'material/components/select'

export function mountSortField(host: HTMLElement) {
  const field = createSelect({
    label: 'Sort messages',
    options: [
      { id: 'newest', text: 'Newest first' },
      { id: 'oldest', text: 'Oldest first' },
    ],
    value: 'newest',
    menu: { density: -3, targetSize: 'touch' },
  })
  host.append(field.element)
  return () => field.destroy()
}
```

Each step from 0 to −1, −2 or −3 reduces the minimum row height by 4px while keeping the text size. A select at −3 paints a 36px single-line option. The example reserves at least 48px for each touch target. Longer content can make a row taller.

The menu surface resets `--mtrl-density` to 0. An explicit step applies to the list inside it. In a select, the popup uses `menu.density` first, then `menuDensity`. Without either, a compact field requests −3 and other fields use the default. The older `dense` option preserves its own typography, smaller icons and 32px row minimum.

### Choose the hit area

For [baseline and vertical menus](https://m3.material.io/components/menus/specs), set `targetSize` on a menu, `menu.targetSize` on a select or `target-size` on an `<m-menu>` element. These choices apply to dense rows.

| Setting | Behavior |
| --- | --- |
| `auto` | Reserve separate 48px targets unless the primary pointer is fine. A missing or unknown pointer keeps the larger targets. |
| `touch` | Keep at least 48px per target even with a fine pointer. |
| `compact` | Use compact row spacing with a 24px target floor even on a touch device. |

Compact pitch for fine pointers is a library compatibility choice. For example, at −3 a select’s baseline rows start 36px apart. Vertical rows start 38px apart because of the 2px gap.

With `auto`, set `--mtrl-menu-target-min` on the popup or an ancestor to override the pointer default. A value of `48px` requests larger targets and `24px` requests compact spacing. Reset it to `initial` to follow the pointer again. Explicit `touch` and `compact` settings take precedence. Check that tapping just inside either edge selects the intended option, particularly when a compact menu is used on a touch screen.
