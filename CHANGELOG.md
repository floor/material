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

[Original 3.17.0–3.17.2 notes](changelog/3.17-original.md)

Older releases:

[3.16.x](changelog/3.16.md) · [3.15.x](changelog/3.15.md) · [3.14.x](changelog/3.14.md) · [3.13.x](changelog/3.13.md) · [3.12.x](changelog/3.12.md)

[3.11.x](changelog/3.11.md) · [3.10.x](changelog/3.10.md) · [3.9.x](changelog/3.9.md) · [3.8.x](changelog/3.8.md) · [3.7.x](changelog/3.7.md)

[3.6.x](changelog/3.6.md) · [3.5.x](changelog/3.5.md) · [3.4.x](changelog/3.4.md) · [3.3.x](changelog/3.3.md) · [3.2.x](changelog/3.2.md)

[3.1.x](changelog/3.1.md) · [3.0.x](changelog/3.0.md) · [0.10.x](changelog/0.10.md) · [0.9.x](changelog/0.9.md) · [0.8.x](changelog/0.8.md)

## [Unreleased]

## [3.17.3] - 2026-12-07

Size: 1,056,437 B packed (+3,926 B since 3.17.2).

### Changed

- **Date picker** builds its calendar elements on the first open, not at creation. `open()` still renders the calendar, focus, and accessible name synchronously in the same frame, and calendar API calls, value setters, `setMinDate`, and `setMaxDate` before the first open are reflected when it opens.
- **Text field.** The character counter and outline prepare their strings on first use, and the placement observer map is created when placement starts.
- **Text field.** The helper ID and supporting row are prepared when the field first needs helper text.
- **Text field.** Helper text and character counters share the code that creates and releases their supporting row.
- **Text field.** Leading icons, prefixes, and suffixes share their slot implementation, reducing allocations for fields that omit these decorations.
- **Text field.** The helper text and error features share a live internal read with lower allocation overhead.

### Fixed

- **Button**: A selected Small square toggle rounds from 12 to 20 px at 40 px height, both standalone and in a standard group. (#1032, #1039)
- **Button**: Holding a hovered button with a ripple paints a single 10% pressed layer. The ripple still expands and fades, and hover returns on release. (#1033)
- **App bar.** An overlay app bar keeps the next grid item in the same row through upgrade. In-flow bars still reserve space for their surface.
- **App bar.** Creating a bottom app bar or an app bar no longer reads the scroll position during creation. A connected upgrade was flushing layout once per bar. The bottom app bar reads the position only when auto-hide is on, on the frame after it connects. The app bar takes the same first reading on that frame, and a page that is already scrolled still shows the scrolled state then. A scroll state set by the caller is kept.
- **App bar actions before upgrade.** The default, small, medium and large bars keep their actions on the same row when a long title wraps. Wrapped titles in medium and large bars start below the action row. The bottom app bar also keeps its first action in place when it inherits right-to-left direction.
- **Pre-upgrade app bar height in flow.** Keep fixed pre-upgrade `<m-app-bar>` and `<m-top-app-bar>` hosts at their bar height (`64 px`, `112 px`, `152 px`) with `position: absolute` and `contain: layout` instead of collapsing the host to `height: 0`. Out-of-flow overlay bars still contribute `0 px` to layout; a page or container that places the bar in flow by styling both `::part(top-app-bar)` and `:not(:defined)` with `position: static` (including `<m-scaffold>` for `slot="top"` and hand-written auto-sized grid rows) reserves the upgraded bar's full height at first paint with zero shift on upgrade.
- **App bars before upgrade.** The default app bar and top app bar keep their 64 px height before upgrade. The bottom app bar draws its surface and actions at the bottom of its positioned container.
- **Center, medium and large top app bars before upgrade.** Fixed hosts keep their respective 64, 112 and 152 px heights. In-flow bars reserve that height from first paint, and overlay bars take no space in flow.
- **Scaffold**: a custom `two-pane-min-width` now keeps the same one-pane or two-pane layout before upgrade in Firefox. At 760 px with a 700 px minimum the list was 712 px wide before upgrade and 360 px after; both are now 360 px. At 860 px with a 900 px minimum Firefox showed two panes before upgrade and one after; both are now one pane. At 899 px with that minimum and the detail pane active, the pane was 875 px wide before upgrade and 851 px after; both are now 851 px.
- **Select**: The menu carries its 20rem height cap through measurement and paint, so it opens flush with the field when it flips above. (#1035)

### Contributors

- [@jay23606](https://github.com/jay23606) added coverage that the date picker keeps its live announcement node across renders. (#1024)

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

[Unreleased]: https://github.com/floor/material/compare/v3.17.3...HEAD
[3.17.3]: https://github.com/floor/material/compare/v3.17.2...v3.17.3
[3.17.2]: https://github.com/floor/material/compare/v3.17.1...v3.17.2
[3.17.1]: https://github.com/floor/material/compare/v3.17.0...v3.17.1
[3.17.0]: https://github.com/floor/material/compare/v3.16.19...v3.17.0
