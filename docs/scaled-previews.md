# Scaling previews with CSS `zoom`

[Breakpoints and adaptive controls](breakpoints.md) · [Grids, spacing and density](grids-and-spacing.md) · [Right-to-left layouts](rtl.md)

When you render components inside a scaled-down preview or thumbnail on the same document, scale the container with CSS `zoom` rather than `transform: scale()`.

## Why `transform` leaves overlays at full size

Menus, tooltips and other overlay surfaces open in the browser's top layer (`popover` and `<dialog>`). The top layer does not inherit an ancestor's CSS `transform`, so an overlay inside a `transform: scale(0.6)` container opens near its trigger but draws at 100% size (for example, a 24 px tooltip instead of 14.4 px).

`material` handles CSS `zoom` through `effectiveZoom` (`src/core/dom/zoom.ts`) and intentionally does not treat a `transform` as a zoom.

## Use CSS `zoom` on the preview container

```css
.preview {
  zoom: 0.64;
}
```

With CSS `zoom` on the container:

- `<m-menu>` and tooltips inside a `zoom: 0.64` container keep their scaled size, gap and edge alignment (times `0.64`, within `0.2 px`) in Chromium, Firefox and WebKit.
- Tooltips inside a `zoom: 0.6` container render at 60% height (`14.4 px` vs `24 px` full size), centred and at the right distance in all three engines.

## Caveats

- **Container query units (`cqw`, `cqh`):** Firefox does not multiply container units by an element's own `zoom`, whereas Chromium and WebKit do. Percentages behave the same across all three engines.
- **Iframes:** When a preview runs inside an `<iframe>`, use `transform` rather than `zoom`. An iframe has its own top layer, so overlays scale with it, and WebKit can report wrong `getBoundingClientRect` sizes inside a zoomed iframe.
