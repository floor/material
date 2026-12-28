# Toolbar

[Material 3 toolbars](https://m3.material.io/components/toolbars/overview) hold a bar of actions: docked across the top or bottom of a screen, or floating in a pill. `createToolbar` builds the bar, fits its actions and loads its overflow menu when the bar is too narrow.

## One example

```ts
import { createToolbar } from "material";
import "material/styles/base";
import "material/styles/toolbar";
import "material/styles/menu";

const icon =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z"/></svg>';

const toolbar = createToolbar({
  variant: "floating",
  placement: "bottom",
  ariaLabel: "Formatting",
  items: [
    { icon, ariaLabel: "Bold", toggle: true },
    { icon, ariaLabel: "Italic", toggle: true },
    { icon, ariaLabel: "Underline" },
    { icon, ariaLabel: "Strikethrough" },
  ],
});

document.querySelector(".editor")!.append(toolbar.element);
```

A floating bar is placed in a positioned container; `.editor` is that container here. Widen or narrow it and the bar refits.

## What happens automatically

Automatic overflow is on by default (`autoOverflow: true`). The toolbar measures the room its container gives the bar, the FAB and each item. Trailing actions that can become menu rows move into a More button one at a time; as space returns, they move back. More appears only while the menu has rows, and the menu loads on first open, not with the toolbar.

- More takes one standard 48 px slot. Floating toolbars use 48 px slots, 4 px gaps and 8 px ends. Docked toolbars keep 16 px ends; a centred docked bar closes its gaps from 32 px to 4 px before moving an action.
- A row keeps the action's name, icon and icon direction, disabled state and pressed state. Toggle actions are `menuitemcheckbox` rows with a check. Choosing a row clicks the original action once.
- Focus is kept. When the focused action moves, focus goes to More; Enter or Space opens the menu at that row; Escape returns to More. An action that comes back closes the menu and takes focus again.
- Items that cannot become a menu row, such as a text field or an unnamed control, stay on the bar. If they do not fit, only the action strip scrolls; More and the FAB stay reachable.
- RTL and vertical toolbars follow the same rules along their layout.

## Turn automatic movement off

Set `autoOverflow: false` to turn off automatic movement only. Every item stays on the bar and a crowded bar scrolls locally; a manual overflow menu and the bar's spacing stay as they are.

## Use the page's own menu

`overflow` receives the More button and returns the menu the page builds, such as `overflow: (opener) => createMenu({ opener, items, on })`. A menu returned with `setItems` shares that one More button and one menu with the automatic rows. Page rows come first, then a divider, then automatic rows. Page `data` and `select` callbacks stay the page's own: automatic rows never fire `select`. An empty page menu uses the automatic rows, and More hides when both groups are empty.

A callback returning nothing owns its opener. The toolbar adds no second More button, leaves the page's button and menu as they are, and the strip scrolls when crowded.

## Style files

With separate stylesheets, load `material/styles/base`, `material/styles/toolbar` and `material/styles/menu`. The toolbar sheet does not carry Menu's styles. Without the Menu sheet automatic overflow stays off: the strip scrolls as it did before and no automatic More appears, while a page-supplied opener stays as it is. A development build logs one console hint naming `material/styles/menu`. If the Menu sheet loads after the toolbar, the bar starts overflowing once its styles apply. The full `material/styles` sheet includes both.

## Toolbar element

`<m-toolbar>` (`defineToolbar`) takes its actions as light-DOM children in the default slot. Named `<m-icon-button>` and `<m-button>` hosts, default or custom prefix, can move into More like factory items; each host carries the library's prefix-independent marker (`data-mtrl-icon-button`, `data-mtrl-button`) for the marker-aware `::slotted()` styles. Unnamed buttons, text fields and composite or unknown controls stay pinned on the bar.

```html
<m-toolbar variant="floating" placement="bottom" aria-label="Formatting">
  <m-icon-button aria-label="Bold" icon="…" toggle></m-icon-button>
  <m-icon-button aria-label="Italic" icon="…"></m-icon-button>
  <m-button>Share</m-button>
</m-toolbar>
```

A parked host gets the reserved `data-mtrl-parked` attribute alongside `inert` and a `-1` tabindex; its own class attribute and state are left alone. While the menu is open the rows follow the host's `aria-label`, `label`, icon, toggle, selected and disabled state. Set `no-auto-overflow` on the element to turn automatic movement off in place: every action stays on the bar and the strip scrolls locally. A manual `<m-menu slot="overflow">` stays anchored to More as before and keeps automatic movement off.

For the element, import `material/elements/css/toolbar` to register its shadow styles (the overflow menu's stylesheet loads on first More).
