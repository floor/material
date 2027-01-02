# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

This changelog starts at 0.8.0, the first release with written notes (September 2026).
Earlier versions are in the [git history](https://github.com/floor/mtrl/commits/main).

Up to 0.10.x the package was published as `mtrl`, from `floor/mtrl`: the sections for `0.10.6` and
below are kept as they were published, and the release they announce as 1.0.0 is this one,
`material` 3.0.0. Pull-request numbers in the sections published from `floor/mtrl` are
`floor/mtrl`'s.

`material` 3.0.0 is MIT; `material` 1.x was GPL-3.

[3.17.0 preview history](changelog/3.17-previews.md)

[Original 3.17.0–3.17.3 notes](changelog/3.17-original.md)

Older releases:

[3.16.x](changelog/3.16.md) · [3.15.x](changelog/3.15.md) · [3.14.x](changelog/3.14.md) · [3.13.x](changelog/3.13.md) · [3.12.x](changelog/3.12.md)

[3.11.x](changelog/3.11.md) · [3.10.x](changelog/3.10.md) · [3.9.x](changelog/3.9.md) · [3.8.x](changelog/3.8.md) · [3.7.x](changelog/3.7.md)

[3.6.x](changelog/3.6.md) · [3.5.x](changelog/3.5.md) · [3.4.x](changelog/3.4.md) · [3.3.x](changelog/3.3.md) · [3.2.x](changelog/3.2.md)

[3.1.x](changelog/3.1.md) · [3.0.x](changelog/3.0.md) · [0.10.x](changelog/0.10.md) · [0.9.x](changelog/0.9.md) · [0.8.x](changelog/0.8.md)

## [Unreleased]

## [3.23.33] - 2027-01-02

### Fixed

- **Tabs**: Adding a tab while the indicator slides no longer cuts the slide short. (#2628)
- **Tabs**: In Firefox, the indicator slides between tabs and stays aligned with the selected tab in a scrollable right-to-left row. (#2646)
- **Tabs**: Resizing a visible tab row while the indicator slides no longer cuts the slide short. (#2646)
- **Tabs**: A tab added after the `value` that names it is selected, unless the user or script has changed the selection. (#2636)
- **Tabs**: Changing `value` on `<m-tabs>` moves an untouched selection without rebuilding the tab bar, as long as a tab has that value. (#2395)

#### Thanks again, everyone!

- **@tahakuzgun** — selects a tab that is added after the `value` that names it (#2636)
- **@Zixu-Toby-He** — changes `value` on `<m-tabs>` without building the tab bar again (#2395)

## [3.23.32] - 2027-01-02

### Fixed

- **Button**: The hover layer stays visible beneath the ripple while you press a button with a mouse. (#2740)
- **Slider**: A vertical slider's handle keeps its full length when you press the track. (#2741)

## [3.23.31] - 2027-01-02

#### Thanks again, everyone!

- **@jay23606** — takes the `aria-label` off the FAB inside `<m-fab-menu>` when it is removed or emptied (#2428; the commit carries the author name `@pr-ai`)
- **@imanhaikal** — leaves an empty `aria-label` off a new FAB (#2439)

### Fixed

- **FAB**: Creating a FAB with an empty `aria-label` now omits `aria-label` on the inner button instead of writing `aria-label=""`. (#2430)
- **FAB menu**: Clearing `aria-label` on `<m-fab-menu>` removes it from the inner FAB instead of leaving it empty. (#2423)

## [3.23.30] - 2027-01-02

### Fixed

- **Menu**: A keyboard shortcut moves focus into an open context menu and waits for a hidden or inert menu to become interactive. (#2666)
- **Menu**: When a close listener replaces the items and reopens the menu, focus returns to the menu unless the app moved it elsewhere. (#2687)
- **Menu**: Closing and reopening a menu quickly no longer lets a delayed focus frame steal focus back to the opener or a stale blur timer close it. (#2458)

## [3.23.29] - 2027-01-01

#### Thanks again, everyone!

- **@jay23606** — treats an unknown or empty `type` of the top app bar as `small` (#2422; the commit carries the author name `@pr-ai`)
- **@Valoux-sec** — keeps the colour of the library's buttons in a top app bar (#2469)
- **@tahakuzgun** — keeps the colour of the library's buttons in a bottom app bar (#2470), and the title of a medium or large bar in its place while the page loads (#2595)

#### Not repaired yet

These cases are not covered completely; there the title or the bar can still move while a page loads:

- `medium-flexible` and `large-flexible` bars, and bars with `inset-layout="wide"` (#2700)
- a `medium` bar with extra small actions or a chip
- a title in two lines beside such an action or chip, or above a subtitle
- a `medium` bar with a subtitle and actions, and no title or a title that holds only spaces
- a `subtitle` that holds only spaces

### Fixed

- **Top app bar**: a medium or large bar keeps a plain-text title and its `headline` in place when it upgrades. (#2595)
- **Top app bar**: a medium or large bar with a subtitle keeps its slotted title in place when it upgrades. (#2607)
- **Bottom app bar**: Library buttons in the bar keep the label colour of their variant. (#2470)
- **Top app bar**: Library buttons in the bar keep the label colour of their variant. (#2469)
- **Top app bar**: Unknown or empty `type` values now normalize to `small` at creation and in `setType()`, with no stray modifier class. (#2422)
- **Top app bar**: Long plain-text titles in small, medium and large baseline bars show an ellipsis. (#2544)

## [3.23.28] - 2027-01-01

### Fixed

- **Scaffold**: The Solid component keeps its pane labels when rendering in the browser. (#2553)
- **Scaffold**: A Solid app that sets `paneBars` or `snapAnchors` on its scaffold now renders in the browser instead of stopping with an error. (#2668)
- **Scroll field**: The Solid component now passes `inputMode` to the field, so the on-screen keyboard fits the values. (#2553)

## [3.23.27] - 2027-01-01

#### Thanks again, everyone!

- **@kvikitareddy-git** — keeps the name of `<m-navigation-drawer>` in step with its `aria-label` and headline (#2431)
- **@imanhaikal** — changes the `size` of `<m-dialog>` without building it again, except to and from `fullscreen` (#2413)
- **@ciweilanqiu** — lets the headline name a dialog or sheet whose `aria-label` is empty (#2491)
- **@Valoux-sec** — opens a closed `<m-bottom-sheet expanded>` at full height from `show()`, and wrote its first unit tests (#2493, #2494)

### Changed

- **Components**: An element made with `defineElement` is rebuilt when the `update` of one of its attributes returns `false`. (#2413)

### Fixed

- **Bottom sheet**: `show()` on a closed `<m-bottom-sheet expanded>` now opens the sheet at full height, matching the `open` attribute. (#2494)
- **Dialog**: `<m-dialog>` changes `size` in place, except to or from `fullscreen`. The factory `setSize()` clears the class of an unknown size. (#2413)
- **Navigation drawer**: A custom `aria-label` takes priority over the headline. Clearing it lets the accessible name follow headline changes. (#2431)
- **Dialog**: An empty `aria-label` on `<m-dialog>`, `<m-side-sheet>`, or `<m-bottom-sheet>` counts as absent, so a headline can name it. (#2491)
- **Side sheet**: In right-to-left pages, a closed `<m-side-sheet>` from the server no longer shows on the page before the script has loaded. (#1473)

## [3.23.26] - 2026-12-31

#### Thanks to our contributors

- **@33GRIM33** — keeps the focus on `<m-button>` when its icon changes (#2387)
- **@lechu776** — gives a button group its default for an empty or invalid `variant` and `density` (#2397)
- **@bydxy** — clears the icon of `<m-icon-button>` when `icon` is removed or emptied (#2451)
- **@volkan-creator** — keeps `selected-icon` when `icon` changes on a toggle, and leaves no stray classes after an unknown value (#2452, #2453)
- **@shanatheundead1127-cloud** — wrote the first unit tests for `<m-icon-button>` (#2450)

### Fixed

- **Button group**: Empty or invalid `variant` and `density` values now normalize to the configured default on creation and updates. (#2397)
- **Button**: Changing or removing the `icon` attribute on `<m-button>` now updates the icon in place without dropping focus. (#2387)
- **Button**: The icon side of a small filled, outlined, tonal, or elevated button has 16 px of padding, not 12 px, unless its parent sets its own. (#2585)
- **Icon button**: Removing or emptying `icon` on `<m-icon-button>` now clears the icon while preserving a selected toggle icon (by @bydxy). (#2451)
- **Icon button**: Empty or unknown `variant`, `size`, `shape`, and `width` values normalize to their defaults without leaving stray classes. (#2453)
- **Icon button**: Updating or clearing `icon` while `toggle` and `selected` now updates toggle state without overwriting `selected-icon`. (#2452)
- **Button**: Medium, large, and extra-large text buttons keep their size padding before and after upgrade, including with a trailing icon. (#2587)

## [3.23.25] - 2026-12-31

#### Thanks to our contributors

- **@imanhaikal** — treats an empty `aria-label` on `<m-slider>` as none, so the handles keep their names (#2414)
- **@tahakuzgun** — starts a slider inside `min` and `max`, lets an added radio follow its group and keeps the tabs indicator on its tab when the row scrolls or its tabs change (#2522, #2524, #2597)
- **@fearlessbearman** — keeps `aria-disabled` on a radio group in step with `enable()` and `disable()` (#2600)
- **@Valoux-sec** — wrote the first tests for `<m-radios>` (#2443)

### Fixed

- **Radios**: An option added after `enable()` or `disable()` follows the group as it is now, not as it was created. (#2524)
- **Radios**: `aria-disabled` follows `enable()` and `disable()`, so assistive technology hears the group as it is now. (#2600)
- **Slider**: Disabling a slider now hides its value bubble, clears focus from the handle and stops any drag. (#2608)
- **Slider**: An empty `aria-label` on `<m-slider>` counts as none, so the handles take their name from the label again. (#2414)
- **Slider**: A slider without a value, or with one outside `min` and `max`, starts at the nearer bound. (#2522)
- **Tabs**: The indicator of a scrollable row stays on its tab while the row scrolls, and a scroll no longer cuts its slide short. (#2597)
- **Tabs**: The indicator also stays on its tab when a tab is added or removed, and finds a tab that is selected right after it was added. (#2597)

## [3.23.24] - 2026-12-31

#### Thanks to our contributors

- **@33GRIM33** — updates `position` on `<m-fab>` and `<m-extended-fab>` in place without dropping focus (#2388)

### Fixed

- **FAB**: `setPosition()` now clears the previous position class on both FABs, including logical corners, while preserving `placement`. (#2388)
- **FAB**: Changing or removing `position` on both FABs now updates in place without dropping focus. Removal still restores the configured default. (#2388)
- **Components**: Test repairs stabilize drawer, Solid streaming and datepicker checks (#2581, #2572). These repairs do not change the package. (#2047)

## [3.23.23] - 2026-12-30

#### Thanks to our contributors

- **@diosmentiras** — updates or removes `trailing-label` and `group-label` on `<m-split-button>` in place without dropping focus (#2396)

### Fixed

- **Split button**: Updating or removing `trailing-label` or `group-label` on `<m-split-button>` now updates in place without dropping focus. (#2396)
- **Components**: Outside pull request state checks coalesce to one running and one waiting run. The published package is unchanged. (#2560)
- **Components**: Test repairs stabilize bottom sheet, timepicker, datepicker and dialog fixtures (#2551, #2492). The published package is unchanged. (#2563)

## [3.23.22] - 2026-12-29

#### Thanks to our contributors

- **@Beehtrix** — normalizes unknown initial `shape` to `flat` and keeps the `mtrl-progress--wavy` class in sync on live updates (#2406)

### Fixed

- **Progress**: An unknown initial `shape` normalizes to `flat`, and `setShape()` keeps the `mtrl-progress--wavy` class in sync. (#2406)
- **Dialog**: The browser check of the divider lines waits until the dialog is visible. The published package is unchanged. (#2484)

## [3.23.21] - 2026-12-29

### Fixed

- **Components**: A merged pull request that waits for its patch release no longer shows a failed check. The published package is unchanged. (#2503)

## [3.23.20] - 2026-12-29

#### Thanks to our contributors

- **@imanhaikal** — removes `aria-label` on `<m-button>` and `<m-icon-button>` when cleared (#2408)

### Fixed

- **Button**: Clearing `aria-label` on `<m-button>` or `<m-icon-button>` now removes the attribute instead of leaving it empty. (#2408)

## [3.23.19] - 2026-12-29

#### Thanks to our contributors

- **@Murtuza-Chawala** — keeps an indeterminate progress indicator free of a numeric accessibility value (#2363)

### Fixed

- **Progress**: Updating an indeterminate indicator no longer exposes a numeric accessibility value. (#2363)

## [3.23.18] - 2026-12-29

### Fixed

- **Components**: In Solid, `data-*`, `aria-*` and other hyphenated names on a component now reach the element as attributes. (#2462)

## [3.23.17] - 2026-12-29

#### Thanks to our contributors

A warm thank you to the people whose fixes, tests and measurements against the Material Design specs have shaped `material`:

- **@chenxiaokeng666-prog** — dialog scrim dismissal test coverage (#1010)
- **@Harshitranjan07** — measured the bottom app bar's corners against the spec (#1284)
- **@jay23606** — fixes and tests across date picker, toolbar, chips, carousel, menu, select, sheets, icon button, tabs and spec checks (#1024, #1025, #1110, #1111, #1112, #1506, #1578, #1579, #1583, #1586, #1596, #1599)
- **@kartikbhai23** — measured the default FAB's corners against the spec (#1297)
- **@kumarayush08740-rgb** — spec checks for the date picker, floating toolbar and dialog (#1886, #1887, #1888)
- **@luckey8031** — measured the loading indicator's corners against the spec (#1863, ships in 3.24.0)
- **@mikhno351** — Windows declaration path handling and `shapeClip`/`polygonClip` shape helpers (#1995, #1999)
- **@mir-ashiq** — radio, search, and dialog test coverage plus dialog headline colour measurement (#1014, #1015, #1021, #1029)
- **@Murtuza-Chawala** — progress and divider fixes, loading indicator tests and README links (#2375, #2378, #2381, #2382, ships in upcoming releases)
- **@NginxL** — made the tooltip's `zIndex` option work, and tests for tabs, toolbar and menu options (#916, #917, #918, #919)
- **@TariQMah** — measured the large badge's label font against the spec (#1756)
- **@vuloc080611** — snackbar, dialog, navigation rail, drawer, and time picker tests plus spec checks for the bottom app bar and segmented buttons (#1701, #1705, #1706, #1740, #1741, #1757, #1758)

### Fixed

- **SSR**: Solid and React preserve edits to text fields, checkboxes and selects during hydration. Later app writes still apply. (#2358)
- **Text field**: Svelte hydration keeps edits made before mounting, including text and caret position, and updates the binding. (#2355)
- **Text field**: Vue keeps text and the caret through hydration and updates the bound model once. (#2357)

### Changed

- **Components**: Contributor workflows, tests and release tooling were updated; apart from the README, only the fixes change the package. (#2441)

## [3.23.16] - 2026-12-28

### Changed

- **Components**: Svelte wrappers without named slots ship less code and preserve their server-rendered markup. (#2353)

### Fixed

- **Date picker**: Keep docked calendar open and focused when `ArrowDown` follows typed `Enter` instead of re-committing on blur and closing. (#2340)
- **Date picker**: Hide the focus indicator on pointer opens in WebKit and restore it on keyboard input. (#1468)
- **Date picker**: Emit `open` on `<dialog>` and `aria-expanded="true"` on the trigger when server-rendering `<m-datepicker variant="docked" open>`. (#2339)
- **Components**: Defaults still apply when an option is explicitly `undefined`, so optional values can be passed through unchanged. (#1458)
- **Navigation drawer**: Collapsible section rows grow and shrink from the header with the menu's scale and fade again, as in 3.23.10, without a gap. (#2349)
- **Menu**: Keep disabled menu items and select options free of hover and pressed state layers and shape morphs while preserving keyboard focus layers. (#2344)
- **Time picker**: OK respects a listener clearing the value without firing a second change. (#2337)
- **Time picker**: Empty dialogs open with the current time adjusted to the allowed range and steps. The value stays empty until OK. (#2338)

## [3.23.15] - 2026-12-27

### Fixed

- **Scroll field**: Honour `--mtrl-scroll-field-padding-inline` at every size (`small`, `medium`, `large`) for both the class and the element. (#2333)
- **Time picker**: Commit inline choices before emitting `input` so listeners, getters, and form data already read the new time. (#2336)

## [3.23.14] - 2026-12-27

### Fixed

- **Scroll field**: Server-rendered rows keep their spacing when a time picker or scroll field upgrades. (#2332)
- **Time picker**: Inline AM/PM and mode controls align with the fields, with 8 px gaps and 48 px touch targets. (#2327)

## [3.23.13] - 2026-12-27

### Fixed

- **Button group**: Selected-only labels with multiple parts stay on one line and expand in step with the button padding and gap. (#2321)
- **Menu**: Placement and matched width follow the menu's zoom when it differs from its opener's. (#2298)
- **Menu**: Menus keep navigation keys pressed while opening. During opening, Enter or Space selects only after navigation or type-ahead. (#2322)
- **Navigation rail**: The menu button keeps and holds its ripple wave when expanding or collapsing the rail. (#2299)
- **Scroll field**: React, Vue, Solid and Svelte keep the requested value when the choices and value arrive together. (#2305)
- **Search**: Full-screen search updates the header height and corners as it opens and closes, so the input moves directly to its final position. (#2303)
- **Select**: Submenu selects queue and replay keyboard navigation keys pressed while the menu is opening. (#2309)
- **Slider**: Keep the centered track fill anchored at the midpoint and clear of the handle while it settles across the center. (#2312)
- **Slider**: Show the stop marker only at the inactive end of a standard continuous slider. (#2308)
- **Slider**: Apply the Material 3 selected tick colours in enabled and disabled states. (#2310)
- **Slider**: Apply both values when a range moves up in any wrapper. Honour new values when Svelte changes bounds or switches range mode. (#2306)
- **Time picker**: The dial/keyboard toggle button keeps its ripple wave when switching between picker modes. (#2302)

## [3.23.12] - 2026-12-27

### Fixed

- **List**: Trailing `m-checkbox` and `m-switch` keep their own checked state and change events in single or non-selectable lists. (#2318)
- **List**: Stopping a button click inside a row no longer silences later `activate` and `change` events. (#2319)

## [3.23.11] - 2026-12-26

### Fixed

- **Button group**: Selected-only labels animate to their actual text width, in step with the button padding and gap. (#2293)
- **Navigation drawer**: Opening scrim dimming now fades in 250 ms instead of 450 ms (no visible overshoot; opacity stops at 1). (#2295)
- **Navigation drawer**: Collapsible sections reveal their rows in step with the panel height. (#2294)
- **Extended FAB**: Entrance animation uses emphasized decelerate instead of CSS `ease`, and expand uses `cubic-bezier(0, 0, 0, 1)`. (#2295)
- **List**: A trailing `<m-checkbox>` or `<m-switch>` element in a row takes part in the row's selection and takes the row's name. (#2288)
- **List**: Refreshing list rows preserves the focus of existing row controls. (#2283)
- **Side sheet**: Opening scrim dimming now fades in 250 ms instead of 450 ms (no visible overshoot; opacity stops at 1). (#2295)

## [3.23.10] - 2026-12-26

### Fixed

- **Bottom sheet**: Opening and closing are one spring; expanding and collapsing run the full spring to the content's real height. (#2292)
- **Top app bar**: On scroll, the bar separates by its colour alone, with no drop shadow, as Material describes. (#2296)

## [3.23.9] - 2026-12-26

### Fixed

- **Scaffold**: Standard `<m-drawer>` in a leading or trailing slot fills the region height like `<m-navigation-drawer>`. (#2271)

## [3.23.8] - 2026-12-25

### Fixed

- **Navigation drawer**: Dock, corners, slide and overshoot guard follow the nearest direction in RTL. (#2268)
- **Components**: The tabs, drawer and search 1px lines stay even at fractional zoom and keep user height, background and border overrides. (#2266)
- **Components**: Fade native scrims for modal sheets, the drawer, the navigation rail, and docked search. (#2264)

## [3.23.7] - 2026-12-25

### Fixed

- **Time picker**: Use the dialog’s scrim timing when opening and closing the time and date pickers. (#2261)
- **Scroll field**: Opening or focusing a scroll field or scroll time picker by mouse, touch or script no longer shows the keyboard focus ring. (#2263)
- **Dialog**: Paint header and footer dividers at the same thickness at fractional zoom. (#2257)
- **Scaffold**: A centred `<m-app-bar>` in a split layout pane bar is centred on its bar, as the factory bar is. (#2258)
- **Scaffold**: An app bar nested in a factory scaffold top or bottom bar keeps its outside absolute position and z-index. (#2260)

## [3.23.6] - 2026-12-25

### Fixed

- **Search**: Updated suggestion match highlighting in place as the query changes without resetting the highlighted row. (#2250)
- **Components**: Closed docked-edge overshoot seams on modal bottom sheets and Chromium/Firefox modal drawers; a faint trace stays on WebKit drawers. (#2251)
- **Scaffold**: Kept factory top and bottom app bars in flow when using `dist/styles.css` with `dist/styles/scaffold.css`. (#2254)

## [3.23.5] - 2026-12-25

### Fixed

- **Side sheet**: Round all four corners of docked modal side sheets to CornerLarge (16px) with clear outer corner cut-outs (#2249)

## [3.23.4] - 2026-12-25

### Fixed

- **Tabs**: Centre text and badges together, size the primary indicator to both, and truncate long labels in narrow fixed tabs. (#2245)
- **Scaffold**: fill leading and trailing height for slotted `<m-navigation-rail>` and standard `<m-navigation-drawer>` elements (#2244)

## [3.23.3] - 2026-12-25

### Fixed

- **Components**: Clarified how opt-in m- styles work with elements and factories. (#2016)

## [3.23.2] - 2026-12-24

### Fixed

- **Scaffold**: Back brings the list in from the start in compact list-detail layouts, mirrored in RTL. (#2215)

## [3.23.1] - 2026-12-24

### Fixed

- **Components**: merge-evidence reports a pull request missing only its gate log or signatures as pending, not failed; a real refusal still fails. (#2206)

## [3.23.0] - 2026-12-24

Scaffold layouts as data with custom fixed-and-flexible panes, breakpoint-driven containers and visibility, linked SSR, and M3 breakpoints, space, spacing and layout-grid utilities; adaptive Dialog and Menu overlays, Menu point entry and density, directional icons and RTL/LTR islands, Sass `if()` migration, and Text field input direction and accessibility fixes. Tarball compressed: 1,211,821 B (+54,339 B vs 3.22.1; unpacked 6,837,535 B, 1,491 files); packed `all-js` 185,575 B gzip (+4,369 B); component `all` 185,407 B gzip (+4,477 B).

### Added

- **Components**: opt into a responsive dialog or a selection button that opens a radio sheet at compact widths and a menu at wider widths. (#2153)
- **Scaffold**: Added m.breakpoint() (default $of: pane; $of: panes = area) and mtrl-scaffold-frame, mtrl-scaffold-panes, mtrl-scaffold-pane containers. (#2096)
- **Scaffold**: opt into breakpoint classes that show or hide content by viewport width, or hide it by scaffold pane width. (#2159)
- **Scaffold**: resolve Material breakpoints from one Sass map through `material/styles/breakpoints` and local frame values (#2138)
- **Components**: Add `.mtrl-icon--directional` and `iconDirectional` / `icon-directional` flags for RTL glyph mirroring. (#2167)
- **Components**: Added Sass M3 layout values $layout-margins, $pane-spacer, $pane-fixed-widths, layout-margin(), and pane-fixed-width(). (#1896)
- **Components**: Add an opt-in Material column grid with viewport, container, and scaffold pane modes and clamped column spans. (#2154)
- **Components**: Add opt-in logical margin, padding, and gap utilities through `material/styles/spacing`, with scoped token overrides. (#2134)
- **Components**: Add the Material 3 spacing scale through Sass and the opt-in `material/styles/space` sheet. (#2133)
- **Menu**: open at a point with `openAt()` or `<m-menu>.showAt()`, or opt into right-click, touch hold, and keyboard context actions (#2031)
- **Components**: observe Material breakpoint changes for a mounted element or viewport with the opt-in `material/core/breakpoints` entry. (#2152)
- **Components**: cap reading width with the optional measure utility or the Sass measure mixin. Both adapt to font size and available space. (#2151)
- **Components**: Add an opt-in full-width scaffold layout for mixing edge-to-edge and inset content in a single pane or feed. (#2162)
- **Components**: Publish four scaffold content offsets for aligning pane content below bars, with a frame-relative rhythm and per-pane overrides. (#2157)
- **Scaffold**: render custom fixed-and-flexible pane layouts with per-pane reflow, resizing, and adaptive navigation (#2101)
- **Scaffold**: export `defineLayout`, `serializeLayout`, and the five layout presets as data (#2101)
- **Scaffold**: opt into shared stylesheets in server-rendered scaffolds with `styles: "link"` and `cssBase` (#2124)
- **Text field**: Add `inputDir` / `input-dir` (default `auto`, `ltr` for email/url/tel) and field-direction input padding. (#2164)

### Changed

- **Components**: Breakpoints follow M3 window size classes; utility classes stay on sm/md/lg/xl at 600/840/1200/1600 px (was 960/1280/1920). (#1896)
- **Menu**: Move menu/select density to `--mtrl-density` with 48px touch slots, compact fine-pointer pitch, `targetSize`, and `--mtrl-menu-target-min`. (#2156)
- **Slider**: The layout guide and slider example show how to keep media controls left-to-right on right-to-left pages. (#2166)

### Fixed

- **Scaffold**: Scaffolds with the same pane widths and different breakpoint profiles keep their own pane layouts when mounted together. (#2197)
- **Scaffold**: Narrow React and Solid pane and defaultPane props to the layout's pane names. (#2128)
- **Dialog**: use `width < 600px` instead of `max-width: 600px` for compact rules in dialog, top app bar, and extended FAB so 600px stays medium (#2126)
- **Components**: viewport upper-bound media queries emit negated ranges so the exact 600/840/1200/1600px bounds survive CSS minification (#2148)
- **Menu**: read shadow hosts via the shared cross-realm `shadowHost` helper in touch-hold resolution (#2031)
- **Text field**: Include the required asterisk in the accessible name and add trailingIconStatus (trailing-icon-status) for status icons. (#2066)
- **Components**: Replace deprecated Sass `if()` calls with `@if`/`@else` so Dart Sass 1.95+ compiles without `if-function` warnings. (#2150)
- **Scaffold**: preserve preset layout typing and infer custom pane names for visibility, adapter events, and element refs. (#2101)
- **Scaffold**: serve page and generated layout rules from external stylesheets in linked SSR mode so they apply under `style-src 'self'` (#2136)
- **Scaffold**: keep nested split-pane widths stable through upgrade when rendered on the server (#2123)
- **Scaffold**: apply insets and outer margins once when nested in a pane, and ignore nested events in adapters (#2097)
- **Scaffold**: report the panes that actually appear or disappear when the scaffold resizes, including when panes reflow (#2114)
- **Scaffold**: Render custom Svelte pane and pane-bar snippets instead of dropping slots outside the preset names. (#2125)
- **Scaffold**: Preserve generic custom layout inference and camelCase pane snippet props in Svelte templates. (#2127)
- **Tooltip**: cancel a touch hold when the row's `data-id` changes or the pressed `.mtrl-list__action` leaves or hides (#2199)
- **Tooltip**: `start`/`end` on top/bottom mirror with direction in RTL, and the caret follows the mirrored edge (#2155)

## [3.22.1] - 2026-12-23

### Fixed

- **Bottom sheet**: defer drag arming past 4 px movement so handle clicks animate cleanly and keep short partial sheets open (#2058)
- **Dialog**: use `not (width >= 600px)` for compact rules in dialog, top app bar, and extended FAB so 600px stays medium (#2130)
- **FAB menu**: The scrolling list reaches the window edge past the close button, so items scroll behind it. (#1935)
- **Menu**: `setItems` (and `select.setOptions`) releases the old items' listeners on rebuild, so repeated rebuilds no longer leak them. (#2081)
- **Components**: Ripple positions are checked once after parsing, not once per element, so pages with many ripples no longer slow down quadratically. (#2027)
- **Select**: honour `menu: { dense: true }` on select menus by scoping the select item height and typography rule away from `.mtrl-menu--dense` (#2074)
- **Select**: `setValue()`, `getOptions()`, `setOptions()`, and submenu selection now resolve and mark options inside nested submenus (#2072)
- **Text field**: Character counters now expose an accessible label stating current and total allowable characters. (#2098)

## [3.22.0] - 2026-12-21

Connected text-field groups, Expressive filled Select variants with keyboard focus ring and option ripple, CSS `shape()` clip-path helpers, Material Button/IconButton controls in Dialog, Side sheet and Rich tooltip, M3 date-picker state-layer conformance, and unclipped scrolling FAB menu shadows. Tarball compressed: 1,155,954 B (+5,660 B vs 3.21.1; unpacked 6,593,800 B, 1,451 files); packed `all-js` 180,583 B gzip (+1,524 B); component `all` 180,231 B gzip (+1,582 B).

### Added

- **Shapes**: Add `shapeClip` and `polygonClip` CSS `shape()` clip-path helpers. (#1999)
- **Text field**: `createTextFieldGroup` and `<m-text-field-group>` connect fields and selects in a stack or a row; a field in error separates. (#1915)

### Changed

- **Components**: The React, Vue and Solid Dialog, Side sheet and Tooltip load the styles of their new buttons. (#2021)
- **Dialog**: Dialog header close button now uses the standard IconButton with ripple instead of a bare button (#2021)
- **Select**: Takes the text field's variants; the default is now Expressive filled. `variant="baseline"` keeps the former filled look. (#1973)
- **Side sheet**: Side-sheet close button now uses the standard IconButton with ripple instead of a bare button (#2021)
- **Tooltip**: Rich tooltip actions now render with the library's text Button and ripple (including `href` links) instead of flat action elements (#1159)

### Fixed

- **Date picker**: today, in-range and year state layers match M3; docked selected icon is OnSurface at rest and OnSurfaceVariant on focus/hover/press. (#1977)
- **FAB menu**: The scrolling list no longer clips item shadows; a click in the room closes the list while wheel, touch and scrollbar still scroll it. (#1935)
- **Select**: Filled and outlined selects draw the 3px focus ring on keyboard focus; a pointer press shows none, baseline keeps its line. (#2028)
- **Select**: Options show the ripple when pressed, as other menu items do. (#1949)
- **Tooltip**: Rich tooltip link actions follow the Button defaults for size and shape, as button actions do. (#2028)

## [3.21.1] - 2026-12-21

### Fixed

- **Navigation rail**: A FAB or extended FAB in the rail header rests at elevation level 0 and lifts to level 1 on hover. (#2007)

## [3.21.0] - 2026-12-21

### Added

- **Components**: opt-in `m-` prefix via `setPrefix("m")`, `material/styles/m` and `material/elements/styles-m`; `PREFIX` is typed `string`. (#1950)
- **Text field**: `rows` and `maxRows` (element `rows`/`max-rows`) fix a multiline field's visible rows or cap auto-grow; `rows` wins over `maxRows`. (#1916)
- **Themes**: `createSchemeByName` and `ThemeVariant` name the rainbow and fruit-salad variants, rebuilding the prebuilt theme sheets. (#1550)
- **Tooltip**: rich tooltips support `subhead` (Title Small) and `actions` buttons with Primary label and hover/focus/pressed state layers. (#1158)

### Changed

- **Button**: progress code defers beside its indicator; initial button bundles drop about 0.4 KB gzip. (#1961)
- **Components**: Cleanup scopes stay fast-shaped across every component, cutting idle JS heap while keeping Proxy reads working. (#1093)
- **Components**: wrapper callbacks shared per class, lowering per-instance idle heap by 48-147 B. (#1823)
- **Switch**: factory creation clones cached input, label, track and container nodes, cutting create+attach time. (#1955)

### Deprecated

- **Components**: default `mtrl-` class and `--mtrl-*` token prefix flips to `m-` in 4.0. Use the m- prefix instead. (#1950)

### Fixed

- **Bottom sheet**: The drag handle bar paints at 40% opacity, matching M3's 0.4 handle opacity token. (#1964)
- **Card**: paint focus state layer, outlined dragged/disabled outlines, and filled disabled container to match M3 tokens. (#1965)
- **Extended FAB**: The label resizes smoothly as it extends or collapses, and a collapsed FAB keeps its icon centred. (#1982)
- **Navigation drawer**: The standard drawer keeps large end corners (0, 16, 16, 0), mirrored in RTL. (#1964)
- **Navigation rail**: The FAB is centred and extends with the rail, the indicator hugs its label, and badges stay on the icon. (#1982)
- **Radios**: The unselected pressed state layer uses primary; selected pressed stays on-surface. (#1964)
- **Text field**: Multi-line fields start at the single-line height and grow with content; a set height scrolls the textarea below the floated label. (#1924)
- **Themes**: TypeScript resolves `material/themes/*` stylesheet imports through the package's types export. (#1960)

## [3.20.2] - 2026-12-20

### Fixed

- **Tooltip**: An `<m-tooltip for>` with content text updates its text and attributes without freezing the page. (#1985)

## [3.20.1] - 2026-12-18

### Fixed

- **FAB menu**: hovered and focused item elevation shadows draw unclipped when the menu fits, scrolling vertically only in short viewports. (#1928)
- **Menu**: The vertical menu's highlighted item keeps the same 4px inset on all four sides of the container. (#1929)

## [3.20.0] - 2026-12-18

### Added

- **Top app bar**: the `subtitle` option renders below the headline in the small, medium and large app bars. (#1236)
- **Card**: a header `icon` option paints a card-owned leading icon in primary at 24dp in the elevated, filled and outlined cards. (#1155)
- **Card**: Use href, target, and rel on cards for native navigation with ripple feedback and independent child actions. (#1860)
- **Carousel**: Add `disabled` to `CarouselSlide` and `<m-carousel-item disabled>` (`aria-disabled="true"` and disabled outline). (#1827)
- **Carousel**: Add the optional `outlined` (`with-outline`) variant on `CarouselSlide` and `<m-carousel-item outlined>`. (#1822)
- **Dialog**: a basic dialog `icon` option renders a 24dp secondary hero icon above the centered headline and supporting text. (#1238)
- **Navigation drawer**: Export the built-in expand-more glyph as `EXPAND_MORE_ICON` so other components can reuse it. (#1799)
- **Extended FAB**: `variant: 'branded'` paints Surface Container High, 36px icon, LabelLarge, primary state layers, lowered Surface Container Low. (#1126)
- **FAB**: `variant: 'branded'` paints Surface Container High, a 36px icon, primary state layers and a Surface Container Low lowered colour. (#1125)
- **FAB**: the `surface` variant for FAB and Extended FAB uses `surface-container-high`, `primary` foreground and lowered `surface-container-low`. (#1154)
- **List**: `<m-list-item>` accepts a slotted trailing control (`slot="trailing"`), placed and named like the factory's. (#1879)
- **List**: `renderListRow` renders an item, divider or subheader directly into a new or reusable row. (#1481)
- **Menu**: Add the expressive horizontal menu variant (`variant: "horizontal"`, icon-only items, and horizontal keyboard navigation). (#1810)
- **Menu**: Add an optional owned icon-button opener to `createMenu` and `<m-menu>`. (#1135)
- **Menu**: Add `MenuSectionLabel` (`type: "section-label"`) and `<m-menu-item section-label>` for menu section labels. (#1813)
- **Menu**: Add an optional decorative trailing icon to menu items (`trailingIcon` on the factory item, `trailing-icon` on `<m-menu-item>`). (#1136)
- **Navigation drawer**: a `position: 'bottom'` option docks the drawer to the bottom edge with large top corners. (#1161)
- **Navigation rail**: a `collapsedWidth` option (80–96 CSS px, default 96) selects the 80dp narrow collapsed rail. (#1162)
- **Navigation rail**: `indicatorWidth: 'content-width'` hugs the expanded active indicator around its icon and label with 16dp trailing space. (#1163)
- **Scroll field**: `<m-scroll-field>` joins the element registry with form association, label placement and a reduced-motion guard. (#1902)
- **Side sheet**: the `detached` option insets a standard or modal sheet 16dp from the screen edges with large corners on all four sides. (#1237)
- **Text field**: `variant: "baseline"` / `<m-text-field variant="baseline">` gives the M3 baseline filled field: 4px top corners, 1px/2px indicator. (#1791)
- **Text field**: Offer local suggestions on filled and outlined fields while keeping free text and native autofill. (#1306)
- **Time picker**: M3 Expressive dial by default (`variant: baseline` keeps the baseline look); inline layout tokens. (#1318)

### Changed

- **Chips**: Use M3 Expressive filter and input chip defaults. Enable the 3.16 compatibility stylesheet for the previous visual treatment. (#1790)
- **Components**: the default stacks put `Google Sans` (brand) and `Google Sans Text` (plain) first, with `Roboto` fallback; no font is shipped. (#1332)
- **Components**: parts, template cleanup and icon checks walk sibling links, output same; 1,000 create+attach: switch -11.90 ms, checkbox -5.10 ms. (#1804)
- **Button**: pending values and teardown callbacks are allocated on first use; idle heap falls 73-103 B per element across five components. (#1608)
- **Menu**: A menu beside its open submenu takes the 8dp CornerSmall, not 16dp; `--mtrl-compat-menu-inactive-radius` keeps the former corner. (#1778)
- **Button**: shadow parts are named in one pass over the class attribute, cached by its text; 1,000 elements create + attach is 5.2-10.3 ms faster. (#1606)
- **Text field**: Filled and outlined use M3 Expressive: 16px corners, no indicator, outlined label inside without a notch. 3.16 opt-in keeps old style. (#1791)
- **Components**: the token catalogue schema's `$id` is now a fixed `urn:uuid`; the old URL never resolved. (#1748)

### Fixed

- **Carousel**: keep contained-layout edge items at or above the 40dp small-item minimum (#1882)
- **Date picker**: the disabled docked month selector keeps its 18px dropdown icon in on-surface at 0.38 opacity. (#1312)
- **Navigation drawer**: the section header label stays selectable text, so dragging across it selects instead of opening the section. (#1919)
- **Navigation drawer**: Keep the item hover layer visible while the pressed ripple expands. (#1816)
- **List**: a selected item's hover, focus and pressed state layers paint OnSurface, as the pinned tokens specify, not OnSecondaryContainer. (#1777)
- **Progress**: the linear indicator stays left-to-right in Hebrew while following right-to-left layouts elsewhere; circular progress is unchanged (#1898)
- **Scroll field**: Framework server adapters render the declarative shadow root instead of throwing Unknown renderable tag. (#1859)
- **Scroll field**: Error and active borders paint above the scrolling list items and input so neighbouring values pass under the 2 px stroke. (#1907)
- **Scroll field**: width hugs the widest value plus padding above the size minimum; the default 120 px height crops neighbouring rows. (#1878)
- **Scroll field**: Server-rendered rows keep their position when the component upgrades. (#1814)
- **Side sheet**: standard sheets paint their inner-edge divider in `outline` and expose it as a `side-sheet__divider` surface. (#1379)
- **Slider**: the active stop indicator at the start of the active track paints `on-primary`, `inverse-on-surface` when disabled. (#1166)
- **Slider**: render the baseline value label as a single smooth teardrop rather than a pill with a separate notch (#1866)
- **Slider**: coincident range handles paint the 1px `on-primary` with-overlap outline. (#1167)
- **Snackbar**: The close button's hover layer and ripple are a 40dp circle centred in its 48dp target, not cut flat by the edges. (#1862)
- **Text field**: Expressive state colours: outline-variant 1px border at rest, focus and hover, on-surface hover layer, error-container fill. (#1917)
- **Components**: interactive controls block iOS long-press selection, callout, tap highlight, and double-tap zoom; text fields and links stay copyable. (#1914)

## [3.19.0] - 2026-12-14

### Added

- **FAB**: add baseline `size: "small"` (40dp, #1662) and Extended FAB `size: "baseline"` (not recommended in Expressive) (#1671)
- **Scroll field**: `createScrollField` and `<m-scroll-field>` support finite and looping lists, keyboard selection and text entry. (#1505)
- **Slider**: Use `variant: "baseline"` or `<m-slider variant="baseline">` for the circular thumb and thin track. (#1680)

### Changed

- **Components**: the lifecycle emitter is made on first subscription; idle heap falls by 168-243 B per instance in the measured components. (#1601)
- **Select**: The popup now uses the expressive menu surface by default; `popupSurface: "baseline"` keeps the M3 select look. (#1708)
- **Carousel**: the carousel and time picker share a scroll engine. Carousel motion matched all 1,826 samples in 12 replays with 0 px difference. (#1505)
- **Switch**: The default thumb graphic is built once per document and cloned per switch; 1,000 create + attach -13.30 ms factory, -11.15 ms element. (#1607)

### Fixed

- **Select**: paint the `OnSurface` `0.08` hover state layer on outlined select (default and error hover), matching filled select. (#1700)
- **Text field**: set `line-height: calc(16px / 0.75)` on outlined floated labels so the painted line height is `16px` instead of `18px`. (#1673)
- **Text field**: paint a `3px` focused outlined border and `3px` filled active indicator, keeping `2px` on filled select. (#1677)
- **Button**: Disabled outlined and text buttons now paint the Material 3 on-surface 10% container fill instead of transparent. (#1682)
- **Chips**: Avatar input chips now paint the Material 3 full-pill container shape (`CornerFull`) when unselected (`8px` before, `9999px` after). (#1674)
- **Icon button**: corner-radius transitions now use the Material 3 Expressive fast-spatial spring (`425ms` `linear()`) instead of `50ms` accelerate (#1698)
- **List**: Disabled actions paint an OnSurface state layer at 10% opacity in both selection states. (#1659)
- **Menu**: Closing a menu while focus is in a submenu returns focus to its anchor. (#1443)
- **Menu**: Vibrant hover, focus and open-submenu state layers use the intended color role. (#1666)
- **Menu**: Default-density items reserve a 48 px touch target. Submenu cues follow the menu's reading direction. (#1461)
- **Scroll field**: keep width in input mode, exit on blur, wire `aria-labelledby`, numeric `inputmode`, and `setValues` sync/cancel. (#1649)
- **Scroll field**: Setting a value with `force: true` cancels a pending keyboard step so text editing opens on the requested value. (#1650)
- **Scroll field**: Repeated clicks on a field row or carousel slide keep the motion smooth and select the last item clicked. (#1646)
- **Slider**: align value indicator weight (`400`) and tracking (`0.5px`) to M3 tokens and classify pre-Expressive baseline slider tokens (#1680)
- **Switch**: paint the selected thumb icon in `primary` and give the enabled handle Level 1 elevation shadow while keeping disabled handles flat (#1393)
- **Toolbar**: The first scroll establishes the baseline for hiding or collapsing, and connecting a toolbar defers the initial scroll read. (#1025)

## [3.18.7] - 2026-12-14

### Fixed

- **Carousel**: Full-screen keeps its outward focus ring unclipped mid-scroll, with images and custom content at placement size while moving. (#1703)

## [3.18.6] - 2026-12-13

### Fixed

- **Carousel**: Retarget rapid clicks during a click spring with momentum kept, and start spaced wheel turns from the running destination. (#1651)
- **Carousel**: The wheel goes to a slide without pulling back or stalling. (#1648)
- **Icon button**: [@jay23606](https://github.com/jay23606) fixed `setShape("round")`, so the round class, radii and pressed morph apply again. (#1597)

## [3.18.5] - 2026-12-13

### Fixed

- **Carousel**: The SSR preview keeps the real mask inset under reduced motion, so the first paint matches the upgraded element. (#1615)

## [3.18.4] - 2026-12-13

### Fixed

- **Carousel**: Full-screen items have rounded corners again by default (square since 3.18.1). (#1620)

## [3.18.3] - 2026-12-13

### Fixed

- **Carousel**: Pinned off-screen anchor slides no longer paint a sliver inside the 16px edge padding at rest (regressed in 3.18.1). (#1618)
- **Carousel**: Full-screen items keep rounded corners between photos mid-scroll (regressed in 3.18.1). (#1620)
- **Tooltip**: The z-index scale now places tooltips (1100) above modal overlays (1000). (#1611)
- **Tabs**: The divider no longer takes the tab's bottom pixel, so the full 48px target is clickable. (#1471)
- **Tooltip**: The `zIndex` option sets the inline `z-index` via the CSS style object instead of a raw style attribute. (#911)

## [3.18.2] - 2026-12-12

### Fixed

- **Carousel**: Item images keep their size (full-screen's photo stays on its item) while the keyline mask changes; focus rings stay outside. (#1595)
- **Carousel**: Every item stays in the accessibility tree at rest; an off-screen item is clipped rather than hidden, and leaves the tab order. (#1587)
- **Carousel**: A slide's `data:image/` URL paints; the image was refused as an unsafe URL. (#1490)
- **Bottom sheet**: Escape closes only the topmost nested bottom or side sheet; the outer sheet stays open. (#1474)

## [3.18.1] - 2026-12-12

### Changed

- **Carousel**: Its scroll motion now lives in the shared scroll core, with no change in behaviour. (#1505)
- **Tooltip**: Badge and tooltip share the core aria-describedby id-list helper. (#1499)
- **Dialog**: Modal overlays share the core focus-trap helper for Tab wrapping and focus return. (#1499)
- **Carousel**: Carousel, date picker, and search share the core live-region helper. (#1499)

### Fixed

- **Carousel**: Looping uncontained strips clip the wrapped item at rest, keeping scroll bleed. (#1523)
- **Time picker**: Keyboard focus draws the 3dp ring 2dp outside the field's 2dp outline. (#1527)
- **Date picker**: Input errors take `role="alert"` while shown and keep caller `aria-describedby` ids. (#1561)
- **Time picker**: An input field stays at two digits when another digit is typed. (#1570)
- **Carousel**: Reduced-motion hero carousels keep all items the same size with the next item partially shown at the container edge. (#1573)
- **Time picker**: Clicking the type toggle into typing keeps only the M3 2dp field outline; the 3dp focus ring appears only on keyboard focus. (#1582)
- **Button group**: Standard pressed width uses the expressive fast spatial spring (damping 0.6, stiffness 800). Button group specs read 2026-12-11. (#1552)
- **Carousel**: 16px on both sides, surface items, level 1 hover, state layers, a 2px focus offset, a medium item, and square full-screen corners. (#1544)
- **Carousel**: An item short of the end keeps its own snap, and the 16px padding is measured once. (#1548)
- **Menu**: Right Arrow on a disabled item no longer opens its submenu. (#1463)
- **Navigation rail**: modal rails now contain Tab focus across shadow-hosted controls and restore focus to the opener when closed. (#1560)
- **Select**: A held Enter opens or chooses once and no longer reopens the listbox while it repeats. (#1478)
- **Slider**: The inset icon now sits at the Expressive padding, 6dp at M and L and 8dp at XL. (#1547)
- **Time picker**: The 3- and 4-digit scroll field widths (120dp/186dp) now reach the field the picker renders. (#1354)
- **Time picker**: The scroll field draws its disabled, focus, item-gap and label-type tokens and the 3/4-digit widths. (#1543)

## [3.18.0] - 2026-12-10

### Added

- **Card**: Card headers accept `headingLevel` (1–6, default 3) and `<m-card>` accepts `heading-level` to set the title heading element. (#1188)
- **Segmented button**: Svelte exports Segment beside the segmented button. (#833)
- **Segmented button**: opt in to radio or checkbox roles with `selection-semantics` on the element or `selectionSemantics: true` in the factory (#835)
- **Scaffold**: Opt in to stacking panes when they no longer fit side by side with `reflow`, keeping focus and pane scroll positions across resize. (#992)
- **Button group**: `xs` connected groups follow density in height and item padding to 24 px while keeping the 48 px minimum width and target. (#820)
- **Carousel**: An uncontained item can set its own width. (#842)
- **Themes**: Add an opt-in Material Design 2 look for Button, Text Field, Card, Switch and Top App Bar. (#443)
- **Scaffold**: Opt-in drag handle (default off) in the 24 dp spacer: pointer, keys, snap, collapse, RTL and paneresize. The library stores nothing. (#987)
- **Scaffold**: navigation="auto" swaps in a bar, then a rail that expands at large. Medium two-pane stays a bar. Selection, badges and focus carry over. (#993)
- **Scaffold**: A pane can declare its own top or bottom bar beside the full-width bars. An empty declaration reserves the row. (#990)
- **Scaffold**: top and bottom rail regions for toolbars, chat inputs and FABs, additive and empty by default (#989)
- **Scaffold**: First paint reads safe insets and column rulers. margins sets density; safe-areas and measure-rulers are opt-in. (#988)
- **Scaffold**: split-pane adds primary and secondary panes and a 24 dp spacer. A rail shrinks only the primary. Two panes start at 600 px past 440 px. (#986)
- **Scaffold**: An opt-in extra pane holds a standard side sheet from 1,600 px (400 px default) and falls back to two panes under 320 px. (#991)
- **Search**: Add `noSuggestionsText` / `no-suggestions-text` to customize the empty-results live-region message. (#892)
- **Select**: The menu checks the selected option unless selected-indicator is none. Other menus stay unmarked. Density 0 to -3 trims 4 px a step. (#1034)
- **SSR**: `renderElement` accepts an optional `nonce` for emitted `<style>` and `<link>` tags under strict `style-src` CSPs. (#1240)
- **Themes**: Every theme exposes --mtrl-sys-color-surface-tint, following the active primary in light, dark and contrast, for tonal elevation. (#1108)

### Changed

- **Chips**: The close target is 48dp on a 32dp row; removable rows keep a 16dp gap so close targets never overlap (`--mtrl-chips-row-gap` overrides). (#1054)
- **Bottom sheet**: enforce M3 `56dp` side margins when the viewport width exceeds `640dp` (`min(640px, calc(100% - 112px))`) (#1222)
- **Time picker**: Input fields are now text spinbuttons (input.type is 'text'). Migration: select [role="spinbutton"] instead of [type="number"]. (#827)
- **Segmented button**: Use one roving tab stop and move between segments with arrow keys, mirrored in right-to-left. (#834)
- **Button group**: Extra-small connected groups use an 8 px resting radius where buttons join. Outer corners stay round or square. (#1038)
- **Carousel**: Server-only preview and initial-size helpers move behind the SSR bridge, so browser bundles no longer carry them. (#961)
- **Icon button**: Tooltip defaults to false. Set tooltip: true on icon-only buttons (Material recommends one) and load material/styles/tooltip. (#909)

### Deprecated

- **Slider**: tickLabels is accepted and ignored. Use valueFormatter instead. (#910)

### Removed

- **Themes**: Removed the 10 non-Material custom colour themes. Use the CSS copy or the seed listed in MIGRATING.md instead. (#1181)

### Fixed

- **Select**: Align M3 tokens; baseline selection uses `surface-container-highest` while vertical select keeps `tertiary-container`. (#1040)
- **Progress**: compute circular gap along the stroke centerline radius (4px) and scale wavy amplitude/wavelength from the 48dp baseline (#1049)
- **Progress**: place the wavy linear stop indicator from track stroke thickness (0px at 4px, 2px at 8px) instead of wave container height (#1052)
- **Date picker**: Fix pressed date state layer, modal input size (328×512dp), modal range header height (128dp), and docked menu row labels. (#1068)
- **Slider**: The stop indicator now paints `on-secondary-container` (and `on-surface` when disabled) instead of `primary`. (#1082)
- **Dialog**: Basic dialog dividers now paint `outline` and full-screen dialog dividers paint `surface-variant` per Material 3. (#1086)
- **Tabs**: The tab divider now paints `surface-variant` instead of `outline-variant` per the Material 3 tabs specification. (#1087)
- **Progress**: Initial canvas measurements are batched across instances instead of forcing a layout per indicator at creation. (#1098)
- **Carousel**: Batched ResizeObserver and direction reads across carousel instances to eliminate per-instance forced layouts on first frame. (#1103)
- **Carousel**: Reduced-motion multi-browse carousels reach the 16 px trailing inset on client renders, authored-width SSR, and fluid SSR. (#1122)
- **Button group**: Load press-motion lazily (warmed on idle or first pointerdown) so it stays out of the entry chunk. (#1130)
- **Search**: Contained search bar uses 24 dp margins at rest (and on trailing-action focus), expanding to 12 dp on input focus or open view. (#1169)
- **List**: move `role="list"` and `aria-label` onto `.mtrl-list__content` so items are direct children without a presentation wrapper (#1189)
- **Navigation bar**: align container elevation to M3 `Level2` and horizontal active label to `Secondary` (#1215)
- **Menu**: align segmented menu group padding (`2dp`) and item typography (`LabelLarge` / `BodySmall`) to M3 (#1217)
- **Top app bar**: apply M3 `Level2` on-scroll container elevation to `medium-flexible` and `large-flexible` variants (#1218)
- **Button**: align disabled label and icon colour on buttons and split buttons to M3 `OnSurface` at 38% (#1221)
- **Navigation drawer**: align active item label weight to M3 `LabelLargeProminent` (`700`) (#1223)
- **Tooltip**: align plain tooltip `max-width` to M3 Mobile/Desktop `320dp` (#1224)
- **Toolbar**: Floating elevated bars paint `Level3` elevation and paired default/medium FABs paint `Level1`/`Level2`. (#1273)
- **Toolbar**: Resting unselected action buttons paint the bar's surface role (`surface-container` on standard, `primary-container` on vibrant). (#1274)
- **Toolbar**: Standard unselected text-button labels paint `on-surface-variant`. (#1275)
- **Toolbar**: Standard selected toggle buttons paint `secondary-container` / `on-secondary-container`. (#1277)
- **Navigation drawer**: Dividers paint `outline`. (#1279)
- **Navigation drawer**: Inactive pressed layers paint on-secondary-container. (#1280)
- **Navigation drawer**: Modal scrim opacity is 0.4. (#1281)
- **Menu**: Dividers paint `surface-variant`. (#1283)
- **FAB menu**: List-item buttons paint `Level4` elevation on hover and `Level3` on focus and press. (#1288)
- **Chips**: widen the input chip close target from 26px to 34px by moving the 8dp label-to-icon gap into the remove button (#1343)
- **Text field**: Show the error look and set `aria-invalid="true"` when a required form submit is blocked, and clear both on a subsequent valid submit. (#1480)
- **Text field**: Announce error supporting text with `role="alert"` only while an error is shown. (#1509)
- **Time picker**: Wrap `Tab` and `Shift+Tab` inside the modal dialog so keyboard focus stays in the surface. (#1510)
- **Button group**: Mirror runtime density height and item padding steps in the pre-upgrade stylesheet across all sizes. (#1525)
- **Dialog**: apply explicit `animation: "scale"` on basic dialogs while keeping the default vertical expand and excluding full-screen dialogs (#875)
- **Segmented button**: update segment value, text, and disabled state in place without dropping focus (#880)
- **Scaffold**: Keep split-pane and third-pane zoom-invariant in WebKit; custom min-width uses 840 px pre-upgrade and SSR emits the exact one. (#982)
- **Switch**: Switch, dialog and list preserve application aria-describedby ids. (#1512)
- **Bottom sheet**: Place the 3 px drag-handle focus ring 2 px outside the handle. (#1077)
- **Carousel**: Server-rendered horizontal previews use logical inset-inline-start, so CSS direction: rtl paints in RTL before upgrade without mirroring. (#979)
- **Carousel**: Reduced-motion multi-browse slides reach the 16 px end inset when the viewport has room for a gap alone. (#1128)
- **Carousel**: Upgraded SSR slides match a fresh carousel. (#979)
- **Chips**: A focused assist chip outline is on-surface, as in M3, not on-surface-variant. (#1060)
- **Chips**: The disabled input chip avatar paints at 0.38 opacity, not 0.14. (#1053)
- **Chips**: Use M3 dragged icon roles on selected input chips and opposite-state pressed layer colours on filter chips. (#1061)
- **Chips**: Inherit the label-large tracking token (0.1px) on chip labels instead of resetting to the browser button default. (#1055)
- **Chips**: An unselected input chip's trailing icon paints primary while dragged. (#1063)
- **Button**: Interactive components now keep live touch coordinates, active flag, and target on their returned state, clearing on end or destroy. (#761)
- **Navigation drawer**: Modal focus containment walks open shadow roots and slotted tab stops. (#1511)
- **Navigation drawer**: Paint a single 10% pressed state layer while holding a hovered item instead of leaving the 8% hover layer beneath the ripple. (#1083)
- **FAB menu**: Server-rendered open menus with presentation="auto" switch menu and list at 600 px before upgrade. Viewports under 230 px cap the height. (#964)
- **Menu**: Expose a single named menu role; listbox menus remain unchanged. (#1476)
- **Menu**: A start-aligned RTL server menu flips to the opposite side before capping its height, matching the client when the preferred side cannot fit. (#956)
- **Menu**: The baseline submenu chevron now uses `on-surface-variant` instead of `on-surface`. (#1152)
- **Navigation drawer**: Place the 3 px keyboard focus ring 3 px inside each item. (#1080)
- **Text field**: Labels, affixes, icons, corners and pre-upgrade surrogates use logical CSS and :dir(rtl), so fields and selects stay put in RTL. (#972)
- **Scaffold**: Hand-written list-detail reserves its pane layout before upgrade, from compact through 1,200 px, and slot bars keep their own rows. (#966)
- **Text field**: An already-floated label whose RTL comes only from CSS keeps its inline-start edge through upgrade, including on select. (#980)
- **Text field**: Server-rendered outlined fields and selects size the label notch before upgrade, within 0.5 px, resting and floated, LTR and RTL. (#976)
- **Text field**: Settled fields match across creation paths with no leftover upgrade marker and no spurious direction attribute in LTR. (#1066)
- **Time picker**: A focused time input field now draws a 2 px Primary border, keeping the 3 px Secondary focus indicator inside its outer bounds. (#764)
- **Time picker**: Scroll picker inactive rows now reserve 48 px vertical tap targets via hit-area extension without changing visual row pitch. (#822)

## [3.17.4] - 2026-12-07

### Fixed

- **Scaffold**: Removed `var()` in `@container` and CSS `if()` so bundlers parse `scaffold.css` (custom `two-pane-min-width` uses 840 px until upgrade). (#1099)

## [3.17.3] - 2026-12-07

Size: 1,058,322 B packed (+5,811 B since 3.17.2).

### Changed

- **Date picker**: Builds the calendar on first open, with focus and accessible name in that frame. Earlier calendar calls, values and bounds apply. (#995)
- **Text field**: Prepares counter and outline strings on first use and creates the placement observer map when needed. (#1037)
- **Text field**: Prepares the helper ID and supporting row when the field first needs helper text. (#1037)
- **Text field**: Shares the supporting row lifecycle between helper text and the character counter. (#1037)
- **Text field**: Shares slot operations for leading icons, prefixes and suffixes, reducing allocations when they are omitted. (#1037)
- **Text field**: Shares a live helper-text read with the error feature to reduce allocations. (#1037)
- **Date picker**: [@jay23606](https://github.com/jay23606) added coverage that calendar navigation reuses the live announcement node. (#1024)

### Fixed

- **Button**: A selected 40 px Small square toggle rounds from 12 to 20 px, standalone and in a standard group. See #1032. (#1039)
- **Button**: A ripple held on a hovered button paints one 10% pressed layer. The ripple still expands and fades, and hover returns on release. (#1033)
- **Top app bar**: An overlay bar keeps its grid neighbour on the same row through upgrade. In-flow bars still reserve their surface height. (#949)
- **Top app bar**: Reads scroll on the frame after connection, reflects an already scrolled page then, and preserves caller-set scroll state. (#996)
- **Bottom app bar**: Reads scroll on the frame after connection only when auto-hide is on, avoiding a layout flush during creation. (#996)
- **Top app bar**: Default, small, medium and large bars keep actions on one row when titles wrap. Medium and large titles wrap below it. (#949)
- **Bottom app bar**: Its surface and actions stay at the bottom of the positioned container, and its first action stays put in inherited RTL. (#949)
- **Top app bar**: Fixed hosts keep their 64, 112 or 152 px pre-upgrade height. Out-of-flow bars contribute zero height. (#949)
- **Top app bar**: Matching static styles for the part and the undefined host reserve the full in-flow height in scaffold and grid slots. (#949)
- **Scaffold**: With a 700 px cutoff at 760 px, Firefox holds the list at 360 px through upgrade, where it used to shrink from 712 px. (#984)
- **Scaffold**: With a 900 px cutoff, Firefox stays single-pane at 860 px and holds the detail at 851 px at 899 px, where it was 875 px. (#984)
- **Select**: Applies the menu's 20rem cap during measurement and paint, so it opens flush with the field when it flips above. (#1035)
- **Time picker**: Aligns AM/PM with the time fields again, removing a 9 px offset in dial mode and a 13 px offset in input mode. (#1089)

## [3.17.2] - 2026-12-05

Size: 1,052,511 B packed (+4,895 B since 3.17.1).

### Changed

- **Carousel**: Browser bundles omit the server-only preview and initial-size helpers. (#994)

### Fixed

- **FAB menu**: Before upgrade, an open auto FAB menu uses menu or list presentation at the 600 px breakpoint and caps its height below 230 px. (#994)
- **List**: In dense standard and segmented lists, taps inside a row hit that row. Compact rows keep a 48 px target where space permits. (#886)
- **Menu**: Start-aligned RTL server menus flip vertically before capping on the preferred side, matching live placement when full height will not fit. (#994)
- **Progress**: Detached or adopted bars in a page or iframe paint on their first real layout frame. Later resizes still use a 100 ms debounce. (#960)
- **Progress**: An adopted bar paints at its first positive width, even 1 px or 0.5 px. Later resizes still use the existing debounce. (#967)
- **Text field**: Server-rendered and hand-written RTL labels, affixes, icons, outline corners and pre-upgrade surrogates stay in place on upgrade. (#994)
- **Select**: Server-rendered and hand-written RTL labels, affixes, icons, outline corners and pre-upgrade surrogates stay in place on upgrade. (#994)
- **Scaffold**: Hand-written list-detail layouts reserve both pane modes before upgrade, including compact, medium, 840 px and 1,200 px widths. (#950)
- **Scaffold**: List-detail reservation covers fixed pane widths and custom two-pane cutoffs, with progressive support for custom cutoffs. (#971)
- **Scaffold**: List-detail reservation works in Firefox, ignores inter-pane whitespace and includes the height of slotted top and bottom bars. (#950)
- **Slider**: RTL horizontal track, stops, icons, handles and values align before upgrade with either a dir attribute or CSS direction. (#965)
- **Slider**: RTL SSR geometry matches within 0.5 px at first frame and rest in Chromium and WebKit. Keys and pointer still follow reading direction. (#965)
- **Slider**: Discrete server-rendered sliders show the correct tick count and positions before upgrade, without needing a measured width. (#975)
- **Menu**: Open menus draw their items at first paint, even with nested submenu declarations. Nested submenus start closed. (#948)
- **Split button**: Split buttons with nested submenu declarations render on the server. Nested submenus start closed. (#948)
- **Text field**: Outlined SSR notches match resting and floated widths within 0.5 px in LTR and RTL, with continuous outlines and scale-only float. (#994)
- **Select**: Outlined SSR notches match resting and floated widths within 0.5 px in LTR and RTL, with continuous outlines and scale-only float. (#994)
- **Time picker**: Closed dialog pickers take no space before or after upgrade, including with SSR. Inline pickers still reserve their content space. (#994)
- **Time picker**: Inline labels can wrap without moving following content on upgrade. At 240 px, two- and three-line labels used to shift 16 and 32 px. (#973)
- **Time picker**: Wrapped inline labels reserve the same space in LTR and RTL, in 12- and 24-hour format, in Chromium, Firefox and WebKit. (#973)

## [3.17.1] - 2026-12-05

Size: 1,047,616 B packed (+14,535 B since 3.17.0).

### Changed

- **Button**: `progress` is writable, starts undefined, updates when the indicator loads and keeps its last indicator after teardown. (#958)
- **Carousel**: Idle heap falls by 305.02 B per factory and 313.52 B per element in the 200-carousel, three-slide cohort. Limits are unchanged. (#958)
- **Carousel**: Idle listener cleanup reduces per-instance heap and preserves gestures and keyboard behavior. (#893)

### Fixed

- **Button group**: `equal-width` fits the widest label. A wider group or host shares the extra width among buttons. (#855)
- **Button**: State layer, ripple and touch target follow a static button part, even with !important. Absolute, fixed and sticky still work. (#873)
- **Carousel**: Up and Down leave horizontal carousels for the previous or next focusable control. Full-screen carousels keep both keys. (#874)
- **Carousel**: Enter and Space activate the focused full-screen item, as in horizontal carousels. (#881)
- **Carousel**: Drags capture, move and release in same-origin iframes, including when a page factory mounts into the frame. (#958)
- **Carousel**: A page-defined `<m-carousel>` adopted into another document still loses its constructed styles. (#958)
- **Carousel**: Enter and Space click a focused horizontal slide and select it if needed. Nested interactive controls keep native keys. (#876)
- **Carousel**: Windowing preserves the mounted index, accessible name and image loading. `withSlides` stays exported. (#958)
- **Carousel**: Windowing cuts idle heap from 14,789.32 to 14,052.34 B per factory and 16,212.98 to 15,611.44 B per element in the three-slide cohort. (#958)
- **Carousel**: SSR draws opening slides in page direction, estimates fluid sizes and reuses the rendered wrappers when measuring on upgrade. (#935)
- **Checkbox**: Selected boxes, including disabled ones, have no outline. Forced colors keep it. The 3.16 stylesheet restores the 2 px outline. (#958)
- **Checkbox**: A server-rendered mixed checkbox includes `indeterminate` and keeps that state on upgrade. (#958)
- **Navigation drawer**: Dense selectable and linked section labels get a 48 px touch extension, leaving chevron space in LTR and RTL. (#882)
- **Navigation drawer**: Dense section extensions can overlap adjacent rows. Each row keeps the hits on its own painted area. (#882)
- **FAB menu**: SSR paints the FAB icon when closed and settled actions when open. Both fixtures measure 0 px shift in Chromium and WebKit. (#929)
- **FAB menu**: An initially open list stays visible through upgrade, and an initially open FAB menu preserves page focus. (#929)
- **FAB menu**: Auto SSR shows a menu at the default 1024 × 768 viewport. Below 600 px the live component switches to a list. (#929)
- **List**: A one-line segmented row with a checkbox or switch stays at 56 dp. The control keeps its size and the row its 48 px target. (#958)
- **List**: Segmented rows of at least 80 dp top-align text and trailing content at 10 dp. Shorter rows stay centered. (#958)
- **List**: Standard rows leave 16 px between content and each slot in either direction. Segmented rows keep their 12 px gap. (#884)
- **Scaffold**: The opt-in compact list-detail sheet reserves selected panes and insets for hand-written markup before upgrade. (#958)
- **Time picker**: Inline pickers reserve 176 px in 12-hour and 160 px in 24-hour format. Missing or empty labels omit 24 px. (#938)
- **Navigation drawer**: RTL labels follow reading direction from first paint, eliminating shifts of up to 266.80 px in Chromium and WebKit. (#958)
- **Top app bar**: Logical RTL spacing, including in scaffold slots, eliminates shifts of up to 24 px in Chromium and WebKit. (#958)
- **Search**: An open search view announces "No suggestions" when the list is empty and the count when suggestions return. (#894)
- **Search**: Full-screen search announces the current count from inside the dialog, including when an open docked view switches to full screen. (#894)
- **Segmented button**: Changing a declared segment's text, icon or value keeps focus in the group if an enabled segment is available. (#885)
- **Segmented button**: On rebuild or removal, focus picks the first enabled segment at or after its old position, then the nearest enabled one before. (#885)
- **Segmented button**: A declared aria-label names the button and can change or be removed without losing focus. (#883)
- **Segmented button**: Without aria-label, segments are named by text, or by value when icon-only. (#883)
- **Dialog**: Open SSR dialogs show headline, body, actions and scrim, then become native modals without replaying the opening motion. (#932)
- **Progress**: SSR draws tracks, value and linear stop dots for linear and circular, determinate and indeterminate, flat and wavy progress. (#936)
- **Progress**: SSR uses theme colors and both directions, and defaults custom wave geometry until upgrade. The canvas matches the markup box. (#936)
- **Progress**: Linear waves draw without squeezing or phase drift. Detached bars paint at their first real size. Full bars stay inside the box. (#936)
- **Loading indicator**: The first themed loading shape draws on the server in the canvas box, with matching geometry and no shift on upgrade. (#936)
- **Scaffold**: Import `material/components/scaffold/server` for `renderElement` to draw top-level and nested scaffolds. The error names the entry. (#958)
- **Scaffold**: Registered scaffolds use the same root and page rule as `renderScaffold` and render their children normally. (#958)
- **Segmented button**: SSR draws the selected segment and checkmark and keeps their geometry on upgrade. (#958)
- **Text field**: The pre-upgrade sheet preserves WebKit baselines, eliminating 14.5 px shifts or 34.5 px with maxlength or supporting text. (#934)
- **Select**: The pre-upgrade sheet preserves the WebKit baseline. Long labels stay inside; focus outlines and elevation shadows paint outside. (#934)
- **Text field**: Long labels stay within the field; focus outlines and elevation shadows paint outside. (#934)
- **Text field**: SSR includes the character counter with `maxlength`, preventing a 20 px height shift on upgrade. (#958)
- **Time picker**: Dialog AM and PM targets are at least 48 × 48 px in dial and input mode, including compact dialogs with seconds. (#858)
- **Time picker**: Inline AM, PM and mode switch have 48 × 48 px targets in the side column. Period buttons keep their 40 px fill. (#869)
- **Time picker**: Arrows reach allowed minutes and seconds between five-unit marks. A visible ring marks focus; Enter or Space selects. (#889)
- **Time picker**: Tab can enter the dial when limits leave only allowed minutes or seconds between marks. (#889)
- **Time picker**: Scroll fields update `aria-valuemin` and `aria-valuemax` under `minTime` and `maxTime` as other fields or AM/PM change. (#958)
- **Time picker**: Space confirms a scroll field and focuses the next field or OK, matching Enter. (#958)
- **Time picker**: A dial tap selects the number under the pointer. The nearest center wins overlapping 48 px targets; dragging uses angle and ring. (#958)
- **Time picker**: Standard spatial motion is the default; a half-turn overshoots less than 0.5°. Set `fast-spatial` for Expressive motion. (#958)
- **Time picker**: Set `default-spatial` for the previous 450 ms dial spring. (#958)

## [3.17.0] - 2026-12-04

Changes since 3.16.19. See the [migration guide](MIGRATING.md#upgrading-to-3170).

Size: 1,033,081 B packed.

Import `material/compat/3.16.css` and `material/compat/3.16`, then apply `data-material-compat="3.16"` to restore the earlier appearance in a page or section. Direct component imports avoid pulling in unrelated helpers. (#849)

For the manual mount lifecycle deprecated for 4.0 (`mount`, `unmount`, `onMount`, `onUnmount` and `isMounted`), use DOM insertion and removal and explicit setup and cleanup instead. For the [core helpers deprecated for 4.0](changelog/3.17-original.md#deprecated), use the alternatives in their declarations instead. (#849)

Elements batch stylesheet direction reads, and a failed listener leaves other listeners and pending roots running. Interactive roots emit one swipe when a touch crosses the horizontal threshold and continue forwarding native touch moves. (#849)

### Added

- **Carousel**: `no-snap` or `snap="false"` lets slides rest between stops. Omitting both keeps the variant default. (#840)
- **Carousel**: React, Vue, Solid and Svelte expose boolean `snap` and `noSnap` props. (#840)
- **Top app bar**: Medium and large flexible bars fit a two-line title, optional subtitle and image, and collapse to a small row on scroll. (#849)
- **Top app bar**: The factory's `scrollTarget` follows a scrolling element or selector. (#849)
- **Scaffold**: Opt-in layouts arrange bars, rails and panes with SSR, single-pane mode, custom widths and React, Vue, Svelte and Solid adapters. (#849)
- **Scaffold**: Pane state resolves on attach and move. Typed pane-request, pane-change and size-change events report layout changes. (#849)
- **Progress**: Set wave shape with CSS variables. Determinate waves ramp in over the first tenth and out over the last tenth. (#849)
- **Progress**: Tune determinate ramps with `--mtrl-progress-wave-ramp-start` and `--mtrl-progress-wave-ramp-end`. (#849)
- **Progress**: Hide the linear determinate stop with `hide-stop-indicator`, `showStopIndicator` or `setStopIndicator(false)`. (#849)
- **Segmented button**: Opt-in elements, SSR and adapters return. Load `material/styles/segmented-button` alongside the base theme. (#849)
- **Tabs**: Set `scrollable="false"` on `<m-tabs>` or `scrollable={false}` on adapters to evenly divide tab widths. (#849)
- **Time picker**: Expressive `type: "scroll"` snaps time fields in a dialog or with `inline`. The keyboard button toggles typing. (#849)
- **Time picker**: Inline also supports typing. Each inline selection emits input and change; the dial and its typing fields keep their look. (#849)
- **Menu**: Pointer press ripples by default. Factory `ripple: false` or element `no-ripple` keeps the static pressed layer. (#849)

### Changed

- **Carousel**: The engine mounts nearby slides only, announces position and total, and supports looping, wheel and keyboard input. (#849)
- **Carousel**: Use `change` for selection. Native scroll position, scroll events and CSS scroll snapping are unavailable. (#849)
- **Carousel**: Find and print reach mounted slides only. Read slide DOM after the first sized layout; the first frame can still be empty. (#849)
- **Carousel**: `addSlides(slides, index?)` inserts a batch. Edits keep selection by identity or select the slide replacing the removed one. (#849)
- **Carousel**: Catching motion by touch or pen settles at the nearest stop, or at the caught position with `snap: false`. (#849)
- **Carousel**: When a press catches the strip, focus moves from a slide leaving view to the resting slide. (#849)
- **Top app bar**: Standard insets use 48 dp edge targets for bare SVG buttons too. Use `insetLayout: "wide"` or `inset-layout="wide"` for old geometry. (#849)
- **Bottom app bar**: Bare action and FAB buttons use 48 × 48 dp targets and an OnSurface pressed layer. (#849)
- **Card**: Clickable cards ripple by default. Set factory `ripple: false` or element `no-ripple` for the static pressed layer. (#849)
- **Chips**: Set `selectable: false` or `selectable="false"` on input chips to keep their action and removal without toggling selection. (#849)
- **Navigation drawer**: Sections scale open with a round chevron. Pointer presses can toggle headers without a destination. Keyboard uses the chevron. (#849)
- **Navigation drawer**: Selected labels weigh 500. `--mtrl-drawer-section-child-indent` indents children under an iconless section. (#849)
- **Navigation drawer**: The 3.16 appearance restores 700 label weight, 12 px indent and the height-and-fade section reveal. (#849)
- **List**: Segmented rows use 10 dp block padding and unselected Surface. Set `rowSpacing: "lines"` or `row-spacing="lines"` for old spacing. (#849)
- **List**: Set `tone: "surface-container"` or `tone="surface-container"` to restore the previous unselected surface. (#849)
- **Select**: Filled and outlined popups use SurfaceContainer and 4 dp corners. Use `popupSurface: "expressive"` or `popup-surface="expressive"`. (#849)
- **Snackbar**: Close targets are 48 dp by default. Set `compactClose: true` or `compact-close` for 40 dp. (#849)
- **Split button**: Resting inner corners from XS to XL are 4, 4, 4, 8 and 12 dp. The closed chevron uses size-specific offsets mirrored in RTL. (#849)
- **Split button**: Set `chevronAlignment: "center"` or `chevron-alignment="center"` to center. Open adds a selected layer under feedback. (#849)
- **Tabs**: Primary and secondary tabs use Surface and TitleSmall line height. Override `--mtrl-tabs-container-color` to restore the previous fill. (#849)
- **Tabs**: Override `--mtrl-tabs-label-line-height` to restore the previous tab line height. (#849)
- **Time picker**: The dial uses the fast spatial spring. Use `dialSpring: "default-spatial"` or `dial-spring="default-spatial"` for the old motion. (#849)
- **Tooltip**: The gap is 4 dp, with no caret by default. Set `caret: true` or the `caret` attribute for the 16 × 8 dp caret and 8 dp gap. (#849)
- **Switch**: `supportingTextElement` is writable, and switch methods keep its reference current. (#849)

### Deprecated

- **Carousel**: `engine`, `windowedEngine` and `registerCarouselEngine` have no effect. Use the built-in engine instead. (#849)
- **Dialog**: `large` is deprecated. Use `medium` for the same 560 px cap or `fullscreen` for more room instead. (#849)
- **Segmented button**: Segmented button exports are deprecated. Use a connected button group for new designs instead. (#849)

### Fixed

- **Carousel**: Uncontained carousels start with 16 px padding and end flush. Set `padding` for a symmetric inset. (#845)
- **Date picker**: Modal month and year share a menu button. Docked pickers keep separate buttons and 48 px full-width paging targets in LTR and RTL. (#849)
- **Date picker**: Actions, modes and navigation use Material button styling and focus. Month and year choices share focus and press feedback. (#849)
- **Date picker**: Dates and modal years retain selected styling, and held controls use their matching 10% pressed layers. (#849)
- **Time picker**: Cancel and OK use text buttons and the mode switch uses an icon button. Each has a 48 px target on desktop and compact screens. (#849)
- **Time picker**: Arrow, Home and End skip disabled dial values. Tabbing to the dial lands on an available value. (#849)
- **Time picker**: Quick flicks keep gliding when pointer moves are grouped. A pause before release still settles on the nearest value. (#831)
- **Time picker**: In Chrome, flicks keep gliding after lost capture or when the button is already up, using velocity from the last held sample. (#837)
- **Time picker**: Scroll fields share carousel drag release handling. Losing focus or hiding the page ends the drag and ignores later pointer-up. (#837)
- **Navigation rail**: A held destination shows one pressed layer as the ripple expands. (#849)
- **Navigation bar**: In development bundles, a destination with no icon on the next animation frame warns once per connected host. (#849)
- **Navigation rail**: In development bundles, a destination with no icon on the next animation frame warns once per connected host. (#849)
- **Text field**: Filled or outlined error fields use a 10% Error layer on held trailing actions and keep the 8% OnErrorContainer hover layer. (#849)
- **Search**: Long docked and full-screen results scroll by wheel, touch and keyboard. Held suggestions use an OnSurface pressed layer. (#849)
- **Search**: Tabbing out leaves focus outside and closes docked search after its delay. Reopening cancels a pending close. (#849)
- **Search**: Contained docked search includes the header in its 240 dp min and two-thirds viewport max. The 3.16 style bounds only results. (#849)
- **Radios**: Unselected radios use the OnSurface pressed layer. (#849)
- **Select**: Unselected vibrant popup options use an OnTertiaryContainer pressed layer. (#849)
- **Toolbar**: Selected tonal buttons in vibrant floating toolbars pair OnSurface text with SurfaceContainer fill. (#849)
- **Button**: Removing or restoring an icon keeps its position and classes. The icon manager exposes `removeIcon()`. (#849)
- **Button**: Late text matches creation order. Initial labels and disabled state apply once; construction errors preserve their original cause. (#849)
- **Extended FAB**: Late text follows the same order as text supplied at creation. (#849)
- **Extended FAB**: Medium and large icon-to-label gaps are 12 and 16 px. Small and compact stay the same; the 3.16 style restores 16 and 20 px. (#849)
- **FAB**: The large icon box is 36 px; smaller sizes stay the same. The 3.16 appearance restores 32 px. (#849)
- **Extended FAB**: The large icon box is 36 px; smaller sizes stay the same. The 3.16 appearance restores 32 px. (#849)
- **Bottom app bar**: Without a FAB, the trailing inset is 4 px. Bars with a FAB keep 16 px; the 3.16 style restores 16 px without a FAB. (#849)
- **Top app bar**: Adjacent standard actions meet at their target edges. The 3.16 style restores 8 px gaps at wide widths and 4 px at narrow widths. (#849)
- **Chips**: Selected filter and input chips use a pill with no outline. Clearing selection restores 1 px. (#849)
- **Chips**: The 3.16 appearance restores 8 px corners, a matching focus ring and 1 px selected outline. (#849)
- **Button group**: Rapidly pressing a neighbor keeps group width and label padding steady. (#849)
- **Card**: Ripples preserve the last content region's spacing. (#849)
- **Progress**: Linear progress uses its laid-out width and pixel ratio. Rounded waves travel toward logical start, with track-independent amplitude. (#849)
- **Progress**: Value updates respect the animation option and draw once. Canvas colors follow the current theme and document. (#849)
- **Loading indicator**: Canvas colors follow the current theme and document. (#849)
- **Slider**: Discrete ticks stay aligned with the handle at fractional step widths in WebKit. (#849)
- **Menu**: Nested submenus preserve focus outside. Hover transfers keyboard focus to the trigger from the parent surface or focused branch. (#849)
- **Menu**: Dense supporting text is 12/16 px. Override with `--mtrl-menu-supporting-text-size` or `--mtrl-menu-supporting-text-line-height`. (#849)
- **Menu**: The 3.16 appearance restores dense supporting text to 14/20 px. (#849)
- **Menu**: Hover, focus and press keep corners steady. Unselected items use 4 px inner and group-gap corners, 12 px ends; selected use 12 px. (#849)
- **Menu**: The 3.16 appearance restores 12 px corners at group edges and on hover, focus and press. (#849)
- **Menu**: Parents keep 16 px outer corners while submenus open, including the first and last groups. The 3.16 appearance restores 8 px. (#849)
- **Menu**: Selected items and their parent triggers retain press feedback until the menu fades out. (#849)
- **Switch**: The handle remains distinct from the track in forced colors, including pressed, focused and disabled states. (#849)
- **Button**: Button elements place late labels without rebuilding. SSR buttons restore focus on upgrade when focus has stayed there. (#849)
- **Extended FAB**: Element labels can arrive late without rebuilding. (#849)
- **Checkbox**: Element labels can arrive late without rebuilding. (#849)
- **Switch**: Element labels can arrive late without rebuilding. (#849)
- **Tabs**: Server-rendered tabs restore focus on upgrade when it has stayed there. (#849)
- **List**: Server-rendered lists restore focus on upgrade when it has stayed there. (#849)
- **Slider**: Server-rendered sliders restore focus on upgrade when it has stayed there. (#849)
- **Select**: Server-rendered selects restore focus on upgrade when it has stayed there. (#849)
- **Card**: Server-rendered clickable cards restore focus on upgrade when it has stayed there. (#849)
- **Card**: Absent ripple uses its built-in default. Clearing the Vue prop restores it. (#849)
- **Snackbar**: Absent compact-close uses its built-in default. Clearing the Vue prop restores it. (#849)
- **Tooltip**: Absent caret uses its built-in default. Clearing the Vue prop restores it. (#849)
- **Tabs**: Absent scrollable uses its built-in default. Clearing the Vue prop restores it. (#849)

[Unreleased]: https://github.com/floor/material/compare/v3.23.33...HEAD
[3.23.33]: https://github.com/floor/material/compare/v3.23.32...v3.23.33
[3.23.32]: https://github.com/floor/material/compare/v3.23.31...v3.23.32
[3.23.31]: https://github.com/floor/material/compare/v3.23.30...v3.23.31
[3.23.30]: https://github.com/floor/material/compare/v3.23.29...v3.23.30
[3.23.29]: https://github.com/floor/material/compare/v3.23.28...v3.23.29
[3.23.28]: https://github.com/floor/material/compare/v3.23.27...v3.23.28
[3.23.27]: https://github.com/floor/material/compare/v3.23.26...v3.23.27
[3.23.26]: https://github.com/floor/material/compare/v3.23.25...v3.23.26
[3.23.25]: https://github.com/floor/material/compare/v3.23.24...v3.23.25
[3.23.24]: https://github.com/floor/material/compare/v3.23.23...v3.23.24
[3.23.23]: https://github.com/floor/material/compare/v3.23.22...v3.23.23
[3.23.22]: https://github.com/floor/material/compare/v3.23.21...v3.23.22
[3.23.21]: https://github.com/floor/material/compare/v3.23.20...v3.23.21
[3.23.20]: https://github.com/floor/material/compare/v3.23.19...v3.23.20
[3.23.19]: https://github.com/floor/material/compare/v3.23.18...v3.23.19
[3.23.18]: https://github.com/floor/material/compare/v3.23.17...v3.23.18
[3.23.17]: https://github.com/floor/material/compare/v3.23.16...v3.23.17
[3.23.16]: https://github.com/floor/material/compare/v3.23.15...v3.23.16
[3.23.15]: https://github.com/floor/material/compare/v3.23.14...v3.23.15
[3.23.14]: https://github.com/floor/material/compare/v3.23.13...v3.23.14
[3.23.13]: https://github.com/floor/material/compare/v3.23.12...v3.23.13
[3.23.12]: https://github.com/floor/material/compare/v3.23.11...v3.23.12
[3.23.11]: https://github.com/floor/material/compare/v3.23.10...v3.23.11
[3.23.10]: https://github.com/floor/material/compare/v3.23.9...v3.23.10
[3.23.9]: https://github.com/floor/material/compare/v3.23.8...v3.23.9
[3.23.8]: https://github.com/floor/material/compare/v3.23.7...v3.23.8
[3.23.7]: https://github.com/floor/material/compare/v3.23.6...v3.23.7
[3.23.6]: https://github.com/floor/material/compare/v3.23.5...v3.23.6
[3.23.5]: https://github.com/floor/material/compare/v3.23.4...v3.23.5
[3.23.4]: https://github.com/floor/material/compare/v3.23.3...v3.23.4
[3.23.3]: https://github.com/floor/material/compare/v3.23.2...v3.23.3
[3.23.2]: https://github.com/floor/material/compare/v3.23.1...v3.23.2
[3.23.1]: https://github.com/floor/material/compare/v3.23.0...v3.23.1
[3.23.0]: https://github.com/floor/material/compare/v3.22.1...v3.23.0
[3.22.1]: https://github.com/floor/material/compare/v3.22.0...v3.22.1
[3.22.0]: https://github.com/floor/material/compare/v3.21.1...v3.22.0
[3.21.1]: https://github.com/floor/material/compare/v3.21.0...v3.21.1
[3.21.0]: https://github.com/floor/material/compare/v3.20.2...v3.21.0
[3.20.2]: https://github.com/floor/material/compare/v3.20.1...v3.20.2
[3.20.1]: https://github.com/floor/material/compare/v3.20.0...v3.20.1
[3.20.0]: https://github.com/floor/material/compare/v3.19.0...v3.20.0
[3.19.0]: https://github.com/floor/material/compare/v3.18.7...v3.19.0
[3.18.7]: https://github.com/floor/material/compare/v3.18.6...v3.18.7
[3.18.6]: https://github.com/floor/material/compare/v3.18.5...v3.18.6
[3.18.5]: https://github.com/floor/material/compare/v3.18.4...v3.18.5
[3.18.4]: https://github.com/floor/material/compare/v3.18.3...v3.18.4
[3.18.3]: https://github.com/floor/material/compare/v3.18.2...v3.18.3
[3.18.2]: https://github.com/floor/material/compare/v3.18.1...v3.18.2
[3.18.1]: https://github.com/floor/material/compare/v3.18.0...v3.18.1
[3.18.0]: https://github.com/floor/material/compare/v3.17.4...v3.18.0
[3.17.4]: https://github.com/floor/material/compare/v3.17.3...v3.17.4
[3.17.3]: https://github.com/floor/material/compare/v3.17.2...v3.17.3
[3.17.2]: https://github.com/floor/material/compare/v3.17.1...v3.17.2
[3.17.1]: https://github.com/floor/material/compare/v3.17.0...v3.17.1
[3.17.0]: https://github.com/floor/material/compare/v3.16.19...v3.17.0
