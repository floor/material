Section: Added
Migration: Set `trailingIcon` on a factory `MenuItem`, or `trailing-icon` on `<m-menu-item>`, to fill the slot.

**Menu**: Add an optional decorative trailing icon to menu items (`trailingIcon` on `MenuItem`, `trailing-icon` on `<m-menu-item>`). The slot sits between the label and the shortcut, as the M3 menus anatomy orders it; a selected item's check and a submenu's arrow keep their reserved place at the item's end, and an item without one keeps the pixels it had. (#1136)
