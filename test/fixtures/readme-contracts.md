# Documentation checks

This fixture preserves the reference excerpts that local tests check against the package. Reader documentation is on [md3.io](https://md3.io/develop/).

## Styles

### Factory stylesheets

When placing a factory inside a shadow root, load its component styles inside that root. For example, the time picker uses an icon button for its mode toggle and text buttons for Cancel and OK. The bundled `material/styles/timepicker` entry includes their styles.

For individually compiled sheets, the table lists the corresponding element spec's keys in cascade order. Supply the shared theme tokens and ripple styles too. Element names omit the `m-` prefix.

| Factory | Element name | Stylesheet keys |
|---------|--------------|-----------------|
| `createAppBar` | `app-bar` | `top-app-bar` |
| `createBadge` | `badge` | `badge` |
| `createBottomAppBar` | `bottom-app-bar` | `bottom-app-bar` |
| `createBottomSheet` | `bottom-sheet` | `bottom-sheet` |
| `createButton` | `button` | `progress`, `button` |
| `createButtonGroup` | `button-group` | `progress`, `button`, `icon-button`, `button-group` |
| `createCard` | `card` | `card` |
| `createCarousel` | `carousel` | `carousel` |
| `createCheckbox` | `checkbox` | `checkbox` |
| `createChips` | `chips` | `chips` |
| `createDatePicker` | `datepicker` | `progress`, `button`, `icon-button`, `datepicker` |
| `createDialog` | `dialog` | `progress`, `button`, `icon-button`, `divider`, `dialog` |
| `createDivider` | `divider` | `divider` |
| `createDrawer` | `drawer` | `drawer` |
| `createExtendedFab` | `extended-fab` | `extended-fab` |
| `createFab` | `fab` | `fab` |
| `createFabMenu` | `fab-menu` | `button`, `fab`, `menu`, `fab-menu` |
| `createIconButton` | `icon-button` | `icon-button` |
| `createList` | `list` | `list` |
| `createLoadingIndicator` | `loading-indicator` | `loading-indicator` |
| `createMenu` | `menu` | `menu` |
| `createNavigationBar` | `navigation-bar` | `navigation-bar` |
| `createNavigationDrawer` | `navigation-drawer` | `drawer` |
| `createNavigationRail` | `navigation-rail` | `navigation-rail` |
| `createProgress` | `progress` | `progress` |
| `createRadios` | `radios` | `radios` |
| `createSearch` | `search` | `search` |
| `material/components/segmented-button` | `segmented-button` | `segmented-button` |
| `createSelect` | `select` | `text-field`, `menu`, `select` |
| `createSideSheet` | `side-sheet` | `icon-button`, `side-sheet` |
| `createSlider` | `slider` | `slider` |
| `createSnackbar` | `snackbar` | `progress`, `button`, `icon-button`, `snackbar` |
| `createSplitButton` | `split-button` | `progress`, `button`, `menu`, `split-button` |
| `createSwitch` | `switch` | `switch` |
| `createTabs` | `tabs` | `badge`, `progress`, `button`, `tabs` |
| `createTextField` | `text-field` | `text-field` |
| `createTextFieldGroup` | `text-field-group` | `text-field` |
| `createScrollField` | `scroll-field` | `scroll-field` |
| `createTimePicker` | `timepicker` | `progress`, `button`, `icon-button`, `timepicker` |
| `createToolbar` | `toolbar` | `icon-button`, `toolbar` |
| `createTooltip` | `tooltip` | `button`, `tooltip` |
| `createTopAppBar` | `top-app-bar` | `top-app-bar` |

## Markup and sanitizing

These attributes are markup. With no policy set they are written as HTML, in the browser and when the server entry or one of the four bridges renders the element. An avatar attribute is not a person's name or an image URL.

Use `renderScaffold` from `material/components/scaffold/server` to render a scaffold. The `children` string goes through the same policy. The renderer reads only the options object's own keys.

Once that entry is imported in the server process, call `renderElement` from `material/ssr`. It renders a scaffold on its own or inside another element's children, with the same root and page rule. Its children are rendered like any other element's, so an app bar or a list inside the scaffold gets its own declarative root. Without the import, `renderElement('m-scaffold')` throws and names the entry.

The scaffold adapters have their own entry points. React uses `material/react/scaffold` and Vue uses `material/vue/scaffold`. Solid uses `material/solid/scaffold` and Svelte uses `material/svelte/scaffold`.

Scaffold pane labels are text. Its `two-pane-min-width` and `fixed-pane-width` attributes are whole pixel values. They do not join the markup attributes below.

Import `material/components/scaffold/server` in the server process to enable declarative roots for scaffold adapters. The adapters read `defaultPane` on mount. Use the live pane prop to change the pane afterwards.

The `trustedChildren` option is markup the app composed and trusts: it is written as given, never through the policy, and user content never goes there. The scaffold's template, its page rule and its host attributes are the library's own text and do not go through it.

<!-- markup-attributes -->

On the element:

- `icon` on `<m-fab-menu>`
- `icon` on `<m-button>`
- `icon` on `<m-extended-fab>`
- `icon` on `<m-fab>`
- `icon` on `<m-icon-button>`
- `selected-icon` on `<m-icon-button>` — while `toggle` and `selected`
- `expand-icon` on `<m-navigation-rail>` — while the rail is collapsed
- `collapse-icon` on `<m-navigation-rail>` — while the rail is expanded
- `leading-icon` on `<m-search>`
- `trailing-icon` on `<m-search>`
- `avatar` on `<m-search>` — not a person's name or an image URL
- `icon` on `<m-slider>`
- `inset-icon` on `<m-slider>` — size M, L or XL, not a range or centred slider, when the track can hold it
- `inset-icon-at-min` on `<m-slider>` — the same, while the value is at the minimum
- `icon` on `<m-split-button>`
- `icon` on `<m-switch>`
- `unselected-icon` on `<m-switch>`
- `leading-icon` on `<m-text-field>`
- `trailing-icon` on `<m-text-field>`

On a declaration child:

- `icon` on `<m-button-group-item>`
- `selected-icon` on `<m-button-group-item>` — an icon-only item, while selected
- `icon` on `<m-chip>`
- `trailing-icon` on `<m-chip>`
- `avatar` on `<m-chip>` — input chips only, and it takes precedence over `icon`; not a person's name or an image URL
- `icon` on `<m-navigation-drawer-item>`
- `selected-icon` on `<m-navigation-drawer-item>` — while that destination is active
- `icon` on `<m-drawer-item>` — the deprecated name of the same declaration
- `icon` on `<m-fab-menu-item>`
- `selected-icon` on `<m-drawer-item>` — the deprecated name, while that destination is active
- `leading-icon` on `<m-list-item>`
- `leading-avatar` on `<m-list-item>` — not a person's name or an image URL
- `trailing-icon` on `<m-list-item>`
- `icon` on `<m-menu-item>`
- `trailing-icon` on `<m-menu-item>`
- `icon` on `<m-navigation-bar-item>`
- `selected-icon` on `<m-navigation-bar-item>` — while that destination is active
- `icon` on `<m-navigation-rail-item>`
- `selected-icon` on `<m-navigation-rail-item>` — while that destination is active
- `icon` on `<m-search-suggestion>`
- `icon` on `<m-select-option>` — written into the menu
- `icon` on `<m-tab>`
<!-- /markup-attributes -->

## Navigation item icons

Each `<m-navigation-bar-item>` and `<m-navigation-rail-item>` requires an icon. An item without `icon` is omitted and warns once per upgrading browser host in bundled development builds. Server rendering and native browser ESM without a `process` global stay silent. Production application bundles that replace `process.env.NODE_ENV` with `"production"` strip the diagnostic.

## Experimental element API

| Status | Names, all from `material/elements` |
| --- | --- |
| Experimental: outside semantic versioning in 3.x | `defineElement`, `ElementSpec`, `registerStyles`, `hasStyles`, `SHADOW_BASE_STYLES` |

## Composing components

Add `withLifecycle()` from `material/core/compose` when features need to register cleanup.

## Server rendering

Node and Bun use the server entries. Under the `workerd` and `worker` export conditions, the SSR entry and all four bridges also resolve to their server entries ahead of browser. Enabling `worker` therefore selects server code even for a client worker. A browser-only build keeps the safe-to-import stub; calling its retained `renderElement` throws "material/ssr is server-only".

Wrangler selects `workerd`. Vite webworker SSR defaults to browser conditions, so set `ssr.target: "webworker"` and `ssr.noExternal: ["material"]`. Also set `ssr.resolve.conditions: ["workerd", "worker", "browser"]` to bundle the server entries, while externalized imports follow the runtime's own resolver.

CI checks the packed package in pinned workerd without Node compatibility, including the four framework renders and native-global rollback. This does not establish support for every edge runtime.
