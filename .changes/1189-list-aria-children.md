Section: Fixed

- **List:** move `role="list"` (and `role="listbox"` in single-select listbox mode) and `aria-label` onto the `.mtrl-list__content` container that directly owns the `role="listitem"` / `role="option"` rows instead of wrapping them inside an intermediate `div[role="presentation"]`, resolving axe `aria-required-children` on `<m-list>` (client-rendered and SSR). (#1189)
