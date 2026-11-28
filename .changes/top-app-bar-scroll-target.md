Section: Added

**`scrollTarget` on `createAppBar()`.** The bar follows the scrolling of an element in place of the window's, as `<m-app-bar scroll-target>` does: its scrolled state, the compression of a medium or large bar and `scrollThreshold` read that element's `scrollTop`. The option takes the element, which is followed wherever it is, a shadow tree included; or a selector (`"#list"`), resolved in the bar's document, which also finds an element rendered after the bar and one that replaces the first. `createTopAppBar()`, the deprecated name of the same factory, takes it too.
