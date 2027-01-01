# Migrating to material 3

Upgrading from 3.22 to 3.23? Jump straight to [Upgrading to 3.23.0](#upgrading-to-3230) (see also the [Layout guide](LAYOUT.md)).

This guide covers `mtrl` applications moving to `material` 3, checked against the published **3.0.5** package. Upgrade to the latest `mtrl` 0.10.x first and clear its deprecation warnings, then install `material` and update imports. The old `material@legacy` package is a separate library; these are not its API mappings.

Changes below took effect in **3.0.0**, unless another version is stated. Canonical names often existed alongside deprecated names in 0.10.x; material 3 removes the aliases. Search application code, templates, styles, saved theme settings, and generated markup.

## Upgrading to 3.24.0

If you type a test double as `typeof Button`, TypeScript no longer warns when its `icon` takes only a string; `Button` itself accepts a React element there now.

For `createButton`, `createExtendedFab`, `createFab`, `createIconButton`, `createSlider` and `setIcons`, TypeScript also accepts a test double that only handles string icons. Check that the double handles elements if your app passes them.

`Parameters<typeof createButton>[0]["icon"]` now includes `Element`; use `ButtonConfig["icon"]` for the string.

## Upgrading to 3.23.0

See [LAYOUT.md](LAYOUT.md) for the full 3.23 layout guide, presets, nesting contract, and framework adapter reference. Existing scaffold preset strings (`"list-detail"`, `"supporting-pane"`, `"split-pane"`, `"feed"`, `"single-pane"`) continue to work unchanged.

### Scaffold nesting and resize behaviour

Beyond breakpoints, review three scaffold changes when upgrading from 3.22:
- **Nested scaffolds:** remove manual padding or safe-area inset workarounds for a scaffold nested inside a pane; the outer scaffold now manages outer margins and passes zero insets into its panes (see the [nesting contract](LAYOUT.md#named-scaffold-containers-and-nesting)).
- **Nested events:** listen directly on the inner scaffold for its own events (`panechange`, `panerequest`, `paneresize`, `sizechange`). Delegation across a shadow boundary is not supported, and the framework adapters ignore events from nested scaffolds.
- **Visibility handlers on resize:** `panechange` fires when `visible` changes across a width threshold even if the selected pane stays the same. Recheck any resize or router handler so visibility changes do not push spurious history entries; use silent `setPane()` / `.pane` to restore a route.

### Breakpoints

The Sass `$breakpoints` map now holds the Material 3 window size classes (`compact` `0px`, `medium` `600px`, `expanded` `840px`, `large` `1200px`, `extra-large` `1600px`) with `xs`/`sm`/`md`/`lg`/`xl` as aliases. The viewport `@media` utility classes (`_layout.scss`, `_visibility.scss`, `_spacing.scss`) stay on `sm`/`md`/`lg`/`xl` — M3 class names are reserved for container queries — and follow the viewport even inside narrow panes.

The `md`/`lg`/`xl` thresholds and `.mtrl-layout--md`/`--lg`/`--xl` container max-width caps move from 3.22's values to the M3 thresholds:

| Token / container class | 3.22 | 3.23 |
| --- | --- | --- |
| `sm` / `.mtrl-layout--sm` | `600px` | `600px` |
| `md` / `.mtrl-layout--md` | `960px` | `840px` |
| `lg` / `.mtrl-layout--lg` | `1280px` | `1200px` |
| `xl` / `.mtrl-layout--xl` | `1920px` | `1600px` |

#### Keep the old widths

Prebuilt CSS (`material/styles`, `material/styles/utilities`) uses the M3 values. Sass users who need the previous widths for the responsive utilities must **replace** the prebuilt responsive utilities with a **utilities-only** compilation (do not load both: loading the legacy utilities after the prebuilt stylesheet leaves competing rules — for example, `.mtrl-hide-md-up` stays hidden at 900px even when the legacy sheet is loaded last). Point your Sass load path (`loadPaths` / `includePaths`) at `node_modules` so `material/src/styles/...` resolves:

```scss
@use "material/src/styles/abstract/variables" with (
  $breakpoints: (
    "compact": 0,
    "medium": 600px,
    "expanded": 960px,
    "large": 1280px,
    "extra-large": 1920px,
    "xs": 0,
    "sm": 600px,
    "md": 960px,
    "lg": 1280px,
    "xl": 1920px,
  )
);
@use "material/src/styles/utilities/layout";
@use "material/src/styles/utilities/visibility";
@use "material/src/styles/utilities/spacing";
```

Do not configure `$breakpoints` in a build that compiles `components/scaffold` (`main.scss` does not compile the scaffold): doing so shifts the scaffold's container-query floors while `src/components/scaffold/pane-widths.ts` stays on the M3 thresholds (`600`/`840`/`1200`/`1600` px).

## Upgrading to 3.18.0

### Themes

**Themes.** The 10 custom colour themes (`autumn`, `brownbeige`, `desert`, `forest`, `ocean`, `sageivory`, `spring`, `summer`, `sunset`, `tealcaramel`) are removed because they are not part of Material 3. The Material 3 baseline and expressive colour themes stay.

- **Exact migration (all 10 themes):** copy `themes/<name>.css` (and `themes/<name>-contrast.css` if used) from `material` `3.17.4` into your application and load it directly.
- **Approximate runtime migration (9 themes):** call `applyScheme(createScheme('<seed>'))` from `material/theme`. `SchemeOptions` accepts `variant`, `mode`, and `contrast`, not a secondary colour, so the generated palette is close to — not identical to — the removed stylesheet. Five themes were hand-authored (`forest`, `ocean`, `spring`, `sunset`, and `autumn`, which has no seed), and five (`brownbeige`, `desert`, `sageivory`, `summer`, `tealcaramel`) were generated with a secondary colour that `createScheme` cannot take.

| Removed theme | Exact copy (`material` 3.17.4) | Approximate `material/theme` seed | Notes |
| --- | --- | --- | --- |
| `autumn` | `themes/autumn.css`, `themes/autumn-contrast.css` | — | Hand-authored, no seed; copy from 3.17.4 only |
| `brownbeige` | `themes/brownbeige.css`, `themes/brownbeige-contrast.css` | `applyScheme(createScheme('#3e2723'))` | Generated with a secondary colour `createScheme` cannot take; close, not identical |
| `desert` | `themes/desert.css`, `themes/desert-contrast.css` | `applyScheme(createScheme('#9a7a3e'))` | Generated with a secondary colour `createScheme` cannot take; close, not identical |
| `forest` | `themes/forest.css`, `themes/forest-contrast.css` | `applyScheme(createScheme('#4b5d3a'))` | Hand-authored; close, not identical |
| `ocean` | `themes/ocean.css`, `themes/ocean-contrast.css` | `applyScheme(createScheme('#006c9c'))` | Hand-authored; close, not identical |
| `sageivory` | `themes/sageivory.css`, `themes/sageivory-contrast.css` | `applyScheme(createScheme('#7d8c73'))` | Generated with a secondary colour `createScheme` cannot take; close, not identical |
| `spring` | `themes/spring.css`, `themes/spring-contrast.css` | `applyScheme(createScheme('#76d275'))` | Hand-authored; close, not identical |
| `summer` | `themes/summer.css`, `themes/summer-contrast.css` | `applyScheme(createScheme('#4196cb'))` | Generated with a secondary colour `createScheme` cannot take; close, not identical |
| `sunset` | `themes/sunset.css`, `themes/sunset-contrast.css` | `applyScheme(createScheme('#d35400'))` | Hand-authored; close, not identical |
| `tealcaramel` | `themes/tealcaramel.css`, `themes/tealcaramel-contrast.css` | `applyScheme(createScheme('#2b4d56'))` | Generated with a secondary colour `createScheme` cannot take; close, not identical |

## Upgrading to 3.17.0

### Carousel

The carousel moves its slides itself, and native scrolling is removed. Only the slides near the current one are in the page.

- Find in page and printing reach the placed slides alone.
- The scroller has no scroll position. It fires no `scroll` or `scrollend` events, and CSS scroll snapping is gone.
- `slides.getElements()` returns the placed slides.
- The slides are placed on the first sized layout after the carousel is in the page. The first animation frame can still find none, so read them after that layout.
- Listen to the `change` event for where the carousel is.
- Adding or removing a slide before the current one no longer changes the slide on screen. The current slide stays current wherever it moves. If the current slide is removed, the slide that takes its place becomes current; removing the last slide selects its predecessor.
- `engine="native"` gives the same carousel as any other value. The `engine` option and attribute are accepted and ignored, without warnings. Factories took the engine as `engine: windowedEngine`; the element took a registered name, `<m-carousel engine="windowed">`. Both are deprecated and change nothing.

### Tooltip

Tooltips follow Material 3 with a 4 dp gap and no caret by default. Apps that relied on the 3.16 default lose the caret without a warning.

Set `caret: true` in the factory options or add the `caret` attribute to `<m-tooltip>` to keep the 16 × 8 dp caret and 8 dp surface gap.

### Segmented button

The segmented button is back as an opt-in entry, deprecated from the start.

The factory comes from `material/components/segmented-button`. Its stylesheet, `material/styles/segmented-button`, sits on top of the theme from `material/styles/base`, as the [3.16 to 3.17 notes](#316-to-317-readme-notes-2026-12-06) show. Register the element with `defineSegmentedButton` from `material/components/segmented-button/element`. The framework components are at `material/react/segmented-button` and the Vue, Solid and Svelte counterparts.

The element's shadow root imports no CSS by itself. Direct element users import `material/elements/css/segmented-button` and `material/elements/css/ripple` before defining it. They load the theme from `material/styles/base` as well; the framework adapters already do. In a server render, import `material/components/segmented-button/server` once: the default framework renderer throws for the tag without it. On such a page, load `material/styles/segmented-button` too, so the host keeps its size before upgrade (164.53 × 40 px in Chromium and WebKit).

Nothing joins the root export, the default stylesheets or the element registry, so a page that does not import it pays nothing. On the server it renders the host and its light DOM, with no shadow DOM, and it upgrades on the client.

The options `mode` and `segments` stay. The `density` option stays too. Each segment takes its own `checkmarkIcon`. The `change` event stays as well. Every export is deprecated toward the connected button group, `createButtonGroup({ kind: 'connected' })` or `<m-button-group kind="connected">`, and it logs no warning.

Material 3 Expressive no longer recommends segmented buttons. Prefer the connected button group for new code, as the table in section 4 maps it; keep a segmented button only while an app still depends on it.

### 3.16 appearance

Load `material/compat/3.16.css` after the component styles, then import `material/compat/3.16`. Set `data-material-compat="3.16"` on the page or a section.

For custom elements, import `material/compat/3.16-elements` before defining elements or rendering their shadow roots on the server.

It restores only the 3.16 visuals it covers: app bars, clickable cards, drawer labels, segmented lists, select popups, snackbars, split buttons, tabs, the time picker dial, the search docked surface bounds and tooltips. Explicit component settings still win.

The switch restores 32 px icons in large FABs and large extended FABs, and 16 px and 20 px icon-to-label gaps in medium and large extended FABs, respectively.
It restores the 16 px end inset on bottom app bars without a FAB.
Top app bars with default insets regain an 8 px gap between trailing actions, or 4 px on narrow screens.

Selected filter and input chips in the 3.16 zone keep their 8 px corners and the matching keyboard-focus ring.
They also keep the 1 px outline when selected.

Dense menu supporting text in the 3.16 zone keeps a 14 px font size and 20 px line height.
A vertical parent menu in the 3.16 zone uses 8 px outer corners while its submenu is open.
Unselected vertical menu items in the 3.16 zone keep 12 px corners at group edges and round to 12 px on hover, keyboard focus or press.

## FAB placement in 3.3.0

FAB and extended FAB now accept `placement` in their factory configuration and on `<m-fab>` / `<m-extended-fab>`. Their framework adapters accept the same prop. The FAB menu already uses this name and keeps its existing `none`, `bottom-start` and `bottom-end` values.

| Deprecated physical `position` | Logical `placement` for the same side in LTR | Logical `placement` for the same side in RTL |
| --- | --- | --- |
| `top-right` | `top-end` | `top-start` |
| `top-left` | `top-start` | `top-end` |
| `bottom-right` | `bottom-end` | `bottom-start` |
| `bottom-left` | `bottom-start` | `bottom-end` |

Logical sides follow the page's direction; physical sides do not. Use `placement="bottom-end"` for the trailing corner across languages. `placement` takes precedence over `position`, and `placement="none"` suppresses a supplied physical position. Removing the element's `placement` attribute restores `position` if present. Both absent leaves the component in normal flow.

`position`, its physical values and the legacy `setPosition` / `getPosition` methods are deprecated for removal in 4.0. They remain available in 3.x; existing physical placement is preserved. For live logical placement on an element, change its `placement` attribute.

## Deprecations in 3.10.0

Two names are deprecated for removal in 4.0; both keep working throughout 3.x.

The menu's `dense` option and the `<m-menu dense>` attribute are deprecated. The library moved to one density scale, `--mtrl-density`, which leaves menus at their default density: M3 advises against densifying focused tasks such as selecting from a menu. Remove the option; there is no replacement to set.

`setupResponsiveBehavior` from `material/components/tabs` is deprecated. Pass `tabsResponsive(config)` from `material/components/tabs/responsive` as `createTabs`'s `responsive` option instead — the same configuration, the same behaviour, applied while the group is built.

## Bottom app bar in 3.x

`createBottomAppBar` is deprecated in 3.x in favour of the docked toolbar. The factory, its types, elements and framework adapters remain available with their existing behaviour. This is a deprecation only: nothing is removed, and removal is parked until Material Design v4.

For a new screen, use the toolbar API:

```typescript
import createToolbar from 'material/components/toolbar';
import 'material/styles/base';
import 'material/styles/toolbar';

const save = document.createElement('button');
save.type = 'button';
save.textContent = 'Save';

const toolbar = createToolbar({
  variant: 'docked',
  placement: 'bottom',
  ariaLabel: 'Page actions',
  items: [save],
  scrollBehavior: 'exit',
  scrollThreshold: 10,
});
document.body.append(toolbar.element);
```

The docked toolbar has its own focus and scroll policy. It accepts a FAB at creation, at the start or end; it does not yet support a centred FAB, adding one after creation, a custom transition duration or a custom tag. Its add method returns the added element, rather than the toolbar for legacy chaining. Do not treat it as a drop-in rename.

For a browser factory screen that needs the legacy contract, the experimental `material/components/bottom-app-bar-toolbar` entry keeps the legacy API and geometry with docked-toolbar styling. Load `material/styles/bottom-app-bar-toolbar` explicitly alongside the base stylesheet, including when the page uses the full stylesheet.

This compatibility entry preserves native Tab order, live action/FAB containers, chaining, visibility callbacks and the strict per-event auto-hide threshold. It is absent from the root export and has no element, framework adapter or SSR registration. Existing applications can keep the legacy entry while migrating.

See the [usage example](#bottom-app-bar-compatibility-entry) and [measured costs](https://github.com/floor/material/blob/v3.17.2/README.md#measured-entry-cost). The compatibility entry costs more than the legacy bar; it does not reduce the root or default bundle.

## 1. Replace retired themes first

| Retired name in 3.0.0 | Replacement |
| --- | --- |
| `material` | `baseline` |
| `winter` | `ocean` (removed in 3.18.0; see the 3.18.0 section) |
| `browngreen` | `brownbeige` (removed in 3.18.0; see the 3.18.0 section) |
| `legacy` | No direct replacement: choose a current theme or supply your own color custom properties. |

Replace the name in both imports and `data-theme`. At the root, a retired name gets baseline colors in the **system** light/dark scheme: that element's `data-theme-mode` and `data-theme-contrast` are ignored. The system contrast preference is ignored too.

Inside another theme, the retired name matches no theme rule and inherits its ancestor's colors. There is no warning. The retired theme imports fail to resolve.

```html
<!-- Before: the requested dark/high palette is ignored -->
<html data-theme="winter" data-theme-mode="dark" data-theme-contrast="high">
<!-- After -->
<html data-theme="ocean" data-theme-mode="dark" data-theme-contrast="high">
```

**Compiling several themes yourself (3.0.x): import baseline first.** Its unscoped `:root` light defaults, system-dark defaults, and `.dark-theme` rules can overwrite another theme when baseline comes later. On `<html data-theme="ocean">`, `:root` and `[data-theme="ocean"]` have equal specificity: baseline last gives baseline primary colors (`#6750a4` in system light, `#d0bcff` in system dark), instead of Ocean's `#006493`. Put the baseline partial before every other theme, or use the shipped themes bundle (included in `material/styles`). The shipped themes index already forwards baseline first. This import-order workaround is verified against **3.0.5**.

## 2. Rename options, factories, and selectors

All rows in this table changed in **3.0.0**. They cover the changelog's complete **Renamed** table; lists map in the same order.

| Old name | Use instead |
| --- | --- |
| `createTextfield`; `TextfieldConfig`, `TextfieldComponent`, `TextfieldDensity`, `TextfieldEvents`, `TextfieldValuePayload`, `TextfieldFocusPayload`, `TextfieldTrailingPayload` | `createTextField`; `TextFieldConfig`, `TextFieldComponent`, `TextFieldDensity`, `TextFieldEvents`, `TextFieldValuePayload`, `TextFieldFocusPayload`, `TextFieldTrailingPayload`; all are available from `material/components/text-field` |
| `TEXTFIELD_VARIANTS`, `TEXTFIELD_STATES`, `TEXTFIELD_TYPES`, `TEXTFIELD_EVENTS`, `TEXTFIELD_DENSITY`, `TEXTFIELD_DEFAULTS`, `TEXTFIELD_CLASSES` | `TEXT_FIELD_VARIANTS`, `TEXT_FIELD_STATES`, `TEXT_FIELD_TYPES`, `TEXT_FIELD_EVENTS`, `TEXT_FIELD_DENSITY`, `TEXT_FIELD_DEFAULTS`, `TEXT_FIELD_CLASSES` from `material/components/text-field/constants` |
| `textfieldElement`, `defineTextfield`, `TextfieldSpec`, `TextfieldElement`, `TextfieldElementComponent` | `textFieldElement`, `defineTextField`, `TextFieldSpec`, `TextFieldElement`, `TextFieldElementComponent` from `material/elements` |
| `Textfield` in React, Solid, Svelte; `MTextfield` in Vue | `TextField`; `MTextField` |
| Sass `$textfield`, `textfield()` in `abstract/variables` | `$text-field`, `text-field()`; for example, `v.text-field('height')` |
| `SELECT_CLASSES.TEXTFIELD` | `SELECT_CLASSES.TEXT_FIELD` (`select__text-field`) |
| `select.textfield` | `select.textField` |
| `<m-textfield>` | `<m-text-field>`; the old tag is unregistered and has no component rendering |
| `mtrl-textfield`, `mtrl-textfield__…`, `mtrl-textfield--…` | `mtrl-text-field`, `mtrl-text-field__…`, `mtrl-text-field--…`; old selectors no longer match |
| `::part(textfield)` on a text field or select | `::part(text-field)` |
| `/components/textfield`, `/components/textfield/constants`, `/styles/textfield`, `/elements/css/textfield` import suffixes | The same suffixes with `text-field`; also use `/elements/preupgrade/text-field.css` |
| `setComponentDefaults('textfield', …)`, `setGlobalDefaults({ textfield: … })` | The key `'text-field'`; old defaults are silently unused |
| `CardSchema` | `CardConfig` |
| Time picker option `isOpen`; `TIMEPICKER_DEFAULTS.IS_OPEN` | `open`; `TIMEPICKER_DEFAULTS.OPEN`. To read state, call `picker.isOpen()`; testing the function itself is always truthy. |
| Factory types `TopAppBar`, `BottomAppBar` | `TopAppBarComponent`, `BottomAppBarComponent`; adapter components keep their names |
| Chip option `text` (also in chip-set items) | `label`; old `text` silently renders an empty label |
| Tabs `indicatorHeight`, `indicatorWidthStrategy` | `indicator: { height, widthStrategy }`; old options are ignored |
| Shape names `cookie4`, `cookie9` | `cookie4Sided`, `cookie9Sided`; old names throw |
| `createElement({ rawClass: … })` | `class` or `className`; `rawClass` becomes an HTML attribute instead of setting classes |
| Tooltip option `rich: true` | `variant: 'rich'`; the old option does not select the rich variant |
| Icon-button adapter handler `onToggle` (Svelte: `ontoggle`) | `onChange` (Svelte: `onchange`); read `event.detail.selected` and `event.detail.value`. The old handler is rejected by the adapter's types. |

**Spelling check, not a new 3.0 rename:** the text-field factory option is `maxLength` in material 3.0.5. This spelling already existed in `mtrl` 0.10.7. A JavaScript `maxlength` option is ignored; an object literal is a TypeScript error. The **HTML attribute remains `maxlength`**, including on `<m-text-field>`.

Change `select.textfield` and `SELECT_CLASSES.TEXTFIELD` when upgrading to 3.0.0: unlike most aliases, their replacements do not exist in 0.10.x. The Sass rows describe source helpers, not a supported Sass configuration API in 3.0.5; theme with CSS custom properties.

## 3. Name interactive trailing icons

Since **3.0.0**, a factory trailing icon without `trailingIconLabel` is decorative: it is an `aria-hidden` span and is absent from the accessibility tree. A custom click listener does not give it an accessible name or button semantics. The label option and button behavior were introduced in **mtrl 0.10.5**.

```ts
import { createTextField } from 'material';

const field = createTextField({
  trailingIcon: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  trailingIconLabel: 'Clear',
});
field.on('trailing', () => field.setValue(''));
// To replace an icon later: field.setTrailingIcon(iconHTML, 'Clear');
```

The label makes the trailing control a button. In **3.0.5**, `<m-text-field>` and the framework adapters have no trailing-icon label attribute or prop, so their trailing icons remain decorative.

## 4. Replace removed names and imports

These removals took effect in **3.0.0**, except the legacy navigation factories, removed in **mtrl 0.10.0**.

| Removed name | Replacement or action |
| --- | --- |
| Icon-button event `toggle` | Factory: `button.on('change', ({ selected, value }) => …)`. On `<m-icon-button>`, listen for DOM `change` and read `event.detail`. Old listeners never fire. |
| `createSegmentedButton`, `createSegment`; segmented-button component/style imports | `createButtonGroup({ kind: 'connected' })`. Map `mode` → `selection`, `segments` → `buttons`, `checkmarkIcon` → `selectedIcon`; selection can be `single`, `multi`, or `none`. Back in **3.17.0**, deprecated: see [Segmented button](#segmented-button). |
| Retired theme imports | Use the theme replacements in section 1. |
| FAB / extended FAB `variant: 'surface'`, `FAB_VARIANTS.SURFACE`, `EXTENDED_FAB_VARIANTS.SURFACE` | Choose a current container or tone variant, such as `'primary-container'` or `'primary'`; the constants have matching keys. A leftover surface variant falls back to default styling. |
| FAB `size: 'small'`, `FAB_SIZES.SMALL`, `FAB_CLASSES.SMALL`, `FAB_ICON_SIZES.SMALL` | Use `default`, `medium`, or `large`; `FAB_SIZES` and `FAB_ICON_SIZES` have `DEFAULT`, `MEDIUM`, `LARGE`. For size classes, use `FAB_CLASSES.MEDIUM` or `.LARGE`; default needs no size modifier. A leftover small FAB renders at the default 56px. **Extended FAB still supports `small`.** |
| `getThemeColor('sys-color-X-rgb')` | `getThemeColor('sys-color-X', { alpha: 0.12 })` from `material/core/utils`. Undeclared `-rgb` properties return an empty string, breaking a surrounding `rgba(…)`. Your own declared properties still work. |
| `TIMEPICKER_CLASSES` | `TIMEPICKER_SELECTORS` from the time-picker constants: these are **prefixed selectors**, not bare class names, and not every old key has an equivalent. For example, `DIAL` is `.mtrl-time-picker__dial`. |
| `TABS_DEFAULTS.INDICATOR_HEIGHT`, `INDICATOR_ANIMATION_DURATION` | Configure `indicator.height`, `indicator.animationDuration` on the tabs instance. |
| `DEFAULT_DATE_FORMAT` from the date-picker component entry | Import it from `material/components/datepicker/constants`. |
| Sass shape steps `extra-tiny`, `tiny`, `pill` | Write literal `1px`, `2px`; use `full` for `pill`. The old shape helper calls fail compilation. |
| Sass `$mtrl-sys-shape` | `v.shape(<step>)` from `abstract/variables`. |
| `select.menu` | Use the select's `open()`, `close()`, `isOpen()`, `getOptions()`, `setOptions()` and its `open`, `close`, `change` events. The `menu` **configuration option stays**. |
| `splitButton.menu` | Use `expand()`, `collapse()`, `isExpanded()`, `setItems()`, `getItems()` and `expand`, `collapse`, `select` events. Both removed `.menu` properties read `undefined`. |
| Progress public types: `canvas`, `track`, `indicator`, `buffer` element, `resize()` | Find the canvas with `progress.element.querySelector('canvas')`; size is observed automatically. `setBuffer()` / `getBuffer()` control the numeric buffer. **3.0.5 caveat:** TypeScript rejects the legacy members, but JavaScript still exposes them. Migrate to the supported API. |
| `createNavigation`, `createNavigationSystem` (**mtrl 0.10.0**) | Choose `createNavigationRail`, `createDrawer`, or `createTabs` for the layout. |

Delete these obsolete options and constants; they have no replacement in **3.0.0**:

- Checkbox `variant`, `CheckboxVariant`, `CHECKBOX_VARIANTS`; list `prefix`; radios `rippleConfig`, `RADIO_VARIANTS`, `RADIO_LABEL_POSITIONS`, `RADIO_SIZES`, `RADIO_CLASSES`, and `RADIO_DEFAULTS.VARIANT`, `.LABEL_POSITION`, `.SIZE`.
- `TOOLTIP_DEFAULTS.RICH`; time-picker `closeOnSelect`, `TIMEPICKER_DEFAULTS.CLOSE_ON_SELECT`, `TIMEPICKER_DIAL`, `TIMEPICKER_Z_INDEX`, and `TIMEPICKER_SELECTORS.MODAL`, `.DIAL_CANVAS`, `.DIAL_HAND`.
- `TABS_DEFAULTS.INDICATOR_ANIMATION_TIMING`, `.ICON_SIZE`; `TEXT_FIELD_CLASSES.LABEL_FLOATING`; `SLIDER_MEASUREMENTS.TRACK_RADIUS`, `.SMALL_TRACK_EXTERNAL_RADIUS`, `.LARGE_TRACK_RADIUS_RATIO`, `.HANDLE_GAP_PRESSED_REDUCTION`, `.CENTER_GAP`, `.EDGE_PADDING`.
- Chip options `managedSelection`, `cell`: the chip set owns these internals.

For imports in **3.0.0**, replace the `mtrl` package name with `material`. Use ESM `import` (or dynamic `import()` from CommonJS). Node's `require('material')` fails.

Core helpers left the root: for example, import `pipe` from `material/core/compose`; the [complete root-export mapping](scripts/fixtures/root-exports.md) lists the moves.

Replace `core/compose/features` with `core/compose`; nested component folders such as `components/chips/chip` no longer resolve. Use public component factories instead.

See the [full 3.0.0 migration notes](changelog/3.0.md#migrating-from-010x) for event payload and other behavioral changes beyond these names, and the [older migration notes](changelog/0.10.md#migrating-from-09x) if starting before 0.10.

## 3.16 to 3.17 README notes (2026-12-06)

For an input chip that acts or removes an item without toggling selection, pass `selectable: false` to `createInputChip`. For an input `<m-chip>`, set `selectable="false"`. The main action is a button and the remove button stays available.

Set `--mtrl-tabs-container-color: transparent` on the tab group to restore its transparent container. Set `--mtrl-tabs-label-line-height: 1.2` to restore the old label line height of 16.8 px at the default font size.

At desktop widths, `small` is capped at 360 px. Both `medium` and `large` are capped at 560 px. The `large` size is deprecated. Use `fullscreen` for more room.

Three names change, additively:

- **App bar.** The primary factory is `createAppBar`. The element is `<m-app-bar>` and the adapters are `AppBar`. The old factory `createTopAppBar` stays exported and working, marked deprecated. So do the old types, the `<m-top-app-bar>` element and the `TopAppBar` adapters. No CSS class or token is renamed.
- **Navigation drawer.** The primary factory is `createNavigationDrawer`. The elements are `<m-navigation-drawer>` and `<m-navigation-drawer-item>`. The adapters are `NavigationDrawer` and `NavigationDrawerItem`. The old factory `createDrawer`, the old types, the `<m-drawer>` elements and the old adapters stay exported and working, marked deprecated.
- **Bottom app bar.** It is deprecated: Material Design 3 Expressive replaces it with the docked toolbar. Use `createToolbar` with `placement="bottom"`. A centred FAB, adding a FAB after creation, a custom transition duration and a custom tag are not yet available there. The bottom app bar's code does not change.

The segmented button is an opt-in entry, deprecated from the start: Material 3 Expressive no longer recommends segmented buttons. New code uses the connected button group, `<m-button-group kind="connected">`. The segmented button logs no warning.

```ts
import { createSegmentedButton } from 'material/components/segmented-button';
import 'material/styles/base';
import 'material/styles/segmented-button';
```

The segmented button's stylesheet sits on top of the theme. Load the theme from `material/styles/base`, or load the all-in-one `material/styles`.
Each segment is a native button: Tab moves between segments, and Space or Enter selects.
Register the optional element with `defineSegmentedButton` from `material/components/segmented-button/element`.

The general server renderer draws a declarative shadow root for the segmented button. Load the base theme in the page and register the component’s shadow stylesheet from `material/elements/css/segmented-button` in the browser. Framework adapters that emit light DOM use the standalone stylesheet from the example above.

### Flexible app bars

Choose `medium-flexible` or `large-flexible` for an Expressive layout. Both support a two-line title, an optional subtitle and an image. In the factory, use `titleAlign: 'center'` to center the text. On the element, use `headline-align="center"`. Use `slot="image"` for the element's image. Material 3 no longer recommends the baseline medium and large layouts for new designs. Both remain supported.

### App bar insets

Small edge icon buttons are 48 dp with a 4 dp inset from the bar's edges.
Without a leading control, the title starts 16 dp from the edge. Medium and large
titles use the same 16 dp inset on their own row. Use `insetLayout: "wide"` or
`inset-layout="wide"` for the wider 3.16 insets and 40 dp edge controls.

### App bar scroll target

The bar follows the window's scrolling by default. To follow a scrolling element, give the factory `scrollTarget`. It takes the element itself, or a selector such as `"#list"`. On the element, the `scroll-target` attribute takes the id alone, `list`.

A selector names the first element that matches it in the bar's document. It is read when the bar is created and again on every scroll, so an element rendered later is found. It does not reach into a shadow tree: pass the element there. With `scrollable: false` the bar follows nothing and the target is ignored.

### Split-button chevron alignment

A closed split button offsets its chevron toward the leading edge for optical
alignment. Set `chevronAlignment: "center"` on the factory to keep the 3.16
placement. On `<m-split-button>`, use `chevron-alignment="center"`.
The chevron is centered while the menu is open.

### Keep the 3.16 appearance

Load the migration CSS after the component styles and import its runtime.

```ts
import "material/compat/3.16.css";
import "material/compat/3.16";
```

For custom elements, use `material/compat/3.16-elements` as the runtime import.
Import it before defining elements or rendering their shadow roots on the server.
For linked SSR, preserve the distribution layout so the optional sheet resolves
at `../../compat/3.16.css` relative to `cssBase`.

Set `data-material-compat="3.16"` on the document or a section to restore
selected 3.16 defaults. See the [3.16 appearance guide](MIGRATING.md#316-appearance)
for the restored values.

The time picker element registers its dial properties when it builds. A JavaScript registration already present in the document keeps its descriptors. A picker moved into another document in the same task keeps its existing build. Its dial can jump if the destination document has no dial property registrations.

Explicit component settings and the tabs' CSS overrides still win. On custom
elements, use `caret="false"` or `compact-close="false"` to select the 3.17
style. A clickable card selects it with `ripple`.

For a wrapper inside an app's shadow root, load the migration CSS in that root
as well so its compatibility attribute applies.

**Drawer section limits.** Compatibility restores the 12 px child indent and
earlier height-and-fade timing within the preview reveal. A section without a
destination responds to pointer clicks and shows hover and press feedback in
either mode. Its chevron is the only tab stop. Use the latest 3.16.x release
for the full-row tab stop and earlier reveal structure.

### Chip hit targets

The remove target on an input chip or a removable filter chip is 30 px wide. A 48 px target would require a wider chip. Chip rows use up to half their gap for touch targets. A standalone chip keeps a 48 px primary target height, and its remove target stays inside the chip. Set `--mtrl-chips-row-gap` to change the gap and target height together after upgrade.

### Progress stop indicator

Add `hide-stop-indicator` to `<m-progress>` to hide the dot at the end of a
linear determinate track. Change the attribute or set the element's
`showStopIndicator` property to toggle the dot after mounting. For factory
instances, use `showStopIndicator: false` at creation or call
`setStopIndicator(false)` afterwards. Keep the dot when the track needs it
for contrast.

### Factory control labels

Checkbox, Switch, TextField and Slider factories accept `controlLabelOnly: true`
to put `ariaLabel` only on the real input or slider handle. The option defaults
to false; omitted/false output is unchanged.

Opting in omits the generated wrapper's `aria-label`, changing its serialized
HTML and wrapper `[aria-label]` selectors. The control keeps its name, focus
and form behavior. Authored custom-element host labels remain unchanged, so
duplicate host names remain a known limitation.

## README compatibility notes (2026-12-06)

### Bottom app bar compatibility entry

The experimental `material/components/bottom-app-bar-toolbar` entry provides a bottom app bar factory with docked-toolbar styling and the legacy bar's API. Import `material/styles/bottom-app-bar-toolbar` alongside the base stylesheet, even when the page already loads the full stylesheet.

```typescript
import createBottomAppBarToolbar from 'material/components/bottom-app-bar-toolbar';
import 'material/styles/base';
import 'material/styles/bottom-app-bar-toolbar';

const save = document.createElement('button');
save.type = 'button';
save.textContent = 'Save';

const bar = createBottomAppBarToolbar({ autoHide: true });
bar.addAction(save);
document.body.append(bar.element);
```

Choose the entry according to the API your screen needs:

| Need | Entry |
| --- | --- |
| A new screen using the docked toolbar API | `material/components/toolbar`, configured with `variant: 'docked'` and `placement: 'bottom'` |
| A factory screen retaining legacy chaining, native Tab order, live action containers, a centred or late-added FAB, or custom transition duration | `material/components/bottom-app-bar-toolbar` with its explicit stylesheet |
| An existing bottom app bar using elements, framework adapters or SSR | Keep the legacy bottom app bar; the experimental entry is a browser factory only |

The compatibility factory is absent from the root export. It preserves the legacy geometry and visibility callbacks, including auto-hide after a single scroll event moves more than 10px. It has no element, framework adapter or SSR registration of its own.

The legacy `createBottomAppBar` is deprecated in 3.x in favour of the docked toolbar. It remains available with its existing behaviour; nothing is removed. The [migration note](MIGRATING.md#bottom-app-bar-in-3x) explains the API differences and the compatibility option.
