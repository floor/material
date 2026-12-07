# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

This changelog starts at 0.8.0, the first release with written notes (September 2026).
Earlier versions are in the [git history](https://github.com/floor/mtrl/commits/main).

Up to 0.10.x the package was published as `mtrl`, from `floor/mtrl`: the sections for `[0.10.6]` and
below are kept as they were published, and the release they announce as 1.0.0 is this one,
`material` 3.0.0. Pull-request numbers in the sections published from `floor/mtrl` are
`floor/mtrl`'s.

`material` 3.0.0 is MIT; `material` 1.x was GPL-3.

## [Unreleased]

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

## [3.17.3-next.0] - 2026-12-06

Size: 1,056,234 B packed (+3,723 B since 3.17.2).

### Changed

- **Date picker** builds its calendar elements on the first open, not at creation. `open()` still renders the calendar, focus, and accessible name synchronously in the same frame, and calendar API calls, value setters, `setMinDate`, and `setMaxDate` before the first open are reflected when it opens.
- **Text field.** The character counter and outline prepare their strings on first use, and the placement observer map is created when placement starts.
- **Text field.** The helper ID and supporting row are prepared when the field first needs helper text.
- **Text field.** Helper text and character counters share the code that creates and releases their supporting row.
- **Text field.** Leading icons, prefixes, and suffixes share their slot implementation, reducing allocations for fields that omit these decorations.
- **Text field.** The helper text and error features share a live internal read with lower allocation overhead.

### Fixed

- **App bar.** An overlay app bar keeps the next grid item in the same row through upgrade. In-flow bars still reserve space for their surface.
- **App bar.** Creating a bottom app bar or an app bar no longer reads the scroll position during creation. A connected upgrade was flushing layout once per bar. The bottom app bar reads the position only when auto-hide is on, on the frame after it connects. The app bar takes the same first reading on that frame, and a page that is already scrolled still shows the scrolled state then. A scroll state set by the caller is kept.
- **App bar actions before upgrade.** The default, small, medium and large bars keep their actions on the same row when a long title wraps. Wrapped titles in medium and large bars start below the action row. The bottom app bar also keeps its first action in place when it inherits right-to-left direction.
- **Pre-upgrade app bar height in flow.** Keep fixed pre-upgrade `<m-app-bar>` and `<m-top-app-bar>` hosts at their bar height (`64 px`, `112 px`, `152 px`) with `position: absolute` and `contain: layout` instead of collapsing the host to `height: 0`. Out-of-flow overlay bars still contribute `0 px` to layout; a page or container that places the bar in flow by styling both `::part(top-app-bar)` and `:not(:defined)` with `position: static` (including `<m-scaffold>` for `slot="top"` and hand-written auto-sized grid rows) reserves the upgraded bar's full height at first paint with zero shift on upgrade.
- **App bars before upgrade.** The default app bar and top app bar keep their 64 px height before upgrade. The bottom app bar draws its surface and actions at the bottom of its positioned container.
- **Center, medium and large top app bars before upgrade.** Fixed hosts keep their respective 64, 112 and 152 px heights. In-flow bars reserve that height from first paint, and overlay bars take no space in flow.
- **Scaffold**: a custom `two-pane-min-width` now keeps the same one-pane or two-pane layout before upgrade in Firefox. At 760 px with a 700 px minimum the list was 712 px wide before upgrade and 360 px after; both are now 360 px. At 860 px with a 900 px minimum Firefox showed two panes before upgrade and one after; both are now one pane. At 899 px with that minimum and the detail pane active, the pane was 875 px wide before upgrade and 851 px after; both are now 851 px.

## [3.17.2] - 2026-12-05

### Changed

- **Carousel client bundle.** Server-only carousel preview and initial-size helpers move behind the SSR bridge so browser bundles no longer carry them.

### Fixed

- **FAB menu server preview across window sizes.** Server-rendered open FAB menus with `presentation="auto"` now switch between the menu and list presentations at 600 px in CSS before upgrade, and short viewports below 230 px cap the preview height to match the upgraded menu and list.
- **List.** Tapping inside a dense row selects that row in both standard and segmented lists. Compact rows keep a 48 px touch target where space permits.
- **RTL server-rendered menu flip.** A start-aligned RTL server-rendered menu now tries flipping to the opposite vertical side before capping its height on the preferred side, matching client placement when the preferred side cannot fit the menu at its natural height.
- **Pre-upgrade layout shift checks.** The scorer now uses movement of a previously visible box's start position. The app bar and top app bar fixtures score zero on the fixed styles. A forced 90 px movement still exceeds the stage threshold and scores 0.0050625 over the full viewport, matching Chromium.
- **Progress.** A progress bar created detached and connected or adopted into a document or iframe in a later task now paints on its first real layout frame instead of waiting for `observeCanvasResize`'s 100 ms debounce. Subsequent resize events keep the 100 ms debounce.
- **Progress indicator.** An adopted bar paints as soon as its first positive width is measured, including at 1 px and 0.5 px. Later resizes still use the existing debounce.
- **RTL text field and select before upgrade.** Text field and select labels, affixes, icons, outline corners, and pre-upgrade surrogates use CSS logical properties and `:dir(rtl)` label pivot so server-rendered and hand-written fields stay in place on upgrade in right-to-left pages.
- Hand-written list-detail scaffolds now reserve their pre-upgrade single-pane and two-pane layout across compact, medium, expanded (840 px), large (1,200 px), `fixed-pane-width`, and `two-pane-min-width` widths using a flex + `@container` baseline (ignoring whitespace between panes and holding in Firefox) with progressive `if()` support for custom cutoffs (#950, #971). Top and bottom slot bars take their own rows in that flex layout, so the frame keeps the upgraded height before script.
- **Slider.** Horizontal sliders now place their track segments, stop indicators, inset icon, handles and value indicators with logical `inset-inline-start`, logical corner radii and `margin-inline-start: -7px` handle centring (no `:dir(rtl)` selector, so both `dir="rtl"` and CSS `direction: rtl` stay centred). Server-rendered sliders in RTL pages now match their upgraded geometry within 0.5 px on first frame and settled in Chromium and WebKit, while keyboard and pointer input continue to follow the reading direction.
- Discrete sliders now render their tick dots in server-rendered markup before upgrade, using a normalised SVG viewBox with `non-scaling-stroke` so tick count and positions match without a measured layout width (#975).
- **Menu and split button.** Open menus draw their items at first paint, including when they declare nested submenus. Split buttons with submenu declarations also render on the server. Nested submenus start closed.
- **Text field and select.** Server-rendered outlined `<m-text-field>` and `<m-select>` controls now size their outline notch before client upgrade via a hidden scaled label copy on `.mtrl-text-field__outline-notch[data-label]::before`, so the notch width matches the upgraded element within 0.5 px (resting and floated, LTR and RTL) while keeping transform-only `scale(0.75)` float motion and continuous resting outlines.
- **Time picker.** A closed dialog time picker takes no space in the page before or after upgrade, including when rendered on the server. Inline pickers still reserve space for their content.
- **Inline time picker labels.** The pre-upgrade reservation follows the label as it wraps. At 240 px, two- and three-line labels used to move following content by 16 and 32 px. All three label lengths now measure 0.00 px in 12-hour and 24-hour format, in LTR and RTL, in Chromium, Firefox, and WebKit.

## [3.17.1] - 2026-12-05

### Changed

- **Button progress.** The button's `progress` property is now a writable data property. It starts as `undefined`, updates when the indicator loads, and retains the last published indicator after teardown.
- **Carousel idle memory.** The carousel's internal motion methods and slide record array use plain properties. In Chromium, both objects went from 0 to 200 fast-property objects out of 200 in factory and custom-element runs.
- **Carousel idle memory.** Stateless slide helpers and the drag-start handler are created once, the window allocates its slide reuse cache when a slide first leaves it, and a finite layout looks up a stop without building a map. Default corner tokens and slide property names stay per carousel. In the gate cohort of 200 carousels with three slides each, two forced collections and no surviving elements, the middle trial saved 305.02 B of live JS heap per factory instance and 313.52 B per custom element. The ceilings are untouched.
- **Carousel.** The carousel groups idle listener cleanup by engine module, reducing the live JavaScript heap per instance while preserving gesture and keyboard behavior.

### Fixed

- **Button group.** With `equal-width`, every button takes the widest label's width instead of the average, so nothing is cut; a width on the group or the custom element's host is shared out above that floor.
- **Button.** The state layer, ripple and extended touch target stay aligned with the button when `::part(button)` is styled with `position: static`, including with `!important`. Author-set absolute, fixed and sticky positioning continues to work.
- **Carousel.** In a horizontal carousel, Up moves focus to the previous focusable element outside the carousel and Down to the next; a full-screen carousel keeps both keys for its items.
- **Carousel.** In a full-screen carousel, Enter and Space activate the focused item, as they do in a horizontal carousel.
- **Carousel.** A drag in a same-origin iframe captures, moves and releases, whether the carousel was created inside the frame or by the page's factory mounted into it. A `<m-carousel>` defined in the page and mounted across documents is not covered: the page document's constructed shadow stylesheet is rejected when the element is adopted, so the carousel renders without its styles.
- **Carousel.** Enter and Space activate a focused horizontal slide like a click, selecting it when needed. Links and buttons inside a slide keep their native keyboard behavior.
- **Carousel.** The windowed engine builds each slide with one renderer and builds its scroller, track and layer directly, instead of a second slides feature on a detached element. `withSlides` stays exported. The index, the accessible name and the image loading are still written at mount, and that markup matches the old maker. On the 200-instance, three-slide cohort the idle heap goes from 14,789.32 B to 14,052.34 B per factory and from 16,212.98 B to 15,611.44 B per element.
- **Carousel** renders its opening slides in declarative shadow DOM. The browser reuses the rendered slide wrappers when it measures the live carousel on upgrade. The server estimates the opening size when the host has a fluid size. The opening slides follow the page’s authored direction before upgrade.
- **Checkbox.** Selected boxes use the filled shape without an outline by default, including when disabled, matching the 0 dp width in Compose [CheckboxTokens.kt:122–135 at `08ec699d`](https://github.com/androidx/androidx/blob/08ec699d5ada44a374a61c892f3701e941916a0f/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/CheckboxTokens.kt#L122-L135). The 3.16 compatibility stylesheet restores the 2 px outline, and forced colours retain the visible outline.
- **Checkbox.** Server-rendered mixed checkboxes include the `indeterminate` attribute, preserving the existing mixed state on upgrade.
- **Navigation drawer.** Dense selectable and linked section labels use a 48 px-tall touch extension with room reserved for the chevron in LTR and RTL. Adjacent rows can still overlap.
- **FAB menu renders before upgrade.** The server draws the FAB and icon when closed, and the settled actions when open. Previously the open fixture had no shadow root and both action labels were undrawn. The open and closed fixtures now measure 0.00 px of movement in Chromium and WebKit. An open list stays visible through upgrade, and an initially open menu preserves the page’s focus. With automatic presentation, the 1024 × 768 server viewport shows a menu preview. At a client width below 600 px, the live component switches to a list.
- **List.** A segmented one-line row with a checkbox or switch stays on the 56 dp floor. The control keeps its drawn size inside the slot, and the row action remains the 48 px target. A segmented row of 80 dp or more top-aligns its text and trailing content 10 dp from the top; a shorter row stays centred. ListTokens.kt:320–321 and ListItem.kt:2027–2054, Compose Material 3 at pin 08ec699d.
- **List.** A standard item leaves 16px between its content and each of the leading and trailing slots, in either direction, as the baseline layout on https://m3.material.io/m3/pages/lists/specs (read 2026-12-04). A segmented item keeps the 12px expressive between-space.
- **Compact scaffold before upgrade.** The opt-in Scaffold stylesheet lets hand-written list-detail scaffolds show the selected pane with the compact insets before their custom element upgrades, keeping following content in place.
- **Inline time picker.** Before its script runs, an inline time picker holds the box it has once upgraded. A 12-hour row holds 176px and a 24-hour row holds 160px, so the content after it stays where it is. A missing or empty label leaves out the 24 px headline row.
- **Right-to-left drawer labels and top app bars.** Drawer labels align to the reading direction from the server paint, and top app bar spacing uses logical margins, including when the bar is slotted into a scaffold. In Chromium and WebKit, up to 266.80 px of drawer label movement and 24.00 px of app bar movement are now 0.00 px at the first frame after upgrade and once settled. The left-to-right fixtures also measure 0.00 px.
- **Search.** An open search view announces "No suggestions" when the list is empty and the count when suggestions return. Full-screen search announces the current count from inside the dialog, including when an open docked view switches to full screen.
- **Segmented button.** Changing a declared segment's text, icon or value keeps focus in the group when an enabled segment is available. If the group rebuilds, including when a segment is removed, focus returns to the first enabled segment at or after the previous position, falling back to the nearest enabled segment before it.
- **Segmented button.** A declared segment's aria-label names its button. Changing or removing the label preserves focus. Without an explicit label, text segments use their text and icon-only segments use their value.
- **Dialog.** An open server-rendered dialog shows its headline, body, actions and scrim before JavaScript loads. It becomes a native modal on upgrade without replaying the opening animation.
- **Server first frame for progress and loading indicators.** `<m-progress>` (linear and circular, determinate and indeterminate, flat and wavy, either direction) and `<m-loading-indicator>` draw their first frame on the server as markup in the same box as the canvas — the track, the active indicator at its value and the linear stop dot, or the loading shape at its first frame — coloured by the theme's custom properties, with the canvas painting the same geometry when the element upgrades and nothing moving; wave tokens set in CSS are not read on the server, so a first frame with custom wave geometry uses the defaults. The linear drawing also stops being squeezed: the host pads 4dp a side and the canvas is width:100% of the content box, so a bitmap sized to the padded box was displayed compressed and the wave's phase drifted along the bar, and a detached factory's first measure read no width at all, leaving the first bitmap blank until the debounced resize; the bitmap is now the canvas's own box and paints at its first real box before that frame's paint. A full bar no longer paints past its box: two `clamp()` bounds were written value-first and at 100% the value sat beyond the max bound, so `clamp()` returned its first argument and the track's start and its trailing cap painted two pixels outside the bar.
- **Server rendering: `renderElement` renders the scaffold.** `renderElement('m-scaffold')` threw "Unknown renderable tag", and a scaffold inside another element's children was written without its declarative root. Once `material/components/scaffold/server` is imported, both render with the same root and page rule as `renderScaffold`, and the scaffold's children are rendered like any other element's. Without the import, the error now names the entry. The SSR entry does not import the scaffold, so its size is unchanged apart from the hand-over.
- **Segmented button.** `renderElement` draws the selected segment and checkmark on the server and preserves their geometry while the element upgrades in the browser.
- **Text field and select.** Hand-written `<m-text-field>` and `<m-select>` hosts styled with the pre-upgrade sheet now keep their baseline on upgrade in WebKit instead of shifting inline siblings by 14.5 px (or 34.5 px with `maxlength` or `supporting-text`). Long labels stay within the field, and focus outlines and elevation shadows paint outside it.
- **Text field.** Server-rendered `<m-text-field>` elements with `maxlength` now include the character counter (for example `3/20` or `0/20`) in the initial HTML, preventing a 20 px height shift when the element upgrades.
- **Time picker dialogs.** AM and PM each reserve a reachable target of at least 48 × 48 px in dial and input mode, including the compact dialog with seconds.
- **Inline time picker.** AM, PM and the mode switch each reserve a 48 × 48 px target in the side column. The period buttons retain their 40 px visual fill.
- **Time picker.** Arrow keys move through allowed minutes and seconds, including values between the five-unit marks. A visible ring shows the focused value, and Enter or Space selects it. Tab can enter the dial when limits leave only allowed values between marks.
- **Time picker.** Scroll fields now set `aria-valuemin` and `aria-valuemax` to the reachable range under `minTime` and `maxTime`, and update them when another field or AM/PM changes.
- **Time picker.** Pressing Space on a scroll field now confirms the field and moves focus to the next field or the OK button, matching Enter.
- **Time picker.** Tapping a dial number selects the number under the pointer. Where the 48 px targets overlap, the nearest centre wins. Dragging the hand still selects by angle and ring.
- **Time picker.** The dial hand defaults to the Standard spatial spring. A half-turn overshoots by less than half a degree. Choose `fast-spatial` for the Expressive fast spring or `default-spatial` for the previous 450 ms spring.

## [3.17.0] - 2026-12-04

Changes since 3.16.19. See the [migration guide](MIGRATING.md#upgrading-to-3170)
for upgrade steps and the [preview history](https://github.com/floor/material/blob/v3.17.0-next.11/CHANGELOG.md)
for changes between individual previews. The [first preview notes](https://github.com/floor/material/blob/v3.17.0-next.1/CHANGELOG.md)
cover the start of the series.

### Added

- **Carousel.** Set `no-snap` or `snap="false"` on `<m-carousel>` to allow releases between slides. The React, Vue, Solid and Svelte adapters accept `snap` and `noSnap` as boolean props. Omitting them keeps the variant’s default.
- **Flexible app bars.** The `medium-flexible` and `large-flexible` layouts fit a two-line title, an optional subtitle and an image. They can collapse to a small row on scroll. Use `scrollTarget` on the factory to follow a scrolling element or selector.
- **Scaffold.** An opt-in layout for arranging bars, rails and panes supports server rendering and the React, Vue, Svelte and Solid adapters. It supports single-pane layouts and custom pane widths, resolves pane state when attached or moved, and exposes typed pane-request, pane-change and size-change events.
- **Progress.** Configure wavy indicator shape with CSS custom properties. Determinate waves ramp in over the first tenth of the value range and out over the last tenth. Adjust the ramp points with `--mtrl-progress-wave-ramp-start` and `--mtrl-progress-wave-ramp-end`. Hide the linear determinate stop indicator with the `hide-stop-indicator` attribute, the element’s `showStopIndicator` property or the factory’s `setStopIndicator(false)` method.
- **Segmented button.** The opt-in entry returns for existing segmented-button designs, with custom elements, server rendering and framework adapters. Load `material/styles/segmented-button` alongside the base theme. Its exports are deprecated. Use a connected button group for new designs.
- **Fixed tabs.** Set `scrollable="false"` on `<m-tabs>` or pass `scrollable={false}` to its framework adapter to divide the available width evenly.
- **3.16 appearance.** Import `material/compat/3.16.css` and `material/compat/3.16`, then use `data-material-compat="3.16"` to restore the earlier appearance in a page or section.
- **Scroll time picker.** `type: "scroll"` (`<m-timepicker type="scroll">`) selects the time in fields that scroll and snap, with the Material 3 Expressive look, in a dialog or, with `inline`, in the page. The keyboard button switches to typing and back. `inline` also places the typing fields, and each choice there commits with `input` and `change`. The dial and its typing fields keep their look.
- **Menus.** Items use a ripple on pointer press. Set `ripple: false` on a factory or add `no-ripple` to an element to keep the static pressed layer.

### Changed

- **Carousel.** The slide engine mounts only nearby slides and announces each slide's position and total. It supports looping, wheel input and keyboard navigation. Use the carousel's `change` event to track selection. Native scroll position, scroll events and CSS scroll snapping are gone. Find in page and printing reach only mounted slides. Read their DOM after the first sized layout; the first animation frame after attaching can still find none. Use `addSlides(slides, index?)` to insert a batch. Insertion and removal keep the current slide by identity when it survives, and removing it selects the slide that takes its place. Catching a moving strip by touch or pen settles it at the nearest stop, or at the caught position with `snap: false`. Focus on a slide that leaves view moves to the rest slide when a press catches the strip.
- **App bars.** Standard top app bar insets use 48 dp edge controls, including buttons with a bare SVG icon. Set `insetLayout: "wide"` or `inset-layout="wide"` for the previous geometry. Bare action and FAB buttons in bottom app bars have a 48 × 48 dp target and an OnSurface pressed layer.
- **Cards.** Clickable cards ripple by default. Use `ripple: false` in the factory or `no-ripple` on the element to keep the static pressed layer.
- **Input chips.** Set `selectable: false` or `selectable="false"` to keep the chip's action and removal button without toggling selection.
- **Navigation drawer.** Section headers have a separate round disclosure control and use a scale reveal. A pointer can also toggle a section whose header has no destination. The chevron remains the keyboard control. Selected destination labels use weight 500. Use `--mtrl-drawer-section-child-indent` to indent children under a section without an icon. The 3.16 appearance restores the 700 label weight, the 12 px indent and the height-and-fade section reveal.
- **Segmented lists.** Rows use 10 dp block padding, and unselected rows use Surface. Set `rowSpacing: "lines"` or `row-spacing="lines"` and `tone: "surface-container"` or `tone="surface-container"` for the previous appearance.
- **Select.** Filled and outlined select popups default to SurfaceContainer and 4 dp corners. Use `popupSurface: "expressive"` or `popup-surface="expressive"` for the expressive surface.
- **Snackbar.** The close control defaults to a 48 dp target. Use `compactClose: true` or `compact-close` for 40 dp.
- **Split button.** Resting inner corners use 4, 4, 4, 8 and 12 dp from XS to XL. The closed chevron uses the size-specific optical offset and mirrors it in RTL. Use `chevronAlignment: "center"` or `chevron-alignment="center"` to centre it. The open trailing control adds a selected layer beneath its interaction feedback.
- **Tabs.** Primary and secondary tabs use Surface and TitleSmall line height. Override `--mtrl-tabs-container-color` and `--mtrl-tabs-label-line-height` to restore the previous appearance.
- **Time picker.** The dial uses the fast spatial spring. Use `dialSpring: "default-spatial"` or `dial-spring="default-spatial"` for the previous motion.
- **Tooltip.** Tooltips use a 4 dp gap and draw no caret by default. Set `caret: true` or add the `caret` attribute for the 16 × 8 dp caret with an 8 dp gap.
- **Switch.** `supportingTextElement` is a writable data property. Switch methods keep the reference current.
- **Component imports.** Direct component imports avoid pulling in unrelated helpers through the core entry points.

### Deprecated

- **Carousel.** The `engine` option and attribute, `windowedEngine` and `registerCarouselEngine` have no effect and are deprecated.
- **Dialog.** The `large` size is deprecated. Use `medium` for the same 560 px cap or `fullscreen` for more room.
- **Manual mount lifecycle.** `mount`, `unmount`, `onMount`, `onUnmount` and `isMounted` are deprecated for removal in 4.0. Use DOM insertion and removal and explicit setup and cleanup.
- **Core helpers.** The declarations for `AnimationFrameManager`, `batchAttributes`, `byString`, `CleanupManager`, `colorToRGBA`, `compose`, `createComponent`, the DOM `createEventManager`, `createStore`, `createSVGElement`, `deriveFiltered`, `getInheritedBackground`, `isObject`, `loggingMiddleware`, `once`, `removeAttributes`, `transform`, `withDebounce`, `withEnhancedEvents`, `withPosition` and `withThrottle` mark them for removal in 4.0 and describe available alternatives.

### Fixed

- **Carousel.** Uncontained carousels use 16 px of leading padding and end flush with the trailing edge by default. Set `padding` explicitly to apply the same inset at both ends.
- **Date picker.** Modal pickers have a combined month and year menu button. Docked pickers have separate buttons and retain 48 px paging targets at full width in LTR and RTL. Actions, mode switches and navigation use Material button styling and focus feedback. Month and year choices share focus and press feedback. Dates and modal years keep their selected styling, and held controls use their matching 10% pressed layers.
- **Time picker.** Cancel and OK use Material text buttons, and the clock and keyboard switch uses a Material icon button. The three controls have 48 px touch targets on desktop and compact screens.
- **Time picker.** Arrow keys, Home and End skip disabled dial values. Tabbing to a dial lands on an available value.
- **Scroll time picker.** A quick flick keeps gliding when the browser groups pointer moves together. Pausing before releasing still settles on the nearest value.
- **Scroll time picker.** A quick flick keeps gliding in Chrome when pointer capture is lost or the browser reports that the button is already up. Scroll fields share the carousel’s drag-release handling and use the velocity from the last held sample. Losing window focus or hiding the page ends the drag, and a later pointer-up event is ignored.
- **Navigation rail.** Holding a destination shows a single pressed layer as the ripple expands. In development application bundles, the navigation bar and rail warn once per connected host if a destination still has no icon on the next animation frame.
- **Text fields.** Holding the trailing action in a filled or outlined error field uses a 10% Error state layer. Hover keeps the 8% OnErrorContainer layer.
- **Search.** Long result lists scroll by wheel, touch and keyboard in docked and fullscreen views. Tabbing out of docked search closes it after the configured delay and leaves focus outside. Expanding it again cancels a pending close. A held suggestion uses the OnSurface pressed layer. The contained docked surface includes the header in its 240 dp minimum and two-thirds viewport-height maximum. The 3.16 appearance restores the previous bounds on the results alone.
- **Press and selection feedback.** Unselected radios use the OnSurface pressed layer, and unselected options in vibrant select popups use OnTertiaryContainer. Selected tonal buttons in vibrant floating toolbars pair OnSurface text with a SurfaceContainer fill.
- **Buttons and icons.** Removing and restoring a button icon keeps its position and configured classes. The icon manager exposes `removeIcon()`. Buttons and extended FABs insert late text in the same order as text supplied at creation. Buttons apply the initial accessible label and disabled state once, preserve the original error if construction fails, and their ripples remove document release listeners once.
- **Extended FAB.** The medium and large sizes now leave 12 px and 16 px between the icon and label, matching Material 3. Small and compact buttons retain their existing spacing. The 3.16 appearance restores the 16 px and 20 px gaps, respectively.
- **FAB and extended FAB.** The large sizes now use a 36 px icon box, matching Material 3. Smaller sizes retain their existing icon dimensions. The 3.16 appearance restores the 32 px icon box.
- **Bottom app bar.** The trailing inset is 4 px when the bar has no floating action button. Bars with a FAB keep their 16 px inset. The 3.16 appearance restores the 16 px inset on bars without a FAB.
- **Top app bar.** Adjacent trailing actions now meet at their target edges in the standard layout. The previous gap was 8 px at wide viewports and 4 px at narrow viewports. The 3.16 appearance restores the 8 px gap on wide screens and the 4 px gap on narrow screens.
- **Chips.** Selected filter and input chips use a full pill shape and a zero-width container outline. Clearing selection restores the 1 px outline. The 3.16 appearance restores the 8 px corners, matching keyboard-focus ring and 1 px selected outline.
- **Button groups and cards.** A rapid press on a neighbouring button keeps the group's width and label padding steady. A card ripple preserves the last content region's spacing.
- **Progress and loading indicators.** Linear progress renders at the laid-out width and device pixel ratio. Wavy indicators use the rounded wave shape and keep the amplitude independent of track thickness. Linear waves travel toward the logical start. Value updates respect the animation option and draw once. Canvas colours follow the current theme and document.
- **Slider.** Discrete ticks stay aligned with the handle in WebKit at fractional step widths.
- **Submenus.** Nested submenus leave focus alone when it has moved elsewhere. Hover transfers visible keyboard focus to the trigger when opening from the parent menu surface or replacing the branch that held focus.
- **Dense menus.** Supporting text now uses a 12 px font size and 16 px line height. Override either with `--mtrl-menu-supporting-text-size` or `--mtrl-menu-supporting-text-line-height`. The 3.16 appearance restores the 14 px font size and 20 px line height.
- **Vertical menus.** Hover, focus and press keep the item's corners steady. Unselected items use 4 px inner corners and 12 px at the ends of the column. Corners beside group gaps are 4 px. Selected items keep 12 px corners. The 3.16 appearance restores 12 px corners at group edges and during hover, focus and press.
- **Menus.** A parent menu keeps its 16 px outer corners while its submenu is open. Grouped menus keep the same outer corners on their first and last groups. The 3.16 appearance restores the 8 px outer corners while the submenu is open.
- **Menus.** A chosen item keeps its press feedback until the menu fades out. Selecting a submenu item also keeps the feedback on its parent triggers during the exit.
- **Switch.** The handle remains distinct from the track in forced colours when pressed, focused or disabled.
- **Custom elements.** Button, extended FAB, checkbox and switch elements place late labels without rebuilding. Server-rendered tabs, lists, sliders, selects, buttons and clickable cards restore the focused control during upgrade when focus has stayed there.
- **Boolean options.** Absent card ripple, snackbar compact close, tooltip caret and tabs scrollability attributes read their built-in defaults. Clearing the corresponding Vue prop restores the default.
- **Direction and touch events.** Elements batch stylesheet direction reads, and a direction listener failure leaves other listeners and pending roots running. An interactive root emits one swipe when a touch first crosses the horizontal threshold and continues forwarding native touch moves.

## [3.17.0-next.11] - 2026-12-03

### Added

- **Menus.** Items use a ripple on pointer press. Set `ripple: false` on a factory or add `no-ripple` to an element to keep the static pressed layer.
- **Scroll time picker.** `type: "scroll"` (`<m-timepicker type="scroll">`) selects the time in fields that scroll and snap, with the Material 3 Expressive look, in a dialog or, with `inline`, in the page. The keyboard button switches to typing and back. `inline` also places the typing fields, and each choice there commits with `input` and `change`. The dial and its typing fields keep their look.

### Fixed

- **Top app bar.** Adjacent trailing actions now meet at their target edges in the standard layout. The previous gap was 8 px at wide viewports and 4 px at narrow viewports. The 3.16 appearance restores the 8 px gap on wide screens and the 4 px gap on narrow screens.
- **Bottom app bar.** The trailing inset is 4 px when the bar has no floating action button. Bars with a FAB keep their 16 px inset. The 3.16 appearance restores the 16 px end inset on bars without a FAB.
- **Chips.** Selected filter and input chips now have a zero-width container outline. Clearing selection restores the 1 px outline. The 3.16 appearance keeps the 1 px outline when selected.
- **Chips.** Selected filter and input chips now use a full pill shape. At the 32 px container height, the corner cap grows from 8 px to 16 px. The 3.16 appearance restores the 8 px corners and their matching keyboard-focus ring.
- **Date picker.** Actions, mode switches and navigation use Material buttons. Month and year choices keep their selection styles and use the shared focus and press feedback.
- **Date picker.** Holding a date, month navigation control, mode toggle or modal year now uses the matching 10% pressed layer. Unselected dates and years use OnSurface, month arrows use OnSurfaceVariant, and selected dates and years use OnPrimary over their selection fill.
- **Extended FAB.** The medium and large sizes now leave 12 px and 16 px between the icon and label, matching Material 3. Small and compact buttons retain their existing spacing. The 3.16 appearance restores the medium 16 px and large 20 px icon-to-label gaps.
- **FAB and extended FAB.** The large sizes now use a 36 px icon box, matching Material 3. Smaller sizes retain their existing icon dimensions. The 3.16 appearance restores the 32 px icon box in both large sizes.
- **Dense menus.** Supporting text now uses a 12 px font size and 16 px line height. Override either with `--mtrl-menu-supporting-text-size` or `--mtrl-menu-supporting-text-line-height`. The 3.16 appearance restores the 14 px font size and 20 px line height.
- **Menus.** A chosen item keeps its press feedback until the menu fades out. Selecting a submenu item also keeps the feedback on its parent triggers during the exit.
- **Vertical menus.** Hover, focus and press keep the item's corners steady. Unselected items use 4 px inner corners and 12 px at the ends of the column. Corners beside group gaps are 4 px. Selected items keep 12 px corners. The 3.16 appearance restores 12 px corners at group edges and during hover, focus and press.
- **Menus.** A parent menu keeps its 16 px outer corners while its submenu is open. Grouped menus keep the same outer corners on their first and last groups. The 3.16 appearance restores the 8 px outer corners while the submenu is open.
- **Navigation rail.** Pressing a destination shows one state layer at the intended opacity as the ripple expands and while the press is held.
- **Search.** The contained docked surface honours the 240 dp minimum and the two-thirds maximum including its header, instead of bounding the results alone. The 3.16 appearance restores the bounds on the results alone.
- **Text fields.** Pressing the trailing action on a filled or outlined error field now paints the Error state layer at 10% opacity. Hover keeps its OnErrorContainer layer at 8%.
- **Scroll time picker.** A quick flick keeps gliding when the browser groups pointer moves together. Pausing before releasing still settles on the nearest value.
- **Time picker.** Cancel and OK use Material text buttons, and the clock and keyboard switch uses a Material icon button. The three controls have 48 px touch targets on desktop and compact screens.

## [3.17.0-next.10] - 2026-12-03

### Added

- **Progress.** Hide the linear determinate stop indicator with the `hide-stop-indicator` attribute on `<m-progress>`. Toggle it at runtime through the element's `showStopIndicator` property or the factory's `setStopIndicator` method.
- **Progress.** The wavy indicator's height follows the value: the wave appears progressively over the first tenth of the range and disappears progressively over the last tenth, instead of popping in at 10% after a fade. Two custom properties, `--mtrl-progress-wave-ramp-start` and `--mtrl-progress-wave-ramp-end` (fractions of the value, default 0.1 and 0.9), move the ramps.
- **Segmented button, opt-in and deprecated from the start.** `createSegmentedButton` and `createSegment` return as an opt-in entry, at `material/components/segmented-button` with `material/styles/segmented-button`. `<m-segmented-button>` and its `<m-segment>` children are at `material/components/segmented-button/element`, with the React, Vue, Svelte and Solid components at their own `segmented-button` subpaths. On the server it renders the host and its light DOM, with no shadow DOM, and it upgrades on the client. Nothing joins the root export, the default stylesheets or the element registry, so a page that does not import it pays nothing. A row of two to five segments selects one or several values, with an icon, a label or both, and a checkmark on the selected segments. It is 40 dp tall with a 1 dp outline, full corners at the outer ends, 12 dp side padding and a 48 dp target, and each density step takes 4 dp from the height. Material 3 Expressive no longer recommends segmented buttons, so every export is deprecated and points to the connected button group, `createButtonGroup({ kind: 'connected' })` or `<m-button-group kind="connected">`. It logs no warning.

### Changed

- **Button factory.** Share text and class updates across the public API, write the initial accessible label and disabled state once, and preserve the original error when construction fails.
- **Carousel.** `createCarousel` and `<m-carousel>` move their slides themselves, as the windowed engine of 3.17.0-next.8 did, and native scrolling is removed. Only the slides near the position are in the page, and a slide's accessible name says its place and the total ("Alpha, 3 of 40"). Find in page and printing reach those slides alone, so a page that needs every slide gives its own list. The scroller has no scroll position, no `scroll` or `scrollend` events and no CSS scroll snapping. `loop` and `wheel` work on every carousel. Migration: `slides.getElements()` returns the slides in the page, and the scroller has no scroll position and fires no scroll events: listen to `change` for where the carousel is. Slides are placed on the first frame after the carousel is in the page and has a size, so code that reads the slides or their images right after adding the carousel reads them a frame later. Adding or removing slides before the current one no longer changes the slide on screen: the current slide stays current wherever it moves, and if it is removed, the slide that takes its place becomes current. Find in page and printing reach the slides in the page alone. Native scrolling is gone, so `engine="native"` gives the same carousel as any other value; the `engine` option and attribute, `windowedEngine` and `registerCarouselEngine` are deprecated and change nothing.
- **Switch supporting text.** The enumerable, configurable `supportingTextElement` getter is now a writable data property. Switch methods keep it current, with the same key order and helper identity.

### Fixed

- **Button ripple.** Remove its document release listeners once when the wave is released, including when the button is destroyed before the wave fades.
- **Carousel.** A tap by a finger or a pen that stops a moving strip leaves it on the nearest slide, with one change at most, or where it stopped with `snap: false`. It no longer goes on to the tapped slide. When a strip that a press of any pointer has stopped comes to rest, a focused slide it has left out of view gives the focus to the slide it rests on, and a screen reader hears that slide's name once; otherwise the focus stays on the slide that was pressed, and the slide the strip rests on is announced. A tap on a strip at rest selects its slide as before, and the focus of someone who did not stop the strip is never moved.
- **Progress.** Linear indicators size their bitmap to the laid-out width at the device pixel ratio, so a bar is no longer shrunk from a fixed 2048 px bitmap and looks blocky on iOS.
- **Radio buttons.** Pressing an unselected radio now paints an OnSurface state layer at 10% opacity in light and dark themes. It previously painted Primary at the same opacity.
- **Search.** Holding a suggestion now paints the OnSurface pressed layer at 10% opacity.
- **Select.** Pressing an unselected option in a vibrant popup now uses the OnTertiaryContainer state layer colour at 10% opacity.
- **Toolbar.** A selected tonal button in a vibrant floating toolbar uses OnSurface text on a SurfaceContainer fill.

## [3.17.0-next.9] - 2026-12-03

### Added

- **Flexible app bars.** Choose `medium-flexible` or `large-flexible` for an app bar that fits a two-line title, optional subtitle and image. Align the text to the start or center. On scroll the flexible bar can collapse to a small row while keeping its navigation and actions available.
- **Wavy progress reads five custom properties for its wave.** `--mtrl-progress-wave-wavelength`, `--mtrl-progress-wave-indeterminate-wavelength` (linear only), `--mtrl-progress-wave-amplitude`, `--mtrl-progress-wave-speed` (wavelengths per second) and `--mtrl-progress-wave-power` (the shape: lower rounds the crests, 1 is a plain sine). Lengths are in px as drawn. When a property is unset, the indicator keeps its default; the circular defaults still scale with its size. The properties are read on the indicator, once it is in a document, and again when the theme changes.

### Changed

- **Standard top app bar insets apply to bare SVG buttons in Chromium.** Leading and trailing buttons with a direct SVG get a 48 px target at a 4 px inset, with the 24 px icon box at 16 px.
- **Bottom app bar.** Bare buttons in the actions and FAB positions now draw a 10% on-surface state layer when pressed and provide a 48 × 48 px hit target.
- **Dialog.** The sizing reference now lists the desktop caps and recommends `fullscreen` for layouts that need more than the 560 px cap shared by `medium` and the deprecated `large` size.
- **Internal imports.** Components now import shared helpers from their defining modules, so loading a component directly no longer pulls in unrelated modules through the core indexes. The private badge attachment helper now lives beside the badge factory.

### Deprecated

- **Manual mount lifecycle.** `mount`, `unmount`, `onMount`, `onUnmount` and `isMounted` are deprecated for removal in 4.0. Use DOM insertion and removal, explicit setup and cleanup, and `element.isConnected` to check attachment. An `onMount` handler runs only if you call `lifecycle.mount()` yourself. `lifecycle.destroy()` still releases the component's resources.
- **Core exports.** `AnimationFrameManager`, `batchAttributes`, `byString`, `CleanupManager`, `colorToRGBA`, `compose`, `createComponent`, the DOM `createEventManager`, `createStore`, `createSVGElement`, `deriveFiltered`, `getInheritedBackground`, `isObject`, `loggingMiddleware`, `once`, `removeAttributes`, `transform`, `withDebounce`, `withEnhancedEvents`, `withPosition`, and `withThrottle` are scheduled for removal in 4.0. Their declarations describe available alternatives.

### Fixed

- **`withText`, `createButton`, and `createExtendedFab` keep eager DOM order and button icon styling on late `setText`.** Calling `setText` after construction now inserts the text span before both any live end-positioned icon and `.mtrl-ripple`, ignores a detached `beforeElement` anchor instead of throwing `NotFoundError`, keeps end icons before `.mtrl-ripple` on late `setIcon`, and keeps the `mtrl-button--icon` modifier synchronized whenever icon and text are both present.
- **`<m-button>`, `<m-extended-fab>`, `<m-checkbox>`, and `<m-switch>` place late labels in place without rebuilding the inner component.** When parser-delivered text or a first `label` attribute or property arrives after connection, each host places its `<slot>` in place (`withText` on button and extended FAB, `withTextLabel` on checkbox and switch), preserves the first component and inner control identity, exposes `part="label"` synchronously, and observes `characterData` edits on slotted hosts so whitespace-only text nodes extended in place render their label.
- **Date picker.** Modal pickers use the official combined month and year menu button (`.mtrl-datepicker__year-menu`), and docked pickers pair the short month and year menu buttons (`.mtrl-datepicker__month-selector`, `.mtrl-datepicker__year-selector`) with month and year paging arrows and a single-column checked list. Pressing an open menu button or pressing Escape inside the month or year list returns directly to the day grid without closing the picker, and choosing a year returns directly to the day grid in the same month.
- **Date picker.** Full-width docked pickers keep 48 px month and year paging targets when wider labels use more space, including in right-to-left layouts.
- **Custom element direction.** Connecting many elements resolves direction from markup immediately and confirms stylesheet direction in a read-before-write batch. Factory components keep their attribute-based direction handling.
- **Progress.** Value updates honour the requested animation setting and avoid a duplicate canvas update.
- **Thick wavy linear progress keeps a 3px wave.** The wave no longer doubles with an 8px track: the crests stay 3px high on a 14px indicator, with the same 40px wavelength (20px indeterminate), matching Jetpack Compose's thick wavy indicator.
- **Wavy progress waves travel toward the start.** The linear wave moves toward the start of the bar: to the left in left-to-right layouts, and to the right in right-to-left layouts, where the bar is mirrored. The circular wave travels counter-clockwise, back toward the start of the arc, while the arc still grows clockwise.
- **Wavy progress draws the M3 wave shape again.** The linear and circular waves are a sine raised to the 0.8 power, giving rounder, fuller crests than a plain sine, as on the M3 site.
- **Slider.** Discrete tick marks stay aligned with the handle in WebKit, including at track widths with fractional spacing between ticks.
- **Progress and loading indicators.** Canvas colours update when an indicator moves between themed sections or documents, and when its own document changes theme, including in a same-origin iframe or popup.
- **Touch swipes.** An interactive root now emits one swipe when a touch first crosses the horizontal threshold. Native touch moves continue to be forwarded throughout the gesture.

## [3.17.0-next.8] - 2026-12-01

### Added

- **Carousel, an optional windowed engine.** `createCarousel({ engine: windowedEngine })`, with `windowedEngine` from `material/components/carousel/windowed-engine`, moves the slides itself and keeps only those near the position in the page, in all five layouts. `loop: true` takes the ends away. `<m-carousel engine="windowed" loop>` uses an engine registered with `registerCarouselEngine` before the markup upgrades. Native scrolling stays the default and behaves as before. With the engine, `slides.getElements()` returns the slides in the page, a slide's accessible name says its place and the total ("Alpha, 3 of 40"), and there is no `scrollLeft`, scroll event or scroll snapping of the browser's to read. Find in page and printing reach the slides in the page alone, so a page that needs all of them keeps native scrolling or gives its own list. A trackpad's swipe is followed pixel by pixel, and then rests on a slide, or where it ends with `snap: false`. A mouse wheel's notches move the strip by their own distance at once, and then it goes on to the next stop; one alone, from rest on a stop, lands on a stop it has passed by less than 30 px. One isolated notch reaches the next stop; several add up their distance. A loop with too few slides to fill the strip keeps its ends, and one with `wheel` keeps the vertical wheel. The sizes are those of the native carousel, and as the guidelines ask multi-browse, hero and full-screen snap and a throw in hero goes one item. The carousel specs and guidelines give no curve, speed or distance for a throw.

### Fixed

- Carousel Home and End keep focus on the destination while it scrolls into view. A long keyboard or programmatic scroll reports its destination once. Tabbing into the carousel brings the focused slide into view. When slides share a scroll stop, an explicit choice stays selected. Scrolling in from another stop selects the last slide at that stop.
- **Chips.** Keep the 26 px leading slot steady and cross-fade the leading icon and check mark in place when selecting or deselecting a chip that already has a leading icon, instead of animating both widths on the overshooting spatial spring and shifting the chip and its neighbours. Chips without a leading icon keep the spatial width growth when gaining or losing a check mark.
- **Chip removal.** Pressing the label of an input chip or a removable filter chip no longer removes it. The separate remove target stays clear of the label, and touch targets on wrapped rows no longer overlap.
- **Radio buttons and checkboxes.** Keep radio dots, checkbox ticks and mixed-state dashes visible in forced colours, including on disabled controls.
- Nested submenus respect focus that has moved elsewhere. Hover transfers visible keyboard focus directly to a trigger when opening from the menu surface or replacing the branch that held focus.
- When hovering opens a submenu while its parent surface has visible keyboard focus, the focus outline moves to the trigger and stays there when the pointer leaves.
- Active submenus in vertical menus use the Material large corner shape, 16 px with the default theme. The corners follow the large shape token in custom themes. The outer corners of a grouped parent menu follow the small corner shape while a submenu is open. The parent returns to its resting shape when the last submenu closes.
- **Scaffold docs.** After a plain append, factory size and visibility reads and pane requests resolve custom widths in the same task. A DOM box read on its own can be stale until the first ResizeObserver callback.
- Tabbing out of docked search from Clear, a trailing action, or Back closes the view after its existing delay. Moving focus between controls inside the search keeps the view open, and closing leaves focus on the destination. An explicit request to expand the docked view cancels a pending close.
- Long search results can be scrolled with a wheel or touch in docked and full-screen views, including on narrow screens. Arrow keys keep the selected result visible in the same list.
- **Switch.** Keep the handle distinct from the track in forced colours, including when pressed, focused or disabled.
- **Text field.** Submit the associated form with Enter in a single-line text field element, respecting the default submit button and cancelled key presses. Readonly and disabled fields no longer throw while mirroring an invalid value.

## [3.17.0-next.7] - 2026-11-30

### Added

- **Scaffold.** A factory scaffold with custom pane widths resolves its layout in the same task as attachment or a move, including before a pane request.
- **Scaffold.** Set `two-pane-min-width` and `fixed-pane-width` for a small frame, or use the single-pane layout with an optional accessible name.

### Changed

- **Split button.** Resting inner corners now follow Material 3 at 4, 4, 4, 8 and 12 px from XS to XL. To keep the previous corners, set `--mtrl-split-button-inner-shape` to 8, 12 or 16 px on the M, L or XL split button respectively. The open trailing half adds the 10% selected layer beneath hover, focus and press.

### Fixed

- **Button group.** A standard button group keeps its width and label padding when you release a button and immediately press its neighbour.
- **Cards.** Clickable cards keep the last region's bottom padding and margin when a ripple follows it.
- **Sheet keyboard focus.** Closed bottom and side sheets stay out of the Tab order, including while they animate out and before server-rendered sheets upgrade. Closing a modal sheet returns focus to its opener, and the next Tab stays on the page.
- **Direction listeners never unwind the pass.** A direction listener that threw used to abort the delivery: the listeners after it were skipped, the root beside it in the same mutation batch kept a stale class, and an exception inside the waiting pass latched its continuation chain for the rest of the page. Each listener now runs isolated — its exception is reported through the platform's uncaught report (`reportError`, or a deferred throw where that reporter is absent) and the delivery continues — and a listener that mounts a waiting root where no mutation record reaches it starts the pass itself. A root is watched before it is read, so a listener that moves it to another unwatched shadow tree is read where it lands.
- **Overlays.** Releasing the same inert hold again leaves other holds in place.
- **Navigation bar and rail.** An `<m-navigation-bar-item>` or `<m-navigation-rail-item>` without an `icon` attribute now warns once per connected browser host in development builds where `process.env.NODE_ENV` is defined and not `"production"`, naming the omitted item by its value or position. `material/ssr` and native browser ESM without a `process` global stay silent, and production application bundles that replace `process.env.NODE_ENV` with `"production"` strip the diagnostic with zero added bytes.
- **Split button and FAB menu.** Navigation, typeahead, Enter and Space work while the menu loads and before it first takes focus. A held key does not choose an item. Escape, Tab, moving focus away or pressing outside discards pending keys.
- **Ripple.** Pressing a rippled control or a navigation bar or rail destination under CSS zoom or a uniform scale transform starts the wave under the pointer.
- **Scaffold.** The element's `panerequest`, `panechange` and `sizechange` events carry typed details in the element and every adapter, instead of `unknown`.
- **Scaffold.** Pane visibility changes report `panechange` at fractional CSS zoom.
- **Select.** Navigation and typeahead entered while the listbox loads take effect in order, with pauses still starting a new search. Enter selects once. Escape or moving focus away cancels the pending selection.
- **Time picker.** Animate the dial hand as it changes angle or ring in the custom element, including after a server-rendered upgrade.
- **Form control focus during upgrade.** A focused server-rendered checkbox, switch, radio or text field keeps focus and its focus indicator when the element is defined. Moving focus elsewhere takes precedence.
- **Elements.** Restore focus when tabs, lists, sliders, selects, buttons, and clickable cards upgrade from declarative shadow DOM. Tabs and lists match the same enabled item by its explicit value.

## [3.17.0-next.6] - 2026-11-30

**Theme.** Keeps named form buttons working and aligns floating surfaces and carousel drags in zoomed containers.

### Fixed

- **Form buttons with method names.** Submit and reset buttons still act on their form when a control's name or ID is `requestSubmit` or `reset`.
- **Shadow root traversal.** Components consistently follow shadow hosts across DOM realms.
- **Menus, tooltips and carousels.** Use the effective CSS zoom across shadow roots and slots in the computed-style fallback. Menus and tooltips follow their anchors, and carousel drags track the pointer.

## [3.17.0-next.5] - 2026-11-30

**Theme.** Carries every fix of 3.16.16 (listed under that version) and the button group fix for zoomed containers.

### Fixed

- **Button group press widths under CSS zoom.** Standard groups now size pressed buttons in local CSS pixels, keeping labels readable inside zoomed containers.
- **Markup options and the HTML policy.** With a policy configured through `configureHTML`, a value given where markup is expected that is not a string — an array, an object, a node — is converted to text once and passed through the policy. `null`, `undefined` and the empty string clear the element and do not reach the policy. A `TrustedHTML` recognised by `trustedTypes.isHTML`, and whatever the policy returns, are written as they are. With no policy set, values are written as before.

### Size

The release base measured **968,688 B** packed (**+4,263 B** since v3.17.0-next.4), **5,505,685 B** unpacked, and **1,340 files**.

## [3.17.0-next.4] - 2026-11-29

This preview adds the opt-in scaffold layout, server rendering, and framework adapters.

### Added

- **Scaffold preview.** Use `createScaffold` from `material/components/scaffold` with `material/styles/scaffold`, or use `<m-scaffold>` with its element and stylesheet entries. It arranges bars, rails, and panes in `list-detail`, `supporting-pane`, and `feed` layouts. The frame’s width controls the layout in CSS. Two panes appear from 840 px when there is room for the flexible pane to keep 320 px. The fixed pane is 360 px, or 412 px from 1,200 px. `show(pane)` offers a cancelable pane request, and the scaffold reports pane and size changes. The element builds and changes layouts under `require-trusted-types-for 'script'`. Set the supporting side with `supporting-position` on the element or `supportingPosition` in the factory.
- **Scaffold server rendering.** Use `renderScaffold` from `material/components/scaffold/server` to serve an inline stylesheet and a declarative shadow root. The element wires the existing tree during upgrade, preserving pane scroll, focused nodes, and typed text.
- **Fixed tabs on the element.** Set `scrollable="false"` on `<m-tabs>` for a single row of evenly sized tabs. The framework adapters accept `scrollable={false}`. Changing the option preserves the selection. The fixed row has no scroll container.

### Changed

- **Scaffold adapters.** Opt-in entries are available for React, Vue, Solid, and Svelte. Import the scaffold server entry in the server process to render its declarative root. `defaultPane` sets the initial pane. Use the live pane prop for later changes.
- **Scaffold frame layout.** Add private hooks for a navigation frame to supply the size class, leading padding, and leading region visibility. Pane fit is based on the space inside the scaffold.
- **Navigation drawer.** Click or tap a section header without a destination to open or close it. The chevron remains the keyboard control. Headers with destinations still navigate or select.
- **Documentation.** Use “Solid” in the README framework table.

### Fixed

- **Solid forms.** Client-mounted controls now reflect their name and external form target as DOM attributes so the browser includes them in form submission.
- **Boolean option defaults.** Card ripple, snackbar compact close, tooltip caret, and tab scrollability return their built-in values when the attribute is absent. Clearing the corresponding Vue prop removes the attribute and restores the default.
- **Search focus.** The expanded search input shows its caret without a rectangular outline. The collapsed bar keeps its keyboard focus ring. In forced colours, an underline marks the focused input in the expanded view.
- **Search.** Keep the docked view aligned with its bar inside a CSS-zoomed container.

### Scaffold preview limits

The navigation part that switches between a bar and a rail, and the scaffold’s final appearance, are planned for later previews. Scaffold names and options may change before 3.17.0. The scaffold is opt-in. For declarative rendering, use its own server entry. A server-rendered app bar inside an app-owned shadow root also needs the element pre-upgrade stylesheet in that root. When a side region leaves too little room for two panes, the scaffold shows the selected pane.

### Size

The normalized package is 964,426 B packed (+17,246 B since v3.17.0-next.3), 5,478,424 B unpacked, and 1,338 files.

## [3.17.0-next.3] - 2026-11-29

This preview carries the 3.16.14 fixes for card action spacing, connected button-group pressed corners, and dense menu padding.

### Fixed

- **FAB menu.** Opening the list with a pointer focuses the FAB in WebKit. Escape then closes the list and keeps focus on the FAB.
- **Text field form restoration.** The text field element passed a password’s value to the browser as form-restoration state. In Chromium, navigating Back could refill the field from that state. This affected 3.0.0 through 3.16.14 and previews 3.0.0-next.0, 3.0.0-next.1, 3.17.0-next.1 and 3.17.0-next.2. Version 1.0.4 was unaffected. Firefox and WebKit did not restore the native text control in the same test, so their results were inconclusive. A field that is or was a password now supplies no form-restoration state. Chromium Back no longer refills it from that state. Upgrade to 3.17.0-next.3, or 3.16.15 for stable.
- **Menu.** A factory menu created with `visible: true` appears beside its opener without moving focus. If the opener is detached, the menu waits for it to connect. Once visible, it participates in the normal menu dismissal and replacement behavior.
- **Navigation rail.** A modal rail declared with `expanded` opens in the top layer when the element first connects, with native modal focus and Escape dismissal.
- **Server rendering.** A destination of a server-rendered navigation bar or navigation rail that has focus when the elements are defined keeps it, with its focus ring, and a scrolled rail stays where it was. Defining an element builds its component again, so the focused control used to be replaced and focus fell to the page. The destination is found again by its own value, never by position; when anything else has taken focus in between, focus is left alone. Other elements, and text typed or boxes checked before the script arrives, are not covered by this change. A menu that is already open and anchored to a control inside an element that is then defined still closes.

## [3.17.0-next.2] - 2026-11-29

This preview lowers carousel scroll allocations, adds element-targeted app bar scrolling, and offers an opt-in switch for the 3.16 appearance.

### Added

- **`ripple` on a card, and `no-ripple` on `<m-card>`.** `createCard({ clickable: true, ripple: false })` and `<m-card clickable no-ripple>` keep a clickable card's static pressed state layer, with no wave. The option has no effect on a card that is not clickable.
- **`carousel.addSlides(slides, index?)`.** Adds several slides to a carousel with one relabelling and one layout, where `addSlide` does both for each slide. Without an index the slides go at the end; with one, they are inserted there in order.
- **`removeIcon()` on the icon manager `withIcon` builds.** The manager a component gets from `withIcon` can remove its icon element. The next `setIcon` builds it again with the configured size and position classes, at the configured position. The type is `RemovableIconManager`. `IconManager` keeps its three methods, so a manager written against it still compiles.
- **Compatibility.** Import `material/compat/3.16.css` and `material/compat/3.16`, then set `data-material-compat="3.16"` on a page or section. The switch restores wider app bar insets and 40 dp controls, static presses on clickable cards, bold selected drawer labels, 12 dp drawer section indents and height-and-fade motion, segmented list row spacing and surface tone, expressive select popups, compact snackbar close targets, centered split-button chevrons, transparent tabs and their earlier label line height, the time picker’s default spatial spring, and tooltip carets with the previous gap. Explicit component options take precedence. **Limit.** A drawer section header stays a label with a separate chevron button: the former header click, hover and tab stop are not restored. An app that needs the original section interaction keeps `material@3.16.13`.
- **`scrollTarget` on `createAppBar()`.** The bar follows the scrolling of an element in place of the window's, as `<m-app-bar scroll-target>` does: its scrolled state, the compression of a medium or large bar and `scrollThreshold` read that element's `scrollTop`. The option takes the element, which is followed wherever it is, a shadow tree included; or a selector (`"#list"`), which names the first element that matches it in the bar's document, read when the bar is created and on every scroll: it finds an element rendered after the bar and one that replaces the first. With `scrollable: false` the option is ignored. `createTopAppBar()`, the deprecated name of the same factory, takes it too.

### Changed

- **App bar.** Small edge icon buttons are 48 dp with a 4 dp edge inset. Medium and large titles start 16 dp from the leading edge. Migration: Set `insetLayout: "wide"` on the app bar factory or `inset-layout="wide"` on the element to keep the 3.16 insets and 40 dp controls.
- **A clickable card ripples.** A card created with `clickable: true` (or `<m-card clickable>`) now shows its press as a ripple: a wave from the pointer in the card's content colour at 0.10, the pressed state Material describes and Compose draws for a clickable card. The card was documented as "a button … with the ripple" and composed one, but never switched it on, so a press showed the static 0.10 state layer instead. To keep that look, pass `ripple: false` (or `no-ripple` on the element). A press on a child action of a card with `promoteChildActions`, and any press on a disabled card, starts no card wave.
- **Carousel scrolling allocates far less.** Each scroll event built a placement object and a keyline for every slide, a text key for every slide, and rewrote four styles of a slide when any of them changed. A scroll now places slides into one reused object, compares what a slide was told as numbers, and writes only the style whose value changed. On a carousel of 30 slides a scroll event allocates about 3.8 KB where it allocated about 14.4 KB. What remains is the style text of the slides that move. The layout is unchanged: the same positions, sizes and fades, in every variant and both directions. One thing differs for a page that writes its own values over the styles the carousel sets on a slide: they are put right when the slide comes back into view, and a write stays until the slide returns to view or the carousel is laid out again, for example on a resize, where each scroll event that moved the slide used to correct it.
- **Dialog.** The `large` size is deprecated and is planned for removal in 4.0. Migration: Use `medium` for a basic dialog with the same 560 px width cap.
- **Navigation drawer.** Set `--mtrl-drawer-section-child-indent` to indent children under a section title without an icon. A 12 px indent matches the Material 3 website, and the default keeps children aligned with top-level rows.
- **Input chips.** Use `selectable: false` or `selectable="false"` to keep the chip’s action and removal button without toggling a selection.
- **Lists.** A segmented list's rows have 10 dp of their own top and bottom space whatever their lines, where a one- and two-line row took 8 dp and a three-line row 12 dp. A list that keeps the earlier space sets `rowSpacing: 'lines'` on the factory or `row-spacing="lines"` on `<m-list>`.
- **Lists.** A segmented list's unselected rows paint surface, as `md.comp.list.list-item.segmented.container.color` and `ItemSegmentedContainerColor` name, where they painted surface-container. A list that keeps the earlier tone sets `tone: 'surface-container'` on the factory or `tone="surface-container"` on `<m-list>`. The rows' custom property still overrides both.
- **Navigation drawer.** Selected destination labels use the LabelLarge weight of 500. Migration: Set `--mtrl-drawer-selected-label-weight: 700` to restore bold selected labels.
- **Select popup surface.** Filled and outlined selects now use SurfaceContainer with 4 dp corners. Set `popupSurface: "expressive"` or `popup-surface="expressive"` to keep the previous SurfaceContainerLow surface with 16 dp corners.
- **Snackbar close target and insets.** The default close target is 48 dp with 12 dp on either side of its 24 dp glyph. Use `compactClose: true` or the `compact-close` attribute for the previous 40 dp target.
- **Split button.** The closed chevron uses the Material 3 optical offset at each size and mirrors it in RTL. Migration: Set `chevronAlignment: "center"` on the split button factory or `chevron-alignment="center"` on the element to keep the 3.16 alignment.
- **Tabs.** Primary and secondary tabs use Surface for the container and the TitleSmall label line height. Migration: Set `--mtrl-tabs-container-color: transparent` and `--mtrl-tabs-label-line-height: 1.2` on the tab group to keep the previous appearance.
- Use the fast spatial spring for the time picker dial. Set `dialSpring: "default-spatial"` or `dial-spring="default-spatial"` to keep the previous motion.
- **Align tooltip caret and spacing defaults.** Tooltips default to a 4 dp gap without a caret. Set `caret: true` or add the `caret` attribute to use the 16 × 8 dp caret with an 8 dp surface gap.

### Fixed

- **Button icon after a removal.** `button.setIcon('')` followed by `setIcon(svg)` brings the icon back as it was created: it lost its base class, its size class and its position class and was put back first whatever its position, and on a button created without an icon `getIcon()` kept returning the first icon after a replacement. `button.icon.setIcon()` after a removal wrote to an element that was no longer in the button; both entry points now act on the same element, and an empty string removes the icon through either. The core icon manager gains `removeIcon()`; its `setIcon('')` still changes nothing, so the FAB, the extended FAB and the icon button behave as before.
- **Carousel configuration.** `CarouselConfig` now carries the base options every component takes (`parent`, `id`, `style`, `data`, `tabIndex`, the ARIA options; `class` stays a string): they already reached the root at runtime and were hidden from TypeScript. `setComponentDefaults("carousel", …)` is typed. `carousel.addClass("")` and `carousel.addClass("a b")` no longer throw. The accessible name is written once, and the example in the documentation reads the `change` payload's `value`.
- **Carousel slides added and removed.** Adding a slide to a mounted carousel no longer removes and recreates the snap point of every slide: the carousel keeps the ones it has and adds one. Removing the last slide no longer leaves a snap point and the track's length behind. `addSlides(slides, index?)` adds several slides with one relabelling and one layout, where `addSlide` does both for each slide.

### Size
The normalized preview measurement was **944,252 B** packed (**+14,620 B** since v3.17.0-next.1),
**5,388,836 B** unpacked and **1,313 files**.
The root JavaScript bundle was **140,234 B** gzip.

## [3.17.0-next.1] - 2026-11-28

The navigation drawer preview adds selectable sections and a dedicated chevron control for expanding and collapsing them.

### Changed

- **Navigation drawer.** A section header is now a label, and its chevron is a round icon button as tall as the row, ending on the active indicator's end, with its own state layer, focus ring, ripple, a touch target at least 48 dp wide and its own tab stop. Only the chevron opens and closes the section: the header takes no hover layer or tab stop. A collapsed section that holds the active destination carries the active indicator on its header. A section with `selectable: true` or an `href` (the `selectable` or `href` attribute on a parent item) is a destination of its own, with its chevron beside it. Sections open and close with the menu's scale reveal, retuned with `--mtrl-drawer-section-motion-duration`, `--mtrl-drawer-section-motion-easing` and `--mtrl-drawer-section-reveal-scale`, and rows under a header without an icon line up with the top-level rows.

### Size

The normalized preview measurement was **929,632 B** packed (**+2,708 B** since v3.16.12),
**5,308,478 B** unpacked and **1,304 files**. The root JavaScript bundle was **137,939 B** gzip.

## [3.16.19] - 2026-12-02

### Fixed

- Carousel Home and End keep focus on the destination while it scrolls into view. A long keyboard or programmatic scroll reports its destination once. Tabbing into the carousel brings the focused slide into view. When slides share a scroll stop, an explicit choice stays selected. Scrolling in from another stop selects the last slide at that stop.
- **Chips.** Keep the 26 px leading slot steady and cross-fade the leading icon and check mark in place when selecting or deselecting a chip that already has a leading icon, instead of animating both widths on the overshooting spatial spring and shifting the chip and its neighbours. Chips without a leading icon keep the spatial width growth when gaining or losing a check mark.
- **Chip removal.** Pressing the label of an input chip or a removable filter chip no longer removes it. The separate remove target stays clear of the label, and touch targets on wrapped rows no longer overlap.
- **Sheet keyboard focus.** Closed bottom and side sheets stay out of the Tab order, including while they animate out and before server-rendered sheets upgrade. Closing a modal sheet returns focus to its opener, and the next Tab stays on the page.
- **Buttons.** Filled and elevated controls keep a visible edge in forced colours, including split buttons, button groups and floating action buttons.
- **Radio buttons and checkboxes.** Keep radio dots, checkbox ticks and mixed-state dashes visible in forced colours, including on disabled controls.
- Active submenus in vertical menus use the Material large corner shape, 16 px with the default theme. The corners follow the large shape token in custom themes. The outer corners of a grouped parent menu follow the small corner shape while a submenu is open. The parent returns to its resting shape when the last submenu closes.
- **Split button and FAB menu.** Navigation, typeahead, Enter and Space work while the menu loads and before it first takes focus. A held key does not choose an item. Escape, Tab, moving focus away or pressing outside discards pending keys.
- **Ripple.** Pressing a rippled control or a navigation bar or rail destination under CSS zoom or a uniform scale transform starts the wave under the pointer.
- **Text field.** Submit the associated form with Enter in a single-line text field element, respecting the default submit button and cancelled key presses. Readonly and disabled fields no longer throw while mirroring an invalid value.
- **Time picker.** Animate the dial hand as it changes angle or ring in the custom element, including after a server-rendered upgrade.

## [3.16.18] - 2026-12-01

### Fixed

- **Select.** Navigation and typeahead entered while the listbox loads take effect in order, with pauses still starting a new search. Enter selects once. Escape or moving focus away cancels the pending selection.
- **Form control focus during upgrade.** A focused server-rendered checkbox, switch, radio or text field keeps focus and its focus indicator when the element is defined. Moving focus elsewhere takes precedence.

## [3.16.17] - 2026-11-30

**Theme.** Keeps search, button groups and named form buttons working, and aligns zoomed search views.

### Fixed

- **Button group press widths under CSS zoom.** Standard groups now size pressed buttons in local CSS pixels, keeping labels readable inside zoomed containers.
- **Form buttons with method names.** Submit and reset buttons still act on their form when a control's name or ID is `requestSubmit` or `reset`.
- **Search focus.** The expanded search input shows its caret without a rectangular outline. The collapsed bar keeps its keyboard focus ring. In forced colours, an underline marks the focused input in the expanded view.
- **Search.** Keep the docked view aligned with its bar inside a CSS-zoomed container.
- **Shadow root traversal.** Components consistently follow shadow hosts across DOM realms.
- **Menus, tooltips and carousels.** Use the effective CSS zoom across shadow roots and slots in the computed-style fallback. Menus and tooltips follow their anchors, and carousel drags track the pointer.

## [3.16.16] - 2026-11-30

**Theme.** Preserves form edits and submissions, restores visible edges in forced colours, and corrects component layout.

### Fixed

- **Solid forms.** Since material 3.0.0, named controls mounted by the Solid adapter could be left out of `FormData`. Controls outside their form could also lose their form association. The adapter now reflects both values as DOM attributes. On older versions, use a spread such as `<Switch {...{ "attr:name": "notifications" }} label="Notifications" />`. Pass `"attr:form": "preferences"` the same way for an external form target.
- **HTML policy for markup values.** Factories now convert arrays, objects, and nodes used as markup to text once and pass that text through the policy set with `configureHTML`. `null`, `undefined`, and the empty string clear the markup. In 3.0.0 to 3.16.15 such a value was written without the policy. Apps that set configureHTML and pass values they have not checked to the factories from plain JavaScript should update; until then, check that the value is a string. Elements, adapter attributes and renderElement were not affected.
- **Checked state at upgrade.** Server-rendered checkboxes, switches and radio groups keep changes made before their element code loads.
- **Text at upgrade.** Server-rendered text fields keep eligible pre-upgrade edits, selection ranges and textarea scroll. A field that keeps an edit still submits its live value and supplies no browser form-restoration state for the rest of that element's life.
- **Toolbar.** Collapsed docked toolbars hide button labels in Firefox and Safari, including in a slotted shadow root. The buttons keep their accessible names and 48 px minimum targets. In Chromium, an expanded inner toolbar keeps its labels when the outer toolbar collapses.
- **Forced colours.** Modal sheets, floating pickers, search bars and docked results, tooltips, FAB list controls, and elevated and filled cards keep a visible edge when the system suppresses shadows.
- **Navigation drawer.** The headline and section label keep their height when destinations overflow. The drawer scrolls to reach the destinations.
- **Card actions.** Stacked factory actions keep 16 px inline insets and 8 px gaps. Wrapped rows keep that inset on each line and an 8 px gap between lines. A single RTL action now has the same 16 px start inset, or the same centered insets, as in LTR.
- **Fixed tabs.** A fixed row divides the available width evenly, so five tabs in 320 px are each 64 px and all remain reachable. Scrollable rows retain the 90 dp minimum.
- **Autocomplete preference.** A text field with `autocomplete="off"` supplies no browser form-restoration state. It keeps eligible pre-upgrade edits and continues to submit its live value.
- **Form controls on reconnect.** Edited values and checked states survive detaching and reconnecting after a microtask, including values set through properties. Password fields keep their live values with empty browser form-restoration state.

### Size

The release base measured **936,797 B** packed (**+4,059 B** since v3.16.15), **5,341,227 B** unpacked, and **1,308 files**.

## [3.16.15] - 2026-11-29

### Fixed

- **FAB menu.** Opening the list with a pointer focuses the FAB in WebKit. Escape then closes the list and keeps focus on the FAB.
- **Text field form restoration.** The text field element passed a password’s value to the browser as form-restoration state. In Chromium, navigating Back could refill the field from that state. This affected 3.0.0 through 3.16.14 and previews 3.0.0-next.0, 3.0.0-next.1, 3.17.0-next.1 and 3.17.0-next.2. Version 1.0.4 was unaffected. Firefox and WebKit did not restore the native text control in the same test, so their results were inconclusive. A field that is or was a password now supplies no form-restoration state. Chromium Back no longer refills it from that state. Upgrade to 3.16.15.
- **Menu.** A factory menu created with `visible: true` appears beside its opener without moving focus. If the opener is detached, the menu waits for it to connect. Once visible, it participates in the normal menu dismissal and replacement behavior.
- **Navigation rail.** A modal rail declared with `expanded` opens in the top layer when the element first connects, with native modal focus and Escape dismissal.
- **Server rendering.** A destination of a server-rendered navigation bar or navigation rail that has focus when the elements are defined keeps it, with its focus ring, and a scrolled rail stays where it was. Defining an element builds its component again, so the focused control used to be replaced and focus fell to the page. The destination is found again by its own value, never by position; when anything else has taken focus in between, focus is left alone. Other elements, and text typed or boxes checked before the script arrives, are not covered by this change. A menu that is already open and anchored to a control inside an element that is then defined still closes.

## [3.16.14] - 2026-11-29

Restores spacing between card actions, corrects pressed corners in connected button groups, and preserves inline padding in dense menus.

### Fixed

- **Card actions spacing.** Two actions in `<m-card>`'s actions slot had no gap: the row spaced its children with margins, and the slot, `display: contents`, took the margins and passed nothing on. A row whose only child is a slot now carries the spacing itself — an 8 dp column gap and 16 dp inline padding, the card's own left/right padding (m3.material.io/components/cards/specs, "Measurements") — so the element and the framework wrappers' `display: contents` span match the factory's 8 dp between actions and 16 dp to the edge. The factory's own rules and geometry are unchanged. An app that added its own margin to slotted actions now gets that margin in addition to the row's 8 dp gap.
- **Button groups.** A connected group's pressed inner corner follows its size: 4dp at extra-small, small and medium, 12dp at large and 16dp at extra-large (https://m3.material.io/components/button-groups/specs, read 2026-11-29).
- **Dense menu padding.** A dense vertical menu keeps the 4 dp inline container padding it shares with the vertical menu, so its items and labels sit 4 dp further in (label 12 to 16 dp), and the dense menu's ending padding is logical: in RTL the item leads with 12 dp instead of 32 dp and the trailing 32 dp (36 dp on a submenu item) moves to the ending side, so the label stays clear of the submenu arrow. Dense grouped and baseline dense do not move in LTR; in RTL their labels go from 36 dp to 16 dp and from 32 dp to 12 dp. The default vertical menu does not move. Density on the web reduces the top and bottom padding only (m3.material.io/components/menus/guidelines, "Density").

### Size

The normalized release measurement was **930,357 B** packed (**+442 B** since v3.16.13),
**5,306,038 B** unpacked and **1,304 files**.
The root JavaScript bundle was **138,515 B** gzip.

## [3.16.13] - 2026-11-29

Fixes the 3.16.12 component-mounting regression, improves carousel and ripple performance, and corrects component layout and interaction.

### Changed

- **Carousel scrolling and dragging.** A scroll event reads the carousel's computed direction once, before it writes anything: it read it again after writing each slide's styles, which forced a style recalculation on every scroll event. A drag reads the page zoom where it starts, not on every move.
- **Ripple at creation.** Creating many components with a ripple (buttons, icon buttons, FABs, chips and the others) under a connected parent no longer forces a style recalculation for each one. The ripple checks whether its element is `static`, to make it `relative`; that read happened inside each creation, between two writes. The elements created in one task are now checked together at its end, before the first paint, every read before any write. The layout is unchanged, and an element moved to another parent in the task that created it is now checked where it ends up. The ripple's look, its options and `withRipple()` are unchanged.

### Fixed

- **Bottom sheet.** Sheets without a drag handle give the headline or first content 24 px of space below the top edge.
- **Button, after `destroy()` and between overlapping calls.** A destroyed toggle button no longer toggles when its retained element is clicked. `setLoading(true, text)` followed at once by `setLoading(false)` leaves the button enabled, without the indicator and with its original text: the first call used to finish after the second and leave the indicator and the loading text on an enabled button. `showProgress()` followed at once by `hideProgress()` shows nothing, and an indicator that finishes loading after `destroy()` is disposed of and no longer attaches to the destroyed button. `setLoading` and `hideProgress` called after `destroy()` change nothing on the retained element, and `destroy()` takes the progress class off it. The loading text now appears when `setLoading` is called, not once the indicator has loaded.
- **Buttons.** Small buttons and their groups reach a visible height of 28 px at density −3 and keep a 48 px hit target. A small square toggle uses the 12 dp CornerMedium token when selected.
- **Card.** A static card exposes an article role when its headline or ARIA label gives it a name.
- **Carousel keys inside a control.** A text input, a textarea, editable content, a select, a range input, a radio button or a media player with controls inside a slide keeps the arrow keys, Home and End: the carousel took them for navigation, cancelled the event and selected another slide, so the caret or the value did not move. A key that a control in the slide has already handled and cancelled is left alone too. A control inside another element's open shadow tree is recognised; one inside a closed shadow tree is not, because the carousel sees its host only. Navigation from the slide itself, and from a button or a checkbox inside it, is unchanged.
- **Chips.** The full 48 px remove and trailing-action targets work in right-to-left layouts in Safari.
- **`debounce` and `throttle` (`material/core/utils`).** `debounce` now waits for a quiet interval after the last call of a burst: it fired one `wait` after the first call, so two calls 80 ms apart with a 100 ms wait ran the callback at 100 ms where the documented behaviour is 180 ms, and a steady burst fired again and again. `maxWait` now bounds a burst as documented. The trailing call of `throttle` carries the arguments of the last call in its window, not of the call that started the timer. `leading`, `cancel` and the signatures are unchanged.
- **Dialog.** Full-screen dialogs fill compact windows and use OnSurface for the close icon.
- **Dialog.** The size documentation gives the 360 px cap for `small` and the 560 px cap for `medium` and `large`.
- **Direction tracking.** Fixes a regression introduced in 3.16.12. A page with certain named forms, images or embeds could throw when creating a component before attaching it or mounting it in a shadow tree. Direction tracking keeps its state separate from the page’s named elements, which also fixes an older bug where such an element could prevent components from following changes to `dir`.
- **Lists.** A list fills the width it is given: inside a flex row it used to lay out at its content width (135 px of a 360 px host), and it now takes the row's width, standard and segmented alike. Block hosts are unchanged.
- **Navigation bar.** The selected horizontal label uses OnSecondaryContainer, matching its icon inside the active indicator.
- **Navigation drawer.** The standard drawer’s selected pill has its full 336 px width and keeps the sheet’s edge border.
- **Navigation rail.** The expanded modal rail uses CornerLarge on all four corners.
- **`withPosition` (`material/core/compose`).** `setPosition()` now replaces the position: it removed the class of the first position on every call and `getPosition()` always returned that first position, so setting top, then left, then right left both `--left` and `--right` on the element. A position given as an enum key (`"END"`) is read by `setPosition()` as it is at creation.
- **Linear progress buffer.** The buffer was painted in the primary-container role over a secondary-container track, and the two roles sit at the same lightness: the band measured 1.00:1 in light and dark and could not be seen. It now reads as the on-surface role at 17% over the track, and holds the 3:1 floor from the active indicator in all six theme/scheme combinations — 3.56:1 baseline light, 3.59:1 baseline dark, 3.04:1 sunset light (the floor), 3.68:1 sunset dark, 10.24:1 monochrome light, 6.19:1 monochrome dark — and at least 1.38:1 from the track. The 4 dp gap, the stop indicator, the flat and the wavy shapes keep their geometry, and the buffer stays a straight bar in the wavy shape.
- **Select option sizing and field colours.** Inline and top-layer options share the 48 dp minimum. The focused arrow uses OnSurfaceVariant, or Error for an invalid field, and the outlined label keeps OnSurfaceVariant on hover.
- **Side sheet headline colour.** Standard and modal side sheet headlines use OnSurfaceVariant in light and dark.
- **Split button.** An explicitly denser layout reduces the visible height while keeping the 48 dp hit target. The extra-small and small controls now accept hits equally far above and below their centre.
- **Disabled switch track colour.** The disabled unselected track uses SurfaceContainerHighest at 0.12 opacity.
- **Theme changes after a back/forward restore.** `onThemeChange` keeps working on a page restored from the back/forward cache: a `pagehide` listener disconnected the theme observer and dropped every callback, so a restored page no longer repainted its canvases (progress, loading indicator) on a theme change. That listener was registered when `material/core/utils` was imported; importing the module now does nothing. The `onThemeChange` option of `getThemeColor` is deprecated, because the subscription it makes cannot be removed: call `onThemeChange(callback)` and keep the function it returns. The option still works.
- **Time picker.** Dial options announce the hour or minute using Material Design’s names. The AM/PM focus ring draws outside the focused option.
- **Show one tooltip at a time.** A newly shown tooltip replaces the previous tooltip immediately, including when focus stays on one trigger while the pointer enters another.
- **Tooltip placement under CSS zoom.** Tooltips follow the zoom of their anchor and keep the documented gap above and below it.

### Documentation, build and checks

- **Release verification.** Recompute published stylesheet payload pins from a local build. [#568](https://github.com/floor/material/pull/568)
- **CI.** Run a fast tier for pull requests and retain full checks for merges. [#601](https://github.com/floor/material/pull/601)
- **Contributor documentation.** Explain how to contribute and where to find project rules. [#494](https://github.com/floor/material/pull/494)
- **Bottom sheet check.** Wait for the sheet to reach its settled position before dragging. [#579](https://github.com/floor/material/pull/579)
- **Compact dialog check.** Wait for placement to settle before checking its geometry. [#595](https://github.com/floor/material/pull/595)
- **Local checks.** Improve WebKit test compatibility and handle inline code in README sentence checks. [#594](https://github.com/floor/material/pull/594)

### Size

The normalized release measurement was **929,915 B** packed (**+2,991 B** since v3.16.12),
**5,303,982 B** unpacked and **1,304 files**.
The root JavaScript bundle was **138,470 B** gzip.

## [3.16.12] - 2026-11-28

Direction tracking now limits DOM reads to affected component trees and releases destroyed component roots.

### Fixed

- **Direction tracking.** A DOM change anywhere in the page no longer makes every mounted component read its direction again: the library reads the components in what was inserted or moved, and those under a `dir` attribute that changed. A component that was created and destroyed without being mounted, or mounted and destroyed within one task, stayed tracked for the life of the page, which was a leak; destroying a component now stops following its element, and that element no longer receives `mtrl-rtl` afterwards. The `mtrl-rtl` and `mtrl-ltr` classes are set as before.

### Size

The normalized release measurement was **926,924 B** packed (**+1,000 B** since v3.16.11),
**5,284,448 B** unpacked and **1,304 files**. The root JavaScript bundle was **137,567 B** gzip.

## [3.16.11] - 2026-11-28

Carousel layout and snap fixes, reliable menu keyboard focus, and corrected list and navigation geometry.

### Fixed

- **Carousels.** The container has 8dp of padding at the top and bottom on every layout except full-screen, and the small item beside an opening hero stays at least 40dp (m3.material.io/components/carousel/specs, read 2026-11-27).
- **Carousels.** Advancing through a wide multi-browse carousel keeps the final group in view and reports each selected slide in order.
- **List inset dividers** leave 16 px at both ends, matching the Compose list tokens.
- **Lists.** A selected or disabled row paints only its own content: a standard list, a listbox or a segmented list nested in the row keeps its own unselected icon, text, radio and action-layer colours, and a disabled parent does not fade it (m3.material.io/components/lists/specs, read 2026-11-27).
- **Menu keyboard focus** reaches the first item even when a delayed render interrupts opening.
- **Navigation drawer.** The section divider has 16 dp above it and 28 dp side insets in both the standard and the modal drawer; the standard sheet's edge border no longer counts into the inset (m3.material.io/components/navigation-drawer/specs, read 2026-11-27).
- **Expanded modal navigation rail.** Destinations respond to clicks across the full width of the rail and keep their inset indicators.

### Size

The normalized release measurement was **925,924 B** packed (**+1,303 B** since v3.16.10),
**5,280,537 B** unpacked and **1,304 files**. The root JavaScript bundle was **136,972 B** gzip.

## [3.16.10] - 2026-11-27

Faster slider bubble exit, tooltip hide delay, and menu and list values matched to the spec

### Fixed

- **Lists.** The space between a list item's slots is 12 dp, segmented icons are 20 dp, a segmented trailing icon is on-surface, and a selected icon turns on-surface while hovered, focused, or pressed.
- **Menu drifts against the M3 specs.** A vibrant menu's leading icon is Tertiary as the item is hovered, focused or pressed, while the rest state keeps the vibrant mapping's on-tertiary-container; a disabled item takes no hover colour, and a selected item keeps its selection colours. A baseline menu item's end padding is 12dp on every item, in both directions: the selected check and the submenu arrow sit in that padding and the content row reserves their room once (18dp check + 10dp, 24dp arrow + 12dp), so a label, a supporting line or a shortcut beside it stays clear and keeps main's width. The vertical menu keeps its own padding and marks (m3.material.io/components/menus/specs, read 2026-11-27: left/right padding 12dp, with-icon too, padding between elements 12dp, icons 24dp).
- **Slider value indicator.** The pill stays visible while it shrinks and drops in 200 ms after release. It takes 250 ms to appear.
- **A plain tooltip stays up for 1.5 seconds after the pointer leaves its trigger.**

### Size

Release CI measured **924,649 B** packed (**+466 B** since 3.16.9), **5,271,995 B**
unpacked and **1,304 files**. The root JavaScript bundle measured **136,598 B** gzip,
and the every-component scenario measured **133,580 B** gzip.
[Release CI run 46038719613](https://github.com/floor/material/actions/runs/46038719613/job/140641176204)

## [3.16.9] - 2026-11-27

Slider value indicator, text field label and notch geometry, and coverage of the Compose tokens.

### Fixed

- **A radio with the press ripple turned off keeps its keyboard focus ring and its focus layer.**
- **The select's trailing arrow inherits its colour from the icon span, so WebKit no longer eases that colour a second time, and the open rotation still animates.**
- **Slider value indicator.** The whole pill grows and rises from above the handle, then shrinks and returns along the same path when dismissed.
- **Slider value indicator.** The pill stays visible as it shrinks and drops back toward the handle after release.
- **Slider value indicator.** The value appears directly above its handle without sliding into place, and stays visible over an adjacent slider's handle when they overlap.
- **Filled text field labels float to an 8 dp top inset. Outlined text field notches leave 4 dp on each side, including when the label has a fractional width.**
- **Extended FAB and tooltip defaults.** Options set to `undefined` now use a defined component-wide default or fall back to the built-in value. This keeps the extended FAB's default variant and width classes and gives tooltips the same variant as when the option is omitted.

### Size

Release CI measured **924,184 B** packed (**+665 B** since 3.16.8), **5,265,261 B**
unpacked and **1,304 files**. The root JavaScript bundle measured **136,601 B** gzip,
and the every-component scenario measured **133,579 B** gzip.
[Release CI run 46015808859](https://github.com/floor/material/actions/runs/46015808859/job/140563277407)

## [3.16.8] - 2026-11-27

Search bars leave 16 px at the end when they have no trailing action, and cards use the correct focus elevation and state-layer opacities.

### Fixed

- **Search bar spacing.** With no trailing action, the browser measured 8 px between the text area and the bar’s end when the clear button was disabled, and 56 px when the default clear button was hidden. Both cases now leave 16 px in contained and divided bars, in left-to-right and right-to-left layouts ([#495](https://github.com/floor/material/pull/495)).
- **Card focus, hover and drag.** In Chromium and WebKit, focused filled and outlined cards measured elevation Level 1 and now stay at Level 0. Elevated cards still focus at Level 1. The elevated card’s hover layer went from 0% to 8% opacity, and all three variants’ drag layers went from 0% to 16% ([#497](https://github.com/floor/material/pull/497)).

The conformance matrix in the repository compares [Material Design 3](https://m3.material.io/) with Compose Material 3 1.5.0 and verifies colour, type, shape and elevation roles across three themes ([#496](https://github.com/floor/material/pull/496), [#501](https://github.com/floor/material/pull/501), [#502](https://github.com/floor/material/pull/502)). CI skips browser jobs for changes outside their scope ([#499](https://github.com/floor/material/pull/499)), and browser checks use a shared, tested helper to wait for animations and scrolling to settle ([#503](https://github.com/floor/material/pull/503), [#505](https://github.com/floor/material/pull/505), [#506](https://github.com/floor/material/pull/506)).

The release PR’s package job measured **923,516 B** compressed,
**5,264,682 B** unpacked and **1,303 files**, with **136,267 B** of
gzip-compressed root JavaScript and **133,251 B** for the every-component
scenario. The compressed package grew by **339 B** from 3.16.7
([run 45938273038](https://github.com/floor/material/actions/runs/45938273038/job/140306764571)).

## [3.16.7] - 2026-11-26

Menus and selects keep their items in view, hidden bottom app bars stay out of the Tab order, and keyboard focus is clearer across the library.

### Fixed

- **Select when the popup flips above the field.** The selected option was scrolled before the menu settled. In Chromium and WebKit, the second option landed at y −197–−153, above a popup spanning y 215–495. The select now scrolls using the option’s layout position, putting it at y 265–309 inside the same popup for both filled and outlined fields ([#485](https://github.com/floor/material/pull/485)).
- **Hidden bottom app bar.** At 300 px of page scroll, Tab from the preceding control used to focus the first off-screen action. The bar now makes its actions inert while hidden, so Tab reaches the following control. At scroll 0, the actions are reachable again ([#489](https://github.com/floor/material/pull/489)).
- **Hidden toolbar-based bottom app bar.** At 41 px of scroll, Tab used to enter the hidden opt-in bar. With the fix, scrolling from 30 to 41 to 20 px sends Tab to the bar action, then the following control, then back to the bar action from the same starting control ([#491](https://github.com/floor/material/pull/491)).
- **Keyboard focus rings.** The browser inventory found 41 rows with differing ring styles across light and dark themes. All 41 now draw a 3 dp Secondary ring at the control’s prescribed offset. The expanded Search input and the trailing avatar also gain a ring ([#490](https://github.com/floor/material/pull/490)).
- **Menus in scrolling or positioned containers.** A scrolling container could clip 125 px of the menu, and opening it could move an ancestor’s scroll position from 120 to 40 px. In a positioned host, the menu could land 371 px off at 0.5 zoom. The menu now uses the space visible through the container and aligns with its opener even under zoom. The ancestor stays at 120 px in the same check, and End reveals the whole last item by scrolling the menu’s own list, including at 0.7 zoom ([#487](https://github.com/floor/material/pull/487), including [#472](https://github.com/floor/material/pull/472)).
- **Search avatar button.** Inside `<m-search>`, a clickable avatar had a 2 px outset border, a grey fill and browser padding. It now rests transparent with zero border and padding. In both render paths it uses the trailing buttons’ 8% hover and 10% focus and press layers, plus a 3 px Secondary keyboard focus ring set 2 px outside the button ([#492](https://github.com/floor/material/pull/492)).

The push-to-main package job measured **923,177 B** compressed,
**5,258,247 B** unpacked and **1,303 files**, with **136,267 B** of
gzip-compressed root JavaScript and **133,251 B** for the every-component
scenario. The compressed package grew by **1,346 B** (about 1.3 KB) from
3.16.6 ([run 45866092028](https://github.com/floor/material/actions/runs/45866092028/job/140069674394)).

## [3.16.6] - 2026-11-26

Menus, selects and carousel drags follow the page zoom, time pickers with seconds fit their fields, icon buttons keep their round shape, and tall dialogs scroll within small windows.

### Fixed

- **Carousel drag in a zoomed document.** A pointer delta is in zoomed viewport pixels while the scroller's position is in the element's own, so under a CSS `zoom` the strip moved the drag times the zoom — a 120 px drag moved 92 px at 0.7 and 66 at 0.5 (md3.io, 2026-11-25). The drag now divides its delta by the effective zoom (`currentCSSZoom`, or the computed zoom product where the engine lacks it), so a drag follows the pointer at any zoom.
- **Menu and select in a zoomed document.** `zoom` scales the used values, so `getBoundingClientRect()` reports zoomed viewport pixels while `style.left/top/width` inside the zoomed subtree are local pixels. A menu copied its opener's rect straight into those styles, so under `zoom` it landed at the zoom times its offset — at 0.5 it opened at half its anchor's coordinates, over the field, and a select's listbox was half its field's width (md3.io, 2026-11-25). Both are placed and sized through the element's effective zoom now (`rect.width / offsetWidth`), so a menu keeps its opener's edge and its gap at 1, 0.7 and 0.5 and a listbox is always its field's width.
- **Time picker with seconds.** M3's dialog width, 328 px, is what an hh:mm row needs; the seconds field is our extension and its row is wider — 388 px at 12h and 356 at 24h — so the content overflowed and the hour, or the AM/PM column, was clipped. A dialog holding seconds now takes the row's width (440 px, capped by the viewport), while the hours-and-minutes dialog keeps its M3 width exactly: 280 px for the 24h input, 304 px for the 24h dial, 328 px for 12h.
- **Icon button resting shape.** An options object with `shape: undefined` dropped the default round shape and left every size with a 20 px radius. The button now resolves the shape after merging its options, so each size keeps its round radius and its selected and pressed shape changes ([#476](https://github.com/floor/material/pull/476)).
- **A dialog taller than a small window.** Bottom alignment could push a tall dialog's headline and the start of its content above the window, where scrolling could never reach them. The dialog now fits within the window, with its content scrolling between the header and actions. A dialog that fits still sits at the bottom ([#478](https://github.com/floor/material/pull/478)).

The push-to-main package job measured **921,831 B** compressed,
**5,251,059 B** unpacked and **1,303 files**, with **135,579 B** of
gzip-compressed root JavaScript and **132,494 B** for the every-component
scenario ([run 45820063921](https://github.com/floor/material/actions/runs/45820063921/job/139910426458)).

## [3.16.5] - 2026-11-25

A carousel drag after a click settles at the release position, and uncontained carousels stop at the end of their content.

### Fixed

- **Carousel drag after a click.** A pointer gesture moves focus to the slide under it, and the carousel's focus-follow — meant for the keyboard — took that focus as a selection: after a click, a drag, and the focus the release left on the leading slide, the strip glided back to the clicked slide even with snapping off. A drag's end now disarms focus-following until the next press or key, so a drag rests where it is released (snapping on still settles on the nearest snap), while a click still selects its slide and Tab, the arrows and Home/End keep their follow-focus.
- **Carousel uncontained end of content.** Navigating to the last item no longer scrolls it to the start edge: the uncontained scroll range caps at the content length minus the viewport, so the last item settles flush with the end edge plus the trailing padding — in both directions — and the readout names the item actually in view at the capped end.

Release measurements: the push-to-main package job measures **921,141 B**
compressed, **5,246,966 B** unpacked and **1,302 files**, with **135,484 B**
of gzip-compressed root JavaScript and **132,396 B** for the every-component
scenario ([run 45687409445](https://github.com/floor/material/actions/runs/45687409445/job/139464080742)).

## [3.16.4] - 2026-11-25

Drawer sections follow the menu's motion with 1 px under expanded headers, and the slider track keeps its gap as the pressed handle narrows.

### Fixed

- **Navigation drawer expanded header space.** An expanded section header keeps a 1px space over its panel, so the header's parent cue no longer touches the first child's pill; collapsed sections are unchanged and the reveal motion does not jump.
- **Drawer sections open and close on the menu's motion.** A section's panel height opens and closes on the menu's timing — duration-medium1 with the emphasized curve and no spring — the rows fade with it and keep their full height inside the panel while the panel clips them, so the visible height follows the menu's curve exactly; the content below moves with the same curve, the chevron turns on the same duration, and reduced motion stays instant.
- **Slider pressed gap.** The track's gap is measured from the handle's edge, so a handle that narrows on a press (4 dp to 2 dp) brings each piece of track 1 px closer for as long as the press lasts, and they move back on the release. The pieces grow by that pixel as a painted edge on the side facing the handle, not as a new layout, so their settle spring for the value change is never restarted — the click that used to leave the pieces behind stays in step.

Release measurements: the push-to-main package job measures **920,946 B**
compressed, **5,246,018 B** unpacked and **1,302 files**, with **135,364 B**
of gzip-compressed root JavaScript and **132,289 B** for the every-component
scenario ([run 45613154458](https://github.com/floor/material/actions/runs/45613154458/job/139202307058)).

## [3.16.3] - 2026-11-25

The slider keeps its handle on the tick scale at the six-pixel ends and in step
with the track's pieces on a click, the drawer's section chevron ends its ink on
the badge line, and the list's selected row, divider and media follow the spec.

### Fixed

- **Navigation drawer chevron ink line.** The section chevron's visible ink ends on the badge text's 24 dp line inside the indicator, at every density, in both directions, open and closed — the glyph is 12 units wide inside its 24 unit box, so the box now carries a 6 px pull toward the reading direction's end and the ink, not the box, meets the badge line.
- **Lists: the selected standard row, the divider inset, and leading media.** A selected standard row takes a 16 px corner radius and an unselected row keeps square corners. An inset divider starts 16 px in and ends 24 px in. A standard leading image or video takes square corners at its own size — a standard video slot stays 100 × 56 px — and a segmented one keeps its 8 px.
- **Slider click.** A click on the track keeps the handle and the track's two pieces in step while they settle. A press used to change the gap the pieces keep from the handle by a pixel, and the release re-laid them out one frame after the handle's spring had started — WebKit ran the two transitions a few milliseconds apart to the end, and Chromium did the same whenever the click held the press across frames — so the pieces visibly left the handle: the active piece reaching past it or the inactive piece starting short. The gap now follows only a settled state (a focused handle), and a check samples every frame of the settle on Chromium and WebKit.
- **Slider ends and press.** The handle's range — and with it the ticks, the track's pieces and the pointer's mapping — stays 6 px from the track's ends at every size, on both axes and in both directions, whether the slider is continuous or has ticks, so at the minimum and the maximum the handle sits on the first and the last tick. Turning ticks on after the slider is made no longer leaves the handle at the position it had without them. A press on the handle, the active track or the inactive track shows the pressed 2 dp handle until the release, and a cancelled touch releases it too.

Release measurements: the push-to-main package job after #462 measures
**920,583 B** compressed, **5,244,154 B** unpacked and **1,302 files**, with
**135,170 B** of gzip-compressed root JavaScript and **132,120 B** for the
every-component scenario
([run 45549601611](https://github.com/floor/material/actions/runs/45549601611)).

## [3.16.2] - 2026-11-24

The carousel keeps its keylines through a trackpad scroll and every drag ends
cleanly, the bottom sheet follows the drag, the split button's chevron turns
about its own mass, the drawer's items take the diagram's padding with inset
children and a parent cue, and the hand-written themes carry their shadow and
scrim roles.

### Fixed

- **Bottom sheet drag.** The sheet follows the pointer in both directions and settles from the speed at the end of the drag, including when the pointer events are sparse. A release that the handle misses settles on the nearest anchor — which can be hidden when the sheet was dragged most of the way down — rather than flicking or sticking. The change between the peek height and the full height animates from where the finger let go.
- **Bottom sheet edge.** The sheet-coloured shadow paints over the elevation, so the opening spring does not show the bottom edge.
- **Carousel mouse drag.** Every way a drag stops now ends it: a context menu over a slide releases the pointer capture without a cancel event, a release outside the scroller never arrived, and the drag lived on — moving the mouse teleported the strip, the snap points stayed off and the next click was swallowed. A press no longer scrolls the carousel, links and buttons inside slides receive their clicks again, and the strip follows the pointer in both directions.
- **Carousel strip against its keylines.** In contained carousels the items now sit in a layer pinned to the scroller's viewport, so an item's transform is its placement and never carries the scroll offset; the uncontained strip keeps moving natively with the scroller. A painted offset the main thread has not laid out yet — a Mac trackpad's momentum, the compositor ahead of the layout — no longer moves the strip, which showed as slides squeezed into slivers with a blank stretch of track.
- **Navigation drawer item layout.** An item's padding follows the navigation drawer diagram (https://m3.material.io/components/navigation-drawer/specs): 16 dp at the start and 24 dp before its trailing content. A child item is inset 12 px and keeps that padding, and the header of a section holding the selected item keeps its hover-tone highlight.
- **Split button chevron.** The trailing icon turns about its centre of mass. Opening the menu only rotates it, and the painted mass stays put.
- **Theme color roles.** The hand-written themes (ocean, forest, spring, sunset, autumn) declare the shadow and scrim color roles in their light and dark blocks, as the generated themes do — a standalone theme stylesheet no longer leaves both roles empty, which dropped elevation shadows and scrim backgrounds.

Release measurements: the push-to-main package job after #454
([run 45396147403](https://github.com/floor/material/actions/runs/45396147403))
measures **920,314 B** compressed, **5,241,852 B** unpacked and **1,302 files**,
with **135,160 B** of gzip-compressed root JavaScript and **132,103 B** for the
every-component scenario.

## [3.16.1] - 2026-11-23

The FAB menu now uses real buttons and opens where it fits on screen, and the top app bar takes the app bar name.

### Added

- **App bar and navigation drawer names.** Material Design 3's Expressive update renamed the top app bar to the app bar, and names the drawer the navigation drawer. `createAppBar`, `AppBarConfig` and `AppBarComponent`, the `<m-app-bar>` element and the `AppBar` adapters join their `TopAppBar` counterparts, and `createNavigationDrawer`, the `NavigationDrawer*` types, the `<m-navigation-drawer>` and `<m-navigation-drawer-item>` elements and the `NavigationDrawer` and `NavigationDrawerItem` adapters join the drawer's. Everything is additive: `createTopAppBar`, `createDrawer`, the old types, elements and adapters stay exported and working, marked `@deprecated`, and no CSS class or token is renamed. `createBottomAppBar` and its types are marked `@deprecated` in favour of `createToolbar` with `variant="docked" placement="bottom"`; the bottom app bar's code does not change.

### Fixed

- Button elements now forward expanded, popup, and pressed states to their native controls. Browsers with ARIA element reflection also expose controls and description relationships across the shadow boundary.
- **The FAB menu's list closes on the side it opened.** A list below the FAB was leaving from the top and jumping back above the button while its items were still going. It now stays where it opened, and the item farthest from the button leaves first.
- **FAB menu items.** Each list item is a button, built from the button's own defaults. A public button default does not reach it. A press draws the ripple at that point. The focus ring sits inside the pill. The pill, the label and the motion stay as they are.
- **The FAB menu's list opens where the window has room, and `autoFlip` is honoured.** The list hung above the FAB alone, and a FAB near the top of a short window cut it; it now opens above while it fits there, otherwise on the side with more room, reaching into the page from the start edge with the stagger reversed, and scrolling only when neither side holds it. Menus and selects documented `autoFlip` but their positioner never read it; `autoFlip: false` now keeps the preferred side — capped, so the list scrolls — and `true` places exactly as before, for main menus and submenus. A menu that fits is placed exactly as it was.
- **FAB menu ripple.** A press at the centre of the button draws the wave on that point. The icon and the close icon still share one cell.
- **`expandOnFocus: false` on search holds for the leading icon.** Activating the bar's search button — by click, Enter or Space — took focus into the input and opened the view, suggestions and scrim, although focus alone was asked not to open it; a list-filter search could be opened into its empty suggestions view by a stray activation. The icon now opens the view only when expansion on focus is allowed, and otherwise takes focus into the input and leaves the view closed. Programmatic `expand()`, the view's back arrow and every default configuration behave as before.
- Under forced colours a menu or dialog in the top layer keeps its edge: the popover and dialog resets that clear the border no longer outrank the forced-colours rule (https://m3.material.io/components/menus/guidelines).

## [3.16.0] - 2026-11-19

### Added

- Drawer destinations can be native links, and drawers can group them in expandable sections. Sections support keyboard navigation and open automatically to reveal the active destination. Server-rendered drawers expose visible links before client JavaScript loads ([#437](https://github.com/floor/material/pull/437)).

### Size

The drawer feature raised four package size ceilings under the standing size rule.

| Budget | Previous | New |
| --- | ---: | ---: |
| Standalone drawer gzip | 8,652 B | 10,190 B |
| All components gzip | 128,660 B | 130,360 B |
| Root all-JS gzip | 131,770 B | 133,460 B |
| Unpacked package | 5,179,000 B | 5,195,510 B |

## [3.15.3] - 2026-11-20

### Fixed

- **A never-opened dialog or snackbar carries the same closed-state attributes as one that has closed.** The closed surface had `inert` from creation but only gained `aria-hidden="true"` through an open and a close, so a tool that reads the ARIA tree alone still saw a dialog's title and a snackbar's message and action before the first show. Creation now sets both attributes, opening removes both, and closing restores both, for the dialog and the snackbar, factory and element alike; a surface created open carries neither ([#435](https://github.com/floor/material/pull/435)).
- The optional solid-js peer stops before 2. material/solid imports solid-js/web, which solid-js 2 does not provide. 1.8 and 1.9 stay in range ([#434](https://github.com/floor/material/pull/434)).

### Size

The closed-state accessibility fix raised two gzip budgets under the standing size rule.

| Budget | Previous | New |
| --- | ---: | ---: |
| Root all-JS | 131,750 B | 131,770 B |
| All components | 128,640 B | 128,660 B |

## [3.15.2] - 2026-11-19

### Fixed

- **App bars: the scrolled bar's elevation, slot colours, compressed rows, action colour, toolbar spacing and navigation labels.** A scrolled top app bar takes the Level2 elevation its token names instead of Level1; its leading icon is OnSurface and its trailing icon OnSurfaceVariant, and a slotted bare button takes its slot's colour instead of the page's; a compressed medium or large bar keeps its navigation and actions beside the title at 64dp instead of hiding them; a title with no leading icon is inset 16dp, not 40dp. A bottom app bar's actions take OnSurfaceVariant, a bare button included. A docked toolbar keeps 4dp between crowded items, and a horizontal navigation bar's active label keeps Secondary, as the vertical one does. No API changes and no defaults that callers rely on ([#421](https://github.com/floor/material/pull/421)).
- **A closed dialog and a closed snackbar are out of the accessibility tree and the Tab order.** Both factories guarded a closed surface with opacity and pointer events only, so a caller that appended the public `.element` itself had a dialog announced and a snackbar's status, message and action readable — and its Undo reachable by Tab — before the first open; a `<m-snackbar>` showed the same after its exit settled. The closed state now carries `inert` and `aria-hidden="true"` on the surface, removed when it opens and restored as it closes, for the dialog and the snackbar, factory and element alike. The open and close motion, the emitted events and every public API are unchanged ([#427](https://github.com/floor/material/pull/427)).
- A full-width divider keeps an explicit inset, including as the only child of a flex row, and a vertical one keeps its length. An expanded bottom sheet squares its top corners only when it meets the top of the screen, including after its content changes size in place; the resting radius stays 28dp (https://m3.material.io/components/bottom-sheets). An omitted full-width divider still spans its container, and a short expanded sheet stays rounded ([#425](https://github.com/floor/material/pull/425)).
- A standard side sheet draws a 1px outline-variant border on its inner edge and shows a pressed close button (https://m3.material.io/components/side-sheets/specs). A modal side sheet is unchanged ([#423](https://github.com/floor/material/pull/423)).
- **Text field: a disabled field in error uses the disabled colour on its helper and counter.** The helper and counter of a field that is both disabled and in error were painted error, faded to 0.38. They now use on-surface at 0.38, which is the disabled role. The label already used on-surface at 0.38. An enabled field in error stays error. The indicator, the outline and the trailing icon were already the disabled role (`TextFieldDefaults` `supportingTextColor`, material3 1.4.0: the disabled role is chosen before the error role) ([#418](https://github.com/floor/material/pull/418)).
- Plain tooltips reserve at least 40 × 24 px. Large badge labels use the label-small font family and letter spacing ([#420](https://github.com/floor/material/pull/420)).
- Touching and holding a tooltip anchor shows its tooltip. A tooltip opened by touch closes after 1.5 seconds or on an outside press ([#422](https://github.com/floor/material/pull/422)).
- **Top app bar: a bare button in the leading or trailing slot shows a pressed state and keeps a 48px target.** A plain button in either slot had no pressed layer and no 48px hit target. It now draws an on-surface layer at the pressed opacity while held, and a 48px target centred on the button, at desktop and small-screen widths, for the factory and for `<m-top-app-bar>`. A 16px inline margin keeps a 16px leading button's target off the next bare button. An author class on the button, such as `nav-button`, still gets the layer. The rules ship in the top app bar stylesheet. The element shadow sheet reaches a slotted button with `::slotted()`, and the shared document base does not carry them. The resting box, padding and background stay as they are. Icon buttons and other library buttons keep their own layers ([#432](https://github.com/floor/material/pull/432)).
- Generated TypeScript barrel declarations now keep a deterministic order across builds ([#426](https://github.com/floor/material/pull/426)).

### Size

The owner approved these gzip budget increases.

| Budget | Previous | New |
| --- | ---: | ---: |
| Root all-JS | 131,400 B | 131,750 B |
| All components | 128,300 B | 128,640 B |
| Standalone tooltip | 6,400 B | 6,480 B |

## [3.15.1] - 2026-11-18

### Fixed

- **Menu: the selected item is announced as checked.** A menu whose items are `role="menuitem"` carried the selection on `aria-selected`, which that role does not support, so no selected state reached assistive technology. In a menu that carries a selection the items are now `menuitemradio` with `aria-checked` true/false, updated by `setSelected`; a menu with no selection keeps `menuitem`, and a listbox keeps `role="option"` with `aria-selected`, unchanged. The markup and styling are the same — only the roles and the attribute that carries the selection change (`m3.material.io/components/menus/specs`, selected state; WAI-ARIA 1.2, menuitemradio requires `aria-checked`) ([#416](https://github.com/floor/material/pull/416)).

## [3.15.0] - 2026-11-17

### Added

- **Carousel items declare image `width`, `height`, `loading` and `decoding`.** `<m-carousel-item>` passes them into the slide on the first read and when they change. An explicit `loading` wins; otherwise the first image is eager and the rest are lazy. `decoding` and the intrinsic size are set only when given ([#411](https://github.com/floor/material/pull/411)).
- **Deferred date picker.** A failed calendar import emits `loaderror` with the error. A later open may try again ([#410](https://github.com/floor/material/pull/410)).
- **The select field's dropdown and a filter chip's trailing menu can draw a registry glyph.** `setIcons({ "expand-more": … })` replaces both built-in triangles, captured when the component is created; `null`, `undefined` or the empty string restores the built-in. A chip's own `trailingIcon` still wins over the registry, as the other slots do ([#413](https://github.com/floor/material/pull/413)).
- **Spring durations and easings can be inherited custom properties.** Set `$spring-tokens` on the configure-once Sass gateway before any component sheet, then `@include motion.spring-tokens` where the application wants the defaults: the thirteen `--mtrl-sys-motion-spring-*` properties are emitted from the library motion map, and component CSS reads them with today's literal values as fallbacks. Leaving the switch unset keeps the shipped CSS unchanged, and loading `motion` alone emits nothing. The JavaScript that schedules component state keeps its four literal deadlines, so a spring longer than those bounds is cut off there ([#409](https://github.com/floor/material/pull/409)).

### Changed

- Reduce the code shipped by button consumers while retaining modifier, icon, loading and progress behavior ([#408](https://github.com/floor/material/pull/408)).

### Fixed

- **A rebuilt list row re-points its trailing control's name.** After `list.refresh()`, a switch, checkbox or radio the list named takes the rebuilt row's `aria-labelledby` and `aria-describedby` instead of keeping references to the removed text nodes, so the control stays named for assistive technology. A name the application set is still never replaced ([#388](https://github.com/floor/material/pull/388)).

## [3.14.2] - 2026-11-17

### Fixed

- **Bottom app bar.** The compatibility bar keeps a top border in high contrast, and its round action icon buttons keep their pressed and selected shapes ([#403](https://github.com/floor/material/pull/403)).
- Buttons created with loading enabled can start their indicator and loading text through `setLoading(true, text)`. Clearing loading restores the original label and preserves the disabled state from before loading ([#399](https://github.com/floor/material/pull/399)).
- Buttons expose their lazily created progress instance so the public progress API controls the displayed indicator. Destroying the button also cleans up that progress instance ([#404](https://github.com/floor/material/pull/404)).
- **Deferred date picker load failures.** A failed calendar import closes a waiting open and permits a later explicit load attempt. Browsers may cache the rejected module URL, so recovery can require a page reload ([#393](https://github.com/floor/material/pull/393)).
- Date pickers now honor `dateFormat` supplied through component defaults in both the eager and deferred entries. An instance format still takes precedence, and an omitted format follows the locale ([#391](https://github.com/floor/material/pull/391)).
- Date picker year tokens preserve leading zeros in both entries. Early-year ISO dates and ranges now survive element value normalization, form serialization and reset instead of clearing the value ([#392](https://github.com/floor/material/pull/392)).
- **Deferred menus cancel when an opener's ancestor becomes hidden.** A pending open no longer paints a late popup or moves focus after an ancestor becomes `display: none`, including across shadow roots. Making the opener visible again allows a fresh open ([#390](https://github.com/floor/material/pull/390)).
- **FAB menu.** Closing the list while an item has focus moves focus to the button, including when the menu is a custom element and the item sits in its shadow root ([#398](https://github.com/floor/material/pull/398)).
- **A list row's trailing control and its selected state now agree from the start and at every clear.** A switch, checkbox or radio created checked selects its row at creation, and `clearSelection()`, `setSelection([])` and `deselectItem()` uncheck the row's control as well as dropping the selection, so the row never shows selected and unchecked at once ([#389](https://github.com/floor/material/pull/389)).
- **Listbox popups retain their boundary and option states in forced colors.** The opt-in stylesheet uses a visible border and the user's system palette for selected and disabled options, including options that are both selected and disabled ([#394](https://github.com/floor/material/pull/394)).
- Listbox popups and options now follow the control's computed text direction when opened, including a local `dir` or CSS direction override. Disabled listbox controls leave Alt+ArrowDown unhandled instead of canceling the key's default action ([#401](https://github.com/floor/material/pull/401)).
- **Sheets.** Bottom and side sheets accept `variant="modal"` when rendered on the server, and changing `variant` after the element has upgraded rebuilds the sheet ([#400](https://github.com/floor/material/pull/400)).
- Server-rendered icon-only tabs retain their value-based accessible name, including badge counts. React, Vue and Solid tab declarations now map `ariaLabel` to `aria-label` ([#397](https://github.com/floor/material/pull/397)).
- **Time picker.** Dragging the dial from a focused number leaves a single tab stop ([#402](https://github.com/floor/material/pull/402)).
- **Toolbar.** An icon button with a trailing icon uses the same 12px side padding as other icon buttons when the toolbar is collapsed ([#396](https://github.com/floor/material/pull/396)).
- **Toolbars remain reachable when their tab-stop item is disabled.** Changes to native disabled state or `aria-disabled` move the tab stop to an enabled item without moving focus. This also works for slotted controls, and re-enabling an item restores a tab stop when all items were disabled ([#395](https://github.com/floor/material/pull/395)).

## [3.14.1] - 2026-11-13

A busy button's progress circle fills its icon slot whatever page rules do to canvas widths.

### Fixed

- **A busy button draws its progress at the icon slot size ([#382](https://github.com/floor/material/pull/382)).** The circular canvas is drawn at the button's 20px icon slot instead of being clamped to the standalone 24px minimum and squeezed by an application rule such as `canvas { max-width: 100% }` into an oval. Host-sized button canvases ignore page max-width rules, and standalone progress keeps its 24px minimum. Buttons without loading keep their existing output.

### Size

Measurements after #382, from the [push-to-main CI package job](https://github.com/floor/material/actions/runs/43418071925/job/131861379593) with all 26 jobs green:

| Measurement | Bytes / count |
| --- | ---: |
| Root JavaScript, gzip | 131,062 B |
| Every-component scenario, gzip | 127,962 B |
| Full stylesheet scenario, gzip | 59,596 B |
| npm package, compressed | 903,058 B |
| npm package, unpacked | 5,146,181 B |
| Package files | 1,272 |

## [3.14.0] - 2026-11-11

New opt-in entries for a lean selection popup and a docked-toolbar bottom app bar, the icon registry in more components, and server rendering on worker runtimes.

### Added

- **A lean selection popup ([#362](https://github.com/floor/material/pull/362)).** The opt-in `material/components/listbox` and `material/styles/listbox` entries provide a synchronous single-selection popup and its optional stylesheet. The control follows the APG select-only combobox pattern, with flat text options, separate active and committed state, keyboard/typeahead interaction, disabled options and top-layer placement. Import is SSR-safe; construction is client-only.
- **More dismissal controls use the application close icon ([#367](https://github.com/floor/material/pull/367)).** Dialog close buttons, FAB-menu close controls, input-chip remove controls and filter-chip non-menu trailing actions read the existing `close` icon-registry key when created. Existing built-in drawings, local icon options and chip setter precedence are preserved. Later registry changes affect new instances; clearing a chip's trailing icon restores its captured fallback.
- **An opt-in bottom app bar built on the docked toolbar ([#371](https://github.com/floor/material/pull/371)).** `material/components/bottom-app-bar-toolbar` and `material/styles/bottom-app-bar-toolbar` provide a separate factory and its compatibility styles. The legacy bottom app bar remains unchanged; applications explicitly import the new component and styles.
- **Worker export conditions for the SSR entries ([#379](https://github.com/floor/material/pull/379)).** The five SSR subpath entries resolve to their server builds under the `workerd` and `worker` export conditions, ahead of `browser`, so a server rendered in a worker loads the real renderer instead of the browser stub. Ordinary Node and browser resolution are unchanged. CI exercises the packed package on a real workerd runtime, including the four framework bridges and their render rollback behavior.

### Changed

- **Documentation for the opt-in bottom app bar ([#376](https://github.com/floor/material/pull/376)).** README, npm README and MIGRATING now document the `material/components/bottom-app-bar-toolbar` and `material/styles/bottom-app-bar-toolbar` entries. Documentation only; no size change.
- **A stable CI baseline for the bottom app bar prototype check ([#378](https://github.com/floor/material/pull/378)).** The browser check now builds its baseline from the revision the workflow run is based on and asserts only its own graph-isolation and styled-parity invariants, instead of pinning a revision and a measured byte count. Tooling only; no package change.

### Size

- Raise the unpacked npm package cap from **5,119,000 B to 5,179,000 B** for the additive selection-popup entries, by owner decision on **2026-11-10**. The entries add **28,235 B unpacked and six files**, with root JavaScript unchanged at **131,091 B gzip**, against the preceding merged main checkpoint. Merged at [`17612ca2`](https://github.com/floor/material/commit/17612ca276f7e46db7fe948441174402ff795688); confirmed by the [green push CI package job](https://github.com/floor/material/actions/runs/42899828774/job/130123081776) against [parent main](https://github.com/floor/material/actions/runs/42894840574/job/130105710293). The cap is the approved ceiling, not a measured release-package size. No other budget change is included in this release.
- **Selection-popup consumer:** the fully styled replacement fixture falls from **22,150 B to 7,978 B initial JS+CSS gzip**, saving **14,172 B (64.0%)**. Both fixtures include base and theme styles. Keeping the eager menu and adding the new factory costs **3,193 B additional initial JS gzip**. Source: [green push CI listbox check](https://github.com/floor/material/actions/runs/42899828774/job/130123082249).
- **Icon registry expansion and internal trim ([#367](https://github.com/floor/material/pull/367)):** together they reduce root JavaScript by **7 B gzip**, from **131,098 B to 131,091 B**, after the trim recovers **49 B**. No size ceiling changes. Merged at [`88eb8ce8`](https://github.com/floor/material/commit/88eb8ce8a84fc249f9e890bbb8a9ac8c510e57c9); the [green push CI package job](https://github.com/floor/material/actions/runs/42894840574/job/130105710293) confirms the root measurement.
- **Opt-in bottom app bar ([#371](https://github.com/floor/material/pull/371)):** the retained public entry is **4,386 B gzip**. The standalone executable page with base and complete compatibility styles is **11,157 B initial JS+CSS gzip**, versus **7,358 B** for the styled legacy bar (**+3,799 B**). These page measurements use a separate ruler from the retained entry graph. The package adds **1,652 B compressed / 7,158 B unpacked / five files** against main `17612ca2`; root JavaScript remains byte-identical at **131,091 B gzip**. Sources: [green push CI browser measurements](https://github.com/floor/material/actions/runs/42907038122/job/130148080534) and [package job](https://github.com/floor/material/actions/runs/42907038122/job/130148080249), on merged main [`3e2e8437`](https://github.com/floor/material/commit/3e2e8437284e336c3efa4bfcdd2ab0a7ed840d4f).

Measurements at main `e7fe9c01`, from the [push-to-main CI package job](https://github.com/floor/material/actions/runs/42979168723/job/130385669805) with all 26 jobs green:

| Measurement | Bytes / count |
| --- | ---: |
| Root JavaScript, gzip | 131,091 B |
| Every-component scenario, gzip | 127,958 B |
| Full stylesheet scenario, gzip | 59,595 B |
| npm package, compressed | 903,002 B |
| npm package, unpacked | 5,146,488 B |
| Package files | 1,272 |

These are push-to-main integration measurements, before the release version bump; the release CI and published artifact carry the final totals.

## [3.13.1] - 2026-11-10

Loading buttons report their state immediately, and carousel slides keep their names.

### Fixed

- **Buttons start busy and disabled when created loading ([#363](https://github.com/floor/material/pull/363)).** `createButton({ loading: true })` and `<m-button loading>` now expose the loading state from the start, including server-rendered buttons. Calling `setLoading(true)` also disables the button synchronously, before waiting for progress to load. Progress remains lazy, and `showProgress` controls the initial indicator. Removing the element's `loading` attribute preserves an authored `disabled` attribute. Buttons without loading keep their existing default output.
- **Carousel slides retain an authored accessible name ([#363](https://github.com/floor/material/pull/363)).** A nonempty slide title names the slide, with image alt text next and `n of total` used only when neither supplies a name. `<m-carousel-item>` accepts `title` when `label` is absent; a declared `label` takes precedence. Names update when slide content or the slide collection changes, instead of reverting to position-only labels.

### Internal

- **Comparator fixtures use Vite 8.2.4 ([#366](https://github.com/floor/material/pull/366)).** Re-pin the private comparator toolchain to address a High-severity advisory. Every measurement in the controlled Vite-only comparison is identical. This is CI-only tooling; the root toolchain, consumer code and published package are unchanged by the re-pin.

### Size

Measurements after #363, from the [push-to-main CI package job](https://github.com/floor/material/actions/runs/42860248258/job/129984867053):

| Measurement | Bytes / count |
| --- | ---: |
| Root JavaScript, gzip | 131,098 B |
| Every-component scenario, gzip | 127,928 B |
| Full stylesheet scenario, gzip | 59,596 B |
| npm package, compressed | 894,229 B |
| npm package, unpacked | 5,108,056 B |
| Package files | 1,261 |

No size budget changes. These are push-to-main integration measurements, before the release version bump.

## [3.13.0] - 2026-11-10

Choose application icons and load only the button styles you use.

### Added

- **An application icon registry ([#359](https://github.com/floor/material/pull/359)).** `setIcons` replaces the navigation rail's `menu` and `menu-open` glyphs and the side sheet's `close` glyph by semantic name. `getIcon(name, fallback)` resolves a registered value against a fallback. Both functions are exported from `material`, `material/core` and `material/core/icons`. Set icons before creating components or hydrating: components read the registry at creation, and existing components do not update when it changes. Calls merge the supplied names; `null`, `undefined` or an empty string clears that name and restores its built-in glyph. The rail's per-instance icon options take precedence over component defaults, then the registry, then built-ins. Without overrides, browser and server markup retain the existing glyphs. The snackbar and split button keep their existing built-ins.
- **An optional stylesheet for filled, small, round factory buttons ([#360](https://github.com/floor/material/pull/360)).** Import `material/styles/button-filled-small-round` for buttons configured with `variant: 'filled'`, `size: 's'` and `shape: 'round'`. The sheet includes progress styles and preserves interaction, disabled, selected toggle and loading states, icons, density, RTL and custom-property overrides. Other variants, sizes or shapes, including changes through setters, require `material/styles/button`; the general sheet takes precedence in either import order. Elements and framework components retain their existing shadow styles. Components such as tabs can already retain the general sheet, so adding this optional sheet can increase an application's download.
- **A CI-only comparator harness ([#361](https://github.com/floor/material/pull/361)).** A pinned, reproducible size harness compares the styled application fixtures against M3E, Beer CSS and MICL. Nothing in it enters the published package.

### Size

- In the styled button consumer measured after #360, the optional sheet saves **774 B** of initial gzip-compressed JavaScript and CSS, and **775 B** when fully loaded. The mixed tabs consumer retains the general sheet and instead costs **108 B** more in both cases. These are fixture measurements; savings depend on the application's import graph.

  | Styled production consumer, JS + CSS gzip | General sheet | Optional sheet | Change |
  | --- | ---: | ---: | ---: |
  | Button fixture, initial | 12,539 B | 11,765 B | −774 B |
  | Button fixture, fully loaded | 19,263 B | 18,488 B | −775 B |
  | Mixed tabs fixture, initial | 19,911 B | 20,019 B | +108 B |
  | Mixed tabs fixture, fully loaded | 26,635 B | 26,743 B | +108 B |

  Source: the [push-to-main button profile job after #360](https://github.com/floor/material/actions/runs/42833972163/job/129891770296). Initial totals include referenced JavaScript and CSS and recursive static imports; fully loaded totals include deferred assets. Files are compressed separately with gzip level 9. HTML, fonts, external icons and source maps are excluded.

- Push-to-main package measurements at the two merged checkpoints:

  | Measurement | After #359 | After #360 |
  | --- | ---: | ---: |
  | Root JavaScript, gzip | 131,082 B | 131,082 B |
  | Every-component scenario, gzip | 127,938 B | 127,938 B |
  | Navigation rail scenario, gzip | 6,970 B | 6,970 B |
  | Side sheet scenario, gzip | 6,724 B | 6,724 B |
  | Full stylesheet scenario, gzip | 59,596 B | 59,596 B |
  | npm package, compressed | 893,734 B | 894,155 B |
  | npm package, unpacked | 5,099,705 B | 5,107,617 B |
  | Package files | 1,259 | 1,261 |

  Sources: [package job after #359](https://github.com/floor/material/actions/runs/42825117381/job/129860709685) and [package job after #360](https://github.com/floor/material/actions/runs/42833972163/job/129891769698), packed with Node 22.23.3 and npm 10.9.9. The optional stylesheet adds **421 B** compressed, **7,912 B** unpacked and two files between these checkpoints. Neither #359 nor #360 changes existing size budgets.
- Release measurements: the [push-to-main package job after #361](https://github.com/floor/material/actions/runs/42839732104/job/129912057465) measures **894,155 B** compressed, **5,107,617 B** unpacked and **1,261 files**, unchanged from the [#360 checkpoint](https://github.com/floor/material/actions/runs/42833972163/job/129891769698), with **131,082 B** of gzip-compressed root JavaScript and **127,938 B** for the every-component scenario. No size budget moves in this release.

## [3.12.0] - 2026-11-10

Bring your own design tokens.

### Added

- **Built-in theme origins.** `material/core/theme` now exports `THEME_ORIGINS`, `BASELINE_SEED` and readonly origin types for every built-in theme. Generated palettes record their seed, variant, nominal contrast input and any secondary seed. The baseline records its documented seed association; authored palettes retain documented source seeds and use `null` where provenance or a generation recipe is not recorded. The map and its records are frozen, and bundlers can remove them when unused. Existing palette values are unchanged. These records describe palette origins; they do not detect the active theme or promise that every palette can be regenerated from its record.
- **Opt-in type-scale role fallbacks.** Application Sass builds can set `$typescale-tokens: true` to make component typography consume the existing role custom properties for font, size, line height, letter spacing and weight. Omitted properties retain today's values; role fonts fall back through the existing brand/plain typeface property to the compiled family. Applications can override only the properties they need, without supplying a complete token sheet.

  ```scss
  @use "material/src/styles/config" with ($typescale-tokens: true);
  @use "material/src/styles/main";
  ```

  The flag defaults to `false`. Prebuilt styles, normal framework adapter entries and default inline server rendering keep their existing profile. Applications using custom elements compile matching shadow and pre-upgrade styles, register every required style key before element definition, and use the same app-built styles for linked server rendering. The element style-authoring route is experimental. Applications own the compiled files and their loading; later style registration does not replace sheets already adopted by existing roots. Missing values use fallbacks; values of the wrong CSS type follow normal CSS invalid-value behavior.
- **A configure-once Sass gateway.** Load `material/src/styles/config` before every other Material Sass module in a compilation, then load themes, full styles, elements and selective sheets without another `with (...)` clause. The gateway emits no CSS. Its five switches are `$contrast-emit`, `$tag-prefix`, `$direction-arms`, `$typescale-tokens` and `$spring-tokens`; both token flags default to `false`. Typography consumption is available; the spring flag currently stores configuration only. Token maps are not a supported Sass configuration surface; use CSS custom properties for application token values. Existing direct contrast and tag-prefix configuration remains available when used on its own. Configuring a module after it has loaded produces Sass's standard already-loaded error.
- **A versioned token catalogue.** `material/tokens/catalogue.json` maps every custom property the stylesheets emit — 258 rows — to its cssName, Material's own token name where one is documented, family, group, and a verification status with a stable reason code resolved through the legend at the document root: 87 entries verified against Material's token source (10 shape steps, 2 typefaces, 75 typescale role×axis), 56 unverified with the reason stated, 115 library-internal with no Material counterpart, plus 6 recorded gaps of what is deliberately not emitted. `material/tokens/catalogue.schema.json` documents the shape. The catalogue is generated from the shipped stylesheets, and it is standalone data: no runtime or stylesheet entry imports it, so it adds nothing to any JavaScript or CSS import.

### Fixed

- **Tooltip:** A tooltip whose anchor opens a menu no longer covers it. Press, and Enter or Space, hide the tooltip at once; it stays hidden while the anchor's menu is open, and returns only on a hover or focus after the menu closes.

### Size

- The typography profile is compiled by the application rather than shipped as a duplicate prebuilt stylesheet family. In the checked application fixture, opting in increases initial gzip-compressed JavaScript and CSS from **53,334 B to 54,766 B**, and complete loading from **60,058 B to 61,490 B**: **1,432 B** more in each case. These are integration fixture measurements, not a forecast for every application or final release-package totals. Default output remains on its existing profile.
- The catalogue's two data files add **5,975 B gzip** to the compressed package (69,975 B + 4,190 B raw); the catalogue itself adds **0 B** to any JavaScript or CSS import.
- Raise the gzip budgets for the tooltip (**6,300 B → 6,400 B**), every component (**127,850 B → 128,000 B**) and all JavaScript (**130,950 B → 131,100 B**), approved on **2026-11-10**. The raise changes budget constants only; no shipped bytes come from it.
- Release measurements: **130,963 B** of gzip-compressed root JavaScript and **893,227 B** in the compressed npm package, measured by the release branch's CI package job.

## [3.11.0] - 2026-11-10

Load date-picker calendars and menus on demand, lighter element application styles, and child-action containers for cards.

### Added

- **Card child-action containers.** Set `promoteChildActions: true`, or add `promote-child-actions` to `<m-card>`, to let a clickable card containing child actions become an article container. The card leaves the tab order, its child controls remain keyboard reachable, and activating a child does not also activate the card. The option is off by default; existing cards retain their behavior and development diagnostic.
- **A deferred date-picker entry.** Import `createDeferredDatePicker` from `material/components/datepicker/deferred` to create the field and trigger immediately while loading the calendar on the first open. Pointer or focus intent on the trigger can start loading earlier. Open and close state and events remain synchronous, including a close while loading; the calendar receives focus only after it is ready. The default date-picker entry is unchanged. Enable code splitting to defer the calendar download.
- **Deferred menu delivery.** Import `createDeferredMenu` from `material/components/menu/deferred` for a menu handle that loads its implementation on demand. Open and close requests, queued setters and event subscriptions work before the surface is ready; `isReady()` reports readiness and `preload()` returns a Promise without opening the menu. The handle's `element` is `null` until ready. Load failures emit `loaderror` and reject `preload()`; later explicit requests can retry, while destruction is terminal. Factory styles remain loaded normally.
- **A dedicated menu-element registration entry.** `material/elements/menu` exports `defineMenu` without registering elements on import. Applications can defer registration together with `material/elements/css/menu`, using `material/elements/preupgrade/menu.css` before upgrade. Await registration before calling element methods. Existing eager entries, server rendering and framework adapters retain their synchronous behavior; initially open menus should use eager registration and ready styles.
- **An element-application base stylesheet.** `material/styles/base-elements` keeps the base theme, reset, system contrast response and cascade order while omitting the global light-DOM ripple rules each element shadow root already carries. Element applications load **293 B** less gzip (970 B raw) than with `material/styles/base`; explicit contrast attributes still use `material/styles/contrast`. Existing entries are unchanged.

### Performance

- **Smaller initial downloads for applications opting into deferred menus.** In the checked, styled 16-component application fixtures, initial gzip-compressed JavaScript and CSS decrease by **5.2 kB** for the factory recipe (**5,189 B**) and **7.5 kB** for the element recipe (**7,501 B**). These savings depend on code splitting and the import graph; another eager menu import can remove them. Deferral moves work to later requests and adds delivery code: fully loaded gzip cost increases by **3,201 B** and **2,736 B**, respectively.

### Documentation

- Document the shared density scale and its utility classes, height floors and preserved typography, icons and touch targets. Clarify the drawer's `dense` alias.
- Add migration guidance for the menu's `dense` option and the legacy tabs responsive helper, both deprecated since **3.10.0** and retained until **4.0**.
- Explain the existing time-picker hand spring, immediate input-field updates, digit transitions and reduced-motion behavior.
- Correct the earlier snackbar shortcut wording: changing `<m-snackbar focus-shortcut>` recreates the component; it does not update an open snackbar in place.

### Size

- Set the deferred date-picker calendar payload budget to **6,451 B gzip**, approved on **2026-11-09**, after separating the synchronous field-format path from the calendar helpers. The initial deferred entry keeps its **9,369 B gzip** ceiling; the default date-picker entry keeps its existing ceiling. At integration, CI measured **9,366 B** for the initial deferred entry and **6,315 B** for its calendar payload. These are integration measurements, not final release-package totals.
- The element base stylesheet adds **1,098 B** to the compressed package and two files, measured on #348's CI.
- Release measurements: **130,849 B** of gzip-compressed root JavaScript and **883,320 B** in the compressed npm package, measured by the release branch's CI package job.

## [3.10.1] - 2026-11-09

Continuous date ranges, smoother time selection, and smaller downloads.

### Fixed

- **Date picker:** Keep range bands continuous through visible days from adjacent months, including the range endpoints, while preserving muted outside-month text.
- **Time picker:** Animate dial selections and smoothly retarget rapid selections along the shortest path. Input-field changes move the hand immediately; programmatic value updates retain their animation. Scale and fade the digits when switching between hours and minutes, reversing the scale direction on return. Respect reduced-motion preferences.

### Performance

- Remove **9.3 kB** of declaration-comment and license-banner overhead from the compressed package, preserving public TypeScript documentation, deprecation notes, and license notices.
- Share private helpers for search control state and canvas sizing, reducing the compressed root JavaScript by **47 B**.

### Size

- Raise three gzip budgets by owner decision on 2026-11-09: time picker **11,468 → 11,704 B**, every-component initial scenario **127,500 → 127,850 B**, and all root JavaScript **130,650 → 130,950 B**.
- Release measurements: **130,770 B** of gzip-compressed root JavaScript and **869,071 B** in the compressed npm package, measured by the release branch’s CI package job.

## [3.10.0] - 2026-11-09

Selection actions, slide images, active destinations, one density scale and a localized date picker.

### Added

- **The row's action button on the list's `select` event (#271).**
  The `select` event now carries `action`, the row's primary action button:
  the button the row already exposes to assistive technology, named by its
  headline, described by its supporting text and carrying `aria-pressed` for
  its selection. `element` keeps its meaning — it is always the row — and
  nothing else in the payload changes. A handler serving several lists can
  tell which row's control carried an activation without querying the DOM,
  and can return focus to that button after a dialog or a menu closes.

- **A row's trailing control belongs to the row (#272).**
  A component instance is accepted as a row's trailing control — anything
  with an `element`, so `createSwitch({})`, `createCheckbox({})` and
  `createRadios({})` pass as they are; before, the object was stringified
  into the slot and the row showed `[object Object]`. A trailing control
  with no accessible name of its own takes the row's headline as its name
  and the supporting text as its description, through the same ids the
  row's own action button uses; a name the app gave always wins, and an
  `aria-describedby` the app set is kept. With `trackSelection`, a click
  on the row's text reaches a trailing checkable control — a switch, a
  checkbox, a radio — and the row's selected state follows the control's,
  from the row and from the control itself. Non-checkable trailing
  controls (a "More" button, a text field) keep the row's existing
  behaviour: they stay independent, and the row's own selection toggle
  does not reach them.

- **Per-slide image width, height, loading and decoding (#284).**
  A slide may state `width`, `height`, `loading` and `decoding`, applied to
  the `<img>` the carousel builds. `width` and `height` name the file's
  intrinsic size in pixels, so the browser reserves a box of that ratio
  before the file arrives and the carousel does not jump as images load.
  `loading` chooses when a file is fetched: the slide that opens the
  carousel is `"eager"`, every later one `"lazy"`, and an explicit value
  wins; the default follows the slide when one is inserted or removed at
  the front. `decoding` passes the hint of the same name to the image. All
  four are optional; a slide without them renders exactly as before.

- **An item's active icon in the drawer (#285).**
  `DrawerItemConfig` gains `activeIcon`, shown in place of `icon` while the
  item is the active destination. `setActive` swaps the two icons in place
  alongside the active class and `aria-current`, so focus and the ripple
  survive the change, and an item that starts active renders the right icon
  from the start. `<m-drawer-item>` reads it as `selected-icon`, as the
  navigation rail, bar and button group do.

- **A responsive option for tabs (#293).**
  `createTabs` takes `responsive`: a behaviour the app imports from
  `material/components/tabs/responsive` and passes in as
  `tabsResponsive({ smallScreen: { layout: "icon-only" } })`. Below the
  small breakpoint (600 by default) a tab built with an icon and a label
  takes the small-screen layout, and the group carries the
  `--responsive-small` class while it does; tabs added later and window
  resizes follow, and a custom layout or breakpoint is honoured. The plugin
  lives in its own entry, which the tabs entry does not re-export, so a
  plain `createTabs` carries none of it. The option is applied while the
  group is built, before the element is in the document, so no painted
  frame shows the large-screen layout first; a server render, with no
  window to measure, applies nothing and leaves the group as built.

- **A focus shortcut for an actionable snackbar (#288).**
  `focusShortcut` (default `"F8"`) moves focus to a snackbar's action
  while it is on screen: one non-character key name (`"F6"`, `"F9"` and
  so on), never a single character; `false`, `"off"` or an empty string
  turns it off. The key is written on the action button as
  `aria-keyshortcuts`, the document listener exists only between `open()`
  and `close()` of a snackbar that has an action, and no modifier may be
  held, so the key cannot clash with browser or screen-reader chords or
  disturb typing. Focus returns to where it was when the key was pressed,
  a running auto-dismiss countdown pauses while focus is inside the
  snackbar, and the `focus` event fires when the shortcut moves focus.
  On `<m-snackbar>` the attribute is `focus-shortcut`. Changing it after
  upgrade recreates the component rather than updating an open snackbar
  in place.

- **Keyboard hints on text fields (#283).**
  `inputMode` (`none | text | decimal | numeric | tel | search | email |
  url`) and `enterKeyHint` (`enter | done | go | next | previous | search
  | send`) reach the field's native input or textarea, choosing the
  virtual keyboard and its enter-key label. On `<m-text-field>` they are
  the native lowercase `inputmode` and `enterkeyhint` attributes; live
  changes and removals update the existing input in place, keeping its
  value and focus. A misspelled key still reports the development
  diagnostic, and select's keyboard behaviour is unchanged.

- **A locale option for the date picker (#296).**
  `locale` — the option on `createDatePicker` and the `<m-datepicker
  locale>` attribute — drives month and weekday names, the first
  weekday, Home/End row navigation and the default field format.
  Omitted, invalid or unsupported locales fall back to `en-US`.
  Editable fields use Gregorian dates and Latin digits so displayed
  values round-trip through input parsing, and an explicit `dateFormat`
  stays authoritative; calendar and announcement names use the selected
  locale. The 3.9 dialog naming and selected-day semantics are
  unchanged: named day buttons keep `role="gridcell"` and
  `aria-selected`, wrappers stay presentational, and in-place
  `setAriaLabel()` naming is retained.

- **One density scale (#294).**
  `--mtrl-density` is one inherited integer custom property, 0 down to
  −5, that a container sets to compact what it holds, with
  `.mtrl-density--1`…`--5` sugar classes. Buttons, icon buttons, button
  groups, list rows, drawer items, text fields and selects follow it —
  4px a step, the visible touch target never below 48px, and hit-area
  overlays growing any container density takes under it. Density moves
  heights, never type or icons: the text field's `compact` option is the
  scale's fourth step with Body Large type kept (a multiline field floors
  at 84px), the drawer's `dense` option is its fifth, and the button
  group's `comfortable` and `compact` are its first and second, the
  outer radius derived at half the scaled height. The design's fixed
  surfaces — menus, dialogs, snackbars, date and time pickers, bottom
  and side sheets — pin the property at 0 on their own root, so a
  page-wide value cannot shrink the controls inside them; tooltips,
  cards and FABs never read it. The menu's `dense` option is unchanged
  here (its deprecation is #287, in this release). A browser check
  measures every step's geometry, the floors, the 48px targets and the
  fixed surfaces.

### Deprecated

- **The menu `dense` option (#287).**
  `MenuConfig.dense` and the `dense` attribute on `<m-menu>` are deprecated
  since 3.10.0. The library moved to one density scale, `--mtrl-density`,
  in 3.10.0, with menus kept at their default density. The option still
  renders the dense variant in 3.x and is removed in 4.0.

- **The tabs responsive helper (#293).**
  `setupResponsiveBehavior` from `material/components/tabs` is deprecated:
  pass `tabsResponsive(config)` from `material/components/tabs/responsive`
  as `createTabs`'s `responsive` option instead — the same configuration,
  the same behaviour, applied while the group is built. The helper keeps
  working throughout 3.x and is removed in 4.0.

### Fixed

- **The Material 3 corner for time picker actions and list media (#290).**
  The time picker's cancel and confirm buttons are text buttons, and the
  buttons spec gives the round shape the full radius at every size; they now
  take the full pill instead of the small step. A list's leading image now
  rounds like its leading video — one leading-media element, one small
  step — instead of staying square. Both radii come from the shape scale
  tokens, so a theme that overrides the scale moves them with it.

- **Input chip names and a card guidance diagnostic (#329).**
  A standalone input chip no longer names its owned group and its primary
  checkbox with the same label: the name stays on the primary action and
  only the library-generated group label is removed, so an authored group
  label survives later label updates, and primary and remove action names,
  selection and chip-set cells are unchanged. A clickable card whose
  supported content inserts child actions now reports a development-only
  diagnostic linking the Material guidance, stripped from production
  bundles; configured roles, tab stops, ripple and activation behaviour
  stay as they were.

- **Redundant icons are hidden from assistive technology, on request
  (#331).**
  With `enableDecorativeIcons()`, an icon wrapper that duplicates its
  control's name — an icon beside text, or a label — is hidden, and the
  decision is re-made after text, icon or label changes, including
  custom-element slots during server rendering. An SVG title that
  provides the control's sole name keeps the icon exposed, and authored
  SVG and host attributes are preserved. Default markup is unchanged —
  every default component graph stays byte-identical — and nothing is
  hidden until the app calls.

### Performance

- **The text field's initial graph, off its ceiling (#338).**
  The factory defaults `type: "text"` and `variant: "filled"` are inlined
  where the constants table was imported, and the three text slots —
  leading icon, prefix, suffix — share one install helper instead of
  three copies of the same first-use logic. Nothing changes in behaviour
  or default markup; the packed consumer's initial graph falls from
  9,999 to 9,887 B gzip, away from the 10,000 B ceiling it had been
  measured one byte under.

### Internal

- **Raised size ceilings for this group (#334 and #336, with #283, #294
  and #296).** By the owner decision of 2026-11-08, making room for this
  group: text-field 9,550 → 9,600 B and form 20,450 → 20,500 B (#283),
  base-css 3,050 → 3,150 B (#294), and the datepicker scenario ceiling
  13,209 → 13,250 B (#296). By the owner decision of 2026-11-09: all-js
  130,050 → 130,650 B, button CSS 5,300 → 5,550 B and slider CSS
  4,850 → 5,050 B (#334), the every-component scenario cap `all`
  127,200 → 127,500 B (#336), and #294's inline-page raw band
  256,200 → 263,950 B. The release's final all-js figure, 130,522 B, is
  measured on main 5223a64d (push run 42592202621), the tree the release
  ships; the measured stack end `all` 127,359 leaves 141 B under the new
  cap.

- **Folded type declarations (#314).**
  The package's TypeScript declarations are consolidated: 313 declaration
  files fold into their exported barrels, so the published package is
  17.5 kB smaller to download (872,855 B packed) and unpacks 313 files
  lighter (1,238), with no runtime change — every shipped JavaScript file
  is byte-identical, every package export and import resolves as before,
  and type-checking against the package is unchanged.

- **Release size against 3.9.0.**
  The merged main head `5223a64d`
  ([CI run 42592202621, package job 129076650121](https://github.com/floor/material/actions/runs/42592202621/job/129076650121))
  packs **877,050 B compressed / 4,964,814 B unpacked / 1,239 files**.
  Against the published 3.9.0 release at `53ae0a44`
  ([CI run 42486644714, package job 128750092972](https://github.com/floor/material/actions/runs/42486644714/job/128750092972)),
  that is **−11,068 B packed / −24,894 B unpacked / −310 files**.
  Both jobs used Node 22.23.3 / npm 10.9.9. The package leaves **42,950 B**
  under the 920,000 B packed ceiling and **154,186 B** under the 5,119,000 B
  unpacked ceiling; neither ceiling changes. This release adds only the
  notes and the version line on top of that head — the notes are not
  packed, so the packed figures carry; the version banner itself moves
  compressed rows a few bytes, and the release PR's own run records them.

  | Payload (B, raw / gzip / Brotli) | 3.9.0 | 3.10.0 | Change |
  | --- | --- | --- | --- |
  | All JS | 418,953 / 129,264 / 107,214 | 420,481 / 130,522 / 108,138 | +1,528 / +1,258 / +924 |
  | Full stylesheet | 640,972 / 59,172 / 42,192 | 641,081 / 59,420 / 42,190 | +109 / +248 / −2 |
  | Button stylesheet | 59,523 / 5,300 / 4,082 | 60,848 / 5,440 / 4,190 | +1,325 / +140 / +108 |
  | Form fixture | 65,398 / 20,431 / 18,243 | 64,399 / 20,359 / 18,200 | −999 / −72 / −43 |

## [3.9.0] - 2026-11-08

Lists, accessible names and a smaller package.

### Added

- **Single-select listboxes (#279).**
  `withSingleSelectListbox` enhances a created list with `listbox` and `option`
  roles, `aria-selected`, and visual-only radio indicators, leading by default
  or trailing on request. Import it from `material/components/list` or `material`;
  use `initialSelection` to choose the starting option.

  One tab stop enters on the selected enabled option, or the first enabled
  option. Arrow keys, Home, End and type-ahead move focus without changing
  selection, skipping disabled rows; arrow navigation wraps, and type-ahead
  uses a 500 ms buffer with repeated-letter cycling. Enter, click, or Space
  when no type-ahead buffer is active selects an option. Pressing the selected
  option again keeps it selected and emits no new `select` event. Selection
  remains cancellable, and the existing programmatic selection methods remain
  available, including clearing selection.

  Keep `trackSelection` enabled and `multiSelect` disabled. The enhancer
  refuses control and custom slots, interactive descendants from `renderItem`,
  and an indicator side already occupied by a slot.

- **The 2025 colour specification, by opt-in (#297).**
  `material/theme/2025` provides the theme API with `spec: "2021" | "2025"`
  on scheme creation and its variant factories. The default remains `"2021"`;
  request `spec: "2025"` for tonal spot, vibrant, expressive or neutral.
  Fidelity, content and monochrome fall back to `"2021"`. Pages importing
  only `material/theme` omit the 2025 implementation.

- **Docked toolbars collapse on scroll (#301).**
  `scrollBehavior: "collapse"`, or `scroll-behavior="collapse"` on
  `<m-toolbar>`, shrinks a docked toolbar toward its 48dp minimum target area
  on forward scroll and expands it on reverse scroll or at the top. Taller
  items keep their required height. Icon-and-label items hide their labels
  visually while retaining their accessible names; label-only items keep
  their labels. Items remain visible and focusable. `collapse` and `expand`
  events fire on state changes. Floating toolbars are unaffected.

- **Control-only labels for factory inputs (#326).**
  `controlLabelOnly: true` on Checkbox, Switch, TextField and Slider factories
  keeps `ariaLabel` on the real input or slider handles and omits the generated
  wrapper's `aria-label`. The option is off by default: omitted or false
  preserves the existing generated HTML byte for byte. Opting in changes
  wrapper serialization and wrapper `[aria-label]` selectors. This is a
  factory option, with no new custom-element attribute or automatic host-label
  suppression; author host labels and native DOM methods remain untouched.

### Changed

- **Expressive vertical menus are the default (#305).**
  Standalone menus, submenus and menus opened by selects, split buttons,
  FAB menus and toolbar overflow use `variant: "vertical"`, with standard
  colour, 44dp rows and a 16dp outer corner. Selected items use a rounded
  tertiary-container fill without a trailing check mark. Pass
  `variant: "baseline"` per menu to retain the previous layout, or call
  `setComponentDefaults("menu", { variant: "baseline" })` once at application
  startup (once at server boot). Submenus align with their parent surface;
  explicit widths, density, forced colours and reduced motion retain their
  intended layout and overrides.

- **Loading and expandable card recipes (#299).**
  Documented, browser-tested compositions use `createCard` with
  `createProgress` for loading and a standard `createIconButton` for disclosure.
  Loading sets `aria-busy` until content settles; disclosure uses a constant
  accessible name, `aria-expanded`, `aria-controls` and the content's `hidden`
  state. These recipes add no card options or dedicated styles.

### Deprecated

- **Bottom app bar (#304).**
  The factory, custom element, types, constants and adapters are deprecated
  in favour of `createToolbar({ variant: "docked", placement: "bottom" })`
  or the equivalent `<m-toolbar>`. The existing component remains available
  throughout 3.x. Migration is documented with its differences: the toolbar
  uses a roving tab stop, renamed shadow parts and different scroll/reservation
  defaults. A centred FAB, adding a FAB after creation, a custom transition
  duration and a custom tag have no direct toolbar equivalent yet.

### Fixed

- **Tablist, tab and button-group names (#321).**
  Factory tablists accept `ariaLabel`, and `<m-tabs aria-label>` names the
  inner tablist and updates it in place. `<m-tab aria-label>` names its
  rendered tab; `Tab.setAriaLabel()` updates that name without replacing the
  tab or losing focus and selection. Otherwise unnamed tabs use their value
  as a fallback. Badge counts remain in the tab's name without exposing a
  separate nested status; standalone badges keep their existing semantics.
  Icon-only factory button-group entries missing a label at runtime also use
  their value. The TypeScript requirement for explicit group-entry labels
  remains; descriptive labels are still preferable to value fallbacks.

- **Split-button groups, switches and required radio groups (#323).**
  A split button without `groupLabel` keeps `ariaLabel` on its leading button
  without repeating that name on the surrounding group. Explicit group labels
  are retained. `<m-switch aria-label>` forwards its name to the inner switch.
  The additive factory `RadiosConfig.required` sets the group's
  `aria-required="true"` and native required flags; custom-element required
  changes synchronize both, including removal and re-addition.

- **Date- and time-picker dialog names and date selection (#324).**
  Picker dialogs use an explicit `ariaLabel`, otherwise their visible heading
  or label, otherwise “Select time” or “Select date”. Both custom elements
  forward `aria-label` and update the inner dialog in place. Factory
  `setAriaLabel()` methods support the same updates, and time-picker title
  changes keep the heading and naming references synchronized. Date-picker
  days expose one named gridcell with selection state instead of a gridcell
  containing a second named, pressed button. Focus and values are retained.

- **Menu, fullscreen search and sheet names (#322).**
  Menu lists receive their container's `aria-label` or `aria-labelledby`, and
  open submenus are named from their parent item's text. Fullscreen search
  exposes a named dialog from creation, using its configured accessible label
  or placeholder, and updates that name when the placeholder or element label
  changes. Bottom and side sheets accept `ariaLabel` and name their semantic
  surface. Modal sheets in the top layer expose one named native dialog
  instead of nested dialog roles. Their custom elements also accept
  `variant="modal"` alongside boolean `modal`, and use the host's `title` as
  a fallback when no headline or accessible label is supplied.

### Internal

- **Date-picker DOM compatibility (#324).**
  The interactive day remains a native `<button>` with its existing classes
  and `data-date`, but now carries `role="gridcell"` and `aria-selected`.
  The outer `.mtrl-datepicker__cell` is presentational; selection state is on
  the day gridcell, and day buttons no longer carry `aria-pressed`.
  Month/year buttons retain `aria-pressed`. Day and range styling classes
  remain; this picker fix changes no stylesheet. Code inspecting selection
  attributes should read the day gridcell.

- **Menu selection attributes (#322).**
  Unselected `role="menuitem"` items omit `aria-selected="false"`.
  Explicitly selected items retain `aria-selected="true"`, and listbox
  `role="option"` items retain both true and false states. Menu styling
  classes remain.

- **Sheet dialog attributes (#322).**
  For top-layer modal sheets, the accessible name belongs to the outer native
  `<dialog>`; duplicate `role="dialog"` and `aria-modal="true"` attributes
  are removed from the inner container. Its node, classes and focus target
  remain. Default-layer modal containers retain their explicit dialog role
  and modality attributes. Author attributes on custom-element hosts remain.

- **Smaller published package: shared styles and declarations (#313).**
  Generated element CSS and pre-upgrade strings are colocated in a shared
  module while per-component entries retain tree-shaking. Wildcard style
  exports share empty declaration targets. Unexported theme pass-through
  wrappers are removed while preserving `scheme.colors`, public import paths,
  compact hover documentation and the writable
  `createElementConfig().style` return type.

- **Listbox delivery and approved budgets (#279, #326).**
  Unused listbox JavaScript is omitted; its radio styles ship in the list and
  full stylesheets. The owner approved the all-JS gzip ceiling of
  **130,050 B** on **2026-11-05**, applied in **#279**, and the form gzip
  ceiling of **20,450 B** on **2026-11-07**, applied in **#326**.

- **Release size against 3.8.2.**
  This release PR at `ddd7d14d`
  ([CI run 42455193839, package job 128652773678](https://github.com/floor/material/actions/runs/42455193839/job/128652773678))
  packs **888,118 B compressed / 4,989,708 B unpacked / 1,549 files**.
  Against published 3.8.2 at `02fbdd21`
  ([CI run 42407831677, package job 128509462814](https://github.com/floor/material/actions/runs/42407831677/job/128509462814)),
  that is **−10,140 B packed / +40,407 B unpacked / −77 files**.
  Both jobs used Node 22.23.3 / npm 10.9.9. The package leaves **31,882 B**
  under the 920,000 B packed ceiling and **129,292 B** under the 5,119,000 B
  unpacked ceiling; neither ceiling changes.

  | Payload (B, raw / gzip / Brotli) | 3.8.2 | 3.9.0 | Change |
  | --- | --- | --- | --- |
  | All JS | 412,840 / 127,312 / 105,645 | 418,953 / 129,264 / 107,214 | +6,113 / +1,952 / +1,569 |
  | Full stylesheet | 637,752 / 58,879 / 41,971 | 640,972 / 59,172 / 42,192 | +3,220 / +293 / +221 |
  | Button stylesheet | 58,901 / 5,220 / 4,022 | 59,523 / 5,300 / 4,082 | +622 / +80 / +60 |
  | Form fixture | 65,250 / 20,387 / 18,174 | 65,398 / 20,431 / 18,243 | +148 / +44 / +69 |

  All-JS gzip leaves **786 B** under its approved 130,050 B ceiling; form
  gzip leaves **19 B** under 20,450 B. Full CSS leaves **4,578 B** under
  63,750 B. Button CSS is exactly **5,300 B**, with **0 B** spare; its ceiling
  does not rise.

  Component payloads below are gzip bytes. Deferred bytes are loaded on
  interaction, in addition to the initial graph.

  | Component payload | 3.8.2 | 3.9.0 | Change | Ceiling | Spare |
  | --- | ---: | ---: | ---: | ---: | ---: |
  | menu | 12,659 | 12,767 | +108 | 13,056 | 289 |
  | menu deferred | 2,121 | 2,143 | +22 | 2,252 | 109 |
  | fab-menu | 8,368 | 8,368 | +0 | 8,550 | 182 |
  | fab-menu deferred | 10,647 | 10,766 | +119 | 10,854 | 88 |
  | split-button | 9,704 | 9,716 | +12 | 9,728 | 12 |
  | split-button deferred | 17,208 | 17,355 | +147 | 17,459 | 104 |
  | select | 13,447 | 13,469 | +22 | 13,516 | 47 |
  | select deferred | 10,618 | 10,733 | +115 | 10,752 | 19 |
  | toolbar | 11,284 | 11,346 | +62 | 11,468 | 122 |
  | all | 125,676 | 126,287 | +611 | 127,200 | 913 |

  All package and component ceilings pass. The 2025 theme opt-in retains its
  separate measured budget rows; default theme-entry ceilings are unchanged.
  No additional budget increase is introduced by this release.

- **Still OPEN: duplicate host names and default wrapper names.**
  Names exposed on both a custom-element host and its inner control remain
  open. Generated factory wrappers retain their existing labels by default;
  `controlLabelOnly` addresses wrapper duplication only when explicitly
  enabled on the four supported factories. It does not suppress author host
  attributes or resolve custom-element host duplication.

## [3.8.2] - 2026-11-08

Keyboard focus visible everywhere.

### Fixed

- **Keyboard focus on drawer, slider, search and field controls (#316).**
  Drawer items, slider handle bars and collapsed search inputs now draw visible
  keyboard focus indicators. Filled text fields and selects retain their active
  underline in forced colours, and navigation bars, rails and drawers distinguish
  focused destinations from the active selection in forced colours.

- **Focus contrast, clipping and stacking across component surfaces (#318).**
  Carousel links draw a contrasting halo behind their focus ring over imagery,
  and their rings follow horizontal and vertical keyline clips. Icon buttons
  use the secondary focus colour; focused buttons, icon buttons and navigation
  items paint above adjacent controls. FAB-menu and time-picker selectors use
  inset rings. Scrollable chips reserve room for their rings, including at
  fractional scroll positions, and keyboard scrolling keeps focused chips in
  view in both left-to-right and right-to-left layouts.

- **Pointer focus and reduced motion (#318).**
  Dialog close-button state layers follow keyboard-visible focus instead of
  remaining after pointer focus. Reduced-motion rules stop transitioning
  outline colour in document styles and element shadow roots.

### Internal

- **Permanent browser checks for keyboard focus (#315, #318).**
  CI checks 53 focusable targets across 20 component families in light, dark
  and forced colours, plus pointer focus and reduced motion. It detects
  insufficient indicator contrast, clipping and sibling occlusion; all known
  focus-gap exceptions are removed. Additional checks cover 240 focus
  measurements across factories and custom elements in left-to-right and
  right-to-left layouts.

- **Release size.**
  The release build at `f772c833`
  ([CI run 42406404092, package job 128505132816](https://github.com/floor/material/actions/runs/42406404092/job/128505132816))
  packs **898,258 B compressed / 4,949,301 B unpacked / 1,626 files**.
  Against v3.8.1 at `a0dd84f3`
  ([CI run 42402063046, package job 128491957329](https://github.com/floor/material/actions/runs/42402063046/job/128491957329)),
  that is **+676 B packed / +3,425 B unpacked**, with the file count unchanged.
  It leaves **21,742 B** under the 920,000 B packed ceiling and **169,699 B**
  under the 5,119,000 B unpacked ceiling; no budget changes.

  `all-js` is **412,840 / 127,312 / 105,645 B** raw/gzip/brotli
  (**+56 / +16 / −51 B**), and the full stylesheet is
  **637,752 / 58,879 / 41,971 B** (**+895 / +132 / +99 B**).
  These measurements include the runtime focus fixes and the 3.8.2 version
  banner. The README rows remain 127.3 kB for all-js and 58.9 kB for full CSS,
  and SIZES.md matches.

## [3.8.1] - 2026-11-08

Hover docs in your editor, and keyboard focus fixes for menus, split buttons and selects.

### Changed

- **Compact hover documentation in the shipped declarations (#308).**
  Declaration comments keep the first summary sentence across wrapped lines
  (or the first line when there is no sentence terminator), parameter names
  whose source tags included descriptions, the first `@default` line and the
  complete `@deprecated` note. Bare parameter tags, `@returns`, `@internal`,
  examples and the remaining prose are omitted. The declaration documentation
  itself adds no runtime JavaScript or CSS.

### Fixed

- **Visible keyboard focus in menus (#310).**
  Keyboard-focused menu items and empty menu surfaces now show a 3px inward
  secondary-colour outline, including in forced colours. Pointer opening
  remains ringless. The previous surface rule passed a selector string as the
  focus-ring mixin's colour argument, producing an invalid outline; menu items
  had no matching outline rule.

- **Keyboard opening of split-button menus (#311).**
  Enter, Space and ArrowDown open on the first non-hidden item, including when
  that item is disabled. ArrowUp opens on the last non-disabled item, falling
  back to the last item if all are disabled. This works with an already-loaded
  menu and an asynchronously loaded menu. The standalone menu opener uses the
  same ArrowUp focus path, replacing its separate timer. Pointer opening keeps
  focus on the menu surface, and `MenuComponent.open(event?, interactionType?)`
  keeps its existing public signature.

- **Visible active-option focus in selects (#312).**
  Keyboard opening and option navigation show a 3px inward secondary-colour
  outline on `.mtrl-menu__item--keyboard-active`. DOM focus stays on the
  `.mtrl-text-field__input` combobox and its existing field indicator is
  preserved. Pointer opening retains the selected option's active state and
  `aria-activedescendant`, while withholding the keyboard outline until
  keyboard interaction.

### Internal

- **Release size.**
  The release build at `dac29446`
  ([CI run 42400952354, package job 128488628262](https://github.com/floor/material/actions/runs/42400952354/job/128488628262))
  packs **897,582 B compressed / 4,945,876 B unpacked / 1,626 files**.
  Against v3.8.0 at `39e2becb`
  ([CI run 42040150024, package job 127289094084](https://github.com/floor/material/actions/runs/42040150024/job/127289094084)),
  that is **+68,384 B packed / +251,344 B unpacked**, with the file count
  unchanged. It leaves **22,418 B** under the 920,000 B packed ceiling and
  **173,124 B** under the 5,119,000 B unpacked ceiling; no budget changes.

  `all-js` is **412,784 / 127,296 / 105,696 B** raw/gzip/brotli
  (**+209 / +118 / +181 B**), and the full stylesheet is
  **636,857 / 58,747 / 41,872 B** (**+150 / +2 / −53 B**). The declaration
  documentation itself adds no runtime JS or CSS; the keyboard fixes move
  those rows, and compressed sizes include the 3.8.1 version banner.
  The README rows remain 127.3 kB for all-js and 58.7 kB for full CSS.
  The select and split-button component rows measure 13,447 / 13,516 B and
  9,704 / 9,728 B gzip against their unchanged budgets, and SIZES.md matches.

## [3.8.0] - 2026-11-06

Colour that adapts at runtime.

### Added

- **The package ships its third-party NOTICE (#303).**
  The tarball carries a `NOTICE` at its root: the SVG path data for the Material
  Symbols and Material Icons glyphs the JavaScript and one stylesheet embed,
  Copyright Google LLC, under the Apache License, Version 2.0, with the full
  licence text and the files that declare them. `package.json`'s `files` packs
  it, and `bun run notice:check` fails a pull request whose tarball lacks it or
  does not name the glyphs. #274's colour-utilities section is added to the
  same file.

- **Runtime colour from a seed or an image (#274).**
  Three new subpaths, none on the root entry. `material/theme` carries
  `createScheme(seed, { variant, mode, contrast })`, returning a Material
  dynamic scheme; `applyScheme(scheme, target, { prefix })`, writing its role
  colours to `--<prefix>-sys-color-*`; and one factory per variant —
  `tonalSpot`, `vibrant`, `expressive`, `fidelity`, `content`, `neutral` and
  `monochrome` — each `(source, dark, contrast) => scheme`. `material/theme/variants`
  carries `createSchemeByName(seed, { variant, mode, contrast })` for a page
  that switches variants at runtime, with all seven factories.
  `material/theme/image` carries `sourceColorFromImage(image)`, the quantizer
  and scorer that find an image's source colour. The seed may be a hex string,
  an ARGB integer or an `Hct`; the defaults are tonal spot — Material's default
  theme — light and standard contrast. A page passes the factory it builds
  with, and the factories a page does not import tree-shake away. Everything a
  caller types against is exported: `Hct` and the `DynamicScheme` type,
  `SchemeFactory`, `SchemeMode`, `SchemeOptions` and `ApplyOptions` beside
  `createScheme` and `applyScheme` on `material/theme`, and `ThemeVariant` and
  `NamedSchemeOptions` beside `createSchemeByName` on
  `material/theme/variants`.

  `applyScheme` writes the 34 roles the stylesheet reads, with the prefix the
  stylesheet was compiled with (`mtrl` by default), so a runtime scheme and a
  Sass theme set the same custom properties; applying it to a section or any
  other element scopes the scheme to that subtree, the "specified area" M3
  describes for a content-based source. The twelve `*-fixed*` roles stay with
  the Sass theme: no style reads them.

  The colour science is ported from Google's material-color-utilities 0.4.0
  (Apache-2.0): 34 files under `src/theme/vendor`, with their copyright and the
  full licence added to the root `NOTICE` #303 already ships (+417 B).
  No dependency is added. The scheme classes themselves are not exported: their
  constructor takes a fourth argument, the colour-spec version, which no option
  here selects, so the 2025 spec branch leaves the shipped graph entirely.
  Parity stays at 0 differences: `test/theme/scheme.test.ts` compares every role
  across 210 combinations — three seeds × seven variants × light and dark ×
  contrast `-1, -0.5, 0, 0.5, 1` — against the pinned material-color-utilities
  0.4.0 values and against the name-based lookup, and asserts that every
  factory returns a scheme pinned to the 2021 spec.

  The default path pays nothing: the root entry does not import the subpath, so
  `dist/index.js` is byte-identical to 3.7.3 at `33b4bbea` and to every main
  commit since — `697ec507`, `81467ef2` and `1ce5ff6d` all hash
  `878b39f7972b33456a9a143f4fcb3c4273f5d8fa714928d4e500c8f9be5a21c2` in
  their CI dist artifacts — and the `all-js`,
  `button-initial` and component rows are unchanged. The subpath adds no
  stylesheet: a scheme is written into the token properties the sheet already
  reads.

  `theme-runtime:check`, a new browser check in the styles group, decodes a
  canvas image, makes a scheme from its source colour and applies it to one
  section of a two-section page: the filled and text buttons inside the section
  draw the new primary, the ones outside keep the page's, the document root
  keeps its own tokens, and the section's 34 roles read back equal to the same
  seed taken through the hex entry. The check waits for the transitions the
  scheme starts rather than sleeping, and races them with a 2s deadline that
  fails with a named message.

  Material sources (read 2026-11-05):
  [choosing a source](https://m3.material.io/styles/color/dynamic/choosing-a-source),
  [content-based source](https://m3.material.io/styles/color/dynamic/content-based-source),
  [choosing a colour scheme](https://m3.material.io/styles/color/choosing-a-scheme).

### Changed

- **Status colours harmonise with each theme and reach 7:1 at high contrast
  (#275).**
  The three semantic status seeds — `success` `#007B5A`, `warning` `#DD6D06`,
  `info` `#0061A4` — are blended toward each theme's primary colour, capped at
  15° in HCT hue, and the `X` and `on-X` tonal pairs are resolved with
  Material 3's custom-colour contrast curves: `ContrastCurve(3, 4.5, 7, 7)`
  against `highestSurface` for `X`, and `ContrastCurve(4.5, 7, 11, 21)` for
  `on-X` against `X`. The build emits the six roles — `success`, `on-success`,
  `warning`, `on-warning`, `info`, `on-info` — across all 20 themes, in light
  and dark and at standard (`0`), medium (`0.5`) and high (`1`) contrast; the
  runtime scheme gains the same six roles, 40 in all.

  All 360 status contrast pairs reach at least 4.5:1 at standard and medium
  contrast and at least 7:1 at high contrast (`[data-contrast="high"]` and
  `@media (prefers-contrast: more)`); `warning` stays inside the 36.5–66.4°
  orange HCT hue band in every light theme at every contrast level and in
  every dark theme at standard contrast (the high-contrast theme's own dark
  scheme excepted); and resolving the status roles leaves `error`, `on-error`,
  `error-container` and `on-error-container` identical to a fresh scheme's
  output across all 210 parity combinations and across sequential scheme
  evaluations.

  Under the `baseline` light theme the values change: `success` from
  `rgb(0, 108, 78)` to `rgb(0, 107, 94)`, `warning` from `rgb(151, 72, 0)` to
  `rgb(167, 58, 16)`, and `info` from `rgb(0, 97, 164)` to `rgb(55, 91, 169)`.
  To keep the previous un-harmonised `baseline` light colours, override the
  tokens on `:root`:

  ```css
  :root {
    --mtrl-sys-color-success: rgb(0, 108, 78);
    --mtrl-sys-color-warning: rgb(151, 72, 0);
    --mtrl-sys-color-info: rgb(0, 97, 164);
  }
  ```

  **Size:** on its push run (`1ce5ff6d`, run 42030849095, package job
  127257100164), against #274's push run (`81467ef2`, run 42023890411, package
  job 127233550950): the `full-css` row 620,654 → 636,707 raw (+16,053),
  57,596 → 58,745 gzip (+1,149) and 41,460 → 41,899 brotli (+439); `base-css`
  40,809 → 43,122 raw, 2,939 → 3,018 gzip; `button-css` 56,592 → 58,905 raw,
  5,137 → 5,221 gzip; `select-css` 83,848 → 86,161 raw, 7,930 → 8,016 gzip;
  `slider-css` 53,073 → 55,386 raw, 4,743 → 4,828 gzip; `navigation-rail-css`
  55,067 → 57,380 raw, 5,123 → 5,205 gzip; `base-lite-css` 12,999 → 13,008
  raw, 1,644 → 1,649 gzip. `all-js`, the SSR rows and every component entry
  row are unchanged. In `README.md` and `npm-readme.md` the base row moves
  from 2.9 to 3.0 kB, base and button from 5.1 to 5.2, and the full
  stylesheet from 57.6 to 58.7.

  `TARBALL_BYTES` moves from 865,000 to 920,000 by owner decision on
  2026-11-05, set when #275's branch packed 913,528 B and before #300
  normalized the packed Sass; `1ce5ff6d` now packs 828,974 B. No stylesheet
  or consumer budget moved.

  Material sources (read 2026-11-05):
  [defining new colours](https://m3.material.io/styles/color/advanced/define-new-colors),
  [adjusting existing colours](https://m3.material.io/styles/color/advanced/adjust-existing-colors),
  [how the system works](https://m3.material.io/styles/color/system/how-the-system-works).

### Fixed

- **The packed declarations ship their `@deprecated` notes (#306).**
  `printDeclarationModule` blanked every comment range, so `@deprecated`
  never reached `dist/*.d.ts`: a typed consumer of the packed package got no
  deprecation diagnostic from TypeScript (6385/6387), and an editor had
  nothing to show for any option. The printer now keeps a JSDoc block that
  carries `@deprecated`, whole and on the declaration it documents, and still
  strips prose-only JSDoc, line comments, plain block comments and licence
  banners. `declaration-docs:check`, a new CI step, reads the packed package
  through its own `exports` as a typed consumer: root `material` must report
  6385/6387 for `fab.setPosition` and `fab.getPosition`,
  `material/components/fab` must report `setPosition` deprecated,
  `material/elements` must report `FabSpec["attributes"].position` deprecated,
  and a generated `material/react` adapter consumer must compile the entry and
  report the first deprecated value export it finds; no adapter value export
  is deprecated today, so on this head the adapter case is the compile. Each
  consumer must also compile with no semantic diagnostics. Against the
  declarations main shipped, all four names fail.

  **Size:** at its merge `1bd75ec8` (push run 42034676271, package job
  127270194588) the tarball packs 829,198 / 4,694,532 / 1,626: +224 packed
  and +769 unpacked against #275's `1ce5ff6d` (828,974 / 4,693,763 / 1,626),
  90,802 bytes under the 920,000 ceiling.
  Keeping every JSDoc block was measured on CI at 972,818 packed / 5,180,608
  unpacked, over both ceilings, so the prose does not ship.

### Internal

- **Licence banners survive the build, and the build refuses a module that
  lost one (#274).**
  Every shipped theme `.js` keeps its Apache-2.0 banner. The banner loss was
  measured on the size probes: `stripRuntimeComments` routed only modules
  containing `__PURE__` through the banner-keeping printer, and the ported
  files have `__PURE__` nowhere, so 27 of them reached `dist` without the
  banner. Now a module carrying a kept comment (`/*!`, `@license`,
  `@preserve`, a pure annotation) takes the banner-keeping printer, and a
  module carrying none takes the same comment-free printer as before, byte for
  byte. A build guard fails the build, naming the file and the comment, when a
  kept comment the source has is missing from the stripped output. The
  red-on-main test `test/build/licence-banners.test.ts` fails against main's
  `scripts/build-modules.ts` — 5 tests, the first on
  `src/theme/vendor/dislike/dislike_analyzer.js keeps its licence banner`,
  with the banner absent from the output — and passes on the branch. No kept
  comment outside the ported theme files exists in `src`, so the rest of
  `dist` is unchanged by that commit.

- **The size cost of runtime colour.**
  New consumer rows, `consumer:check` initial gzip: `theme` 17,266 B (budget
  17,450, ceiling 20,500) and `theme-image` 20,821 B (budget 21,050, ceiling
  24,000) at #275's merge `1ce5ff6d` (push run 42030849095, components-b job
  127257100434); #274's merge `81467ef2` measured 17,037 and 20,593 (push run
  42023890411, components-b job 127233551233). Each budget is its measurement
  plus max(1%, 100 B), rounded up to the next 50.

  Tarball, CI packer (Node 22.23.3 / npm 10.9.9), each a push run: 3.7.3 at
  `33b4bbea` packs 777,600 B compressed, 4,475,560 B unpacked, 1,581 files
  (run 42019967423, package job 127220397593); #303 at `697ec507` packs
  781,664 / 4,487,507 / 1,582 (run 42021222008, package job 127224500961) —
  +4,064 / +11,947 / +1, the `NOTICE`; #274 at `81467ef2` packs 822,426 /
  4,647,253 / 1,626 (run 42023890411, package job 127233550950) — +40,762 /
  +159,746 / +44 against #303; #275 at `1ce5ff6d` packs 828,974 / 4,693,763 /
  1,626 (run 42030849095, package job 127257100164) — +6,548 / +46,510 / 0
  against #274.

  The unpacked deltas are byte-exact: #274 adds 44 files, all `dist/theme`
  modules, and appends 417 B to the `NOTICE` and 116 B to `package.json`.
  #275 adds no file; its +46,510 unpacked bytes are the status rules' output —
  `dist/styles.css` +11,322, `dist/styles/contrast.css` +1,224,
  `dist/styles/base.css` +612, `dist/themes` +18,666, `dist/theme` +1,099 and
  the normalized theme Sass under `src/styles/themes` +13,587. The compressed
  deltas are not the sum of their parts, so each row is the measured tree.

- **The size cost of the release.**
  On the release head `e8d635c3` (run 42036075729, package job 127274843027)
  the packed tarball measures 829,198 B compressed, 4,694,532 B unpacked and
  1,626 files, identical to the base `1bd75ec8` (run 42034676271, package
  job 127270194588). `all-js` (412,575 / 127,178 / 105,515), `base-css`
  (43,122 / 3,018 / 2,301), `button-initial` (22,463 / 7,563 / 6,778) and
  the SSR entry (308,739 / 112,609 / 91,640) are identical too. The rows that
  move are compressed-only: `full-css` brotli 41,899 → 41,925 (+26) at the
  same raw and gzip; `base-lite-css` gzip 1,649 → 1,650 (+1); `button-css`
  brotli 3,995 → 4,001 (+6); `select-css` brotli 6,589 → 6,595 (+6);
  `slider-css` brotli 3,689 → 3,684 (−5); `navigation-rail-css` brotli
  4,035 → 4,032 (−3). The cause is the version stamp in every shipped
  licence banner changing one digit (`material v3.7.3` → `material v3.8.0`)
  at identical length; every budget row stays green and no ceiling moved.

## [3.7.3] - 2026-11-05

Lighter, correct component styles.

### Changed

- **The packed Sass sources are normalized at publish time (#300).**
  The `.scss` files the package ships now leave the tarball without the
  silent (`//`) comments and indentation that never reach a consumer's CSS.
  Loud comments, strings, `url()` data and custom-property values stay byte
  for byte, and the compiled CSS is byte-identical for all 11 public Sass
  entries: the package job compiles each entry from the packed tarball and
  from the checkout and compares the two on every pull request. A generated
  theme's origin header — the line md3.io reads from the installed package —
  is the one silent comment kept, and all 14 themes keep theirs.

  **Size:** at its merge (`f3cc6037`, push run 42017705644, package job
  127212732299), against #298's merge as the previous main push (`91c4627f`,
  run 42008536693, package job 127181840071): the packed tarball 857,184 →
  777,599 bytes compressed (−79,585, about 79.6 kB) and 4,776,811 →
  4,475,560 unpacked (−301,251), 1,581 files, unchanged. Every size row is
  untouched — `all-js` 412,575 / 127,178 / 105,515, `full-css` 620,654 /
  57,596 / 41,451, `select-css` 83,848 / 7,930 / 6,554 and `slider-css`
  53,073 / 4,743 / 3,644, with the SSR, slider and base rows as they were.
  No budget or ceiling moved, and no `SIZES.md`, `README.md` or
  `npm-readme.md` row moves.

### Removed

- **The card's dead loading, expandable and swipeable styles (#278).**
  The card's loading, expandable and swipeable members were removed from the
  factory in 3.0.0, and the module that produced their markup stopped
  shipping in 3.3.3. The stylesheets went on styling that markup anyway, in
  all three sheets a consumer can load. Removed: `.mtrl-card__loading-overlay`,
  `.mtrl-card__loading-spinner`, `.mtrl-card__expandable-content`,
  `.mtrl-card__expand-button` (base, `::before` and
  `[aria-expanded="true"]::before`), `.mtrl-card--swipeable`,
  `.mtrl-card__swipe-left-action`, `.mtrl-card__swipe-right-action` and
  `.mtrl-card--state-loading` — eight classes — with `@keyframes card-spinner`.
  `.mtrl-card--dragging` stays: the draggable path in
  `src/components/card/config.ts` adds and removes it.

  One source fed all three files: `dist/styles.css` compiles `main`, and
  `dist/styles/card.css` and `dist/elements/css/card.css` both compile
  `components/card`, the card element's `styles: ["card"]`. Nothing the
  package ships applies these names any more — the two constants that
  remain, `LOADING` and `EXPANDED`, are reserved names nothing reads — and a
  new test, `test/styles/dead-card-css.test.ts`, compiles the source behind
  each of the three sheets and asserts none of the nine tokens appears. It
  fails on the pre-release base `d78de9e4` and passes on the merged pull
  requests.

  There is no visual change. In an independent browser check across five
  documented card configurations in light and dark, the computed geometry
  and colours of every node matched, and the full-page screenshots were
  byte-identical: SHA-256
  `58702928c9b4a08ab75b62ede088703684a60aa92452c58784d74f1bbaae803a`
  (light) and
  `967ad11d2f4eead6d4968b59d8f380ce9bf0dd6d0790d728c196fd68c3eedf93`
  (dark).

  **Size:** at its merge (`71824018`, push run 42000192075, package job
  127153577689), against the previous main push (`9ecfc6e6`, run 41998230130,
  package job 127146939974): the `full-css` row 628,436 → 627,009 raw
  (−1,427), 58,667 → 58,292 gzip (−375) and 42,173 → 41,911 brotli (−262);
  the packed tarball 862,631 → 861,193 bytes compressed (−1,438), 4,828,612 →
  4,820,848 unpacked (−7,764), 1,582 files, unchanged. Per built file, from
  the two CI dists at gzip level 9 and not additive: each of
  `dist/styles.css`, `dist/styles/card.css` and `dist/elements/css/card.css`
  loses exactly 1,484 raw bytes; gzipped, 57,007 → 56,636 (−371), 2,189 →
  1,844 (−345) and 1,925 → 1,577 (−348). No budget or ceiling moved, no
  `SIZES.md` row changes, and the full-stylesheet row in `README.md` and
  `npm-readme.md` moves from 58.7 to 58.3 kB.

- **The dialog, menu, select, slider, tabs and timepicker dead styles (#280).**
  Fourteen selector groups with no producer in `src/` are removed from six
  component sheets: the dialog's icon and icon-content rules and their
  header sibling, its `content--scrollable` and `content--emphasis`
  modifiers and its fullscreen overlay arm; the menu's
  `--position-top-start` / `--position-top-end` arms (the live
  `--position-top` stays); the select's `--open` descendant text-field
  rules, `--disabled`, `--error` trailing icon and `--small` / `--large`
  arms; the slider's singular `__tick`; the tabs' class-based
  `--hover` / `--focus` / `--pressed` button arms, `__scroll-indicator`
  and `__scroll-button`; and the timepicker's `__sr-only`.

  There is no visual change. In an independent browser check across 110
  cases — the six components in their documented configurations, light and
  dark, including hover, keyboard focus and pressed states driven by real
  pointer and keyboard input — every computed geometry, colour and
  full-page screenshot hash matched. A new test,
  `test/styles/dead-component-css.test.ts`, compiles the source behind the
  full sheet and both per-component sheets and asserts none of the removed
  selectors appears; it fails on the pre-release base `d78de9e4` and passes
  on the merged pull requests.

  **Size:** at its merge (`ddaa7c2b`, push run 42002927172, package job
  127162755350), against #278's merge as the previous main push (`71824018`,
  run 42000192075, package job 127153577689): the `full-css` row 627,009 →
  620,670 raw (−6,339), 58,292 → 57,596 gzip (−696) and 41,911 → 41,467
  brotli (−444); `select-css` 8,083 → 7,930 gzip (−153) and `slider-css`
  4,757 → 4,744 gzip (−13); the packed tarball 861,193 → 857,928 bytes
  compressed (−3,265), 4,820,848 → 4,791,723 unpacked (−29,125), 1,582
  files, unchanged. No budget or ceiling moved, no `SIZES.md` row changes,
  and the full-stylesheet row in `README.md` and `npm-readme.md` moves from
  58.3 to 57.6 kB.

### Fixed

- **The slider on large sizes (#281).**
  On large sliders a piece of track could vanish near the extremes: on a
  320px track an XL slider at 10% drew no active piece and at 90% no trailing
  one. The bar's outer ends were clipped square instead of carrying the
  track's rounded end, and the stop dot's centre sat one corner radius in
  from the end — 8 / 8 / 12 / 16 / 28px by size — instead of 6dp.

  The cause was the track itself: one rounded box with `overflow: hidden`
  that clipped its children, while each piece of track inside it was a square
  rectangle carrying only the 2dp inside corner at a handle gap. A piece
  shorter than the corner radius was dropped rather than rounded, because a
  clipped sliver would have shown. Now the track neither rounds nor clips:
  each piece carries its own corners — the outer corner where it reaches an
  end of the slider, written through the shape token
  (`--mtrl-sys-shape-corner-small` through `-extra-large`, by size) so a
  theme's corner scale reaches it, and the 2dp inside corner at a gap — with
  the pair turning with the axis, so a mirrored or vertical slider puts the
  outer end on its own side. A short piece keeps its end and its radii scale
  to fit. The stop dot's centre is 6dp from the end of the track at every
  size. A discrete slider (`ticks`) still ends its track on its first and
  last tick: a piece that would only fill the inset before or after an end
  tick is dropped, so the end tick is the track's visual end.

  `scripts/check-slider.ts`, the Chromium check, reads the L (corner 16) and
  XL (corner 28) sliders' piece boxes and computed radii at 0, 5, 10, 50, 90,
  95 and 100 percent of a 320px track, and every value 0–100 of an XL slider:
  the active piece starts at the track's start and measures the value less
  the 8px gap, the trailing piece runs from one gap past the handle to the
  track's end, the stop's centre is 314px — 6px from the end — at every value
  below 100%, and the pieces' corners are the size's outer corner and 2px at
  the gaps. Vertical and RTL sliders turn the corner pair with the axis; a
  discrete slider at min and at max, all five sizes, LTR and RTL, light and
  dark, keeps the end tick as the track's end.
  `test/components/slider/slider.test.ts` follows: the stop's inline position
  (`calc(100% - 8px)`, was `calc(100% - 10px)`), the short piece (now kept,
  was "is not drawn") and the per-size corners as shape tokens. Both fail on
  main `d78de9e4` — the browser check with `standard end stop: 312 where M3
  puts 314`, the unit tests with six assertions — and pass on the branch,
  14/14 jobs.

  **Size:** at its merge (`81b3234a`, push run 42007247411, package job
  127177390402), against #280's merge as the previous main push (`ddaa7c2b`,
  run 42002927172, package job 127162755350): the slider entry 34,967 →
  35,210 raw, 12,165 → 12,248 gzip (+83) and 11,018 → 11,098 brotli (+80);
  `all-js` 412,325 → 412,575 raw, 127,086 → 127,178 gzip (+92) and 105,325 →
  105,515 brotli (+190); `slider-css` 53,089 → 53,073 raw (−16), 4,744 →
  4,743 gzip (−1) and 3,650 → 3,644 brotli (−6); the `full-css` row 620,670 →
  620,654 raw (−16), its gzip unchanged at 57,596 and its brotli 41,467 →
  41,451; the packed tarball 857,928 → 858,218 bytes compressed (+290),
  4,791,723 → 4,792,400 unpacked (+677), 1,582 files, unchanged. In
  `SIZES.md` the slider row moves from 33.7 KB minified and 11.8 KB gzip to
  33.9 and 11.9 (+8.8 KB over core, unchanged), and the all row from 390.7 /
  122.5 / +119.5 to 391.0 / 122.6 / +119.6, deferred +2.1 unchanged; the
  all-js row in `README.md` and `npm-readme.md` moves from 127.1 to 127.2
  kB. No budget or ceiling moved.

- **The nested `dist/package.json` is no longer packed (#298).**
  The build writes `dist/package.json` — a 15,615-byte export map — so that
  its module and declaration prunes can read the relocated export map in
  place, but nothing resolves it: it is not an export target and has no
  runtime role, since `dist` inherits the root `type` and `sideEffects`. It
  shipped in the tarball anyway, one file no runtime reads. The manifest's
  `files` now excludes it (`"!dist/package.json"`), and the build still
  writes it for its own prunes. The package job asserts the packed list
  carries no nested manifest, so dropping the exclusion fails the size check
  with the tarball CI would publish, and a new test,
  `test/build/packed-manifest.test.ts`, pins both halves — the build's output
  and its absence from `files`.

  **Size:** at its merge (`91c4627f`, push run 42008536693, package job
  127181840071), against #281's merge as the previous main push (`81b3234a`,
  run 42007247411, package job 127177390402): the packed tarball 858,218 →
  857,184 bytes compressed (−1,034), 4,792,400 → 4,776,811 unpacked
  (−15,589 — the dropped manifest (15,615 B) less the 26 B `files` entry that
  excludes it), 1,582 → 1,581 files. The bundle
  rows are untouched: `all-js` 412,575 raw / 127,178 gzip / 105,515 brotli
  and `full-css` 620,654 / 57,596 / 41,451, as are the SSR rows (inline
  253,639 / 5,325 / 2,906, link 42,991 / 1,046 / 675) and the SSR entry
  (308,739 / 112,609). No budget or ceiling moved, no `SIZES.md` row
  changes, and no `README.md` or `npm-readme.md` row moves.

## [3.7.2] - 2026-11-05

Component sheets stand alone.

### Fixed

- **The factory stylesheets no longer need the base reset (#266).**
  With `material/styles/base-lite` — or any page that does not load
  `material/styles/base` — five component families lost the geometry the
  reset gives them: the text field's root and input (and the select, which
  reuses the input) stood 88px tall instead of 56; the small top app bar
  measured 632px inside a 600px box; the bottom app bar 104px instead of
  80; the checkbox 56px instead of 48; the radio label 56px instead of 48;
  and the date picker's month and year buttons carried the user agent's
  `1px 6px` padding instead of none.

  Each sheet now declares the one declaration the reset supplied:
  `box-sizing: border-box` on the text-field input, on the top app bar's
  root and its medium and large rows, on the bottom app bar's root, on the
  checkbox's root and on the radios label; and `padding: 0` on the date
  picker's month and year buttons. There is no visual change with the full
  base: the reset already applies those values to every element and every
  button, so the rules restate the values in force, and the browser
  screenshots are byte-identical.

  A new browser check, `component-sheets:check` in the `browser (styles)`
  group, loads the built `dist/styles/base-lite.css`, the ripple utilities
  and the seven component sheets into one Chromium page with no reset,
  mounts the built factories, and asserts that geometry; it also asserts
  that the page's body computes `content-box`, so a reset leaking into the
  page fails the check rather than hiding the defect. Every sheet must
  exist in `dist/`, which is the build's own evidence that the sheet is
  standalone. The check lives in `scripts/`, which `package.json`'s
  `files` does not ship, so it adds nothing to the package.

  **Size:** on main at `0caeeb6b` (the release base, push run 41944355130,
  package job 126973103232), the packed tarball measures 862,631 bytes
  compressed, 4,828,612 unpacked, 1,582 files (3.7.1: 862,354 / 4,827,107
  / 1,582 — +277 compressed, +1,505 unpacked, same file count). The
  growth is the six added declarations alone, which the package carries
  twice: in the shipped Sass sources under `src/styles` and in the
  compiled CSS under `dist`. The full stylesheet moves 628,272 → 628,436
  raw (+164, exactly the six added declarations; `select.css` itself does
  not change) and 58,669 → 58,667 gzip (−2, a cross-chunk dictionary
  shift), 42,116 → 42,172 brotli (+56). The `select-css` entry carries the
  text-field input's 22 bytes: 85,081 → 85,103 raw, 8,080 → 8,083 gzip,
  6,678 → 6,675 brotli. Every other packed row is byte-identical,
  including all-js, the SSR entry, base-css and base-lite-css; no budget
  or ceiling moved, every per-component budget check passes, and no
  `SIZES.md` or README size row changes.

### Internal

- **The size cost of the standalone sheets.**
  Against 3.7.1's own package job (all-js 412,325 raw / 127,086 gzip /
  105,325 brotli; base-css 40,809 / 2,939 / 2,244; base-lite-css 12,999 /
  1,644 / 1,305; full-css 628,272 / 58,669 / 42,116; select-css 85,081 /
  8,080 / 6,678; tarball 862,354 bytes compressed / 4,827,107 unpacked /
  1,582 files), main at `0caeeb6b` measures full-css 628,436 / 58,667 /
  42,172, select-css 85,103 / 8,083 / 6,675, tarball 862,631 / 4,828,612 /
  1,582, and every other row unchanged. The 164 raw bytes are the six
  added declarations; the two gzip figures move by −2 and +3 through
  cross-chunk dictionary sharing rather than the rules themselves, and
  the brotli figures by +56 and −3. Measured on main at `0caeeb6b`, the
  release base's push run 41944355130, package job 126973103232; the
  release PR itself changes only the CHANGELOG and the version field. No
  ceiling moved, every per-component budget check passed (all: 125,455
  gzip against 127,200; list: 6,838 against 7,014), and no `SIZES.md` or
  README size row changed.

## [3.7.1] - 2026-11-05

Lighter modals.

### Changed

- **The modal components ship less code (#267, #268).**
  The shared modal layer and the focus helpers behind dialogs, sheets,
  drawers and pickers are slimmed, and the `<dialog>` `cancel` handling is
  centralized in one place, with no public API change and no event payload
  or DOM contract change.

  #267 removes `onModalEscape`'s dependence on `eventsFrom`: a per-`Window`
  capture-listener reference count and the opening-event clock recorded on
  the Escape stack entry replace it, so `dialog`, `bottom-sheet`,
  `side-sheet`, `drawer`, `timepicker` and `search` tree-shake
  `eventsFrom` out of their bundles completely, while `menu` still
  tree-shakes `onModalEscape`. The `layer.ts` state — hidden elements,
  opening order and the per-window count — becomes one `WeakMap`, and the
  top-layer, inert, Escape and tab-wrap helpers are compacted;
  `activeElementOf` is untouched, so non-modal components do not move. The
  seven modal components drop their duplicate `cancel` listener and their
  `handleCancel` / `onCancel` / `asking` boilerplate, and the capture-phase
  `cancel` listener on `<m-dialog>` and `<m-drawer>` still runs first and
  can refuse closure with `preventDefault()` and
  `stopImmediatePropagation()`.

  #268 removes the glue the components kept beside that layer: `dialog`
  routes `beforeopen` / `beforeclose`, open/close/afteropen/afterclose and
  its timer and focus-frame teardown through shared `emit` / `ask` /
  `stopOpen` helpers; `bottom-sheet` and `side-sheet` unify their
  trap/stack and scrim/backdrop handlers; `drawer` derives its layered
  state from the top-layer element instead of a per-module `WeakSet`;
  `datepicker` folds its Escape and `eventsFrom` references into one; and
  `timepicker` folds its click-outside handler into the dialog listener.

  **Behaviour:** No behaviour change from 3.7.0. The centralized cancel
  keeps the event cancelable and emits it only for the top-layer dialog
  and drawer, as before — not for every modal — and `datepicker`,
  `timepicker`, `search`, `bottom-sheet` and `side-sheet` still close from
  the Escape callback, so a capture listener cannot newly refuse Escape on
  them. The shared glue keeps an already-open non-top sheet from trapping
  at construction, and keeps the top-layer Tab listener across close and
  reopen. Both review fixes restore 3.7.0 behaviour that intermediate
  heads had changed; those heads never shipped.

  **Size:** The whole root bundle drops 342 bytes gzip — `all-js` 127,428
  → 127,086 (raw 414,644 → 412,325) — and the packed tarball drops 449
  bytes (862,803 → 862,354). Every component row that moves is smaller, in
  gzip bytes: dialog 12,598 → 12,440; bottom-sheet 7,361 → 7,185;
  side-sheet 6,839 → 6,653; drawer 8,481 → 8,365; datepicker 13,041 →
  12,995; timepicker 11,256 → 11,159; search 11,134 → 11,041; menu 12,697
  → 12,660; fab-menu 8,369 → 8,366; snackbar 12,236 → 12,223; tooltip
  6,165 → 6,149; list 6,839 → 6,838. No deferred row grows: fab-menu
  10,666 → 10,636; menu 2,122 → 2,119; select 10,650 → 10,623;
  split-button 17,245 → 17,210. Every budget check passes and no ceiling
  moved.

### Internal

- **The size cost of the modal diet.**
  Against 3.7.0's published package job (main `9a98d851`, push run
  41802819451, package job 126482889118): the packed rows, raw / gzip /
  brotli, are `all-js` 414,644 / 127,428 / 105,827 against 412,325 /
  127,086 / 105,325 (−2,319 / −342 / −502); the full stylesheet 628,272 /
  58,669 / 42,181, the inline SSR page 253,639 / 5,325 / 2,906 and the SSR
  entry 308,739 / 112,609 / 91,640 are byte-identical; `base-lite-css` is
  12,999 / 1,644 / 1,306 against its 1,750-byte budget; and the packed
  tarball is 862,354 bytes compressed / 4,827,107 unpacked in 1,582 files
  against 862,803 / 4,830,984 in the same number of files — 449 bytes
  smaller packed and 3,877 unpacked. The one brotli-only move is
  `navigation-rail` 6,407 → 6,419 (+12) with raw and gzip equal; as the
  ES2022 release reported, gzip is the gate and it passes.

  The size table's rows move with the code (minified / gzip / vs core, as
  `SIZES.md` prints them): dialog 38.7 KB / 12.3 KB / +9.3 KB against 37.5
  / 12.1 / +9.1; bottom-sheet 19.9 / 7.2 / +4.1 against 19.2 / 7.0 /
  +4.0; side-sheet 18.3 / 6.7 / +3.6 against 17.6 / 6.5 / +3.5; drawer
  23.4 / 8.3 / +5.2 against 22.9 / 8.2 / +5.1; datepicker 37.2 / 12.7 /
  +9.7 against 37.1 / 12.7 / +9.7; timepicker 31.6 / 11.0 / +8.0 against
  31.4 / 10.9 / +7.9; search 32.4 / 10.9 / +7.8 against 32.0 / 10.8 /
  +7.7; menu 38.6 / 12.4 / +9.4 against 38.4 / 12.4 / +9.3; and the `all`
  row 393.0 / 122.9 / +119.8 against 390.7 / 122.5 / +119.5, its +2.1 KB
  deferred figure unchanged. The exact gzip behind the table, from the
  budget lines: dialog 12,598 → 12,440; bottom-sheet 7,361 → 7,185;
  side-sheet 6,839 → 6,653; drawer 8,481 → 8,365; datepicker 13,041 →
  12,995; timepicker 11,256 → 11,159; search 11,134 → 11,041; menu 12,697
  → 12,660; fab-menu 8,369 → 8,366; snackbar 12,236 → 12,223; tooltip
  6,165 → 6,149; list 6,839 → 6,838; and no deferred row grows (fab-menu
  10,666 → 10,636; menu 2,122 → 2,119; select 10,650 → 10,623;
  split-button 17,245 → 17,210). The budget's `all` scenario is 125,800 →
  125,455 bytes gzip against its unchanged 127,200-byte budget.

  The 40 `adapters:size` element pages (brotli) are 907 bytes smaller in
  all: 14 rows down, 23 identical, and three up by cross-chunk dictionary
  drift (slider +22, navigation-bar +4, list +3); every import stays
  within the check's 1,700-byte brotli ceiling over its element.

  Measured on main at `1cd4f82e`, push run 41939743447, package job
  126957651455; this release changes only the CHANGELOG and the version
  field. `SIZES.md` already carries the merged tree's rows, measured at
  `af69fe66`, and no README size row moves: the README prints `all-js` at
  127.1 kB, which is the 127,086 the package job measured. No ceiling
  moved, and every budget check passed.

## [3.7.0] - 2026-11-04

ES2022 browser JS.

### Changed

- **The browser JavaScript compiles at ES2022 (#264).**
  The published browser JavaScript now compiles at ES2022 instead of
  ES2020, as one whole-dist target; `useDefineForClassFields: false` keeps
  today's assignment semantics for class fields, where at ES2022 the
  TypeScript default flips them to `Object.defineProperty` definitions (the
  flag differs from that default in two shipped files). The floor is
  measured, not assumed: parsing all 642 JS files of the published 3.5.4
  package with acorn 8.18 finds 186 that fail ES2019, 185 of which parse at
  ES2020 — so the browser floor today is ES2020, carried by optional
  chaining (153 files) and `??` (127 files) — and exactly one file,
  `dist/ssr/index.js`, that already fails ES2020 and ES2021 and ships
  logical assignment and native private fields; no file fails ES2022. The
  README's browser-support section names the new floor, and
  `npm-readme.md` carries the same sentence. The emit is smaller: of the
  560 shipped tsc-emitted files, 545 are byte-identical and 15 shrink by
  4,223 bytes raw in all — 4,026 of them `dist/elements/define.js`, the
  only file with native private members and methods (it also gains two
  static blocks for its static class fields) — while the other 14 drop 9 to
  21 bytes each as `??=` stays native. Element pages measured from the
  packed package — each component's `define*` element plus its CSS, in
  brotli — are all down and none grows: 15,695 bytes over all 40 rows,
  mean 392, range 289 to 463. The component initial and deferred rows
  (`SIZES.md`, gzip) are byte-identical to main's — the factory pages carry
  none of the element runtime, and every deferred value is unchanged — so
  the table needs no update. The packed-consumer rows that do move:
  `all-js` 127,444 → 127,428 bytes gzip (−16), `form` 20,393 → 20,387 (−6),
  `button-initial` 7,566 → 7,563 (−3), and `button`, `slider`,
  `navigation-rail` and `text-field` by 2 to 3; apart from the SSR entry
  below, no gzip row grows, and every budget stays green. (`all-js` brotli
  moves +160 bytes and `button` +6 bytes: cross-chunk dictionary drift;
  `size` and `size:check` are the gate and both pass.) The one row whose
  gzip grows is the SSR entry: 112,599 → 112,609 bytes gzip (+10; raw
  308,694 → 308,739, +45; brotli +77). Cause: the `dist/ssr` build now
  applies the explicit `useDefineForClassFields: false`, so its copy of the
  classes assigns instance fields in the constructor where Bun left them
  native — which is how the browser dist has always emitted them — and it
  stays inside `size:check`'s SSR budget, with the SSR consumer and browser
  checks green.

  **Compatibility:** The browser JS now requires an ES2022-capable parser
  (it was ES2020); bundlers that parse ES2020 but not ES2022 should update.

### Internal

- **The published syntax floor is checked (#264).**
  `bun run syntax:check` parses every `.js`, `.mjs` and `.cjs` file the
  package ships at `ecmaVersion: 2022` with acorn 8, and fails with
  file:line:column on the first file that needs a later edition. It runs in
  the package job on the build's dist, so the floor cannot drift silently.
  `test/build/syntax-floor.test.ts` passes what the ES2022 target emits —
  private members, a static block, class fields, private-in — and fails a
  regex `v` fixture (ES2024, first asserted valid at `ecmaVersion: 2024`)
  with file, line and message; it reads `.js`, `.mjs` and `.cjs` in
  subdirectories and ignores declarations, CSS and JSON.
  `test/build/ci-commands.test.ts` keeps the command in the CI list.

- **The size cost of the ES2022 target: a smaller package, and one row
  larger.**
  Against 3.6.0's published package job: `all-js` 414,644 raw / 127,428
  gzip / 105,827 brotli against 414,669 / 127,444 / 105,667; the full
  stylesheet 628,272 / 58,669 / 42,164 and the inline SSR page 253,639 /
  5,325 / 2,906, byte-identical; and the packed tarball 862,802 bytes
  compressed, 4,830,984 unpacked in 1,582 files against 863,526 and
  4,837,005 in 1,582 files — 724 bytes smaller packed and 6,021 unpacked in
  the same number of files. Every one of the 40 `adapters:size` element
  pages is smaller, like-for-like: 15,695 bytes brotli in all, mean 392,
  range 289 to 463; every adapter import stays within the check's
  1,700-byte brotli ceiling over its element. The component rows that move
  (raw / gzip / brotli): `form` 65,250 / 20,387 / 18,174 against 65,257 /
  20,393 / 18,225; `button-initial` 22,463 / 7,563 / 6,778 against 22,466
  / 7,566 / 6,774; `button` 41,301 / 13,940 / 12,648 against 41,304 /
  13,942 / 12,642; `slider` 34,967 / 12,165 / 11,018 against 34,970 /
  12,167 / 11,036; `navigation-rail` 19,340 / 7,072 / 6,407 against
  19,346 / 7,075 / 6,412; `text-field` 30,836 / 9,517 / 8,571 against
  30,842 / 9,520 / 8,574; and the SSR entry 308,739 / 112,609 / 91,640
  against 308,694 / 112,599 / 91,563 (+45 / +10 / +77, the cause in the
  Changed section). base-lite-css is 12,999 / 1,644 / 1,306 against its
  1,750-byte budget, and the `size` table's 41 rows are byte-identical to
  main's, so SIZES.md needs no update. Measured on main at 5fc52c21, push
  run 41800107765, package job 126473784266; this release changes only the
  CHANGELOG and the version field. No ceiling moved, every budget check
  passed, and every README size row stands as printed.

## [3.6.0] - 2026-11-04

Lighter pages: an opt-in base stylesheet.

### Added

- **An opt-in base stylesheet carries the theme without the reset or the
  ripple (#259).**
  `material/styles/base-lite` is a second base for pages built from elements:
  it carries the baseline colour roles in light and dark — including the
  selectable `[data-theme=baseline]` pair — the typeface, shape and body
  typescale tokens, the body theme, and the global reduced-motion switch. It
  leaves out the three groups the full base carries for a whole page: the
  contrast modes, the reset, and the light-DOM ripple utility. Component
  styles live in shadow roots and carry their own reset and transitions, so
  an element-path page pays for the full base's page-level rules without
  using them; importing the sheet instead of `material/styles/base` is the
  whole opt-in, and every other import is unchanged. Factory pages keep
  `material/styles/base`: its ripple utility is what the light-DOM factory
  components draw, and base-lite does not carry it. The price: the sheet
  measures 13,398 bytes raw / 1,689 gzip against the full base's 22,547 /
  2,830 — 1,141 gzip bytes fewer per page — and a consumer bundle that
  imports only it measures 12,999 / 1,644 against 40,809 / 2,939. It emits
  into `mtrl.base`, so the cascade order every stylesheet declares is
  unchanged; the full stylesheet's test compile, pinned in
  `test/styles/contrast-split.test.ts`, keeps its sha256 and length
  (537,940 bytes,
  `3e662716aecd56ad0a2aa91ada737ec13999f2d8373625067f3ade1e52a4065a`),
  and the published `dist/styles.css` is byte-identical to 3.5.4 apart
  from the version banner; the reset and the body rule moved into mixins
  and partials that emit the same bytes. Its own budget row is 1,750 bytes gzipped (the measured 1,644
  plus max(1%, 100 bytes), rounded up to the next 50) and the README row
  reads 1.6 kB. `test/styles/base-lite.test.ts` compiles the sheet and
  asserts the kept selectors, tokens and switch, and the absence of the
  contrast, reset and ripple groups; `base-lite:check` (browser, Chromium)
  resolves the roles in light and dark, the body theme, `.dark-theme` and
  `[data-theme=baseline]`, and the reduced-motion switch, then censuses the
  rules for the dropped groups: red on main when wired alone in #260 with
  `dist/styles/base-lite.css is missing`, green on #259. Material sources
  (read 2026-11-04): [design tokens overview](https://m3.material.io/foundations/design-tokens/overview),
  [color roles](https://m3.material.io/styles/color/roles), [type scale
  tokens](https://m3.material.io/styles/typography/type-scale-tokens). The
  reset, the ripple utility and the cascade order are this library's, not
  M3's.

### Internal

- **A hung browser check fails in about eight minutes and names the
  sub-check that hung (#261).**
  A push run's `browser (adapters)` job once sat for 30 minutes 1 second with
  its Checks step never completing, and the cancelled job's log was not
  retained, so which sub-check hung could not be read. The browser matrix's
  Checks step now carries `timeout-minutes: 8`, and every sub-check writes a
  start line (`::group::<script> (start)`) and an end line (`<script>:
  passed in Ns`), so a hang fails the step in about eight minutes and the
  last log line names the open sub-check; no retry is added, so a hang stays
  a failure. `test/build/ci-commands.test.ts` fails any matrix Checks step
  that has no 1-to-10-minute deadline, no start line or no end line, so the
  guard cannot be lost silently; on main at the PR's base the new test fails
  three ways (deadline undefined, no start line, no end line) and on the
  branch it passes with the rest of the file (6 pass). The cap is 2.1 times
  the slowest browser job on the same run (components-b, 3 m 50 s) and 2.9
  times this group's green rerun (2 m 45 s). Only the
  browser matrix's checks step is bounded: the static job's parallel loop and
  the single-command steps keep no deadline, and
  `scripts/check-at-peer-floor.ts` still waits on its child processes without
  one; the eight-minute step deadline bounds their effect on this job
  meanwhile.

- **The size cost is the new stylesheet's: the all-js row (414,669 raw /
  127,444 gzip / 105,667 brotli), the full stylesheet (628,272 / 58,669 /
  42,180) and the inline SSR page (253,639 / 5,325 / 2,906) are
  byte-identical to 3.5.4's published package job, and the packed tarball is
  863,525 bytes compressed, 4,837,005 unpacked in 1,582 files, against
  862,559 and 4,822,567 in 1,578 files (run 41785139874, job 126425774578) —
  966 bytes larger packed and 14,438 unpacked in four more files; the new
  base-lite-css row reads 12,999 raw / 1,644 gzip / 1,305 brotli against its
  1,750-byte budget.** Measured on main at 90873cfd, push run 41787866015,
  job 126434414351; this release changes only the CHANGELOG and the version
  field. No ceiling moved, every budget check passed, and every README size
  row, the new base-lite row among them, stands as printed.

## [3.5.4] - 2026-11-04

A smaller, readable package.

### Changed

- **A readable, comment-stripped dist (#255).**
  `bun run build` now removes comments, blank lines and indentation from the
  shipped runtime modules after the declaration and reachability prunes, and
  nothing else: no reprint, no constant fold, no redefine. Every token, every
  line and every identifier stays as emitted, `process.env.NODE_ENV` stays a
  runtime read, and every `/*#__PURE__*/`, `/*!`, `@license` and `@preserve`
  comment is kept verbatim, so `node_modules/material` still debugs by name
  and behaves exactly as built. The build checks its own output by parsing it
  again and refusing it unless the token stream matches the original token
  for token, every line that carried a token still carries one, no line grows
  and every kept comment survives. `dist/elements/css/`, `dist/styles/` and
  `dist/svelte/` are left exactly as emitted, because their checks compare
  generated text byte for byte. `dist/ssr/` is left as emitted too, for a
  different reason: its index is already minified, and its four adapter
  entries have their own minification, below.

- **The SSR adapter entries ship minified (#256).**
  `material/ssr/react`, `svelte`, `vue` and `solid` are side-effect entries
  with no exports, so their readable emit only cost tarball bytes. The four
  entries fall from 16,631 to 7,561 bytes (react 10,350 to 4,271, svelte
  2,745 to 1,474, vue 2,730 to 1,360, solid 806 to 456), and
  `ssr-comments:check` holds each under a byte ceiling. This is the only
  minification in the package: every other shipped `.js` stays readable as
  above, and `dist/ssr/index.js` was already minified. The react and svelte
  entries read `process.env.NODE_ENV` for their development warnings and keep
  that read at runtime, so a production build still takes the non-development
  path; the vue and solid entries do not read it.

### Internal

- **The npm tarball budget drops to 865,000 bytes (#255).**
  The readable strip and the minified adapter entries leave the packed
  package well under the old 883,000-byte ceiling, so the ratchet follows
  the measurement down. The package packs 862,559 bytes compressed, 4,822,567
  unpacked in 1,578 files, 2,441 bytes under the 865,000-byte ceiling; 3.5.3
  as shipped packs 882,799 / 5,087,580 / 1,578, so this release is 20,240
  bytes smaller packed and 265,013 smaller unpacked in the same file count.

## [3.5.3] - 2026-11-03

Server-rendered roots carry only the CSS they use.

### Performance

- **Inline SSR roots carry only the rules their markup can match (#251).**
  A server-rendered root ships its element stylesheet inline; before this
  release every variant, size and state rule shipped in every root. The
  inline sheet now drops a style rule only when every selector in its list
  requires a class that is absent from the mounted shadow tree, the markup
  the server just produced. Anything the analysis cannot prove is kept:
  `:not`, `:has`, `:is`, `:where`, `:host(`, `::slotted`, `::part`, escaped
  identifiers, selectors that require no class, and every at-rule that is not
  a conditional group (`@keyframes`, `@property`, `@layer` and
  `@starting-style` stay whole, so layer order cannot move); `@media`,
  `@supports` and `@container` are pruned inside and dropped only when
  nothing in them survives. Link mode is unchanged. A page of 44 roots falls
  from 706,875 to 253,639 bytes raw, 11,299 to 5,325 gzipped and 4,939 to
  2,906 brotli; the same page in link mode is unchanged at 42,991 / 1,046 /
  675. The SSR entry moves from 307,188 / 111,938 to 308,694 / 112,599 bytes
  raw and gzipped. The pruned sheet is read before upgrade and never after:
  `attachShadow` removes a declarative root's children, and the element then
  adopts the full sheet. A browser check diffs the inline sheet against the
  full sheet through CSSOM and asserts that every dropped selector matches
  nothing in the pre-upgrade shadow tree. A script that adds a class inside a
  declarative root before upgrade sees base styling until upgrade. The
  package packs 882,799 bytes compressed, 5,087,580 unpacked in 1,578 files,
  201 bytes under the 883,000-byte ceiling; 3.5.2 as shipped packs 882,133 /
  5,086,074 / 1,578.

## [3.5.2] - 2026-11-03

A lighter select and SSR package.

### Performance

- **The select loads its menu on first open (#247).**
  The select no longer carries the menu in its initial graph. A stand-in
  answers the menu's API at creation — `open()`, `close()`, `isOpen()`,
  `setItems()`, `getItems()`, `setPosition()`, `getPosition()`,
  `setSelected()` and the event subscriptions — writes the opener's
  creation-time ARIA and opens the real menu when the chunk arrives; the
  focus and the pointer that tend to precede an open start the fetch, and a
  key pressed while the chunk is in flight is queued and applied to the real
  listbox with the option it would have opened on. The first open is
  unchanged for keyboard and pointer: `open()` still sets `isOpen()`, the
  input's `aria-expanded` and emits `open` before it returns. A select-only
  combobox carries `role=combobox`, `aria-haspopup=listbox` and
  `aria-expanded=false` at creation and names the listbox through
  `aria-controls` only while it is open; a select with submenus carries the
  menu opener's creation-time ARIA, and the real menu replaces the
  placeholder id. Server rendering is unchanged, and the menu element is
  still created detached and appended only on open. The select's initial
  graph falls from 21,002 to 13,406 bytes gzipped; its menu chunk and that
  chunk's shared code are 10,650 bytes gzipped on first open. The stand-in
  was narrowed to the operations the select and the split button reach, and
  the split button's total moves 7 bytes (9,580 to 9,595 initial, 17,253 to
  17,245 deferred).

### Internal

- **The SSR adapter entries ship without source comments (#248).**
  The four `dist/ssr` adapter entries (`react.js`, `svelte.js`, `vue.js`,
  `solid.js`) are TypeScript emits, not bundles, and skipped the build's
  comment strip that every other runtime module goes through; the packed
  package carried 74 prose comments across the four. They now go through the
  same strip, which keeps a `/*!` licence banner and the `/*#__PURE__*/`
  annotations, and `ssr-comments:check` fails the package job when a prose
  comment returns. The strip is comments-only: the four adapters' comment
  bytes account for the whole drop, and the tarball ceiling is lowered from
  886,000 to 883,000 bytes. The package figures are CI's: 3.5.1 as shipped
  packs 884,987 bytes compressed, 5,092,008 unpacked in 1,577 files (its
  push run 41696556867, package job 126129069537); the strip alone takes
  the tarball to 881,568 bytes compressed, 3,419 fewer, and 5,084,183
  unpacked, 7,825 fewer (push run 41698740401, package job 126136730148);
  with the select's new menu chunk file counted in, this release's base
  packs 882,133 bytes compressed, 5,086,074 unpacked in 1,578 files (push
  run 41705115044, package job 126158886748).

## [3.5.1] - 2026-11-03

Server rendering keeps the content a Suspense boundary resolved.

### Fixed

- **A server-rendered React tree keeps the content its Suspense boundaries
  resolved (#192).**
  The React bridge rendered each host with `renderToStaticMarkup` in a retry
  loop that advanced only on a thrown suspend. A boundary inside the host
  renders its fallback in that pass without throwing, so the declarative
  shadow root shipped chrome built from the fallback while the light DOM
  carried the resolved children: a button with an empty fallback shipped no
  label span and no slot, a tab inside a boundary was missing from its
  tablist, and the same held for a boundary wrapped in an ordinary component
  and for a thenable whose `then` never dispatches through this realm's
  `Promise.prototype` — an object carrying its own `then`, or a `Promise`
  from another realm. The bridge now reads the renderer's own pending
  report. A scoped pass-through counter on `Promise.prototype.then`, active
  only for the nested static pass, reports a suspend the boundary caught;
  when the count reads zero, a discarded `renderToString` pass reports
  through the marker the string renderer writes for a boundary it left
  pending, which speaks for any thenable in any realm. A boundary that
  caught an error writes the same marker, so a discarded streaming render
  (`renderToReadableStream`, or `renderToPipeableStream` on React 18)
  settles an error through `onError` and the host's completion through
  `allReady` on React 19 or `onAllReady` on React 18: an error ships once
  every boundary in the host has finished, instead of re-rendering to the
  retry cap. Both signals re-render the host on the existing backoff, a
  boundary that never resolves still ships its fallback in the root at the
  cap, and a host with no pending boundary keeps one static pass and one
  string pass. The Vue and Solid bridges are untouched and no client byte
  moves. The server-only React entry grows from 9,927 to 15,572 bytes
  packed, and the package tarball from 883,675 to 884,987 bytes compressed
  — 5,086,363 to 5,092,008 bytes unpacked, 1,577 files — inside the
  tarball budget. Both package figures come from CI: push run 41693079259,
  package job 126116811372, against 3.5.0's own push run 41679269958,
  package job 126068766177.

## [3.5.0] - 2026-11-03

Lighter right-to-left CSS, and a smaller Sass package.

### Changed

- **The full stylesheet and the per-component stylesheets ship physical
  sides with direction arms (#176).**
  `material/styles` and `material/styles/<component>` no longer carry the
  lowered logical insets and corner radii that a bundler targeting older
  browsers rewrites. Each start or end inset is written as its physical side
  plus a mirrored arm under the direction markers, so the properties such a
  bundler rewrites are absent from the shipped sheets and no bundler pass can
  put one on the wrong side. The rendered layout is unchanged. The arms
  answer `dir="rtl"` on the document root or on the component root, the
  runtime's `mtrl-rtl` class on the component, on an ancestor or on a shadow
  host, and a nearer left-to-right boundary — a `dir="ltr"` subtree or an
  `mtrl-ltr` island inside right-to-left content — stays left to right.
  Logical margins stay logical and follow `dir`; `lang` alone is not a
  direction and moves nothing; the marker class does not set the direction.
  The element sheets and the shadow sheets keep the logical form throughout.
  A consumer bundle of the full stylesheet falls from 63,565 bytes gzip to
  58,669; the shipped source grows, because each arm is a rule the logical
  form did not carry.

- **The package ships only the Sass sources a public entry loads (#206).**
  Three internal partials leave the published package:
  `src/styles/abstract/_config.scss`, `src/styles/base/_foundation.scss` and
  `src/styles/base/_typescale.scss`. No public entry loads them: the public
  Sass API is `material/src/styles/main`, `material/src/styles/themes`,
  `material/src/styles/elements` and the eight scheme-variant theme files
  read by path, and all eleven compile from the packed package. An import of
  one of the three by its internal path was never supported, and no longer
  resolves. The package is 1,577 files instead of 1,578.

## [3.4.3] - 2026-11-03

Server rendering and tooling fixes.

### Fixed

- **The toolbar's overflow button renders the same on the server and in the
  browser (#187).**
  The button is built inside the toolbar's shadow root and wired as the
  slotted menu's opener when the menu is built; on the server the menu is
  never mounted, because `renderElement` mounts the host and serializes its
  shadow root before the slotted children expand. Six declared parity
  exceptions recorded the gap: `aria-expanded` and `aria-controls` were
  missing, and the button's declared `aria-haspopup="menu"` became `"true"`
  in the browser. The toolbar now declares `aria-expanded="false"` beside its
  `aria-haspopup`, the opener wiring keeps a declared `aria-haspopup` and
  only writes one when the opener has none, and a menu rendered by an element
  drops the `aria-controls` its opener wiring wrote, after creation and after
  an anchor change, because its surface stays inside the element's shadow
  root, where an id from outside cannot resolve; a factory menu moves its
  surface into the document when it opens, where the id resolves, and keeps
  the reference. The six declarations are removed, and the parity check
  passes both toolbar fixtures with no failures — `toolbar: 144 equal, 6
  exceptions, 0 failures`, `toolbar: 252 equal, 4 exceptions, 0 failures` and
  `SSR parity chromium: 8492 equal, 10 exceptions, 0 failures` in run
  41652698059, job 125975279453. The ten exception matches that remain are
  the roving `tabindex` entries, matched on both sides; the roving stop did
  not move.

- **The icon's label is looked up by class token, not by selector (#219).**
  `withIcon` is public and passes `componentName` and `prefix` through
  unforced, so a quote or a backslash in either made the interpolated
  `[class*=…]` label lookup throw `Invalid selector`. The lookup now uses
  `getElementsByClassName` with the literal token, the same token
  `withTextLabel` writes. A committed Chromium guard in `core:check` drives
  `material/core/compose` with a quote and a backslash in both values, beside
  a plain control, and asserts the icon lands after the label carrying the
  prefix's own token; it measures by `nextElementSibling` and the class
  token, never by a selector. Measured CI-to-CI (main `7c488c5f`, run
  41319020497, against the fix head, run 41321369439): core 3,184 bytes
  gzipped unchanged, button 7,660 to 7,663, dialog 13,496 to 13,500, slider
  13,372 to 13,373, all 126,219 to 126,223; every budget stays green and the
  slider row's `vs core` delta is refreshed in `SIZES.md` from the same
  measurement.

### Internal

- **A CI check keeps seat and persona names out of the tracked files (#244).**
  It mirrors the internal-id check. `scripts/check-public-names.ts` walks the
  tracked files (`git ls-files`), skips binaries, and fails on a seat name — a
  role with a suffix, the numbered and hyphenated forms — or a persona name,
  printing `file:line` and the line. The role words used as seats also match:
  a determiner right before them, a possessive, a seat suffix or a team
  address. The plain role words stay legal anywhere, the standard
  `**Agent:** <model> · <role>` trailer is always allowed, and the
  language's own `operator` (`operator fun`, `operatorToken`, "the spread
  operator") is untouched. The one name list lives in
  `scripts/public-names.ts` and holds only names the repository has already
  published, plus the generic forms. The check runs in the static job beside
  `ids:check`, and the attribution notes in `scripts/size.ts` were rewritten
  to the fact; no budget, measured row or packed byte changed.

- **The release reports the packed tarball at 876,612 bytes compressed,
  5,052,664 unpacked in 1,578 files, full CSS 833,834 raw / 63,565 gzip /
  44,522 brotli, all-js 414,248 / 127,336 / 105,649 and the SSR entry
  307,188 / 111,938 / 90,951, against the published 3.4.2's 876,517 /
  5,052,348 / 1,578, 833,834 / 63,565 / 44,522, 414,163 / 127,308 / 105,539
  and 307,188 / 111,938 / 90,951.** Measured on main at `b5727058`, push run
  41652698059, job 125975279105; the 3.4.2 column is its release job, run
  41634352299, job 125912023077. The tarball is 95 bytes compressed and 316
  bytes unpacked larger in the same 1,578 files, all-js is 85 raw, 28 gzip
  and 110 brotli larger, and the SSR bundle is byte-identical. The base's
  full stylesheet is byte-identical to 3.4.2's; on the release head the
  built sheet's version banner carries v3.4.3, which leaves raw and gzip
  unchanged at 833,834 and 63,565 and moves brotli from 44,522 to 44,567
  (run 41653825314, job 125979102855). This release changes only the
  CHANGELOG and the version field; no ceiling moved, the 886,000-byte
  package budget has 9,388 bytes of headroom, every budget check passes and
  `SIZES.md` matches its measurement.

## [3.4.2] - 2026-11-03

Search and form fields that behave.

### Performance

- **The full stylesheet drops declarations it emitted twice (#237).**
  The full-css row sat close to its 63,750-byte gzip ceiling, so the cuts are
  output-preserving ones found by a measurement-only study of the CI bundle:
  the slider's handle carried a second `pointer-events: none` and a disabled
  `background-color`/`opacity` that the later disabled rule sets; the full
  composition emitted `.mtrl-flex`, `.mtrl-inline-flex` and `.mtrl-truncate`
  twice, so `main.scss` now skips the duplicate while
  `material/styles/utilities` keeps its own copies of every class it promises
  on its own; and the tooltip declared a `font-size` and `line-height` the
  Body Small mixin already emits. The sheet's pin records the result.
  Measured on the PR's head against main `d0bae1a7`: full CSS 835,645 raw /
  63,583 gzip / 44,519 brotli against 835,945 / 63,704 / 44,554 — 300 raw,
  121 gzip and 35 brotli fewer — the README full-stylesheet row moves from
  63.7 to 63.6 kB, and the unchanged ceiling leaves 167 bytes of gzip
  headroom. The study's second cut, the theme defaults, needed the contrast
  model corrected first and ships as #240; a third, adjacent identical rules,
  was not reproducible from source. The re-pin after merging #218 and #183
  moved the full sheet's pin to 543,972 bytes with an empty census diff.

- **Generated themes stop writing status colours their own tokens shadow
  (#240).**
  Every generated theme emitted the shared status colours and then its own
  scheme's tokens, and every scheme sets the error family; within one rule
  the later declaration wins, so four error defaults — error, on-error,
  error-container and on-error-container — were shadowed a few lines below by
  the same rule's tokens. `renderTheme` now emits `status-roles-*` alone, the
  error fallback moves to `status-error-light/dark`, and
  `status-colors-light/dark` composes the two for the hand themes whose
  palettes set no error family (ocean, forest, spring, sunset, autumn);
  autumn also drops the six success, warning and info values its own include
  had overridden. Nothing a consumer computes changes: the contrast fixture
  records no moved cell, 13 of the sheet's 3,216 rules differ, 54
  declarations are removed and none added, and resolving each changed rule
  last-wins gives the same property map before and after. Measured on the
  PR's head against main (push run 41426058704): full CSS 833,962 raw /
  63,655 gzip / 44,577 brotli against 835,945 / 63,704 / 44,631 — 1,983 raw,
  49 gzip and 54 brotli fewer — while all-js is byte-identical and
  `consumer:check` passes its 120 full and selective comparisons. The Sass
  sheet's own removal is 2,055 bytes against the shipped bundle's 1,983
  because the bundle's minifier writes the removed values shorter. Its pin
  was re-taken after #237 merged and a fresh compile.

### Fixed

- **A search view created open focuses its input (#209).**
  A search created with `initialState: "view"` opened its surface on the back
  button instead of the input: showing the surface moves focus to its first
  control — the back button, through `showModal()` for a full-screen view and
  `showPopover()` for a docked one — and the created-open path never
  scheduled the focus that `expandToView()` defers to the next animation
  frame. Material's search guidelines (read 2026-11-01) state the contract:
  "When a search entry point is selected, it opens focused search." Both ways
  into the view now ask for the input on the next animation frame through one
  helper, and a collapse before that frame cancels the request, so a
  dismissed view does not take focus back; the helper also cancels any
  pending request before queueing its own, because the expansion and the
  created-open initializer could each queue a frame and a collapse cancelled
  only the last, so the earlier frame took focus and reopened the dismissed
  view. `scripts/check-search-browser.ts` mounts the search created open in
  both view modes, waits for the top layer and reads which element holds
  focus: on main the active element is the back button and the check fails
  with "created open, fullscreen: search opens on the input"; the branch
  passes, including the review's created-open, then collapse and expand in
  one task before the initializer's timer, with frames held until the
  collapse.

- **A two-line search suggestion keeps its highlighted headline on one line
  (#218).**
  A two-line suggestion's label was a flex column in which plain text and
  the `<strong>` match were separate flex items, so a highlighted headline
  split into separate rows: in a standalone Chromium fixture on main,
  `Apple` and ` pie` had text-range tops 76 and 100px, and `Pineapple tart`
  occupied three headline lines and made the row 108px tall. The headline
  fragments now stay in normal inline flow and the supporting span is a
  block; two-line rows measure 72px, match emphasis is preserved, and both
  headline and supporting text keep their ellipsis truncation. The product
  change is confined to suggestion CSS, and the full-sheet goldens record
  the intentional selector and declaration change. Material's search specs
  and guidelines (read 2026-11-01) use list content for suggestions, and its
  list guidelines place supporting text below the label. The browser
  regression measures seven rows in LTR and RTL, in factory and actual
  shadow-root rendering — matches at the start, middle and end, a repeated
  phrase, no match, a one-line control and long text — and checks text-range
  alignment, 72/56px row heights, supporting-line placement, emphasis and
  truncation: on main's product code it splits the highlighted headline's
  fragments (101 against 125 in the factory, 77 against 101 in the shadow
  root, "2 !== 1"), and all 28 rows pass on the branch, both renderings
  sharing y=107 and y=83 in either direction.

- **A multiline text field holds its place before upgrade (#188).**
  A multiline text field's pre-upgrade surrogate paints every line of
  `attr(value)` (`white-space: pre`), and the painting `::before` was an
  `inline-block`, whose baseline is its last line. A value with line breaks
  therefore dragged the page's baseline down a line height per extra line
  and grew the reserved host box once the content overflowed it; at upgrade
  everything snapped back. Measured on main in server-served Chromium pages
  outside any website: a filled field with a four-line value went from 118
  to 100px tall at upgrade and moved an inline sibling up 72px, the compact
  variant grew 54, 74 or 94px to 40, and 42 harness rows were red with a
  layout-shift score up to 0.0501 against the 0.01 threshold — only
  line-break values failed, and LTR and RTL measured identically. One
  declaration, `display: inline-flex` on the multiline pre-upgrade
  `::before` (`src/styles/elements/_text-field.scss`), fixes it: an
  inline-flex container's baseline is its first flex item's, the first
  painted line, so the reserved box (100px, compact 40px) and the first-line
  alignment hold for any number of lines, and the deeper lines stay clipped
  by the existing `overflow: clip`. It extends the box and first-line
  reservation to line-break values rather than changing it: the one-line
  geometry is unchanged. Material gives no height token for a multiline text
  field — only the single-line container has one, "Filled text field
  container height 56dp" — and its guidelines say "Text areas are
  fixed-height fields" (read 2026-11-01). The declaration ships only in the
  pre-upgrade stylesheet; its 20 bytes ride the three artefacts that carry
  it (`dist/elements/preupgrade.css`, the text field's pre-upgrade sheet and
  the pre-upgrade CSS string), the packed tarball grows 136 bytes compressed
  and 425 unpacked, and no budget row moves. `preupgrade:check` carries the
  four line-break cases: red on main with the inline sibling moving −24, −48
  and −24px and the compact case −20px plus a 0.0501 layout-shift score,
  green on the branch at 0.0000 with no sibling movement and the compact box
  holding 280×40.

- **Button-group neighbours keep their labels whole while pressed (#183).**
  A held press on an end button of a standard group took a flat 24dp from
  its neighbour whatever the neighbour's facing padding: at s (16dp padding)
  that truncated the neighbour's label by 8px and at xs (12dp) by 12px for
  the whole hold, in LTR and RTL — the padding collapsed to zero and the
  rest came off the width, so the label ellipsised through the 450ms
  `:active` spring and stayed ellipsised while held; even an everyday 124px
  pressed button clipped 3px at s. At m the padding is 24dp, the clip is
  0px, which is why only xs and s were reported. The cause:
  `BUTTON_GROUP_COMPRESSION_LIMIT = 24`, one constant for every size — the
  trailing-space padding of the Compose ancestry, which is only the m size's
  padding here (12/16/24/48/64 by size) — and `compress()` bounded the
  neighbour's loss by that constant rather than by its own facing padding,
  while the stylesheet's 58px min-width is deliberately overridden for the
  gesture. `compress()` now reads the neighbour's facing padding first and
  bounds its loss by `min(facing, 24)`, so a text button never loses more
  than its padding, l and xl (48/64dp) are untouched because the constant
  binds first, and an icon button keeps the width-only room of 24dp. The
  pressed button grows by what its neighbours could actually give, and the
  group's width never changes. Material's button-group specs (read
  2026-11-01): "When a button is pressed, standard button groups modify the
  width and shape of that button and adjacent buttons." The press check with
  real layout holds a pointer on the end and middle button at m, s and xs in
  both directions and asserts each neighbour's label keeps its whole text
  mid-ease and settled, that neighbours narrow and the pressed button
  widens, that the group width never changes and release restores it: on
  main `s ltr, end button pressed: neighbour 0 clips its label mid-ease —
  scrollWidth 233 > clientWidth 227` (the four m cases pass, the control),
  and the branch passes all 12 press cases, 711 checks. The fix costs 37
  bytes gzipped on the button-group row (12,203 to 12,240), 99 under the
  unchanged 12,339-byte budget.

- **The native control reset reaches shadow roots (#221).**
  Native control defaults survived inside element shadow roots because
  document reset selectors cannot match shadow descendants. On main, a
  standalone Chromium audit of all 37 element families and ten extra
  configurations found 34 mismatching controls out of 372 across 47
  fixtures: seventeen distinct control classes in twelve families differed —
  UA Arial / 13.3333px / 400 with normal line height survived on inputs and
  buttons, and FAB, FAB-menu and the datepicker's icon controls kept the UA's
  1px 6px padding instead of zero; no margin mismatch was found. The measured
  font and padding defaults now sit in existing blocks of eleven component
  sheets covering those twelve families (the FAB sheet also styles FAB-menu's
  FAB): `font: inherit` normalizes the affected inputs and buttons and
  `padding: 0` normalizes the FABs and the five datepicker icon controls, and
  the picker's icon-control block moves before its 24px font-size rules so
  those sizes stay intact. The shared shadow sheet and the document reset
  keep their original code; the full-sheet selector census is unchanged and
  the declaration hash and length golden records the targeted additions.
  Material's FAB and date-picker specs (read 2026-11-01) fix the geometry and
  type values, which are preserved; the native defaults now match the
  existing factory normalization. The browser check compares each actual
  element with the same factory configuration in light DOM, cloning
  node-valued entries, and measures every padding and margin edge and the
  font family, size, weight, style, variant, stretch, line height and letter
  spacing, including closed-surface controls: on main it reports all 34
  differences (a switch input at Arial / 13.3333px / 400 against the
  factory's Courier New monospace / 19px / 500, a FAB at 1px 6px against
  zero), and the branch passes all 372 comparisons across 47 fixtures and 37
  element families. The targeted form fits the strict 707,200-byte inline
  SSR ceiling, which a shared reset overshot by 4,559 raw bytes; inline SSR
  stays at its baseline and the full stylesheet grows 160 raw / 23 gzip,
  after the already touched side sheet's close control moved from
  `border: none` to the equivalent `border: 0` to land 63,749 gzip, one byte
  under the unchanged ceiling. #237 and #240 clear the room for it.

### Internal

- **The publish moves the next dist-tag to the version it just published, and
  the check reads the tag against that version (#217).**
  After a stable publish npm moves `latest` only, so `next` stayed on an
  older prerelease — `npm install material@next` installed a build older than
  `material` — and `scripts/check-dist-tags.ts` compared `next` against
  whatever `latest` the registry returned, which stays stale for minutes
  after a publish, so a behind `next` passed on the first read and the check
  could not catch it. The publish job now reads the dist-tags endpoint after
  a stable publish and, when `next` exists and sorts below the version just
  published by semver's precedence (prereleases included), runs
  `npm dist-tag add material@<version> next` under the same
  trusted-publishing identity; a prerelease publish skips the step, a `next`
  at or above the version is left alone, and a refused move, an unreadable
  registry or a tag that is not a version only warns — a publish that
  happened is never failed or rolled back by what follows it. The check
  takes an optional `<version>` and compares `next` against the higher of
  `latest` and it, so a lagging registry cannot produce an early pass, and
  the dist-tags job passes the tag's version. The workflow change has its own
  bash test reading the step from `publish.yml` against stubbed `npm` and
  `curl`; before it, the check passed early on a stale `latest` and the step
  did not exist. The 3.4.2 publish is the first run whose publish job carries
  the new dist-tag step, and the release report quotes what that step printed.

- **The release grows the all-js row by 4 bytes gzipped (127,304 to
  127,308; 414,105 raw to 414,163 and 105,598 brotli to 105,539) and trims
  the full stylesheet to 63,565 gzip, 139 below the published 3.4.1 build's
  63,704 (836,048 raw to 833,834, 44,557 brotli to 44,529); the inline SSR
  row is unchanged at 706,875 / 11,299 / 4,939; the packed tarball is 876,518
  bytes compressed, 5,052,348 unpacked in 1,578 files, against the published
  3.4.1's 875,702 and 5,056,234 in 1,578 files.** Measured on main at
  6b3dcb15, push run 41631364244, job 125901892498; this release changes only
  the CHANGELOG and the version field. No ceiling moved, every budget check
  passed, and all seven README size rows stand as printed.

## [3.4.1] - 2026-11-02

Dialogs that hold their scrim and focus.

### Changed

- **The dialog shares its overlay, event host and tab stops with the rest of
  the library (#182).**
  Four pieces of dialog code each had a private copy of something the shared
  modules already do: `getOverlayConfig` returned a div with no attributes;
  `getApiConfig` copied every feature method into a second object and
  `withAPI` wrapped each copy again in another arrow function; a full Divider
  component drew a 1px rule `_dialog.scss` already paints; and a light-DOM tab
  list (`querySelectorAll('button, [href], input, …')`) with its own
  `handleTabKey` sat beside core's `tabStops`/`wrapTab`. Each is replaced by
  the shared module. `DialogConfig`, `DialogComponent` and the DOM the dialog
  produces are unchanged; the divider is a plain `<hr>`, styled by the same
  stylesheet rules. One behaviour difference is declared and pinned:
  `tabStops`/`wrapTab` walk open shadow roots, so a dialog whose content is a
  custom element now starts focus inside that element's shadow root and Tabs
  through it — before, focus stayed on the dialog's actions and the control
  was unreachable. The dialog's `aria-hidden` initial-focus filter is kept:
  `isTabStop` tests `[aria-hidden='true']` as well, so the dialog's initial
  focus and `wrapTab`, and the side and bottom sheets' wrapping that already
  used `wrapTab`, keep main's behaviour. The refactor pays: the dialog row
  measures 12,295 bytes gzipped against 13,398 on main (−1,103 bytes, −1.1 kB,
  budget 13,619), all components 125,266 against 125,720, packed all-js
  126,966 against 127,417, and the tarball 874,875 compressed and 5,052,610
  unpacked in 1,578 files against main's 875,869 and 5,056,122 in 1,578 files
  (−994 and −3,512); the full stylesheet and inline SSR are unchanged at
  63,697 gzip and 11,299. `scripts/check-dialog-browser.ts` opens a dialog
  whose content is a text field and asserts the trap starts in its shadow
  root, wraps to the actions and returns on Escape — red on main
  (`'button' !== 'input'`), green here — and a focus unit test and a browser
  check pin the `aria-hidden` filter in the initial focus and in `wrapTab`.

### Fixed

- **A reduced-motion dialog takes its initial focus (#233).**
  Under `prefers-reduced-motion: reduce`, a dialog that opens left the focus
  on the body instead of on its first control. The shared reduced-motion reset
  (`src/styles/base/_reset.scss`) rewrites `transition-property` with
  `visibility` in the list, and the dialog overlay's own transition lists
  (`_dialog.scss`: the scrim's `background-color … , visibility 0s`) then give
  `visibility` the fade's duration on open; in the task the `--visible` class
  lands in, the first control still computes `visibility: hidden`, and
  `focus()` on a hidden element does nothing — nothing focused it later.
  Material's dialogs accessibility guidance states the contract: "When a
  dialog appears, focus should automatically land on the first interactive
  element within the dialog." `trapFocus` no longer calls `focus()` blind: it
  focuses on the first frame the target is not `visibility: hidden` — the same
  task under normal motion, a frame later under reduced motion.
  `scripts/check-dialog-reduced-motion.ts` opens a dialog with
  `reducedMotion: "reduce"`, waits for `afteropen` and asserts the first input
  holds the focus: red on main `1e70c90f` (`dialog reduced motion:
  {"active":"BODY","visibility":"visible"}` then `AssertionError: under
  reduced motion the first control takes the initial focus`, `'BODY' !==
  'first'`), green on the branch (`{"active":"first","visibility":"visible"}`
  and the pass line).

- **`afteropen` fires once the dialog's initial focus has landed (#236).**
  `afteropen` announces that the dialog is ready, but it fired
  `animationDuration` after `open()` even when the initial focus had not
  landed yet. `scripts/check-dialog-afteropen.ts` opens a dialog with two
  inputs at 0, 40 and 500 ms under both motion preferences and records
  `document.activeElement` and the first control's computed `visibility`
  inside the `afteropen` listener: on main `08e7ca3a` the reduced-motion cells
  at 0 and 40 ms report `BODY` and `hidden`, and even the 500 ms cell — the
  default duration, the surface already visible — still ends at `BODY`,
  because main called `target.focus()` once and never retried. On the base
  this branch stacks on (`d5c1d9d7`, #233) the focus lands by 500 ms, but the
  0 and 40 ms reduced-motion cells still show `BODY` and `hidden` at
  `afteropen`: the event can announce a dialog whose focus has not arrived.
  The open timer now marks `afteropen` due, the focus wait holds it while it
  runs, `focusWhenVisible` emits the held event the moment the focus lands,
  and a close or a destroy drops the held event together with the wait; the
  default 500 ms path is unchanged because the focus lands long before the
  timer. The `afteropen` doc reads "(animationDuration after it was shown, or
  once its initial focus lands if that is later)". The check passes all five
  cells — `first` and `visible` — and both dialog guards run in CI:
  `dialog-afteropen:check` and `dialog-reduced-motion:check` are package
  scripts listed in `test/build/ci-commands.test.ts` and run in the
  `browser (components-b)` group. Material specifies both halves — initial
  focus on the first interactive element, and an enter and exit transition
  pattern for appearance (read 2026-11-02).

- **A contained dialog keeps its scrim inside its container (#179).**
  A dialog created with `container` appended its overlay into that container,
  but the overlay stayed `position: fixed` with `inset: 0`: the scrim covered
  the whole viewport, caught clicks everywhere and centred the dialog on the
  viewport, while `inertBackground` only made the container's siblings inert.
  Measured in Chromium on a 900 × 700 page outside any website, with a
  300 × 400 region: a static or relative container produced a `fixed` overlay
  at `(0, 0) 900×700` — 5.25 times the region — a press outside the region
  closed the dialog, and the page outside the container was not inert; the
  no-container control showed the same fixed overlay with the page genuinely
  inert. LTR and RTL measured identically. A non-body `container` that has
  room for the dialog now gives the overlay `position: absolute`, so the
  scrim is the container's box, the dialog is centred in it and a press
  outside does not dismiss it; a container whose computed position is
  `static` is made `relative` while the overlay lives in it, and its exact
  previous inline value (none included) is restored when the dialog closes or
  is destroyed, while a positioned container is left untouched. A collapsed,
  hidden or too-small container keeps the page's scrim and centring, as it
  had before, and is left untouched. `document.body` (explicit or default)
  is unchanged, and
  `layer: "top"` keeps the page-modal path through `showModal()` and its
  `::backdrop`. The `container` and `layer` JSDoc and the module docs state
  the new meaning and the top-layer exception. `scripts/check-dialog-browser.ts`
  gains `checkDialogScrimScope`, run from `checkDialogMount` — so in CI's
  `core:check`, against the packed factory, and in the standalone runner —
  which asserts for static, positioned, no-container and explicit-body mounts
  that the scrim's rectangle is the container's and does not cover the
  viewport, while the page-modal mounts keep the page-covering scrim.

### Internal

- **The release removes 113 bytes gzipped from the all-js row (127,417 to
  127,304) and moves the full stylesheet to 63,704 gzip, 7 bytes above the
  published 3.4.0 build's 63,697; the packed tarball is 875,702 bytes
  compressed, 5,056,234 unpacked in 1,578 files, against the published
  3.4.0's 875,869 and 5,056,122 in 1,578 files.** Measured on main at
  00ab8ba3, push run 41454371583, job 125307673206; this release changes only
  the CHANGELOG and the version field. No ceiling moved, every budget check
  passed, and all seven README size rows stand as printed.

## [3.4.0] - 2026-11-02

Accessible names reach the control you focus.

### Added

- **A text field names an unknown config key in development (#229).**
  A config key the text field does not read was ignored without a word:
  `{ maxlength: 10 }` beside the supported `maxLength`, or
  `{ inputmode: "numeric" }`, which nothing reads, produced no attribute, no
  property and no message. In development each unknown key is now named:
  `[mtrl] text-field: unknown config key "maxlength"`. The known-key table is
  typed against the config interfaces, so the compiler fails when the list and
  an interface drift, in either direction. Production behaviour does not
  change — the keys stay ignored in every mode — and a defined production
  build erases the diagnostic, its loop and the key table with it. The text
  field's warning browser check carries the unknown-key rows in all four
  bundle modes (development, production, raw browser, missing environment) and
  asserts the marker appears in development only; a field carrying all 38
  supported keys stays quiet, as does a key that is known but fixed at build
  time. The diagnostic fits the unchanged budgets, and no ceiling moved.

- **Chips, select and search take an `ariaLabel` factory option (#231).**
  The runtime `ariaLabel` never named the control that takes focus: a chip
  kept its visible content, or a single-action set cell had no name at all;
  the select kept its visible label; the search kept its placeholder. The chip
  factories and `createChips`, `createSelect` and `createSearch` now accept
  `ariaLabel` and forward it to the focus target — a gridcell for a
  single-action set chip and its action button otherwise, and the select's and
  search's native inputs. The name survives label, placeholder and value
  edits; an explicit name wins over a set cell's content name and is
  reapplied when the label changes, and removal and trailing actions keep
  their own names. `ChipConfig` and its four named aliases, `SelectConfig` and
  `SearchConfig` gain `ariaLabel?: string`, and typed fixtures exercise every
  factory and reject non-string names. The packed browser check reads
  Chromium's accessibility tree for the focused targets, their name sources
  and DOM focus before asserting.

### Fixed

- **A focused chip-set cell is named from its content (#230).**
  Assist, filter and suggestion chips inside a chip set focus their `gridcell`
  wrapper, and the inner button is `aria-hidden`, so its visible label could
  not supply the cell's accessible name; an audit of main found empty names on
  all three focused cells despite visible text. Each single-action focus cell
  is now named from its label during render, which also runs after label
  edits; input-chip primary and removal targets keep their own names, and
  two-action chips keep distinct action names. Material's chips guidance names
  basic and selectable chips from their content and gives them the gridcell
  role. A Chromium accessibility-tree regression enters the set with Tab,
  moves through the cells with ArrowRight and checks the name of the actual
  focused target: on main's product code ten single-action observations are
  empty while the four two-action controls pass, and on the fix all fourteen
  observations pass, including label edits and filter selection. No option,
  type or styling token is added, and the fix costs 3 bytes gzipped on the
  chips row.

- **The text field's existing `ariaLabel` names the focused input (#228).**
  On main, `createTextField({ ariaLabel: "Email address" })` named the wrapper
  while the native input that receives focus had no name; with a visible label
  the input kept `Email` and ignored the explicit name. Textareas behaved the
  same way in filled and outlined variants. The runtime `ariaLabel` is now
  forwarded through the native input attribute map, and `TextFieldConfig`
  declares `ariaLabel?: string`, as `TextInputConfig` declares the forwarded
  field. The label feature keeps its visible-label fallback and equal-name
  handling, and a different explicit name stays stable across label edits; the
  element keeps its explicit host naming. A Chromium check reads the
  accessibility tree of the focused native textbox over twenty cases — input
  and textarea, filled and outlined, explicit-name precedence, and
  label-only, equal and empty fallback — plus sixteen label-edit observations.
  It is red on main's product code and green on the fix. No alternate option,
  style or SSR behaviour is introduced.

- **The slider's existing accessible names reach its handles (#225).**
  `createSlider({ ariaLabel: "Slide" })` named the wrapper while the focusable
  `role="slider"` handle stayed unnamed, and the inherited `ariaLabelledBy`
  option had the same routing defect. Both now apply to every handle: an
  explicit `ariaLabel` takes precedence over the visible-label fallback,
  following the switch and checkbox input naming, and `ariaLabelledBy` stays a
  native ID reference, so external text changes update the computed name. A
  range appends hidden, referenced `minimum` and `maximum` suffixes to each
  handle's name, as the string-name path does. One shared naming pass covers
  all handles, and unit coverage pins distinct suffix IDs for simultaneous
  sliders and cleanup on destroy. The browser check reads Chromium's computed
  accessibility tree for sixteen single and range scenarios, including live
  reference renames: ten scenarios fail on main, and the branch passes all
  sixteen. The pass fits the unchanged slider budget, and no option, styling
  value or consumer edit is added.

- **A non-counting badge announces "New notification" (#210).**
  A visible dot exposed `aria-hidden="true"` with no role or accessible name,
  and Chromium excluded both the factory dot and the shadow-root `<m-badge>`
  dot from its accessibility tree; an attached destination had no badge
  description, and an icon-only tab's explicit name omitted the dot. The dot
  now exposes `role="status"` and `aria-label="New notification"` — a polite
  live region — without `aria-hidden`, and still renders no text. Nonnumeric
  text in `label` supplies a translated announcement, numeric values and
  numeric strings keep the default, and a counting badge drops the dot's name
  so its count reads normally. `withBadge` puts a visible dot's announcement
  in the destination's description, preserving its name and existing
  descriptions, and hide/show removes and restores the reference; tabs compose
  the announcement after their own label, including icon-only tabs with an
  explicit name. Material's badge accessibility guidance says non-counting
  badges "will simply announce New notification". The browser check reads the
  accessibility role, name and live-region properties of the actual factory
  and shadow-root nodes over seven states and three tab cases: eighteen
  assertions fail on main, and the check passes on the fix inside
  `elements:check`.

- **The switch thumb slides in every build (#162).**
  The handle and its state layer spring on `inset-inline-start`. A bundler
  targeting old browsers lowers that inset into `:lang()`-guarded `left` and
  `right` rules while the base rule's transition list still names the logical
  side, so the transitioned property is gone from the bundled sheet and the
  handle jumps instead of sliding. The transition lists now name the physical
  shorthand `inset` beside the existing `inset-inline-start` spring, on the
  same fast-spatial token: `inset` covers the sides the lowering writes and
  the pressed rule's `top`, and an engine too old to parse `inset` also rejects
  `linear()`, so nothing that could animate loses a transition. No selector or
  placement declaration changes, so direction behaviour is identical in every
  case. `scripts/check-switch-transition.ts` bundles `dist/styles.css` as an
  old-target consumer build does, toggles a factory-built switch in each
  direction case and samples the handle every frame: it fails on main with no
  intermediate sample in the `dir=rtl`, `lang=en` case, and passes all six
  cases on the branch, each landing on its cold-rendered rest. At the merged
  head the full stylesheet is 835,997 raw / 63,696 gzip / 44,585 brotli
  (CI 41437183257), 8 bytes gzipped under main's 63,704, the switch row is
  unchanged, and no budget moves.

### Internal

- **The contrast test's cascade model keeps a rule's later declaration (#239).**
  The contrast test scored two declarations of one property in the same rule
  as first-wins, where CSS keeps the later one. `better()` compared layer
  rank, specificity and source order, and required a strictly greater order,
  so the first of two declarations sharing all three stayed; the comparison
  now accepts an equal order, and a second test pins that a later rule still
  wins by its greater one. The fixture recording the model's output for 1,152
  states was regenerated, and exactly 240 cells move: every one of them in the
  72 desert states and none in ocean, by role `error` 72, `error-container`
  72, `on-error-container` 72 and `on-error` 24. The desert root's `error`
  becomes `#ba1a1a` from `#b3261e`, for one. Regenerating under the old model
  reproduces the committed fixture byte for byte, so the model fix accounts
  for every moved cell. Every change is under `test/`, so nothing in the
  shipped package moves: the package job prints the same tarball line as
  main's.

- **The release adds 339 bytes gzipped in the all-js row (127,078 to
  127,417) and moves the full stylesheet to 63,696 gzip; the packed tarball
  is 875,871 bytes compressed, 5,056,122 unpacked in 1,578 files, against
  874,849 and 5,052,835 in 1,578 files in 3.3.4.** Measured on main at
  473e126a, push run 41439212121, job 125257027173; this release changes only
  the CHANGELOG and the version field. No ceiling moved, every budget check
  passed, and all seven README size rows stand as printed.

## [3.3.4] - 2026-11-02

A lighter package, part two.

### Changed

- **The split button loads its menu on first open (#168).**
  The split button imported the menu at creation, so every page carrying one
  fetched and parsed the menu whether or not it was ever opened.
  `features/menu-on-demand.ts` now holds a stand-in with the menu's API; the
  first open starts `import("../../menu")`, and the real menu is created and
  replayed onto it — state, items, opener, position, selected, and the
  listeners registered while it loaded. The button's own contract is not
  deferred: on the click's tick `isExpanded()`, `aria-expanded` and the
  `expand`/`change` events are there. The stand-in takes the menu's id shape
  (`menu-<Date.now()>-<random>`) and names it in `aria-controls` at creation,
  so the server render is byte-identical to the one before. The initial graph
  goes from 17,760 to 9,677 bytes gzipped (budget 9,779), the deferred row is
  17,313 (budget 17,459), and `menu/inner.ts` is the only menu module still in
  the initial graph. `split-button:check` reads the build's chunk graph — no
  chunk holding another menu module is statically reachable — and in the
  browser it reads the first open's state, ARIA and events on the click's
  tick, before the import's reply can run.

- **The menu resolves its opener once and drops what cannot run (#184).**
  The controller resolved the opener itself, because the opener feature runs
  after it in the pipe; its fallback returned the component object for
  `getElement()` and `input` openers, and a menu opened that way was never
  placed. A replacement given to `setOpener()` kept the first anchor. The
  opener is now asked through the component's public `getOpener()`, so the
  events, the ARIA state and the placement share one resolution, and five
  call sites became `reposition()`. The keyboard feature always runs before
  the controller, so the 24-line initial-focus fallback, three guards around
  its calls and the `Escape` branch behind one of them could not run and are
  gone; the opener feature reads the keyboard feature's Tab tracker instead of
  keeping its own document listener and timer. The cut measures 12,951 to
  12,790 bytes gzipped in the excise harness, and the menu row measures 12,690
  of its 13,056-byte budget in CI. `scripts/check-menu-opener-browser.ts`
  opens a menu against a selector, an element, `{element}`, `{getElement()}`
  and `{input}`, and against a `setOpener()` replacement, in LTR and RTL: each
  lands below the current opener on its start edge.

### Internal

- **The size report prints Brotli beside gzip (#166).**
  `scripts/size.ts`'s per-component table gains a Brotli column: the same
  build's initial graph as the gzip column, through
  `zlib.brotliCompressSync` at quality 11. It is reported, never gated —
  every budget stays gzip and the gate lines are untouched. Two tests pin the
  setting (equality with `node:zlib` at quality 11, and disagreement at
  quality 1, so a changed quality cannot pass silently) and the measurement's
  determinism.

- **Thirty-five unreachable dist modules no longer ship (#200).**
  `scripts/build.ts` pruned unreachable declarations only, so every module in
  the tsc program still shipped its runtime file. A module now ships when an
  `exports` target names it or a shipped module imports it, and the rest are
  pruned; a new `dist-modules:check` walks the built `dist` from the nested
  manifest and fails naming every module nothing can reach. The 35 removed
  modules are 30 empty type-only siblings of 11 bytes each, three runtime
  `types.js` copies (`menu` 342, `select` 84, `text-field` 380 bytes) and
  `react/jsx.js` with `solid/jsx.js`, 1,172 bytes in all; their declarations
  stay shipped and only the runtime files go. Every `size:check` row is
  byte-identical to main's own package job, so nothing a consumer imports
  moves.

- **The release adds 351 bytes gzipped in the all-js row (126,727 to 127,078)
  and leaves the full stylesheet at 63,703; the packed tarball is 874,849
  bytes compressed, 5,052,835 unpacked in 1,578 files, against 875,566 and
  5,052,361 in 1,612 files in 3.3.3.** Measured on main at 2f78c965, push run
  41417375448, job 125184777237; this release changes only the CHANGELOG and
  the version field. No ceiling moved, every budget check passed, and all
  seven README size rows stand as printed.

## [3.3.3] - 2026-11-02

A lighter package, and progress that stays sharp.

### Fixed

- **A progress canvas redraws when the device pixel ratio changes (#234).**
  A canvas sizes its backing store in physical pixels, but the shared resize
  path watched the element's width only: a canvas created at ratio 1 and shown
  at ratio 2 — browser zoom, or a window moved between a 1x and a Retina
  display — kept its ratio 1 bitmap, so the wave drew twice its intended size,
  soft and blocky, until a width change repaired it. The resize path now watches
  the resolution media query at the current ratio, re-arms it at the new ratio,
  and runs the same debounced measure and draw a width change runs; the linear
  and the circular indicator share it, and `destroy()` removes the watcher. Both
  are measured in `scripts/check-progress-dpr.ts` (`progress:check`), whose
  viewport nudge leaves the indicator's width and the width observer unmoved, so
  only the ratio watcher can pass it.

### Changed

- **The slider is one controller (#180).**
  Four internal modules, one of them a 610-line pointer and keyboard module,
  rebuilt the same element lookups, axis and fraction of the range on every
  use, and every API call crossed the controller object, the arrows
  `getApiConfig` built and `withAPI`'s wrappers. They are one
  `features/controller.ts` that owns the track geometry, the track renderer and
  the interaction; the public functions are installed once as the controller's
  own, the legacy `slider` object shares them, and `api.ts` is gone. Seven
  paths no call could reach are removed after proving them dead. Behaviour is
  unchanged: the 91 pinned slider tests pass untouched, `event.slider` is still
  the object `createSlider` returns, and the shared fraction arithmetic matches
  the old two-step percentages over 120,012 combinations. The slider bundle,
  built the same way on both sides, goes from 13,268 bytes gzipped to 11,947
  (−1,321, −9.96 %).

### Internal

- **Nine unreachable modules no longer ship (#174).**
  `bun run build` compiles every module in the tsc program, and
  `scripts/prune-declarations.ts` removes unreachable declarations only, so
  nine modules no export path reached still shipped as `.js`, and the element
  pool in `core/dom/create.ts` had no runtime reference. Both are removed; the
  export surface does not move, and `scripts/check-consumer.ts` still asserts
  the nested module paths (`chips/chip`, `chips/chip/constants`,
  `progress/features` and the rest) do not resolve.

- **A leaner kernel: one class-token loop and one `normalizeEvent` pass (#177).**
  `addClass`, `removeClass`, `toggleClass` and `hasClass` each repeated the same
  single-name fast path, array unwrap and space-splitting fallback, and
  `normalizeEvent` built the same eight-field result in three branches. One
  `forEachClass` now normalizes once and applies every token, and the touch or
  mouse point is picked once and the result built once. No public signature,
  export or declaration changes, and the existing tests are unchanged; a class
  matrix test and the three `normalizeEvent` outcomes pin the contracts.

- **The release saves 1,158 bytes gzipped in the all-js row (127,885 to
  126,727) and leaves the full stylesheet at 63,704; the packed tarball is
  875,566 bytes compressed, 5,052,361 unpacked in 1,612 files, against 882,834
  and 5,094,700 in 1,625 files in 3.3.2.** Measured on main at 238b8c22, push
  run 41403660849, job 125141046911; this release changes only the CHANGELOG
  and the version field. No ceiling moved, every budget check passed, and all
  seven README size rows stand as printed.

## [3.3.2] - 2026-11-01

Tooltips land where they point.

### Fixed

- **A tooltip sits at its offset on every side of its target (#171).**
  The stylesheet's position classes carried margins of their own: 8px on
  `--bottom` and `--right` on top of the 8px `calculatePosition` already
  applies to every placement, so those two sides sat 16px away with the
  arrow floating 8px off the target, while `--top`'s and `--left`'s margins
  were dead rules on a fixed box. The four margins are gone; every
  placement sits 8px from the target on the named side, the arrow filling
  the gap with its tip on the target's edge, in left-to-right and
  right-to-left alike. The twelve placements are now measured in
  `scripts/check-tooltip.ts`.

- **A tooltip stays on screen and its arrow points at the target at the
  viewport edges (#173).** Clamping moved the surface without re-anchoring
  the arrow, which kept pointing at empty space; a placement that crossed
  the viewport was never flipped; the arrow class came from the requested
  placement, so a flipped surface kept a class pointing the wrong way; and
  left and right placements had no vertical constraint at all. The position
  now flips to the opposite side when that keeps the surface on screen,
  clamps to the viewport and re-anchors the arrow to the target, writes the
  arrow class from the placement it ends on, and constrains both axes.
  Seventeen cases are measured in both directions in the same check.

- **A tooltip follows the scrolling container it was opened in, and
  measures its surface as a fraction (#178).** Scroll events do not bubble,
  so the window listener never heard a scrolling list, panel or dialog, and
  the target slid away under a surface that stayed where the container left
  it: the listener now captures container scrolls as well as page scrolls,
  with the same flag on add and on both removals. The surface size comes
  from its computed style rather than `offsetWidth`, whose integer rounding
  made the 8px offset 8.3 and could leave a clamped surface a third of a
  pixel outside the edge it was clamped to, and the coordinates are written
  unrounded. The twelve placements and the collision rows are measured in
  the same browser check.

### Docs

- **Every documented import is compiled against the packed package
  (#220).** Four documented examples took constants from the package root,
  which does not export them — `TIME_FORMAT` and `TIME_PICKER_TYPE` in the
  timepicker README, `MENU_POSITION` in the menu's JSDoc example and
  `SELECT_VARIANTS` in the select's — so a reader who copied one got a type
  error and `undefined` at run time. Each constant is now imported from its
  component's subpath, and `bun run docs-imports:check` collects every
  import documented in a Markdown fence or an `@example` under `src/` and
  compiles it against the packed package in the `package` job, so a
  documented name must be one its specifier exports. Docs and tooling only:
  no API change.

### Internal

- **The release costs 105 bytes gzipped in the all-js row (127,780 to
  127,885) and saves 22 in the full stylesheet (63,726 to 63,704); the
  packed tarball is 882,834 bytes compressed, 5,094,700 unpacked in 1,625
  files, against 882,680 and 5,096,854 in 1,625 files in 3.3.1.** Measured
  on main at b28afe0e, push run 41355367585, job 124994309034; this release
  changes only the CHANGELOG and the version field. No ceiling moved, every
  budget check passed, and all seven README size rows stand as printed.

## [3.3.1] - 2026-11-02

Menus you can trust with keyboard and selection.

### Fixed

- **A vertical menu's selected item no longer draws a trailing check (#161).**
  The horizontal menu's 18px check sits 12px from the item's end, past the
  vertical item's 16px end padding, so it overlapped the label by 14px — long
  labels had glyphs under it, in left-to-right and in right-to-left. A vertical
  item keeps its container colour and its 12dp corner and paints no check, as
  the menus specs and guidelines describe; `aria-selected` is unchanged. The
  horizontal check is untouched: 18px, 12px from the end, 10px clear of the
  label.

- **The keyboard skips menu items and select options that are not shown (#172).**
  An item kept in the DOM but hidden with `display: none` cannot take focus, yet
  arrows and Enter treated it as a stop: a hidden option could become the
  select's active descendant and Enter could commit an invisible value, and a
  hidden first or middle menu item could make the menu, or everything after it,
  unreachable. The keyboard now moves only through the items a person can see,
  opens a menu on its first visible item and wraps through the visible ones, and
  leaves the select without an active option when nothing is visible. Disabled
  items still take focus and dividers still cannot, as the menus and lists
  accessibility guidance describes.

- **Submenus follow `setItems` (#175).**
  After a menu's items were replaced, the right arrow resolved the focused
  item's children through the list the menu had been created with: it opened the
  old submenu, or nothing when the parent had been renamed, while the
  replacement was on screen and returned by `getItems()`. A submenu now reads
  the items it was opened with, so the key opens the replacement's next level
  and focuses its items.

### Internal

- **`SIZES.md` publishes a measured size per component, and `bun run size` holds
  it to the measurement (#160).**
  The file lists every component's minified and gzipped size, its gzipped delta
  against the kernel and its deferred gzip, generated from the measurement the
  budgets already use (`bun run size --markdown`) and linked from the README's
  Sizes section. A plain `bun run size` compares the committed rows with a fresh
  measurement and fails on drift. `SIZES.md` is not packed, so nothing in the
  package changes, and no new CI step or budget was added.

- **CI runs the checks on every push to `main`, not only on a pull request
  (#181).**
  `.github/workflows/ci.yml` adds a `push` trigger for `main`, so every merge
  commit now gets the checks its pull request ran, on the commit a `v*` tag and
  a publish act on. Every existing trigger and step stays, and a run on `main`
  is never cancelled by a newer one.

- **`preupgrade:check` reuses pages and waits for settled layout, and the
  evidence job drops from 22:57 to 2:44 (#195).**
  With the same cases, assertions and measurements — the 1,789 styled result
  objects match exactly, and the check itself goes from 21:23 to 1:38 — it
  reuses one never-upgraded pre-page, two isolated prepared-neighbour
  registries and four post-upgrade pages, and settles on fonts, images, finite
  animations and two animation frames instead of fixed waits.

- **`shadow-styles:check` measures every fixture on one page, and the group
  drops from 5:52.8 to 3:08.8 (#198).**
  With the same fixtures and findings — 37 elements, 1,797 fixtures and 11,311
  cross-component classes on both trees, and the same five seeded findings when
  the dialog stops adopting the button sheet — it navigates once and empties the
  body before each probe, so the element bundle, the full stylesheet and the
  element definitions are paid once instead of 1,797 times, and it no longer
  reads every computed property of a node whose class already has its sheet
  adopted. The `browser (elements)` job falls from 11m42s to 8m51s;
  `elements:check`, which shares the job, is unchanged.

- **`shadow-styles:check` waits on the fixture's work instead of a fixed sleep,
  and the group drops from 3:10.0 to 2:12.6 (#202).**
  With the same 37 elements, 1,797 fixtures and 11,311 cross-component classes,
  and the same five seeded findings when the dialog stops adopting the button
  sheet, the probe settles on the microtasks a build and an observer callback
  queue, the fonts and images the fixture inserts, two animation frames and the
  finite transitions it starts — in the document and in every shadow root it
  reaches, nested hosts included. The `browser (elements)` job falls from 9m06s
  to 8m04s; `elements:check`, which shares the job, is unchanged.

- **CI's elements row is three rows by measured duration, and the run drops
  from 8m58s to 6m56s (#211).**
  The `browser (elements)` row held the run at 7m54s, of which
  `elements:check` was 318.8s and `shadow-styles:check` 132.7s. `elements:check`
  now takes parts — contiguous ranges of its sections, split before `menu in
  the top layer`, 165s before the boundary and 154s after — and CI runs them as
  `browser (elements-a)` and `browser (elements-b)`, with
  `browser (shadow-styles)` a row of its own: 3m19s, 2m58s and 2m40s. Every
  check still runs on every change — the two parts printed 489 and 191 checks,
  the 680 the one row printed — and a local `bun run elements:check` is
  unchanged. The `check` status the ruleset requires is untouched, and the
  critical path is now `browser (components)` at 6m06s.

- **CI's components row is two rows by measured duration, and the run drops
  from 6m56s to 5m21s (#212).**
  The `browser (components)` row held the run at 6m06s on the push run
  41316827952, of which `core:check` was 138.9s and `consumer:check` 49.5s.
  CI now runs it as `browser (components-a)` (`core:check` and
  `carousel:check`) and `browser (components-b)` (the other ten): 3m17s and
  2m52s on the push run 41319020497, and the run goes from 6m56s to 5m21s.
  Every check still runs on every change, each exactly once —
  `test/build/ci-commands.test.ts` holds the list and passes unchanged — and
  the timing line `ssr:check` prints now names `browser (ssr)` rather than
  `browser (components)`. The `check` status the ruleset requires is
  untouched, and the critical path is now `browser (ssr)` at 4m17s.

- **The menu close-contract test waits for the reveal it asserts, and its
  pre-reveal cases no longer race the 20 ms reveal (#213).**
  With the same 38 named cases, a positive reveal check now waits on the menu's
  visible class through a `MutationObserver` with a 2 s deadline, the select's
  and the split button's inner menus included, and the pre-reveal click and
  Escape cases observe and dismiss in the task that opened the menu — no 3 ms
  yield for a paused runner to stretch past the reveal. A bounded observer
  still covers the 160 ms no-late-reveal window, now for Escape as well as
  outside click. Measured before the fix on the unchanged test: 0/1,000
  failures normally, 100/100 with a 40 ms scheduler pause before the old 3 ms
  wait; with the fix, 1,000/1,000 and 100/100. Test only: no product code,
  stylesheet, shared fixture or budget changes.

- **`preupgrade:check` prints its mutation-control rows as `shift`, not `FAIL`
  (#223).**
  The mutation section runs every case without the pre-upgrade stylesheet to
  prove the sheet is load-bearing — most elements must shift there and the
  run's result is not a gate — so its rows now read `shift`, while the
  with-stylesheet rows keep `FAIL`, and scanning the styles job log no longer
  takes a control row for a failure. No gate, threshold, count or assertion
  changes; the diff is the row printer and its mutation call site.

- **The public types' union members and `extends` bases are pinned, and a
  removal now fails a test instead of passing every gate (#226).**
  The export pins record public names and kinds; the values a union accepts and
  the bases an interface extends were checked by nothing. Measured on
  77f4c63b, dropping `"medium"` from `FabSize`, dropping
  `extends BaseComponentConfig` from `ButtonConfig` and dropping `"reset"` from
  `ButtonConfig.type` each left `component-exports:check`, its 12 tests and
  `bun run ts:check` green. `scripts/fixtures/type-shapes.json` now pins 295
  shapes — 243 unions and 52 `extends`, read from the declarations on every
  public subpath that resolves to a source entry (root, components and their
  constants, core, elements and ssr), one entry per declaration and a property
  union under `Interface.property` at any depth.
  `test/type-shapes.test.ts` fails naming the type, then the member or base by
  value, and `bun run type-shapes:update` regenerates the pin for a reviewed
  diff; a union's members are sorted, because the checker orders them by
  internal ids. Test and tooling only: no product code, budget or CI step
  changes.

- **CI's `browser (ssr)` row is two rows by engine, and it no longer decides
  the run (#216).**
  The row was the run's longest on the push before this change — 3m39s on
  41330357545, against `browser (components-a)` at 3m26s — and on the push
  run 41319020497 at main 7c488c5f it held the run at 4m17s. Inside it, on
  the job log of run 41317795666 where the script printed 193.7s, parity took
  29.4s and the three Chromium checks 36.3s against 127.8s for firefox and
  webkit.
  `scripts/check-ssr.ts` now takes parts the way `elements:check` does — `a` is
  parity and Chromium, `b` is firefox and webkit, and no argument runs every
  part — and CI runs them as `browser (ssr-a)` and `browser (ssr-b)`: 1m41s
  and 3m11s on the push run 41334995191, where the longest row is
  `browser (elements-a)` at 3m23s and the run is 4m31s against 4m41s. Every
  sub-run still runs on every change, each exactly once, and
  `test/build/ci-commands.test.ts` holds the list with `ssr:check:a` and
  `ssr:check:b`; a local `bun run ssr:check` is unchanged. The Chromium browser
  cache key is the one every other Chromium row already uses, so only the new
  `firefox-webkit` key was cold on the first run. The `check` status the
  ruleset requires is untouched.

- **An export's deprecation is read through its declaration, and a public name
  removed since the last release fails the pins (#222).**
  Measured on 8b1ae397, adding `@deprecated` to the declaration a re-export
  names left `root-exports:check` and `component-exports:check` green, and a
  name deleted from a pin failed nothing, because each reader read the tags on
  the re-export statement alone and neither compared its pins with a release.
  `scripts/export-deprecation.ts` is now one resolver both readers share — the
  export statement's tag wins, so a root move keeps its path note, and
  otherwise the aliased declaration's tag counts — and the root pin records
  such a deprecation as `deprecated` in place with `where: "declaration"`,
  never in the migration table and never as a rename. Both readers also compare
  their pins with the same files at the latest `v*` tag and fail on a name
  public there and absent now (`test/build/export-pin-removals.test.ts`), and
  the `tests` job checks out with `fetch-depth: 0` so the tag is there. Tooling
  only: no API or runtime change.

- **The release costs 11 bytes gzipped in the all-js row (127,769 to 127,780)
  and 81 in the full stylesheet (63,645 to 63,726); the packed tarball is
  882,680 bytes compressed, 5,096,854 unpacked in 1,625 files, against
  882,445 and 5,095,982 in 1,625 files in 3.3.0.** The gzip rows, the unpacked
  size and the file count read the same on this pull request's head as on main
  at e57c811f; only four of the 17 packed rows, all CSS Brotli, differ between
  them. No ceiling moved, and all seven README size rows stand as measured.

## [3.3.0] - 2026-11-01

Elements say everything the factories can.

### Added

- **`<m-button>` takes a toggle and a selected state (#157).**
  With `toggle`, a button is a toggle button: a click flips it, the resting
  shape swaps round to square, the host carries `aria-pressed`, and a `change`
  event with `{ selected, value }` comes from the host, as `<m-icon-button>`
  does. The `selected` attribute is the state at creation, the `selected`
  property the live one; the attribute moves the state until the user or a
  script changes it, and `form.reset()` restores its default. The factory
  options are `toggle` and `selected`, and the framework props take the same
  names. A `selected` attribute without `toggle` selects nothing.

- **`<m-card>` aligns its actions row (#153).**
  A card's slotted actions sat at the start of the row even though the
  factory's button actions default to the end. `actions-align` takes `start`,
  `center`, `end` (the default, as the factory's `actionsConfig.align` is) or
  `space-between`; start and end follow the text direction. A change after
  upgrade rebuilds the row without moving the light-DOM actions, and the
  framework prop is `actionsAlign`. The pre-upgrade styles reserve the row at
  its logical alignment, so a card with an actions region no longer grows 16px
  when it upgrades.

- **`<m-button>` places its icon after the label (#158).**
  `icon-position="end"` puts the icon after the label and swaps the small
  insets, as `iconPosition: "end"` does in the factory; `start` is the default
  and keeps the leading icon the buttons guidelines describe. As on
  `<m-extended-fab>`, the attribute is read at upgrade, and changing or
  removing it rebuilds the button. The framework prop is `iconPosition`.

- **FAB and extended FAB take a logical placement (#154).**
  `<m-fab>`, `<m-extended-fab>`, `createFab` and `createExtendedFab` accept
  `placement` — `none`, `top-start`, `top-end`, `bottom-start` or `bottom-end`
  — and their framework props take the same name; `placement="bottom-end"`
  names the trailing corner in every language, and the viewport margin stays
  16px. The logical corners flip with `dir="rtl"` on the component or above
  it, and with the `mtrl-rtl` class the runtime reflects: on the component's
  own root, on an ancestor for a factory root, and on a custom element's
  host; they follow a direction change while mounted, measured in Chromium on
  both routes. The physical `position` values keep their left/right meaning
  in RTL. `placement` wins over
  `position`, including `none`; removing the attribute restores `position`,
  and `MIGRATING.md` maps each physical corner to the logical one on both
  sides.

  The FAB menu keeps its `none`, `bottom-start` and `bottom-end` values and
  its layouts; its inline edges are now written as physical sides with the
  same direction arms, so it reads the direction the way FAB placement does,
  root marker included: `dir="rtl"` or `mtrl-rtl` on the menu root flips the
  outer menu, its inner close FAB and its list together. The review measured
  what changes in the bundled `full-css` build: `dir="rtl"` on the page or an
  ancestor now flips the menu, which the bundler's earlier `:lang()` lowering
  of `inset-inline-*` did not match, and a page that is RTL only by language
  (`<html lang="ar">` with no `dir`) no longer flips it, which that lowering
  did. In the unbundled stylesheet and the elements' shadow sheets,
  `dir="rtl"` flipped the menu before and still does, and the `mtrl-rtl`
  class now flips it too.

### Deprecated

- **The physical FAB `position` values (#154).**
  `top-left`, `top-right`, `bottom-left` and `bottom-right` on `<m-fab>`,
  `<m-extended-fab>` and the two factories, with `setPosition` and
  `getPosition`, are deprecated for removal in 4.0. They stay available
  through 3.x and keep their physical meaning in RTL; `MIGRATING.md` maps
  each to the `placement` naming the same corner in left-to-right and in
  right-to-left.

### Internal

- **The release costs 15 bytes gzipped in the all-js row (127,754 to 127,769)
  and 88 fewer in the full stylesheet (63,733 to 63,645); the packed tarball
  is 882,445 bytes compressed, 5,095,982 unpacked in 1,625 files, against
  878,746 and 5,067,838 in 1,623 files in 3.2.7.** No ceiling moved, and all
  seven README size rows stand as measured.

## [3.2.7] - 2026-10-31

A lighter package.

### Changed

- **The package ships only the declarations an import can reach (#155).**
  The build emitted a declaration for every module under `src/`, but the
  package's `exports` map is the only way a consumer can import one: 177 of the
  739 declarations belonged to modules no `exports` target names and no shipped
  declaration imports, 905,394 bytes no supported import could see. The build
  now walks from the `exports` targets, following import and export
  declarations, `import()` types and dynamic `import()` calls, and prunes what
  the walk does not reach from the staging tree before it becomes `dist`. It
  fails the build rather than guesses when a target names no file or a shipped
  declaration imports something that does not ship; sources, runtime modules,
  stylesheets and every `exports` target are untouched. Measured in
  CI's `package` job: 1,089,550 bytes compressed and 6,488,629 unpacked before,
  1,023,153 and 5,583,235 after, 177 files fewer.

- **Shipped declarations carry their type signatures without the JSDoc prose
  (#156).**
  Every emitted declaration, the SSR ones included, is now printed
  signatures-only, the way the runtime pass has always reprinted the JavaScript,
  and the one handwritten declaration takes the same rule; all 562 retained
  declarations are prose-free. What a consumer keeps is unchanged: the same
  `dist` paths, all 104 export keys and 213 target branches resolving, identical
  TypeScript AST signatures and reference-directive metadata on every
  declaration, and all 934 non-declaration files byte-for-byte the same. What a
  consumer loses is editor hover prose on the installed types: the published API
  docs still build from `src`, and no `@deprecated` marker in `src` loses a
  tooling signal. Measured on top of #155: 1,023,153 bytes compressed and
  5,583,235 unpacked before, 878,746 and 5,067,838 after.

- **The release takes 210,804 bytes off the packed tarball, which is 878,746
  bytes compressed and 5,067,838 unpacked in 1,623 files, against 1,089,550 and
  6,488,629 in 1,800 files in 3.2.6; the gzipped fixture rows are unchanged, at
  127,754 for all-js and 63,733 for the full stylesheet.** The build log's
  prune line at the release head reads `Pruned 177 unreachable declarations
  (781099 bytes)`. Both ceilings followed the package down, by the rule for
  explicit byte ceilings: `TARBALL_BYTES` 1,090,000 to 886,000 and
  `UNPACKED_BYTES` 6,524,000 to 5,119,000. No README size row moves.

## [3.2.6] - 2026-10-30

Badges that say what they show.

### Fixes

- **A badged tab says its badge in its accessible name, after the label
  (#145).**
  A tab's badge is a live region, and Chromium leaves live-region text out of an
  ancestor's computed accessible name, so a tab badged `8` was announced as
  "Trips" alone — at creation, after `setBadge`, through `<m-tab badge="8">`, and
  for the overflow display. The tab now composes its own name: the label, then
  the badge's displayed content — "Trips, 8" — dropped when the badge is hidden
  or empty and recomposed by `setText`, `setBadge`, `showBadge` and `hideBadge`.
  A count past `max` is announced as displayed ("999+"), an `ariaLabel` tab takes
  that label's place, and a tab without a badge keeps its content-derived name.
  Measured in Chromium on the factory, after `setBadge`, on an icon-only
  `ariaLabel` tab, with a dot (no content, nothing added), after `setText` on a
  badged tab, in RTL, and through `<m-tab>`'s shadow root.

- **`setBadge("")` and `setBadge(0)` clear a tab's badge instead of leaving an
  empty capsule (#146).**
  The update path hid the empty label and then showed the capsule
  unconditionally, leaving a displayed 16×16px badge with no text, and
  `showBadge()` accepted the same nothing — the `<m-tab badge="">` path reaches
  it through the element's in-place update when the declared value equals the
  current cleared one. A real value after them shows again, the small dot is
  unaffected, and `data-has-badge` now tells what shows. Measured in Chromium on
  the factory and through `<m-tabs>`' `badge` attribute, including the same
  empty value declared twice.

- **A badged navigation bar or rail destination says the badge in its name,
  capped as the badge caps it (#150).**
  The badge drew `String(badge)` raw and the destination announced the same raw
  string: a count too long for the four-character label (10000) was drawn 41.8px
  wide — past the spec's 16x34dp maximum — and announced in full, a dot with no
  label of its own announced "New activity", and a zero count kept a large badge
  reading "0". The shared `core/navigation/destinations.ts` now shapes the label
  as the badge does — four characters, a longer count reading "999+" — and feeds
  one text to both the drawn badge and the destination's name; a zero count
  clears the badge, a dot without its own `badgeLabel` announces "New
  notification", and a count that fits (1000) shows as it is. The elements read
  a present-but-empty `badge=""` attribute as that dot, while the factory's
  empty or zero badge clears; `false`, `undefined` and a removed attribute still
  clear it, and `null` now clears it too instead of drawing the text "null".
  Measured in Chromium on the navigation bar and the rail, factory and `<m-…>`
  element through the shadow root, and the rail collapsed and expanded.

- **The collapsed navigation rail places its badges at the spec's distances
  (#151).**
  The large badge sat 6x8dp from the icon's top trailing corner and the dot 2x2dp
  inside that corner, where the badges spec states 14x12dp (HxW) for the large
  badge and 6x6dp for the small one; the navigation bar already conformed. The
  collapsed insets move to 48/8 and 54/10, so the large badge sits 12dp inside
  the corner with its bottom 14dp under the icon's top, and the dot flush at
  6x6dp; the expanded rail keeps its own pill-end placement. Measured in Chromium
  on the rendered boxes of the large and dot items in the collapsed rail — 12dp
  horizontally and 14dp vertically for the large badge, 6x6dp for the dot, within
  0.5px.

- **The drawer clears an item's badge when its count is empty or zero (#148).**
  `setBadge("0")`, `badge: "0"` in the factory and `<m-drawer-item badge="0">`
  all drew a "0" count; `""` and `"0"` now leave no badge, and a real count after
  them shows again. The item checks for a badge with a local rule in both the
  render and `setBadge` — `!!badge && badge !== "0"`, worded after the
  standalone badge's empty-or-zero test — kept in the item because the drawer's
  badge is its spec's own "Badge label text", plain trailing text rather than
  the badge component. Measured in Chromium on the factory and through the
  element's `badge` attribute, with the count announced after the destination on
  both mounts and the label text trailing inside the row at label-large size.

- **The standalone badge sits at the spec's distances, takes its place in the
  flow, and describes its item (#149).**
  Four defects measured against the badge pages. The stylesheet offset a badge
  by 3x3dp (dot) and 8x8dp (large) from the target's top trailing corner, where
  the spec states 6x6dp and 14x12dp; the dot now sits flush in the corner and the
  large badge reaches 14dp vertically and 12dp horizontally from it, with the
  right-to-left block mirroring each variant's horizontal side. `<m-badge>`
  documents itself as an inline element, but every badge was
  `position: absolute`: a standalone badge measured 0x0 and took no place, and
  the base class now lays out in flow, with `--positioned` reserved for an
  attached badge. `withBadge` attached no relation the accessibility tree could follow —
  the item's description measured null — and the item now describes the badge
  through `aria-describedby` while the badge shows, drops it when the badge shows
  nothing or is destroyed, and keeps an existing description; a dot describes
  nothing. And because a standalone badge takes its place, the undefined host
  reserves it before upgrade: the large badge's 16dp box around its label,
  16x34dp at most, and the dot's 6dp, in the badge's colours; a large badge
  with an empty or "0" label is 0x0 before and after, while the dot keeps its
  6x6dp box with or without a label. The badge stylesheet is shared with tabs, so
  a tab's badge moves with it. Measured in Chromium on the factory, `<m-badge>` and
  a `withBadge` item, and in the pre-upgrade check's badge rows.

### Internal

- **Pull requests get a template with required Testing, Risk and How to revert
  sections (#144).**
  Testing asks for the command run and the last line it printed, so a reader can
  tell a passing check from a claimed one; Risk asks what could break and for
  whom — the public API, the rendered DOM, the packed CSS or a theme; How to
  revert asks for the exact steps and what to re-run after. Docs only.

- **`REVIEW.md` records the failures the checks cannot see, and the review rules
  and loop (#143).**
  Four failures, each with a real example and its evidence in the repository: a
  token that does not reach its consumer, a size row that lies, an accessible
  name that is missing or wrong, and a selector or file-shape change that breaks
  a consumer of the built CSS. Every finding cites a `file:line` and flags its
  class rather than one instance, nits are capped at three, pre-existing
  defects are labelled; the loop runs for at most three rounds and then
  questions the approach, from round two only the new diff is reviewed, findings
  are never repeated, and each is answered before merge. `CONTRIBUTING.md` links
  to it from the pull request process. Docs only.

- **The release costs 268 bytes gzipped in the all-js row (127,486 to 127,754)
  and 83 in the full stylesheet (63,650 to 63,733); the packed tarball is
  1,089,550 bytes compressed, 6,488,629 unpacked, against 1,086,173 and
  6,471,097 in 3.2.5.** No ceiling moved, and all seven README size rows stand
  as measured.

## [3.2.5] - 2026-10-29

Menus and tooltips match the spec.

### Fixes

- **A disabled menu item dims every part of itself, and a selected disabled item
  dims its content in every layout and its container where the spec has one
  (#110).**
  Only the label faded: the icon, the supporting text and the shortcut each
  declared their own `on-surface-variant` colour with no disabled rule, and the
  selected item's rule stood after the disabled one at equal specificity, so a
  selected item kept the opaque selection colours and still drew its hover and
  press layers. All three parts now inherit the item's dimmed colour, and
  selected plus disabled is a compound rule in both menu variants that puts the
  selection's content at 0.38 — and, in the baseline and vertical standard
  menus, the container with it — and sets the state layer's opacity to 0. The
  vertical vibrant menu's spec defines no container colour for the state, so it
  keeps the enabled selection's container at full opacity. Measured in Chromium
  against the packed stylesheet, on baseline, vertical standard and vertical
  vibrant menus: the disabled icon, supporting text and shortcut land on the
  label's colour at 0.38 instead of opaque `on-surface-variant`; a selected
  disabled item dims its content in all three layouts and its container only in
  baseline and vertical standard, and keeps no hover layer; and no disabled part
  changes colour on hover or press.

- **Tooltips use Body Small's regular weight, and rich tooltips the spec's 8dp
  bottom padding (#111).**
  A base rule overrode Body Small after its typography mixin, so plain and
  default tooltips rendered their supporting text at weight 500; rich tooltips
  used symmetric `12px 16px` padding, a 12px bottom inset. The override is gone,
  so the mixin's regular 400 applies, and rich tooltips take `12px 16px 8px`.
  Measured in Chromium across the existing 72-case matrix — default, plain and
  rich variants, both modes and every placement — computed weight, size, line
  height and all four padding edges match the token table, with rich padding at
  12/16/8/16.

- **A horizontal radios group reserves its 16px gaps before upgrade (#129).**
  A `direction="horizontal"` group changed its host width at upgrade because
  the undefined host laid out its light children without the component item's
  `margin-inline-end: 16px`: a three-option group grew 32px, 16px per gap, in
  both directions, and every following box on the line moved with it. The
  pre-upgrade rule now gives each option that margin except the last, matching
  the shadow item rule, with the last found among the options rather than among
  all children. Measured outside the repository in LTR and RTL: 290.3 → 322.3px
  on main against 322.3 → 322.3px on the fix, with the next sibling still on
  both sides.

- **A fresh wheel notch that crosses a snap by less than a pixel lands on that
  snap instead of running to the next one (#141).**
  The destination comparison required a strict crossing, so a destination that
  sat under a snap by up to a pixel advanced a full item; from a third of a
  pixel short of a snap, a 1px notch moved one item on. The comparison now
  reaches a snap it has crossed by less than 1px, and only for a fresh gesture:
  a continuing gesture keeps the exact threshold, so its accumulation still
  moves on as soon as it passes a snap. The unit case is seeded at a
  deterministic sub-pixel position instead of depending on a clock read, and the
  browser check measured four carousels in Chromium: main landed on 1014 / 1040
  / 3600 / 3312 where the fix lands on 811 / 832 / 2880 / 2640, the crossed
  snap, with the continuing-gesture control passing on both.

### Internal

- **README documents the `:lang()` arms an old-target bundler adds, and the
  `full-css` fixture records that its row measures that bundle (#125).**
  The full stylesheet ships no `:lang()` or `:dir()` rules — the tabs element
  sheet carries the two `:host(:dir(rtl))` badge rules that are the exception —
  and a bundler targeting browsers without logical properties adds one
  `:lang()`-guarded arm per physical declaration it rewrites. On the full
  stylesheet that is 12,426 arms, about 7.6 kB gzip of the 63.5 kB bundle. They
  key on the document's language rather than its direction, so they are an
  approximation, but in a build that targets old browsers they are what mirrors
  the layout and must not be stripped. The size fixture's note carries the count
  and the bytes, so the ceiling is read as guarding that larger bundle.

- **The release costs 34 bytes gzipped in the all-js row (127,452 to 127,486)
  and 123 in the full stylesheet (63,527 to 63,650); the packed tarball is
  1,086,173 bytes compressed, 6,471,097 unpacked, against 1,084,867 and
  6,460,889 in 3.2.4.** No ceiling moved, and all seven README size rows stand
  as measured.

## [3.2.4] - 2026-10-20

Keyboard focus stays inside the surface you open and returns to the field you
chose from.

### Fixes

- **An externally mounted `<m-dialog>` restores its surface before opening
  (#116).**
  Following the `createDialog` example — appending `dialog.element` to
  `document.body`, then calling `dialog.open()` — moved the surface out of
  its overlay; opening then made every overlay sibling inert, including the
  dialog itself. It was visible, but initial focus stayed on `BODY` and Tab
  reached no action, while the unchanged default mount worked in the same
  browser run. Before an overlay dialog opens, its surface now returns to its
  own overlay when the caller mounted or detached it elsewhere; the move
  happens after `beforeopen` has accepted the request and leaves the native
  top-layer path unchanged. Measured in Chromium across six mount paths —
  unchanged, body-appended, nested, configured container, detached and native
  top layer — each opens with initial focus on the Cancel button, Tab and
  Shift+Tab wrap inside the dialog, Escape closes it with focus returned, the
  background stops scrolling and restores it, an existing `inert` attribute
  is preserved, and a remount reopens cleanly.

- **Enter on a focused day in `<m-datepicker>` saves the date and closes the
  calendar (#117).**
  With a day focused, Enter fell through the key handler and activated the
  day button as a native click. Default docked pickers committed the date but
  stayed open; modal variants kept it as a draft and stayed open, and focus
  stayed on the day instead of returning to the field. Enter is now handled
  explicitly for single-date selection, through the existing commit and close
  path, with the native click suppressed so one key press emits one change
  and one close. It accepts independently of `closeOnSelect`, while pointer
  and Space selection keep that option; range endpoints still select without
  prematurely accepting, and modal ranges keep their confirmation action.
  Measured in Chromium across 16 single-date cases — docked, modal,
  modal-input calendar mode and full-screen, in document and shadow-root
  placement, under both `closeOnSelect` settings — each saves once, closes
  the API and native dialog, clears `aria-expanded`, and returns real focus
  to the field; four range controls preserve endpoint selection and
  confirmation.

### Internal

- **The two fixes cost 25 bytes gzipped in the all-js row (127,427 to
  127,452) and nothing in the dialog's own: 13,496 bytes gzipped against its
  unchanged 13,619-byte ceiling.** No ceiling moved.

## [3.2.3] - 2026-10-20

Elements hold their baseline at upgrade.

### Fixes

- **`<m-tabs>` keeps its reserved baseline at upgrade (#108).**
  In a baseline-aligned row beside a switch and a text field, upgrading
  `<m-tabs>` moved it down 12.90625px and moved its neighbors up 6.5px: the
  empty pre-upgrade block synthesized a baseline at its bottom edge while the
  upgraded block exported a different baseline from its first rendered tab,
  though both boxes were already 48px tall. The tabs host now carries
  `contain: layout`, so it keeps synthesizing its baseline from its own box;
  paint overflow remains visible. Measured over 40 strict browser cases
  (LTR/RTL, the default page typography and four overrides, text and icon
  tabs, tabs-only and shared upgrades): the host shifts 0.00px and every
  neighbor moves 0.00px, with the 48px and 64px heights held.

- **`<m-radios>` reserves the upgraded baseline before upgrade (#109).**
  Beside a switch and a text field in a baseline-aligned row, `<m-radios>`
  moved up 5px when the elements were defined: pre-upgrade the host exposed
  the first row's label-text baseline, 29px down its box, and after upgrade
  the first row's control baseline, 34px down. The undefined host is now the
  column it becomes after upgrade, and its first item is a zero-width strut
  ending on the circle's bottom edge (`height: 34px; margin-block-end: -34px`),
  so the row holds the host in place with no horizontal change. The strut
  follows an actual option — `:has(> m-radio)` — so an empty group, compact or
  indented, reserves nothing and its neighbors do not move. Measured at the
  default page typography and 12px/1, 12px/2, 24px/1 and 24px/2: the host
  moves 0.00px and the row keeps its 144px height.

### Internal

- **The upgrade holds cost a few bytes and no ceiling moved.** Layout
  containment on the tabs host leaves the tab row at 13,642 bytes gzipped
  against its unchanged ceiling; the radios guard adds 42 bytes across the
  three pre-upgrade assets and 520 bytes unpacked with its packed source.

## [3.2.2] - 2026-10-20

Components follow the page's direction, inside shadow roots and in bundled
output.

### Fixes

- **Direction rules match inside a shadow root, at the nearest `[dir]`, and
  follow live changes (#113).**
  The `rtl` mixin compiled to `[dir='rtl'] &`, and two sheets wrote that
  selector out literally; a descendant selector cannot cross a shadow
  boundary, so the page's `<html dir="rtl">` outside the element's shadow
  tree never reached its rules, though every host inherited `direction: rtl`
  and matched `:dir(rtl)`. A shared direction-resolution module now sets
  `mtrl-rtl` / `mtrl-ltr` on the roots it watches, from the element's computed
  style and, for a factory root, the nearest `[dir]`; the direction mixin
  emits the class arms, a `:host(...)` arm and an attribute fallback, and a
  document-level `MutationObserver` follows `dir` changes. Measured at 600px:
  the drawer's start sheet moves 0→240, its item padding 16/24→24/16, the
  dialog's close button x 528→32, and a subtree's nearer `[dir]` wins over the
  page both ways.

- **`<m-slider>` mirrors its value, segments and stops on a right-to-left
  page (#114).**
  The axis was resolved with `element.closest("[dir]")`, and a selector
  cannot cross a shadow boundary: the host inherits `direction: rtl`, but the
  page's `dir` lies outside the shadow root, so the lookup returned `null`
  and every left-to-right position stayed. The axis now reads the element's
  computed direction, which inherits into the shadow tree, and keeps the
  nearest `[dir]` as the fallback where `direction` does not resolve (JSDOM).
  Measured on a 600px page, `<m-slider value="40">`: the handle moves
  x 233→353, the segments swap (0/248→368/0), and the stop moves 590→6 — each
  the mirror of its LTR box.

- **A multi-browse carousel lays out and scrolls on a right-to-left page
  (#115).**
  The carousel read and wrote `scrollLeft` in left-to-right arithmetic and
  placed every item with `translate3d(startPx, 0, 0)`, while Chromium reports
  an RTL scroller's `scrollLeft` from 0 at the inline start down to negative
  values toward the left: the scroller settled at the wrong end and the items
  landed mid-container. At 600px the main build settled at `scrollLeft -232`
  with items at 8.91, 187.47 and 237.59. Every `scrollLeft` read and write is
  now normalised (`rtl ? -x : x`), items anchor to the track's right edge in
  RTL, the translate is negated so the clip insets mirror with it, and the
  arrow keys walk the way the page reads: the scroller starts at the
  inline-start edge and the items sit at 314.67, 40 and -118.67, each the
  mirror of its LTR box with the 2.66667px clip.

- **The toolbar and date picker mirror in a consumer's bundled output
  (#121).**
  `_toolbar.scss` and `_datepicker.scss` wrote their direction rules with
  `:dir(rtl)`, which a bundler lowers into `:lang()` lists: the lowered arms
  select languages, not direction, so they matched no element on a
  `dir="rtl"` page — the bundled sheet carried 12,768 `:lang()` entries, 342
  of them from these six rules. Both sheets now route the rules through the
  direction mixin, so the toolbar keeps its hidden offset off the edge it
  leaves, the date picker's range band starts at the selection's centre and
  its month chevrons point the way the months go, in unbundled and bundled
  output alike.

- **A closed side sheet leaves the viewport on the page's logical edge
  (#112).**
  Placement uses logical `justify-content`, which reverses in right-to-left,
  but the closed sheet moved with physical `translateX(-100%/100%)` and its
  solid overshoot cover never reversed: the closed sheet stood inside the
  viewport at x=256 and painted a 32px stripe back into the page. Both now
  follow the logical end, so the closed sheet sits at x=-256 with its cover
  at -32.

### Internal

- **Direction resolution in the shared kernel costs ~220 bytes per entry
  (175-290 measured).**
- **The carousel's direction fix costs ~+44 B gzip on the carousel row: the
  at-rest direction flip now rebuilds through a direction observer.** The two
  ceilings that crossing required are raised rule-exact in the same change:
  carousel 11,468 to 11,600, all-js 125,849 to 127,200.
- **The packed package's unpacked ceiling is raised to 6,524,000 (#121).**
  The toolbar and date picker declare their left-to-right direction values on
  each component root, so a nested LTR instance keeps them across an RTL
  parent's inherited custom properties; packed with CI's Node 22 / npm 10, the
  package measures 6,459,061 unpacked. The raise follows the rule — measured
  plus 1%, rounded up to the next 1,000.

## [3.2.1] - 2026-10-19

No layout jump at upgrade.

### Fixes

- **`<m-button>` keeps its box and baseline at upgrade (#42).**
  The upgraded host is now the control's own flex box — `display:inline-flex;
  vertical-align:middle` — the box the pre-upgrade rule already reserves. An
  `inline-block` host builds its line box from the page's typography: at
  `font-size:24px; line-height:2` the 48px strut stood 8px over the 40px control
  and moved the whole line below it, and its last-line-box baseline sat
  differently from the inline-flex box's first-item baseline (−7px at 24/2,
  ±1.3–1.8px at the other measured typographies, with or without a leading
  icon). Height and baseline now hold on both sides of the upgrade at every
  measured typography, and the button keeps the spec's height per size.

- **Six more upgraded hosts stop growing with the page's line height (#51).**
  `m-icon-button`, `m-button-group`, `m-split-button`, `m-datepicker` (docked),
  `m-checkbox` and `m-select` hosts are their control's own flex box instead of
  an inline-block line box, so the page's line strut no longer reaches the
  control: at 24px/2 the icon button and the split button stood 48px tall over
  40px controls, the group's pre-upgrade text item laid out a 48px line, the
  docked datepicker carried a 99px line box over its 96px control, and the
  checkbox and the select grew a pixel. The icon-button host keeps its
  bottom-edge baseline through a zero-width stretch item, matching its
  pre-upgrade box; every host holds its height and baseline across the upgrade.

- **`<m-button-group>` reserves its sizes, density, spacing and icons before
  upgrade (#49).**
  The pre-upgrade sheet now reserves every size, density, the standard and the
  connected between-space, and text and icon buttons, in LTR and RTL, at the
  five typographies the issue measures — of the 600 measured combinations, 590
  moved on main (worst 401.66px); none moves now. The packed tarball outgrew
  its ceiling: measured 1,078,362 bytes under Node 22.23.3 / npm 10.9.9, the
  ceiling moves 1,078,000 → 1,090,000 bytes by the size script's own rule
  (measured plus 1%, to the next thousand), the one budget this change
  outgrew.

## [3.2.0] - 2026-10-18

Components that tell you what's wrong.

### Features

- **A text field with a `trailing` listener but an unlabeled trailing icon now warns in
  development (#100).**
  The trailing icon's click only reaches an application when the icon is a button, and a button
  needs a name: registering a `trailing` listener — a factory or config callback, or a listener
  added straight on `<m-text-field>` — without setting `trailingIconLabel` /
  `trailing-icon-label` prints one warning that says to set it. The warning is shared across
  subscriptions, rebuilds and reconnects, and the element's own bridge does not count as an
  application listener. Production builds carry none of it: the diagnostic and its state are
  stripped, so it costs no bytes and no runtime in what you ship.

- **`<m-split-button>` dispatches `open` and `close` when its menu opens and closes (#99).**
  The same names `<m-menu>` and `<m-fab-menu>` already use, with an empty detail, fired from the
  host as the trailing button's menu expands and collapses: once per transition, whether the
  close comes from choosing an item, Escape or a click outside. `select` with its `{ value }`
  payload, the leading button's native `click` and the factory surface are unchanged, and no
  attribute or method is added.

### Fixes

- **A badge given in a tab's config is attached, and it mirrors in RTL (#92).**
  A badge configured on a tab was dropped before; it now wraps the tab's icon, or its label when
  there is no icon, inside the button, so fixed tab rows keep their widths. The badge mirrors to
  the correct side in right-to-left, including in `<m-tabs>` under an inherited direction —
  `<html dir="rtl">` or a `dir="rtl"` container — through native `:host(:dir(rtl))` rules, with
  no observer or listener, following live `dir` changes.

- **Baseline's `:root` defaults no longer override a selected theme, in any import order (#101).**
  Baseline emitted its light and dark defaults on `:root` and `.dark-theme` unconditionally, and
  `:root` and `[data-theme="name"]` share specificity, so an app compiling the theme partials
  with baseline after its own themes got baseline's colours on themed pages — including
  baseline's dark palette under a dark OS preference. The defaults are now emitted at zero
  specificity (`:where(:root)`, `:where(.dark-theme)`): a selected theme always wins, while the
  roles a theme does not declare still inherit from baseline, and an unthemed page is unchanged.

### Internal

- **CI fails loudly when npm's `next` dist-tag falls behind `latest` (#94).**
  A `dist-tags` job runs after every publish and re-reads the registry, failing the run — never
  the publish, and never skipping the GitHub Release — when `material@next` would install an
  older build than `material@latest`. The same check runs locally with
  `bun run check:dist-tags` (or against a saved state with `--tags <file>`). CI only; nothing in
  the package changed.

## [3.1.0] - 2026-10-16

### Added

- **Sass consumers can choose which contrast rules to compile with `$contrast-emit` (#95).**
  Configure `material/src/styles/themes` or `material/src/styles/main` with `@use … with`
  before loading other material theme modules. `all` (the default) emits explicit medium/high
  contrast attributes and the system contrast preference; `explicit` emits only the attribute
  rules; `preference` emits only the preference rules; `none` emits neither. Every mode keeps
  standard light and dark roles. In the twelve-theme bundle, `none` saves 117,184 raw bytes and
  8,177 gzip bytes (level 9) compared with `all`, by dropping both contrast activation families.
  Default output and prebuilt CSS are unchanged; other Sass configuration remains unsupported.

- **`<m-text-field>` accepts `trailing-icon-label` to name its trailing icon button (#37).**
  With a non-empty label, the icon is a button that dispatches `trailing` from the host on click,
  Enter or Space. The event bubbles and is composed; its detail is `{ value, event }`, carrying
  the field's current value and the original activation event. Changing the label updates the
  existing button in place and keeps the input and focus. A missing or empty label leaves the
  icon decorative: an `aria-hidden` span, outside the accessibility tree.

### Documentation

- Added `MIGRATING.md`, verified against published 3.0.5, and linked it from both READMEs (#97).

## [3.0.6] - 2026-10-16

### Fixed

- **An extended FAB in a collapsed navigation rail's header shrinks to its icon button instead of
  being clipped (#93).**
  A collapsed rail is 96 px wide, but an extended FAB placed in its header kept its expanded
  width — padding, gap and a label up to 280 px — so the rail's edge cut it off and the label
  read "Ad…". This held for a FAB built by the factory as well as for an `<m-extended-fab>`
  element slotted into the header, because the element draws its button inside its own shadow
  root. The rail's header now hands the collapsed state down as an inherited CSS custom property
  that the extended FAB reads, so the button drops its padding, gap and label, stays at its size's
  height, and fits inside the rail in both text directions. Expanding the rail restores the full
  FAB. The FAB keeps compacting when its element is upgraded, replaced or rebuilt, and it fires
  no new events; a FAB method you call yourself keeps the events it had. A standalone extended FAB
  with the `--collapsed` modifier draws the same compact button.

## [3.0.5] - 2026-10-09

### Changed

- **`package.json` adds five keywords: `material 3 expressive`, `m3 expressive`, `expressive
  motion`, `spring motion` and `motion`.** They are what npm's search reads. The library follows
  the Material 3 Expressive tokens for sizes, shapes and colours, and takes the spring motion
  tokens where a component's design uses them. The description, the README and the code are
  unchanged.

### Fixed

- **A discrete slider's handle rests on the end stop at either end of the track, not past it
  (#79).**
  A discrete slider sets its stops in from the ends of the track by the end's own corner radius —
  8, 12, 16 or 28 px at XS to XL — so its first and last stops sit inside the pill. The handle's
  position dropped that inset at the first and last values, so at the minimum and the maximum its
  centre sat on the track's very edge, a corner radius past the end stop, with the handle
  straddling the end of the pill. Every value position now takes the inset, the ends included: the
  handle's centre lands on the end stop, and the filled track stops with it, keeping the handle gap
  it keeps everywhere else. A continuous slider spans the whole track as before; the interior
  stops, every size and right-to-left are unchanged.

- **A toolbar's overflow button draws its icon in the toolbar's own colour, not black (#81).**
  The overflow icon's SVG carried no `fill`, so it painted the SVG initial black in every variant
  and both themes, while the toolbar's other icons follow the button through
  `fill="currentColor"`. On a dark or coloured toolbar the overflow button showed black dots. The
  icon now carries `currentColor`, so it takes the colour its siblings take, in every theme and
  under a custom `color`. A custom `overflowIcon` is drawn as you give it.

- **A card whose header is its last child keeps the bottom padding of its other three sides
  (#81).**
  A card header takes the card's 16 px padding on the top, left and right and no bottom padding, so
  content or actions can follow it flush. A card that was only a header — no content, no actions —
  kept that zero, and its title and supporting text sat on the card's lower edge. A header that is
  the card's last child now keeps the same 16 px at the bottom as on the other sides; a header
  followed by content or actions stays flush.

- **A tooltip outside the top layer is placed correctly on a scrolled page (#84).**
  The surface is fixed to the viewport in every path and takes the target's viewport rectangle,
  but the placement added the document's scroll offset to it: on a page scrolled 300 px, the
  tooltip sat one scroll distance away from its target, and a page scrolled sideways pushed it
  aside the same way. The placement no longer adds the scroll, so the surface lands on its
  target at any scroll position, in every placement. The top-layer path, the viewport clamps and
  the transitions are unchanged.

## [3.0.4] - 2026-10-06

### Fixed

- **A tooltip's arrow is the colour of the tooltip's own surface, in every variant and both
  themes (#77).**
  The arrow grows out of the container, so it has to read as that surface. A rich tooltip paints
  `surface-container`, but its arrow kept the base `inverse-surface`; a plain tooltip paints
  `inverse-surface`, but its arrow still painted the `surface-container-high` of a surface the
  variant had dropped. On each of the twelve placements that draw an arrow, the arrow showed as a
  triangle in a colour that was not the tooltip's own. Every direction now takes its colour from
  the variant's surface — `inverse-surface` by default and for plain, `surface-container` for rich.
  Geometry, transitions and the surfaces themselves are unchanged.

- **An uncontained carousel lays every item out at the configured item size, stepping by
  `itemWidth + gap` and flowing past the container's edge (#78).**
  The uncontained layout was placed through the multi-browse keyline model: after the first one or
  two items, slides were scaled down toward a 10 px anchor, so each showed as a sliver a few pixels
  wide and consecutive items stepped 28.8 px apart instead of 288. That bunched the tail of the row
  into a fraction of its width and left the row ending well before the container's right edge.
  Items are now laid out at the configured width, at `itemWidth + gap` steps, and cut only by the
  container edge — never shrunk into a sliver. How much of an item the edge leaves showing depends
  on the container width and the scroll position. An item that sits fully past the edge stays laid
  out and is not hidden. Snap positions are those steps, so a slide's scroll offset is its index
  times `itemWidth + gap`; the scrollable extent is wider, because the row is now as long as its
  slides. The contained variants — multi-browse, hero, center-aligned hero and fullscreen — keep
  their keyline layout, and under reduced motion they behave as before.

## [3.0.3] - 2026-10-05

### Fixed

- **A selected toggle icon button inside a toolbar keeps its round shape.**
  A standalone toggle morphs round to square when selected (icon buttons specs),
  and toolbar items inherited that morph, so the selected Bold of a formatting
  toolbar turned a rounded square — a shape the toolbars specs warn against in
  the floating container. Selection inside a toolbar is shown by colour roles
  alone (the toolbar token set has no item shape tokens), so the round radius
  now stays in every state. Extending that to the pressed state — and to docked
  as well as floating toolbars — is this library's choice (round stays round),
  not something the specs ask for. The pin is each item's own resting radius,
  on the bar's direct items only, whatever the tag prefix the elements were
  registered under — the toolbar's sheet matches the marker attribute every
  icon-button host of this library carries. The radius is right at first
  paint on the paths the checks cover: elements created in the browser,
  `renderElement()` output, and the server render of the React, Vue, Svelte
  and Solid adapters, which all write the marker into their markup. Marker-less
  markup still pins under the default `m-` prefix, where the sheet can spell
  the tag. Standalone toggles, square buttons, the overflow menu's content and
  explicit `--mtrl-button-shape-*` overrides are unchanged.

- An internal marker attribute, `data-mtrl-icon-button`, now appears on icon buttons; it carries no public API.

## [3.0.2] - 2026-10-04

### Fixed

- **A search text field with a trailing icon of its own (such as a clear button) no longer also shows the browser's clear button (#69).**
  WebKit and Blink draw `::-webkit-search-cancel-button` into every `type="search"` input — a
  user-agent shadow part `appearance: none` on the input does not remove — so a field with a
  trailing icon showed two clears side by side at the input's end. A search field with a trailing
  icon now hides the browser's button; a search field without one keeps it, its only clear
  affordance.

## [3.0.1] - 2026-10-03

### Fixed

- **A menu in a shadow root mirrors its submenu arrow under `dir="rtl"`.**
  The arrow, the submenu item's padding and the menu's transform origin followed an ancestor
  `dir`. That selector does not cross a shadow boundary, so `<m-menu>` kept the arrow on the
  right. The same declarations now also match `mtrl-menu--rtl`, which the menu sets from the
  computed direction.
- **In right-to-left, a top-layer menu wider than its field now aligns to the field's start edge
  (its right edge), mirroring left-to-right.**
  Under a field narrower than the menu's 112px minimum, placement kept the field's left edge in
  both directions. Right-to-left, a menu wider than the field now meets the field's right edge.
  A menu as wide as the field still meets both edges, and a submenu still opens on its own side.
- **A slider reserves its row before upgrade at every size, with and without a label.** The
  pre-upgrade stylesheet gave every `<m-slider>` the 48px row of the unlabelled default size,
  but a horizontal slider is taller once its script runs. With a `label` it is 76px at XS and
  S, 80 at M, 96 at L and 136 at XL — the label's body-large 24px line and its 4px gutter over
  the container. Without one it is the container's own height, which the factory sets to
  `max(handle height, 48)`: 48, 52, 68 and 108. A labelled slider pushed what followed it down
  by 28px or more mid-upgrade, and an unlabelled one at L or XL by 20px and 60px. The reserved
  height is now keyed on the size (in any case, as the element reads it) and on whether the
  host carries a label, with the label's line taken from the body-large typescale and the
  container heights the factory sets. An empty `label=""` builds no label and takes its
  container's row, like an unlabelled host. `preupgrade:check` now covers every size, with and
  without a label, both label positions, an icon and an empty label; each passes with the
  host's box equal before and after. A vertical slider's length is the page's, and numeric
  sizes are not reserved.
- **The outlined text field's notch leaves the floated label clear in forced colours.**
  Forced colours repaints a declared-`transparent` border in the line's own colour, so the notch's
  open top edge — the gap the floated label sits in — was drawn as part of the top line, straight
  across the whole label, in the factory and in `<m-text-field>`, left-to-right and right-to-left,
  and both when the script opened the notch and when the input's own state floated the label first
  (a value set without an event, an autofilled field). Inside `@media (forced-colors: active)` an
  open notch now has no top border at all, under the class the script sets and under the selectors
  that read the input's own state; the leading and trailing segments still draw theirs, and nothing
  outside the media query changes.
- **Text fields keep neighbouring content in place when they upgrade under a tall page line height (#43).**
  The pre-upgrade styles now reserve the host’s inherited line box around the field, including
  compact, outlined and multiline fields, in both text directions.
- **The default button group stays in place when it upgrades (#44).** A text strut
  in the pre-upgrade flex rule removes the 1.296875 px inline-neighbour baseline
  move at default typography and the group's 8 px height growth at 24 px font
  size with line-height 2, in LTR and RTL, including newline-indented item markup.
  The strut applies only to the default and `s` sizes, keeping `xs` at its existing
  2.703125 px inline-neighbour move instead of increasing it to 4 px.
  Full size, density and content reservation is tracked separately in #49.

## [3.0.0] - 2026-10-03

`material` 3.0.0 is the first stable release of the library published as `mtrl` 0.10.x.
The new package name is `material`. For upgrade steps, see
[Migrating from 0.10.x](https://github.com/floor/material/blob/v3.0.0/CHANGELOG.md#migrating-from-010x) in the changelog.

### Security

- **A password or hidden field's value is no longer painted before it upgrades (#53).**
  `material` 3.0.0-next.0 and `mtrl` 0.10.0 to 0.10.7 show a password or a hidden field's value in
  clear text before the element upgrades; upgrading fixes it.

### Migrating from 0.10.x

Upgrade to the latest `mtrl` 0.10.x first, then change the package name to `material` (version 3) and
follow this guide. The latest 0.10.x exports the 3.0.0 names beside the old ones, and marks
deprecated the TypeScript names, options and constants that 3.0.0 removes, so your editor flags
each use with its replacement. Two of those warnings can't be cleared before you upgrade, because
the new name exists only in 3.0.0: `SELECT_CLASSES.TEXTFIELD` (its new key is `TEXT_FIELD`) and
`select.textfield` (3.0.0 has `select.textField`). Clear the others, then upgrade. Each change's full entry follows this guide.

**Packages and imports**

- **ESM only.** `require('material')` throws `ERR_PACKAGE_PATH_NOT_EXPORTED`. Use `import`, or
  `await import('material')` from CommonJS.
- **The root keeps the components.** The composition core, the DOM, timing and store helpers and
  the progress canvas code are imported from their subpaths, under the same names
  (`import { pipe } from 'material/core/compose'`). The
  [migration table](https://github.com/floor/material/blob/main/scripts/fixtures/root-exports.md)
  gives every one.
- **`material/core/<area>` only.** A path under an area no longer resolves:
  `mtrl/core/compose/features` becomes `material/core/compose`, which exports the same names
  (`withLifecycle` among them).
- **Folders inside a component no longer resolve** (`mtrl/components/chips/chip`,
  `…/features`): they held internals, with no replacement.
- **Vue 3.4.20 or newer.** With `skipLibCheck: false`, `@types/react` 18.2.71 or newer.

**Renamed**

| 0.10 | material 3.0.0 |
|---|---|
| `createTextfield`, `TextfieldConfig`, `TextfieldComponent`, `TextfieldDensity`, `TextfieldEvents`, `TextfieldValuePayload`, `TextfieldFocusPayload`, `TextfieldTrailingPayload` | `createTextField`, `TextFieldConfig`, `TextFieldComponent`, `TextFieldDensity`, `TextFieldEvents`, `TextFieldValuePayload`, `TextFieldFocusPayload`, `TextFieldTrailingPayload` |
| `TEXTFIELD_VARIANTS`, `TEXTFIELD_STATES`, `TEXTFIELD_TYPES`, `TEXTFIELD_EVENTS`, `TEXTFIELD_DENSITY`, `TEXTFIELD_DEFAULTS`, `TEXTFIELD_CLASSES` | `TEXT_FIELD_VARIANTS`, `TEXT_FIELD_STATES`, `TEXT_FIELD_TYPES`, `TEXT_FIELD_EVENTS`, `TEXT_FIELD_DENSITY`, `TEXT_FIELD_DEFAULTS`, `TEXT_FIELD_CLASSES` |
| `textfieldElement`, `defineTextfield`, `TextfieldSpec`, `TextfieldElement`, `TextfieldElementComponent` (`mtrl/elements`) | `textFieldElement`, `defineTextField`, `TextFieldSpec`, `TextFieldElement`, `TextFieldElementComponent` |
| `Textfield` (`mtrl/react`, `mtrl/solid`, `mtrl/svelte`), `MTextfield` (`mtrl/vue`) | `TextField`, `MTextField` |
| Sass `$textfield`, `textfield()` | `$text-field`, `text-field()` |
| `SELECT_CLASSES.TEXTFIELD` | `SELECT_CLASSES.TEXT_FIELD`, its value is `select__text-field`. A recorded exception: 0.10.x flags the old key but has no new one, so change it when you upgrade. In material 3.0.0 the old key reads `undefined`. |
| `select.textfield` | `select.textField`. A recorded exception, like the key above: 0.10.x flags the old name but has no `textField`, so rename it when you upgrade. In material 3.0.0 `select.textfield` reads `undefined`. |
| `<m-textfield>` | `<m-text-field>`. The old tag is not defined: it renders nothing. |
| the classes `mtrl-textfield`, `mtrl-textfield__…`, `mtrl-textfield--…` | `mtrl-text-field`, `mtrl-text-field__…`, `mtrl-text-field--…` |
| `::part(textfield)` on the text field and on `<m-select>` | `::part(text-field)` |
| `mtrl/components/textfield`, `mtrl/components/textfield/constants`, `mtrl/styles/textfield`, `mtrl/elements/css/textfield` | the same with `text-field`. 0.10.7 resolves both spellings. |
| `setComponentDefaults('textfield', …)`, `setGlobalDefaults({ textfield: … })` | the key `'text-field'` |
| `CardSchema` | `CardConfig` |
| the time picker's config option `isOpen`, and its default `TIMEPICKER_DEFAULTS.IS_OPEN` | `open` and `TIMEPICKER_DEFAULTS.OPEN`, as on the dialog and the drawer. `isOpen()` is the method that reads the state |
| `TopAppBar`, `BottomAppBar` (the factory types) | `TopAppBarComponent`, `BottomAppBarComponent` |
| a chip's `text` | `label` |
| tabs `indicatorHeight`, `indicatorWidthStrategy` | `indicator.height`, `indicator.widthStrategy` |
| shapes `'cookie4'`, `'cookie9'` | `'cookie4Sided'`, `'cookie9Sided'` |
| `createElement({ rawClass })` | `class` or `className` |
| the tooltip's `rich` | `variant: 'rich'` |
| `onToggle` on the icon button (`mtrl/react`, `mtrl/vue`, `mtrl/solid`; `ontoggle` in `mtrl/svelte`) | `onChange` (`onchange`), whose `event.detail` is `{ selected, value }`. A leftover is a type error: `… is not assignable to type '"onToggle was removed in material 3.0.0: use onChange"'`. |

**Removed, with what to use instead**

| 0.10 | material 3.0.0 |
|---|---|
| the icon button's DOM `toggle` event | `change`, on the factory's button (`button.on('change', …)`) and on `<m-icon-button>` |
| segmented buttons (`createSegmentedButton`, `createSegment`) | `createButtonGroup({ kind: 'connected' })`: see its entry for the option mapping |
| the themes `material`, `winter`, `browngreen`, `legacy` | `baseline`, `ocean`, `brownbeige`; `legacy` has none |
| FAB and extended FAB `variant: 'surface'`, `FAB_VARIANTS.SURFACE`, `EXTENDED_FAB_VARIANTS.SURFACE` | a container or tone style (`'primary-container'`, `'primary'`, …) |
| FAB `size: 'small'`, `FAB_SIZES.SMALL`, `FAB_CLASSES.SMALL`, `FAB_ICON_SIZES.SMALL` | `'default'`, `'medium'` or `'large'` (the extended FAB keeps `small`) |
| `getThemeColor('sys-color-X-rgb')` | `getThemeColor('sys-color-X', { alpha })` |
| `TIMEPICKER_CLASSES` | `TIMEPICKER_SELECTORS`, which is not a like-for-like swap: see its row |
| `TABS_DEFAULTS.INDICATOR_HEIGHT`, `INDICATOR_ANIMATION_DURATION` | `indicator.height`, `indicator.animationDuration` |
| `DEFAULT_DATE_FORMAT` from `mtrl/components/datepicker` | the same from `material/components/datepicker/constants` |
| the shape steps `extra-tiny`, `tiny`, `pill` | literal `1px`, `2px`; `full` for `pill` |
| Sass `$mtrl-sys-shape` | `v.shape(<step>)` |
| `select.menu` (the menu inside a select) | the select's own `open()`, `close()`, `isOpen()`, `getOptions()`, `setOptions()` and its `open`, `close` and `change` events. The `menu` config option (`container`, `maxHeight`, …) stays |
| `splitButton.menu` (the menu inside a split button) | `expand()`, `collapse()`, `isExpanded()`, the `expand`, `collapse` and `select` events, and the new `setItems()` and `getItems()` |
| `progress.canvas`, `progress.track`, `progress.indicator`, `progress.buffer` (the element), `progress.resize()` | for the canvas, `progress.element.querySelector('canvas')`; nothing for `resize()`, the component observes its own size. `setBuffer()` and `getBuffer()` are unchanged |

Removed with nothing in their place, because nothing read them or they had no effect: a dialog
button's `color`, `TOOLTIP_DEFAULTS.RICH`, the checkbox's `variant`, `CheckboxVariant` and
`CHECKBOX_VARIANTS`, the list's `prefix`, the radios' `rippleConfig` and `RADIO_VARIANTS`,
`RADIO_LABEL_POSITIONS`, `RADIO_SIZES`, `RADIO_CLASSES`, `RADIO_DEFAULTS.VARIANT`,
`.LABEL_POSITION` and `.SIZE`, tabs' `maxVisibleTabs`, the time
picker's `closeOnSelect` and `TIMEPICKER_DEFAULTS.CLOSE_ON_SELECT`, `TIMEPICKER_DIAL`,
`TIMEPICKER_Z_INDEX`, `TIMEPICKER_SELECTORS.MODAL`, `DIAL_CANVAS` and `DIAL_HAND`, six
`SLIDER_MEASUREMENTS` keys, `TABS_DEFAULTS.INDICATOR_ANIMATION_TIMING` and `ICON_SIZE`,
`TEXT_FIELD_CLASSES.LABEL_FLOATING`, `rippleConfig.timing` and `.opacity` with their defaults,
the card, tabs and switch internals on their subpaths, `ChipConfig`'s `managedSelection` and
`cell`, `CardComponent`'s `loading`, `expandable` and `swipeable`, and the list `scroll` payload's
`component`, which was never sent.

**Reserved before 3.0.0.** `mtrl` 0.10.7 marks deprecated, so your editor flags each use,
`ProgressComponent`'s `canvas`, `resize`, `track`, `indicator` and `buffer` (the table above).
Nothing marks the other three, so search for them: the slider's `components`, which is
internal in 3.0.0 and was never on the public `SliderComponent` type (TypeScript already
rejects it; use the slider's own API and `slider.element`); an import from
`mtrl/core/compose/features`, whose names are imported from `material/core/compose`; and a
read of `tab.badge` without a guard, since it may be `undefined` until the badge is shown
(a strict TypeScript project is already told; `setBadge()`, `getBadge()`, `showBadge()` and
`hideBadge()` work either way).

**Sass.** The two Sass rows above are for stylesheets that `@use` material's sources. The Sass sources
ship for reference; configuring them with `@use … with` is not a supported API in material 3.0.0. Theme
with CSS custom properties.

**Type changes the compiler reports.** Besides renames and removals, seven entries below change
a type your code may rely on: tabs' `on` and `off` take a closed event map, and a tab's `click`
payload is wrapped; React's and Solid's `Button` type their own `onChange`, so a
spread of full `HTMLAttributes` must omit it; `SelectChangeEvent["value"]` is
`string | null`; the chip set's `change` listener takes one object, not an array
and a second argument; a standalone chip's `onChange` and `onClick` take their
event's payload; and `emit` on the card and the tabs takes only the
component's own events, with their payloads. A config `on*` option is its event's listener
type: `onConfirm: (time: string) => void`, search `onInput` / `onSubmit:
(value: string) => void`, and `onSuggestionSelect: (suggestion: SearchSuggestion)
=> void` are errors. A `() => void` callback is still assignable, so search
`onClear`, `onExpand` and `onCollapse`, and the navigation rail's `onExpand`
and `onCollapse`, are not. The search's `expand` and `collapse` are typed with the
object they emit, `SearchStateEvent` (`{ component, state, viewMode }`), in `on()`, `off()`,
the `on` map and `onExpand` / `onCollapse`: they were typed `SearchEvent`, so
`event.value` and `event.preventDefault()` there are now errors (they were `undefined`
and a `TypeError` at run time, measured), `event.state` and `event.viewMode` compile, and
a listener annotated `(event: SearchEvent) => void` on those two is an error. The
`<m-search>` component's `on` and `off` take the same map with the element's names
(`open` and `close` carry the `SearchStateEvent`), so a name outside it is an error too. The
`<m-timepicker>` component's `on` and `off` take the time picker's event map
(`TimePickerEvents`) in place of any string and an untyped handler: a name outside
it is an error, and each handler's argument is typed, so one annotated with another type, or
an argument on `open`, `close` or `cancel`, is an error. The time picker's `isOpen` is a
method: `picker.isOpen === true` and assigning it to a `boolean` are errors.
`SnackbarState` gains `"queued"`, so a `switch` over it that had to be exhaustive is not.
The menu's and the select's `open` and `close` payloads (`MenuEvent`, `SelectEvent`) and the
select's `change` payload (`SelectChangeEvent`) have no `preventDefault` and no
`defaultPrevented`: none of these events could ever be cancelled, so
`event.preventDefault()` in such a listener is an error. The menu's `select`, where it keeps
the menu open, keeps both. `ProgressComponent` has no `canvas`, `resize`, `track`, `indicator`
or `buffer`: reading one is an error (TS2339). An import from a path under a core area,
`material/core/compose/features`, is an error too (TS2307).

**Changes your compiler won't catch**

Check these by searching your code: they compile, or come from plain JavaScript, markup or CSS.

- **An app with its own contrast switch** adds `import 'material/styles/contrast'` (and
  `material/themes/<name>-contrast` for a theme it imports on its own). Without that import,
  `data-theme-contrast="medium"` or `"high"` changes no colour, and nothing warns.
  Measured on the unthemed root: with the OS asking for more contrast, `data-theme-contrast="high"`
  stays standard primary `#6750a4`, not high `#312259`. The OS preference (`prefers-contrast: more`)
  still selects high contrast from `material/styles/base`. Import `material/styles/contrast` after
  `material/styles/base`, as with `material/styles/typography`: the opt-in sheets share that cascade
  layer. The contrast colours are the same in either order. `data-theme-contrast` is read
  on the element that carries `data-theme`, or on the root when the page has no `data-theme`;
  on any other element it does nothing (that element inherits its themed ancestor's level).
- **A select made with `createSelect()` no longer fills its container.** Unsized, it is
  280px wide, as a text field is; it was as wide as what held it. Nothing warns: a form
  whose selects spanned their column now shows them 280px wide. Search for `createSelect(`
  and give each select that should fill its container a width
  (`.mtrl-select { width: 100%; }`).
- **A chip's `{ text }`** renders an empty chip, silently: no label, no error, no warning.
- **Tabs `indicatorHeight` / `indicatorWidthStrategy`** are ignored: the indicator falls back to
  its variant's height (3px on a primary row, 2px on a secondary one) and automatic width.
- **`materialShape('cookie4')`** throws `TypeError: byName[name] is not a function`.
- **`createElement({ rawClass })`** applies no class and writes the value out as an attribute:
  `<div rawclass="legacy-a legacy-b">`. On a component's config a leftover `rawClass` does
  nothing.
- **A listener on the icon button's `toggle` event** never fires: no error, and the button still
  toggles. Listen to `change`. In the React, Vue, Svelte and Solid components the compiler does
  catch it: `onToggle` (Svelte: `ontoggle`) on the icon button is a type error.
- **`select.textfield`** in JavaScript is `undefined`.
- **The text field's classes, parts and defaults key are `text-field`.** A page rule on
  `.mtrl-textfield…` or `::part(textfield)` matches nothing, a `classList` call with the old
  class changes nothing, and defaults set under `'textfield'` are ignored. Nothing warns.
  Search your CSS and your code for `textfield`.
- **A text field with a prefix or a suffix has no inline padding.**
  `field.input.style.paddingLeft` and `paddingRight` read `''`, and the label has no inline
  `left`: the stylesheet pads the input from `--mtrl-text-field-prefix-width` and
  `--mtrl-text-field-suffix-width`, which the field writes on its root. A page rule that set
  the padding of `.mtrl-text-field__input` beside an affix was overridden by the inline value
  and now competes with the stylesheet's rule.
- **A FAB's `'surface'` or `'small'`** (the options take any string) renders as the default
  `primary-container`, or at the default 56dp.
- **`data-theme="winter"`** (or `material`, `browngreen`, `legacy`) on the root element gets the
  baseline colours in the OS's colour scheme, and `data-theme-mode` and `data-theme-contrast` on
  that element are ignored. The OS contrast preference (`prefers-contrast: more`) is not applied
  there either: a user who asked for more contrast gets standard contrast. On a nested element
  it matches no rule, so that element keeps its ancestor's colours.
- **`getThemeColor('sys-color-primary-rgb')`** returns `''` (or the `fallback`), so
  `rgba(${…}, 0.12)` yields `rgba(, 0.12)`, a colour CSS and canvas drop silently.
- **A removed constant key** reads `undefined` in JavaScript, with no error:
  `SELECT_CLASSES.TEXTFIELD`, `FAB_SIZES.SMALL`, `TABS_DEFAULTS.INDICATOR_HEIGHT` and the other
  keys in the tables above.
- **Your own CSS reading `var(--mtrl-sys-shape-corner-pill)`** (or `-tiny`, `-extra-tiny`): material's
  stylesheet no longer declares the property, and a `var()` of an undeclared property without a
  fallback gives no value, so the radius is lost silently.
- **`material/styles/base` no longer carries typography.** Without
  `import 'material/styles/typography'`, `.mtrl-display-large` … `.mtrl-label-small`,
  `.mtrl-text-center` / `left` / `right`, `.mtrl-font-thin` / `light` / `regular` /
  `medium` / `bold`, and `.mtrl-truncate`, `-2` and `-3` do nothing, and `h1`–`h6` and `p`
  lose material's type styles. Measured in Chromium with only the base stylesheet: a
  `<div class="mtrl-headline-small">` computed `font-size: 14px`, inherited from `body`
  (with the import it is `24px`).
  `getPropertyValue('--mtrl-sys-typescale-title-large-font-size')` returned `""`, and an
  element styled `font-size: var(--mtrl-sys-typescale-title-large-font-size)` inside a parent
  at `32px` computed `32px`: the custom property is undefined, so the declaration is invalid
  at computed-value time and `font-size` inherits (with the import the property is `22px`
  and the element computes `22px`). Body text keeps its font: `body` stayed `14px`
  `Roboto, sans-serif`. `import 'material/styles'` is unchanged. The typography sheet has to
  load after the base (both style `h1`–`h6` and `p`; loaded first, it loses its bottom
  margins to the reset): `import 'material/styles/typography'` imports the base first itself, and
  a page using `<link>` tags puts `styles/typography.css` after `styles/base.css`.
- **A bundle that evaluates an element CSS module (`material/elements/css/…`) in an earlier task than `define…()`** (a lazy route, a deferred hydration) no longer reserves that element's box in between. On a framework SSR page that does not load the `material/ssr` bridge (Next.js, Nuxt, SvelteKit, SolidStart), the hosts arrive with no shadow root, and the reserved box between the server HTML and hydration is gone. Put `<link rel="stylesheet" href="…/material/elements/preupgrade.css">` in `<head>`, or `import 'material/elements/preupgrade.css'` (one element: `material/elements/preupgrade/<name>.css`). The link also reserves the box from the first paint, before any script. With the bridge loaded, the hosts already have their shadow roots and nothing is lost.
- **Tab and panel ids** change for any value with a character outside `[A-Za-z0-9_-]`
  (`a.b` → `tabx-g-a_2e_b`); a hand-written panel with the old id is never linked. Build ids with
  `tabIdFor` and `tabPanelIdFor`.
- **Checkbox and switch `change.value`** is the boolean checked state; the HTML string token is
  `valueAttribute`, also in `event.detail`.
- **The chip set's `change`** hands its factory listener and `onChange` one plain object,
  `{ value, selected, changed }`, not an array with the changed value as a second argument. In
  a leftover handler `event[0]` and `event.length` are `undefined`, `[...event]` and
  `event.includes(x)` each throw a `TypeError` (the message is the engine's), and a second
  parameter is `undefined`. Read `selected` and `changed`. `onChange` hears the same changes
  as `on("change")`, including `selectByValue(values, true)`, with `changed: null`.
  `selectByValue(values)` and `clearSelection()` stay silent.
- **A chip's config `on*` options** are the matching event's listener. A leftover
  `onChange(selected, chip)` on a chip alone is called with one object: `selected` is
  `{ selected, chip, value }` (so `selected` is always truthy, and the boolean is
  `selected.selected`; deselecting a chip valued `"old"` passes
  `{ selected: false, chip, value: "old" }`), and the second parameter is `undefined`.
  A leftover `onClick(chip)` is called with `{ event, originalEvent, element }`:
  `element` is the chip's root, and the value is not the chip (`focus` is `undefined`).
  The set's `onChange` now hears `selectByValue(values, true)`. A chip in a set emits
  its own `change` when it is clicked, and the item's `onChange` receives that payload.
  A leftover `onChange(selected, chip)` on that item is called with one object, as on a
  chip alone: `selected` is `{ selected, chip, value }` (measured on a filter chip valued
  `"old"`: selecting passes `{ selected: true, chip, value: "old" }`, deselecting passes
  `{ selected: false, chip, value: "old" }`), and the second parameter is `undefined`.
  `setSelected` and `selectByValue` do not emit the chip's `change`. A single-select click
  emits `change` on the clicked chip only; the chip it replaces is updated with
  `setSelected`, which stays silent.
- **A chip's `onClick` and `click` listeners run before the chip toggles**, alone or in a
  set: `chip.isSelected()` inside them is the state before the click. A chip alone used to
  toggle and emit `change` first. Read the new state in `onChange` or a `change` listener,
  which follows.
- **A chip's `change` is emitted only when the selection changed.** In a
  `selectionRequired` set, a click on the last selected chip is refused: it used to emit
  `change` on the chip and on the set, with the chip still selected, and call both `onChange`.
  It now emits none, the item's `onSelect` is not called, and `<m-chips>` dispatches no
  `change`; `click` and `onClick` still report the press.
- **A chip's `remove` listeners in a set run before the set removes the chip.** The item's
  `onRemove` and a `chip.on("remove")` listener find the chip still in `getChips()` and on the
  page; the set then destroys it and emits its own `remove`. A listener added with `on` used
  to run after the set had destroyed and unlisted the chip.
- **The time picker's `isOpen` is a method, `isOpen()`.** A leftover
  `if (picker.isOpen)` compiles in JavaScript and is always true: `picker.isOpen` is now a
  function. Call it.
- **The time picker's config option `isOpen` is `open`.** TypeScript reports a
  leftover in an object literal. In JavaScript `createTimePicker({ isOpen: true })` is
  ignored: the picker stays closed (measured). `TIMEPICKER_DEFAULTS.IS_OPEN` is
  `TIMEPICKER_DEFAULTS.OPEN`; a leftover reads `undefined`.
- **A snackbar waiting behind another is `"queued"`, not `"visible"`.** Right after
  `show()`, `snackbar.state === "visible"` is true only if nothing else was on screen; it was
  true at once. Use `snackbar.isOpen()`, or listen to `open`, which is emitted together with
  the state turning `"visible"`.
- **A snackbar hidden while it is queued emits no `close` and no `dismiss`.** It
  was never open. It used to emit both, and was then shown anyway at its turn, with
  `state` `"hidden"` and no way to hide it (measured). It now leaves the queue.
- **A docked date picker opened with `open()` from a click outside it stays open.** That
  click used to count as a click outside and closed it in the same task (measured: `open`,
  then `close`). The next click outside closes it.
- **Chip-set `add` and `remove`** factory handlers receive `{ value, chip }` and
  `{ value, chip, chipValue }`, not the chip; `<m-chips>`'s `remove` detail `value` is the
  remaining selection, and the removed id is `chipValue`.
- **The time picker's `input`** carries the committed time in `value` while the picker is open;
  the live draft is `draftValue`. Factory `confirm` listeners and `onConfirm` receive `{ value }`.
  A leftover `onConfirm: (time) => { input.value = time }` stores `"[object Object]"` (measured).
- **Search `onInput` and `onSubmit`** receive the `SearchEvent`. A leftover
  `` onSubmit: (query) => `${query}` `` is `"[object Object]"` (measured); read `event.value`.
- **Search `onClear`** receives the `SearchEvent`. It was declared with no argument and was
  called with the query string, `""` after a clear. A leftover template of the argument is
  `"[object Object]"` and `.length` is `undefined` (measured). The query is `event.value`, `""`
  after a clear.
- **Search `onSuggestionSelect`** receives the `SearchEvent`. `` `${suggestion}` `` was already
  `"[object Object]"`; `suggestion.text` is now `undefined` (measured). The text is
  `event.suggestion.text` (measured `"Apple"`).
- **Search `onExpand` and `onCollapse`, and the navigation rail's `onExpand` and `onCollapse`,**
  were called with no argument, so a template of it was `"undefined"`. Each now receives the
  event's object, and a template of that argument is `"[object Object]"` (measured). The rail's
  object is `{ expanded: true }` or `{ expanded: false }`. Search `expand` and `collapse` emit
  `{ component, state, viewMode }` and are declared as `(event: SearchStateEvent) => void`,
  which is what `on("expand")` accepts; that emitted object is unchanged, so `event.value` and
  `event.preventDefault` are not on it.
- **The button group's `on` map** (`click`, `focus`, `blur`, `change`) was accepted and never
  called. Those handlers now run, with the listener's argument. The type is unchanged, so this
  is not a compile error. The segmented-button note that `on.change` keeps its meaning describes
  this.
- **Options whose argument was already the event's** now run first, before a listener added with
  `on()`: time picker `onChange`, `onInput`, `onOpen`, `onClose` and `onCancel`; navigation rail
  and navigation bar `onSelect`; drawer `onSelect`, `onOpen` and `onClose`; text field
  `onTrailingClick`; the chip set's `onChange`, and a chip's `onRemove` and `onTrailingClick`.
  Time picker `onChange` is also the same `{ value }` object `change` emits,
  not a second one.
- **An empty selection is `null`, not `""`,** in the select and the radios, factory and element:
  the `change` payload's `value`, and the radio factory's `getValue()`. A comparison with `""`
  is never true.
- **The carousel's `change`** carries `value` alone: `event.index` (and `event.detail.index` on
  `<m-carousel>`) is `undefined`. Read `value`.
- **A `withInput` you compose yourself** (`material/core/compose`) works on the checked boolean,
  like the checkbox and the switch: `change.value` and `getValue()` are booleans, and
  a leftover `setValue('x')` checks the input and leaves its string unchanged (`setValue('')`
  unchecks it), with no error. The string is `valueAttribute` in the payload, and
  `getValueAttribute()` / `setValueAttribute()`. No `value` event is emitted.
- **A trailing icon without `trailingIconLabel`** is hidden from screen readers and loses its
  pointer cursor; a click listener you added to it is out of their reach. The label is the
  factory's (`trailingIconLabel`, or `setTrailingIcon(html, label)`); on `<m-text-field>` and in
  the framework components a trailing icon is decorative.
- **The button group's `select(value)`** with a value no button carries clears the selection,
  with a warning in development and no event.
- **`<m-button>`** dispatches `change` for a toggle button.
- **A dialog's `open` listener added after calling `open()`** never runs: `open` is emitted
  inside the call. `dialog.open(); dialog.on('open', build)` opens an empty dialog, with no
  error. Add the listener before `open()`, or listen to `afteropen`.
- **A dialog's `open` listener** runs before the surface is visible and before focus is in it:
  one that measures the dialog or moves focus belongs on `afteropen`.
- **An open dialog answers Escape as soon as `open()` returns,** except the key press that
  opened it. It ignored Escape and the scrim for its first 10 ms.
- **An open dialog prevents every Escape key press that reaches the window,** even with
  `closeOnEscape: false`: a `keydown` listener of the page on the window that runs after it
  sees `event.defaultPrevented` true, and nothing else the browser does for Escape happens
  while a dialog is open. A listener on the document, or inside the dialog, runs before it.
- **`dialog.close()` on a closed dialog and `dialog.open()` on an open one** emit nothing. Code
  that counted on `close` or `afterclose` from a `close()` called "to be sure" no longer hears
  them.
- **A menu's `close` listener** runs inside `close()`, 50 ms earlier than it did: the menu is
  still in the document and still has its visible class. One that read the DOM expecting the
  menu gone must wait for the fade (350 ms). The same for a select's `close`, a split
  button's `collapse` when the user dismisses its menu, and a FAB menu's `close` in its
  `menu` presentation.
- **A listener for `open` or `close` on `<m-menu>` or `<m-fab-menu>`** no longer hears an
  opening or a closing made by setting or removing the `open` attribute (or the property):
  that is applied at once and dispatches nothing, as on `<m-dialog>`. Code that set the
  attribute and waited for the event waits for ever; read the state on the next line, or call
  `show()` / `hide()`, which dispatch.
- **`fabMenu.isOpen()` right after `open()`** is true in the `menu` presentation too, before
  its surface exists. An `open` listener that reads the menu's surface must wait for it; a
  second click on the FAB before the surface has arrived now closes the menu.
- **`event.preventDefault()` in a menu's or a select's `open` or `close` listener, or in a
  select's `change` listener,** throws a `TypeError` in JavaScript: the payload has no such
  method any more. It never did anything there; remove the call.
- **`menu.close(); menu.open()`** reopens the menu. The `open()` was ignored for the 50 ms
  the close took, so the menu ended closed.
- **`menu.isOpen()` right after `close()`** is false. Code that waited 50 ms for it no
  longer needs to; code that relied on it still being true (two menus open at once for a
  moment, a toggle read just after a dismissal) now sees the closed state.

- **List styles:** for a 0.10.x app, the default is the baseline list: square rows and
  state layers in every state, with no gap. Neither variant gives the list container a
  background or a radius. To opt into rounded rows with their own colour and a 2px gap,
  set `variant: 'segmented'` (`<m-list variant="segmented">`). This choice is also needed
  by a 3.0.0-next.1 user who wants to keep rounded rows; its rounded list container is gone
  in both variants. The four row-shape properties apply only to `segmented`.
- **Switch and text-button layouts changed after next.1.** At `font-size: 24px; line-height: 2`,
  an upgraded unlabelled `<m-switch>` is 52 × 48px (was 52 × 56); with supporting text its
  height is 56px (was 65). Default typography is unchanged. A text button with an icon now
  reserves its upgraded insets before upgrade, removing shifts of 4px at default/XS/S,
  24px at M, 72px at L and 104px at XL. Check neighbouring content in your layouts.

### Changed (breaking)

- **Explicit contrast levels are opt-in.** `material/styles/base` and `material/themes/<name>`
  keep standard contrast and `prefers-contrast: more`. `data-theme-contrast="medium"` and `"high"`
  (material-color-utilities contrast 0.5 and 1.0; the values are unchanged) move to
  `material/styles/contrast` and `material/themes/<name>-contrast`. The full stylesheet `material/styles`
  still includes them. Without the new import the attribute changes no colour and nothing warns.
  Import `material/styles/contrast` after `material/styles/base`, as with `material/styles/typography`:
  the opt-in sheets share that cascade layer. The contrast colours are the same in either
  order (an explicit level is more specific than the standard rule, and the preference rule
  does not match once the attribute is set).
- **Typography leaves `material/styles/base`.** The base no longer carries the type
  classes (`.mtrl-display-large` … `.mtrl-label-small`), the text utilities (`.mtrl-text-*`,
  `.mtrl-font-*`, `.mtrl-truncate*`), material's styles for `h1`–`h6` and `p`, or the
  `--mtrl-sys-typescale-*` tokens, except the three the `body` rule reads
  (`--mtrl-sys-typescale-body-medium-font`, `-font-size` and `-line-height`).
  `import 'material/styles/typography'` restores what left. The full stylesheet `material/styles`
  is unchanged. Migration: without the import, a `<div class="mtrl-headline-small">`
  computed `font-size: 14px` (inherited from `body`; `24px` with the import), and
  `font-size: var(--mtrl-sys-typescale-title-large-font-size)` computed the parent's `32px`
  because the property is undefined and the declaration is invalid at computed-value time
  (`22px` with the import). Body text keeps its font (`14px`, `Roboto, sans-serif`).
- **Pre-upgrade rules leave the element CSS modules.** `material/elements/css/<name>` no longer applies `:not(:defined)` rules when the module is evaluated. The reserved box comes from `material/elements/preupgrade.css` or `material/elements/preupgrade/<name>.css` (the element's spec name), in `<head>` or as an import. A host `renderElement` or a bridge renders with a shadow root carries `data-mtrl-ssr`. The stylesheet's last rule, in `mtrl.preupgrade`, rolls that layer back for the attribute, on the host, its `::before` and `::after`, and its direct children that are not themselves elements waiting to upgrade, so the stylesheet does not style a host the server already rendered or those children. Without the stylesheet, an element has no reserved box until it is defined.

  **Migration:** a bundle that evaluates the element CSS module in an earlier task than `define…()` (a lazy route, a deferred hydration), including a framework SSR page that does not load the `material/ssr` bridge, loads `material/elements/preupgrade.css` in `<head>`. With another tag prefix, a page that set it with `configure({ prefix })` inlines `preupgradeStyles(prefix)` from `material/elements/preupgrade`; the element CSS modules no longer apply these rules.
- **Snackbar, time picker and date picker follow the overlays' one open and close rule.** When `open()` or `close()` (the snackbar's `show()` or `hide()`) returns, the
  state getter has changed and the event has been emitted; opening an open one and closing a
  closed one do nothing and emit nothing; `isOpen()` is a method on every overlay.
  - **Snackbar:** `state` is `"queued"` between `show()` and its turn on screen, then
    `"visible"`, with `open` emitted at that moment; it said `"visible"` while waiting. New
    `isOpen()`, true only while visible; `state` stays. `hide()` on a queued snackbar gives up
    its turn and emits nothing. A queued snackbar dropped by a `queueBehavior: 'replace'`
    snackbar or by `clearSnackbars()` is `"hidden"` and can be shown again; it used to stay
    `"visible"` for good, and `show()` on it did nothing. After `destroy()` the state is
    `"hidden"` (it was left as it was), and a queued snackbar that is destroyed is not shown
    at its turn.
  - **Time picker:** the `isOpen` property is the method `isOpen()`, and the config option
    that opens the picker at creation is `open`, not `isOpen` (its default is
    `TIMEPICKER_DEFAULTS.OPEN`, not `IS_OPEN`): one name was a config key and a method on the
    same component.
  - **`<m-snackbar>`:** its `open` property is `false` while the snackbar waits behind
    another, and `true` from its `open` event; it was `true` as soon as `show()` was called.
  - **Date picker:** new `isOpen()`. The click that calls `open()` no longer closes a docked
    picker: the event that opened an overlay never dismisses it.
  - **The tooltip is outside the rule, by design:** `show()` and `hide()` wait for their
    delays (300 and 100 ms unless called with `true`) and emit no event; read `isVisible()`.
- **material is ESM-only.** The CommonJS bundle (`dist/index.cjs`) and the root's `require`
  condition are gone; `main` is the ESM entry. Every subpath was already import-only, and with
  the internals off the root the bundle would have been a partial API. `require('material')` no longer
  resolves (`ERR_PACKAGE_PATH_NOT_EXPORTED`): use `import`, or `await import('material')` from CommonJS.
- **The package root exports the components and the app-level helpers only.** The 137
  internal names 0.10.4 deprecated on the root are gone from it: the composition core (`pipe`,
  `createBase`, the `with*` features), the DOM, timing and store helpers, and the progress
  indicator's canvas code. The root keeps the component factories and their types,
  `configureHTML`, `schemeToTokens` and `THEME_ROLES`, and the global defaults. Each removed name
  is the same export at its subpath; the
  [migration table](https://github.com/floor/material/blob/main/scripts/fixtures/root-exports.md)
  gives every one:

  ```ts
  import { pipe, createBase, withEvents } from 'mtrl';             // 0.10
  import { pipe, createBase, withEvents } from 'material/core/compose'; // material 3.0.0
  ```

  The subpaths are ESM-only, as material 3.0.0 is. The root's export list is pinned
  (`bun run root-exports:check`), so a name cannot join it unnoticed.
- **The Vue peer dependency is `>=3.4.20`.** The Vue adapter's declarations
  import `DefineSetupFnComponent`, which `@vue/runtime-core` first declared in 3.4.20.
  On Vue below 3.4.20 a project with `skipLibCheck: false` fails to compile them
  (TS2724); with `skipLibCheck: true` every Vue component is `any`. Migration:
  install Vue 3.4.20 or newer.
- **With `skipLibCheck: false`, use `@types/react` 18.2.71 or later.** Earlier versions import
  `scheduler/tracing`, which the current `@types/scheduler` no longer declares, so they fail to
  compile with `skipLibCheck: false`, with or without material.
- **Only the canonical names.** For every row below but the last two, 0.10.5 exported
  both spellings, the old ones deprecated; material 3.0.0 has only the canonical ones. Every exported identifier writes "text field" as
  two words; the strings follow: see 'Text field in two words in every string' below. The declarations are renamed too, so the
  types read the same in an editor. Svelte's component file is `TextField.svelte`. Migration:

  | 0.10 | material 3.0.0 | Entry |
  |---|---|---|
  | `createTextfield` | `createTextField` | `material` (`material/components/text-field` exports `createTextField` too) |
  | `TextfieldConfig`, `TextfieldComponent` | `TextFieldConfig`, `TextFieldComponent` | `material`, `material/components/text-field` |
  | `TextfieldDensity`, `TextfieldEvents` | `TextFieldDensity`, `TextFieldEvents` | `material/components/text-field` |
  | `TextfieldValuePayload`, `TextfieldFocusPayload`, `TextfieldTrailingPayload` | `TextFieldValuePayload`, `TextFieldFocusPayload`, `TextFieldTrailingPayload` | `material/components/text-field` |
  | `TEXTFIELD_VARIANTS`, `TEXTFIELD_STATES`, `TEXTFIELD_TYPES`, `TEXTFIELD_EVENTS`, `TEXTFIELD_DENSITY`, `TEXTFIELD_DEFAULTS`, `TEXTFIELD_CLASSES` | `TEXT_FIELD_VARIANTS`, `TEXT_FIELD_STATES`, `TEXT_FIELD_TYPES`, `TEXT_FIELD_EVENTS`, `TEXT_FIELD_DENSITY`, `TEXT_FIELD_DEFAULTS`, `TEXT_FIELD_CLASSES` | `material/components/text-field/constants` |
  | `CardSchema` | `CardConfig` | `material`, `material/components/card` |
  | `TopAppBar` (type) | `TopAppBarComponent` | `material`, `material/components/top-app-bar` |
  | `BottomAppBar` (type) | `BottomAppBarComponent` | `material`, `material/components/bottom-app-bar` |
  | `textfieldElement`, `defineTextfield` | `textFieldElement`, `defineTextField` | `material/elements` |
  | `TextfieldSpec`, `TextfieldElement`, `TextfieldElementComponent` | `TextFieldSpec`, `TextFieldElement`, `TextFieldElementComponent` | `material/elements` |
  | `Textfield` (component) | `TextField` | `material/react`, `material/solid`, `material/svelte` |
  | `MTextfield` | `MTextField` | `material/vue` |
  | Sass `$textfield`, `textfield()` (`abstract/variables`) | `$text-field`, `v.text-field()`, the same map (both names in 0.10.5); the built CSS is unchanged |
  | `SELECT_CLASSES.TEXTFIELD` (deprecated in 0.10.5) | `SELECT_CLASSES.TEXT_FIELD`, `"select__text-field"`: no overlap, the key is new in material 3.0.0. A recorded exception to the rule that 0.10.x carries the replacement: a class-name key users rarely type, where an alias on 0.10.x would cost the select's last bytes. |
  | `select.textfield` (deprecated in 0.10.5) | `select.textField` | the select's property: no overlap, `textField` is new in material 3.0.0, and reading `select.textfield` in JavaScript now gives `undefined` rather than an error. The same recorded exception as the row above. |

  Each is a rename of the import; the values and types are the same. The React, Solid and
  Svelte `TopAppBar` and `BottomAppBar` components keep their names: only the factory's types
  were renamed.
- **Text field in two words in every string.** The identifiers were renamed
  (`createTextField`, `TextFieldConfig`, `defineTextField`); the strings now follow, so the name
  is written one way everywhere. The tag is `<m-text-field>`. The classes are `mtrl-text-field`,
  `mtrl-text-field__input`, `mtrl-text-field--focused` and so on, on the text field and inside
  the select. The CSS part is `::part(text-field)`, as parts are named after the classes. The
  subpaths are `material/components/text-field`, `material/components/text-field/constants`,
  `material/styles/text-field`, `material/elements/css/text-field` and
  `material/elements/preupgrade/text-field.css`. The global defaults key is `'text-field'`, as
  `'navigation-rail'` and `'side-sheet'` are. The values of `TEXT_FIELD_CLASSES` change with the
  classes, and `SELECT_CLASSES.TEXT_FIELD` is `select__text-field`. The registry key in
  `elements` is `textField`. Generated ids start with `mtrl-text-field-`. Nothing else changes:
  the identifiers, the options, the events and the rendered structure are the same, and
  `type="text"` is untouched. The old strings have no alias: the old tag is not defined, an old
  subpath throws `ERR_PACKAGE_PATH_NOT_EXPORTED`, and an old class, part or defaults key is
  silently ignored. Migration: replace `m-textfield` with `m-text-field` in markup and
  selectors, `mtrl-textfield` with `mtrl-text-field` in CSS and class calls, `part(textfield)`
  with `part(text-field)`, and `/textfield` with `/text-field` in imports (0.10.7 resolves the
  new subpaths, so imports can move first).
- **Time picker, select and radio events agree with their getters.**

  | Event | 0.10 payload | material 3.0.0 payload |
  |---|---|---|
  | Factory time picker `input` | `{ value: draft }` | `{ value: committed, draftValue: draft }` |
  | `<m-timepicker>` `input` detail | `{ value: draft }` | `{ value: committedOrEmpty, draftValue: draft }` |
  | Factory time picker `confirm` | time string | `{ value: time }` |
  | `<m-timepicker>` `confirm` detail | no event | `{ value: time }` |
  | Factory select `change` on empty ID | `{ value: "", ... }` | `{ value: null, ... }` |
  | `<m-select>` `change` on empty ID | `{ value: "" }` | `{ value: null }` |
  | `<m-radios>` `change` on empty ID | `{ value: "" }` | `{ value: null }` |
  | Factory radios `change` on empty ID | `{ value: "", ... }` | `{ value: null, ... }` |
  | Factory radios `getValue()` with nothing selected | `""` | `null` |

  While the time picker is open, `input.value` no longer moves with the dial:
  it is the committed time. Read `draftValue` for live edits. The factory's
  `onInput` callback also receives the new `{ value, draftValue }` object,
  described by the newly exported `TimePickerInputEvent` type. `onConfirm` receives
  `{ value }` as well: see "A config `on*` option is the listener registered at
  creation." `SelectChangeEvent["value"]` is now `string | null`
  for an empty option ID. The radio factory reports `null` too: `getValue()` returns
  `string | null`, and `RadiosChangePayload["value"]` is `string | null`. Handle `null`
  for an empty selection in the select and the radios, factory and element alike. The radio
  factory's `setValue` accepts `null` too, so the getter and the setter round-trip:
  `setValue(null)` clears the selection, silently. `<m-radios>`'s `value = null`, which the
  React, Solid, Vue and Svelte `value` props drive, clears through it; in 0.10 that cleared
  with a development warning (`no option with value ""`).
- **Chip-set `add` and `remove` report the live selection.** Factory
  callbacks receive one object instead of a bare chip:

  | Event | 0.10 payload | material 3.0.0 payload |
  |---|---|---|
  | `add` | `chip` | `{ value: string \| string[] \| null, chip }` |
  | `remove` | `chip` before removal | `{ value: string \| string[] \| null, chip, chipValue: string \| null }` after removal |
  | `<m-chips>` `remove` detail | `{ value: removedId }` | `{ value: remainingSelection, chipValue: removedId }` |

  `value` matches `getValue()` inside the callback, including for selected chips.
  Inside a factory `remove` handler, `event.chip` is already destroyed and out
  of the set. Its getters still answer, but `getChips().indexOf(event.chip)` is
  `-1` and its element is disconnected.
  The element continues to emit one `remove` and no separate `change` for user
  removal; declaration edits remain silent. Migration: read the chip from
  `event.chip` in factory handlers and the removed identifier from
  `event.chipValue` (or `event.detail.chipValue` on the element). Read the
  remaining selection from `event.value` or `event.detail.value`. The exported
  `ChipsAddEvent` and `ChipsRemoveEvent` types describe the new factory payloads.
- **Checkbox and switch `change.value` is boolean.** Factory payloads
  and custom-element details now carry `{ checked, value, valueAttribute, nativeEvent }`;
  `value` matches the checked model, and `valueAttribute` holds the HTML string token.
  Native forms still submit that token only while checked; setters remain silent and
  element/framework bindings remain `checked`-based. A standalone `withInput`
  (`material/core/compose`) emits the same payload (0.10 sent `{ checked, value: <the input's
  string>, nativeEvent }`), and its methods match it: `getValue()` and `setValue()` work on
  the checked boolean, and the input's string is `getValueAttribute()` / `setValueAttribute()`,
  the names the checkbox and the switch use. Both setters are silent: the `value` event
  `setValue(string)` emitted in 0.10 is gone.
  Migration: read checked state from `value` (or `checked`), and replace reads of the
  old string `value` with `valueAttribute`, including `event.detail` in adapters.
- **List event types match native forwarding.** `scroll` carries
  `{ event, element, originalEvent }`; its nonexistent `component` field is removed.
  Migration: use `element` for the event root, or retain your list reference.
- **Toggle buttons, chips and the carousel report `value` with `change`.** Every
  model event carries `value` in the type `getValue()` returns, read at dispatch:

  | Component | `change` payload, 0.10 → material 3.0.0 |
  |---|---|
  | button, icon button (toggle) | `{ selected }` → `{ selected, value: string }` (the button's value) |
  | selectable chips (filter and input) | `{ selected, chip }` → `{ selected, chip, value: string \| null }` |
  | carousel | `{ index }` → `{ value: number }`: `value` is the index, and `index` is gone |

  The custom elements' `event.detail` carries the same fields, and `<m-button>` now dispatches
  `change` for a toggle button. `ButtonChangePayload` and `IconButtonChangePayload` are
  exported. Migration: keep reading `selected` for the toggled state; in a carousel handler
  read `value` where you read `index` (`event.index`, or `event.detail.index` on
  `<m-carousel>`, is now `undefined`); code that builds these payloads (mocks, test doubles)
  adds `value`. In React and
  Solid, `Button` now types its own `onChange` (the element's `change`): code that spreads a
  full `React.HTMLAttributes` (or Solid's `JSX.HTMLAttributes`) into `Button` must omit
  `onChange`.

  The icon button's DOM `toggle` event, deprecated in 0.10.0, is removed (below): `change`
  carries `{ selected, value }`.

- **The chips set's `change` payload is a plain object and has one argument.**
  `chips.on("change", handler)` listeners and the config's `onChange` are passed
  `{ value, selected, changed }`. `value` keeps the set's single or multi value
  shape, `selected` keeps the selected chip values, and `changed` is the toggled
  chip's value. `on("change")` listeners get every change, with `changed: null`
  for one made by a method (`selectByValue(values, true)`); the config's
  `onChange` hears those method changes too. `<m-chips>` still emits
  `change` with `{ value }` detail. Migration:

  ```ts
  // 0.10: the event was an array, and changedValue was a second argument.
  chips.on("change", (selectedValues, changedValue) => {
    use(selectedValues[0], changedValue);
  });
  // material 3.0.0: on("change") and onChange are each passed one object.
  chips.on("change", ({ selected, changed }) => {
    use(selected[0], changed);
  });
  ```

  | Leftover 0.10 handler expression | material 3.0.0 runtime result on the built package |
  |---|---|
  | `event[0]`, `event.length` | Both are `undefined`. |
  | `[...event]` | Throws a `TypeError`. The message is the engine's: in Bun (JavaScriptCore), `Spread syntax requires ...iterable[Symbol.iterator] to be a function`. |
  | `event.includes("a")` | Throws a `TypeError`. In Bun (JavaScriptCore): `event.includes is not a function. (In 'event.includes("a")', 'event.includes' is undefined)`. |
  | Second `changedValue` parameter | `undefined` in both `on("change")` and `onChange`; each handler is passed exactly one argument. |

- **Tabs `on` and `off` take a closed event map.** A group accepts
  `change` (`TabChangeEventData`). A single tab accepts `click` (the button's
  wrapped `{ event, element, originalEvent }` payload), `focus` and `blur`
  (the native `FocusEvent`). `TabsConfig.on` accepts that same `change` handler.
  Migration, what stops compiling:
  - `tab.on("click", (event: MouseEvent) => …)`: the payload is the wrapped
    `{ event, element, originalEvent }`, so read `payload.originalEvent`.
  - `createTabs({ on: { … } })` with a key other than `change`: `TabsConfig.on` no longer has an
    index signature.
  - `tabs.on("custom", …)` for an event name of your own needs a cast.
  - `on` and `off` return the concrete component (`TabsComponent`, `TabComponent`), not `this`.
- **`emit` on the card and the tabs takes the component's own events.** `CardComponent.emit` and
  `TabsComponent.emit` accepted any event name and any data. They now take the names in
  `CardEvents` and `TabsEvents`, each with the payload `on` and `off` declare for it. They are
  the only two public component types that declare `emit`. Migration, what stops compiling:

  ```ts
  card.emit?.('custom', data);                          // 0.10
  tabs.emit?.('change', { value: 'two' });              // 0.10: a partial payload
  tabs.emit?.('change', { tab, value: 'two' });         // material 3.0.0: the event's whole payload
  ```

  - An event name of your own is a type error. At run time nothing changed: the emitter is
    the same, so untyped code that emits `'custom'` still reaches a listener registered for
    it. Keep your own events on an emitter of your own.
  - A component you build with `withEvents` keeps its open `emit(event: string, data)`.
- **Tab and panel ids are derived from the value with a safe encoding.** A value of
  `[A-Za-z0-9_-]` only keeps its ids, `tab-<group>-<value>` and `tabpanel-<group>-<value>`. Any
  other value gets `tabx-<group>-<encoded>` and
  `tabpanelx-<group>-<encoded>`: `_` becomes `__` and every other character `_<hex code
  point>_`, so the ids hold no whitespace (an id reference such as `aria-controls` is a
  space-separated list) and two values never share one. The tab element carries its value as
  `data-value`, and the conventional panel is found from it rather than parsed out of the id.
  `tabIdFor(groupId, value)` and `tabPanelIdFor(groupId, value)` are exported from
  `material/components/tabs`. Migration: values whose ids worked before change too, not only those
  with a space, a newline or a quote: `a.b` → `tabx-g-a_2e_b`, `/home` → `tabx-g-_2f_home`,
  `user:1` → `tabx-g-user_3a_1`, `café` → `tabx-g-caf_e9_`. A page that writes its own panels
  with the conventional id, or labels them with the tab's id, for any value with a character
  outside `[A-Za-z0-9_-]` must build those ids with `tabPanelIdFor` / `tabIdFor`; a hand-written
  `tabpanel-g-a.b` is otherwise never linked.
- Menu items and search suggestions are present synchronously when their factories return,
  including in server-rendered shadow DOM. Migration: DOM inspection no longer needs
  a timer before reading initial items or suggestions. Menu positioning still waits for
  attachment; opening, focus, lazy submenus and suggestion updates keep their existing behavior.
- **Text field: a trailing icon without `trailingIconLabel` is decorative.** It is
  hidden from screen readers (`aria-hidden`) and no longer shows a pointer cursor. An app that
  built a clear or show-password control from that span with its own click listener lost it for
  screen-reader users. Migration: an interactive trailing icon needs `trailingIconLabel` (or
  `setTrailingIcon(html, label)`), which makes it a button and emits `trailing`. The label is a
  factory option: `<m-text-field>` and the React, Vue, Svelte and Solid components have no label
  attribute or prop, so a trailing icon there is decorative.
- **The dialog is open when `open()` returns, and closed when `close()` returns.**
  The rule, for the dialog first and for every overlay by material 3.0.0: when `open()` or `close()`
  returns, `isOpen()` has changed and the event has been emitted (the cancellable `beforeopen`
  or `beforeclose` first). The classes, the paint, the focus trap and the animation may follow.
  A dialog created with `layer: "top"` and `<m-dialog>` already worked this way, and change
  in two points only, marked "both layers" below; this is the factory dialog without `layer`, which emitted `open` and turned
  `isOpen()` true 10 ms after the call. Migration: add every `open` listener before calling
  `open()` (or pass it in the config's `on`), and move to `afteropen` what needs the dialog
  visible or focus inside it.

  ```ts
  // 0.10: the listener was added in time, because `open` came 10 ms later
  dialog.open();
  dialog.on('open', build); // material 3.0.0: never runs, so the dialog opens empty

  // material 3.0.0: add it before the call
  dialog.on('open', build);
  dialog.open();
  ```

  - **`open` is emitted inside `open()`.** A listener added after the call does not hear it:
    add it before, or listen to `afteropen`. It runs before the surface is visible and before
    focus is trapped; `afteropen` is the "visible, and focus is in" event.
  - **`isOpen()` is the dialog's own state,** true on the line after `open()`. It no longer
    reads the `--visible` class, which is still added 10 ms later so the surface has a state to
    animate from.
  - **`afteropen` and `afterclose` are unchanged in timing and are never emitted inside the
    call,** even with `animationDuration: 0`: `afteropen` when the dialog is visible and focus
    is in it, `afterclose` when it is removed. A listener added right after `open()` still
    hears `afteropen`.
  - **Repeat calls do nothing and emit nothing,** in both layers. `close()` on a closed dialog
    emitted `beforeclose`, `close` and `afterclose` each time, and a second `open()` within
    the 10 ms emitted `beforeopen` and `open` again.
  - **The later call wins,** in both layers. `open()` then `close()` at once ends closed and the surface is
    never shown (it was shown 10 ms later, on a dialog that had emitted `close`); `close()`
    then `open()` at once ends open and stays in the document (the pending removal took it
    out). The call that lost emits no `afteropen` or `afterclose`: a dialog closed before its
    `afteropen` was due never emits it, and one opened again before its `afterclose` was due
    emits no `afterclose`. Both used to arrive late, about a dialog in the other state, in
    the top layer as well.
  - **An open dialog can be dismissed as soon as `open()` returns:** Escape and a click on the
    scrim close it from then, not 10 ms later. One exception, the same for every overlay: the
    event that opened it never dismisses it. A dialog opened from an Escape `keydown` handler
    stays open through that key press, and the next Escape closes it. "The event that opened
    it" is exactly the one whose dispatch had begun when `open()` ran: any other, in the same
    task or the next, counts. This holds in both
    layers: a `layer: "top"` dialog and `<m-dialog>` opened that way used to close at once,
    on the `cancel` the browser sends for that same key press.
  - **`destroy()` right after `open()`** leaves nothing behind (see Fixed).
  - **Escape is handled as a key press, in both layers.** The dialog listens on the
    window and prevents the key, so the browser sends a `layer: "top"` dialog no `cancel` for
    it. `closeOnEscape: false` and a `beforeclose` listener that refuses now hold for any
    number of presses (see Fixed). Only the topmost open dialog answers; a key that something
    open inside it has used (a menu, a select) is left to it. An Escape that cancels an IME
    composition is left to the IME: a default-layer dialog no longer closes on it (a
    top-layer one is the browser's to decide, as before). `<m-dialog>` still dispatches `cancel` for every Escape, and
    `preventDefault()` on it still refuses. A page listener that saw the native `cancel` on
    the factory's `<dialog>` for Escape sees one the dialog sends itself; a close request that
    is not a key press (a back gesture) still arrives as the browser's.
- **The menu is closed when `close()` returns.** The same rule as the dialog's, for
  the menu in both layers and for the two components that hold one, the select and the split
  button. `open()` already worked this way; `close()` set the state and emitted `close` on a
  50 ms timer. Migration: move out of a `close` listener anything that needs the menu gone
  from the document (it leaves 350 ms later), and drop `event.preventDefault()` from `open`
  and `close` listeners and from the select's `change` listeners.

  ```ts
  menu.close();
  menu.isOpen(); // 0.10: true for another 50 ms. material 3.0.0: false
  menu.open();   // 0.10: ignored, the menu ended closed. material 3.0.0: it reopens
  ```

  - **`close` is emitted inside `close()`,** and `isOpen()` is false on the next line. The
    listener runs while the menu is still in the document with its visible class: the class
    and `aria-hidden` follow 50 ms later, the removal 300 ms after that, as before.
  - **Repeat calls do nothing and emit nothing.** Two `close()` calls within 50 ms emitted
    `close` twice outside the top layer.
  - **The later call wins.** `close()` then `open()` at once reopens the menu, with one
    `close` and one `open`; `open()` then `close()` at once ends closed and the surface
    is never shown.
  - **One menu at a time, in the call:** opening a menu closes the one that was open before
    its own `open` is emitted. The other's `close` used to come 50 ms after.
  - **An open menu can be dismissed as soon as `open()` returns:** a click outside and
    Escape close it from then, not 20 ms later. The event that opened it never dismisses it:
    a menu opened by code from a click or a key press on another element ignores that click
    or key press, and the next one counts.
  - **Select:** `close()`, Escape and a chosen option set `isOpen()` false, emit `close` and
    set `aria-expanded="false"` in that call or event.
  - **Split button:** when the user dismisses the menu, `isExpanded()` turns false and
    `collapse` and `change` are emitted in that event, not 50 ms later; `collapse()` then
    `expand()` at once ends expanded (the menu ignored the reopening and collapsed the
    button again).
  - **FAB menu, `menu` presentation:** `close()` sets `isOpen()` false and emits `close` in
    the call. Its `open()` is unchanged here.
  - **`MenuEvent` and `SelectEvent`,** the payloads of `open` and `close`, and
    `SelectChangeEvent` lose `preventDefault` and `defaultPrevented`, in the types and on
    the objects passed at run time: nothing read them, and none of these events can be
    cancelled. A leftover call throws; it never did anything. The menu's `select` keeps
    both: preventing it keeps a `closeOnSelect` menu open.
- **The FAB menu is open when `open()` returns, and `open` on `<m-menu>` and
  `<m-fab-menu>` is applied at once.** The last two parts of the overlays' rule.
  Migration: read the state on the line after setting `open` on either element instead of
  waiting for its event, or call `show()` / `hide()`.
  - **FAB menu, `menu` presentation:** `open()` sets `isOpen()` and `aria-expanded` and
    emits `open` in the call. It used to do so after the menu's module had loaded: a
    microtask later once loaded, a network round trip the first time. The surface is shown
    when the module has arrived. `close()` before that ends closed, with one `open` and one
    `close`, and nothing is shown; it used to be ignored, and the menu then opened. If the
    module fails to load, the FAB menu closes again (`close` is emitted). The `list`
    presentation already worked this way.
  - **`<m-menu>` and `<m-fab-menu>`, the `open` attribute and property:** applied inside
    the attribute callback, so the element is open, or closed, on the next line. Applied
    that way it dispatches no `open` and no `close`, as on `<m-dialog>`, the drawer and
    the sheets. It used to be applied a microtask later and to dispatch both. `show()`,
    `hide()`, `toggle()`, the anchor and the user still dispatch one event per opening and
    per closing.
- **The modal sheets and the modal drawer handle Escape as a key press.**
  The bottom sheet, the side sheet and the drawer, when modal, join the dialog on one stack,
  in both layers. Migration: nothing, unless a page listener relied on what follows.
  - **A refusal holds.** With `layer: "top"`, a sheet with `closeOnEscape: false` and a
    drawer with `dismissible: false` were closed by the browser on the third Escape (it forces
    the third `cancel` refused in a row; measured on the dialog, the same `<dialog>` path).
    The key is now prevented, so no `cancel` is sent.
  - **Only the topmost modal answers,** and after whatever is open inside it has used the
    key. A dialog opened above a sheet takes Escape first.
  - **The event that opened it never dismisses it:** a sheet or a drawer opened from an Escape
    `keydown` handler stays open through that key press. In the top layer it used to close at
    once, on the `cancel` the browser sends for that key press.
  - **Outside the top layer** the listener moves from the document to the window: a menu or a
    select open inside the sheet or the drawer takes Escape first. Every Escape that reaches
    the window while one is open is prevented, a refusing one included.
  - **`<m-drawer>`** still refuses Escape with `no-close-on-escape`: the key press is sent on
    as a `cancel` event on its `<dialog>`, where it listens.
  - A standard (not modal) sheet is unchanged: Escape closes it when pressed inside it.
- **The pickers and the full-screen search handle Escape as a key press, and the time picker
  is open when its factory returns.** The last modals to join the dialog's stack.
  Migration: read `timePicker.isOpen()` right after creating it with `open: true` instead of
  waiting a task.
  - **Time picker, modal date picker, full-screen search:** Escape is prevented and answered
    by the topmost modal only, after whatever inside it has used the key, and never for the
    key press that opened it. Opened from an Escape `keydown` handler, each used to close at
    once on the `cancel` the browser sends for that key press. A picker opened above a dialog
    takes Escape first, as before.
  - **Time picker, `open: true`:** `isOpen()` is true and `open` has been emitted (to
    `onOpen`) when `createTimePicker()` returns; it used to open on a 0 ms timer. The surface
    is still shown a task later, where the picker has been put by then: a modal `<dialog>`
    must not be moved once it is shown. `close()` before that task leaves it closed, with
    nothing shown.
  - **Docked date picker:** the click that opened it is the only one it ignores. It ignored
    every click in the task `open()` ran in, so a second click delivered before a timer had
    run was lost.
- **A config `on*` option is the listener registered at creation.** It runs with the same
  argument, the same number of times, as a listener passed to `on(event)` at that point, and it
  runs before a listener added afterwards. Whether a method notifies is unchanged (a silent
  `setValue`, `setActive`, `clear()` or button-group `select` stays silent). The bottom app bar's
  `onVisibilityChange` and the top app bar's `onScroll` have no matching event, so they stay
  callbacks and are not in the table. A chip's `onSelect`
  has no matching event either, so it stays a callback. A chip option used to be called beside
  the emit, with its own arguments. A chip set registers `onChange` before a handler supplied
  in `on`, and before a listener added after `createChips`. A chip's `onChange` and `onClick`
  are registered first: a chip's config has no `on` map. A chip in a set emits its own `change`
  on a click, after the set has toggled it, and the item's `onChange` receives that payload
  (`{ selected, chip, value }`). The calls on that click run in this order: the item's
  `onClick`, the set's `onChange`, a set `change` listener added after `createChips`, the
  item's `onSelect`, a chip `click` listener added after the chip was created, the item's
  `onChange`, and a chip `change` listener added after the chip was created. `setSelected`
  and `selectByValue` do not emit the chip's `change`. A single-select click emits it on the
  clicked chip only.

  | Component | Option | Old argument | New argument |
  |---|---|---|---|
  | Time picker | `onConfirm` | the 24-hour string | `{ value }` |
  | Time picker | `onChange` | `{ value }`, a second object from the one `change` emitted | the same `{ value }` object `change` emits |
  | Time picker | `onInput` | the `input` event | the same object |
  | Time picker | `onOpen`, `onClose`, `onCancel` | no argument | no argument |
  | Search | `onInput`, `onSubmit` | the query string | the `SearchEvent` |
  | Search | `onClear` | the query string (declared with no argument; `""` after a clear) | the `SearchEvent` |
  | Search | `onSuggestionSelect` | the suggestion | the `SearchEvent` (`suggestion` holds it) |
  | Search | `onExpand`, `onCollapse` | no argument | the `SearchStateEvent`: `{ component, state, viewMode }` |
  | Navigation rail | `onExpand` | no argument | `{ expanded: true }` |
  | Navigation rail | `onCollapse` | no argument | `{ expanded: false }` |
  | Navigation rail, navigation bar | `onSelect` | the select event | the same object |
  | Drawer | `onSelect` | the select event | the same object |
  | Drawer | `onOpen`, `onClose` | no argument | no argument |
  | Text field | `onTrailingClick` | the trailing payload | the same object |
  | Button group | `on.click`, `on.focus`, `on.blur`, `on.change` | accepted, never called | the listener's argument |
  | Chips | `onChange` | `{ value, selected, changed }`, and only for a user's change | The same object as `on("change")`. The set's `onChange` now hears `selectByValue(values, true)`, with `changed: null`. `selectByValue(values)` and `clearSelection()` stay silent. |
  | Chip | `onChange` (a chip alone) | `(selected, chip)` | `{ selected, chip, value }`, the `change` payload |
  | Chip | `onChange` (a chip in a set) | `(selected, chip)`, and the chip did not emit `change` | `{ selected, chip, value }`, the chip's `change` payload. A click emits that `change`. `setSelected` and `selectByValue` do not. |
  | Chip | `onClick` | the chip | `{ event, originalEvent, element }`, the `click` payload |
  | Chip | `onRemove` | the chip | the chip |
  | Chip | `onTrailingClick` | the chip | the chip |
  | Chip | `onSelect` | the chip | the chip. No matching event. |

  ```ts
  createTimePicker({ onConfirm: (time) => { input.value = time; } });          // 0.10
  createTimePicker({ onConfirm: ({ value }) => { input.value = value; } });    // material 3.0.0
  createSearch({                                                                // 0.10
    onSubmit: (query) => console.log(query),
    onSuggestionSelect: (suggestion) => console.log(suggestion.text),
  });
  createSearch({                                                                // material 3.0.0
    onSubmit: (event) => console.log(event.value),
    onSuggestionSelect: (event) => console.log(event.suggestion?.text),
  });
  ```

  A listener added with `on()` used to run before the option, which was called after `emit`.
  The option is now first. `component.off(event, theSameFunction)` removes it: the option is
  that function, not a wrapper. A navigation rail or bar listener that destroys the component
  during `select`, or the rail during `expand`, used to skip the option. The option now runs
  first, so it is called; listeners already taken for that `emit` still run.

  In JavaScript, a leftover template of an argument that is now an object is `"[object Object]"`
  (measured), including assigning the time picker's `onConfirm` argument to an input's `value`.
  Search `onClear`'s `.length` is `undefined`; the query is `event.value`. Search
  `suggestion.text` is `undefined`; the text is `event.suggestion.text`. The navigation rail's
  expand and collapse templates were `"undefined"` when the option was called with no argument.

  A leftover chip `onChange(selected, chip)` receives one object, measured on a filter chip
  valued `"old"`:

  | Call | `arguments.length` | First parameter | Second parameter |
  |---|---|---|---|
  | Selecting | 1 | `{ selected: true, chip, value: "old" }` | `undefined` |
  | Deselecting | 1 | `{ selected: false, chip, value: "old" }` | `undefined` |

  A leftover `onChange(selected, chip)` on a chip in a set gets the same object, measured
  on a filter chip valued `"old"`: selecting passes `{ selected: true, chip, value: "old" }`
  and deselecting passes `{ selected: false, chip, value: "old" }`, `arguments.length` is 1,
  and the second parameter is `undefined`.

  The object is always truthy, so a leftover `if (selected)` stays true when the chip is
  deselected. The boolean is `selected.selected`. A leftover `onClick(chip)` receives one
  argument, `{ event, originalEvent, element }`, where `element` is the chip's root; it is
  not the chip component (`focus` is `undefined`), and a second parameter is `undefined`.
  `onRemove` and `onTrailingClick` still receive the chip. `chips.off("change", onChange)`
  removes the set's option. A handler that calls `selectByValue(x, true)` for one fixed
  value runs twice — the change that was not that value, then the move onto it — and then
  stops, because `selectByValue` emits only when the selection changed.
- **`material/core/<area>` is an explicit list: seven areas, and no path under them.**
  The export map listed `./core/*`, and a `*` in an exports pattern crosses slashes: besides
  the areas it resolved a folder inside one, `material/core/compose/features`, which the
  README's "Building your own components" imported `withLifecycle()` from (in 0.10.x too).
  The map now names `material/core` and its seven areas: `material/core/canvas`, `/compose`,
  `/dom`, `/shapes`, `/state`, `/theme` and `/utils`. Any other path under `material/core`
  throws `ERR_PACKAGE_PATH_NOT_EXPORTED`, and TypeScript reports the import (TS2307).
  Migration:

  | 0.10 | 3.0 |
  |---|---|
  | `import { withLifecycle } from 'mtrl/core/compose/features'` (and any other name from that path) | `import { withLifecycle } from 'material/core/compose'`: the same name, the same function |

  Every name `material/core/compose/features` exported is an export of
  `material/core/compose`, except `withBadge` and the types `BadgeComponent` and
  `BadgeConfig` of that feature, which no document named: they are internal; for a badge,
  use `createBadge` from `material`. `LabelManager`, the type of `LabelComponent`'s `label`,
  was only in the nested path and is now exported from `material/core/compose`.
- **Progress: `canvas`, `resize`, `track`, `indicator` and `buffer` are no longer on
  `ProgressComponent`.** They named how the indicator is drawn (one canvas; `track`,
  `indicator` and `buffer` were that same canvas under the names of an older SVG), which
  tied the public type to one way of drawing it. The objects are unchanged at run time;
  the type no longer promises them, and how the indicator is drawn may change in a later
  release. Reading `progress.canvas` in TypeScript is now an error (TS2339). Migration:
  for the canvas, `progress.element.querySelector('canvas')`; nothing replaces `resize()`,
  as the component observes its own size; `setBuffer()` and `getBuffer()`, the buffer's
  value, are unchanged.

### Removed

- **`select.menu` and `splitButton.menu`.** The menu inside a select or a split button
  is no longer a member of either: a public handle on an inner component is what would stop the
  menu from being loaded on demand later. Both were marked `@deprecated` in 0.10.6. A leftover
  `.menu` is a compile error in TypeScript; in JavaScript it reads `undefined` (measured), so a
  call through it throws a `TypeError`. Use the component's own methods and events (the
  migration table lists them). Changing a split button's items after creation, which only
  `splitButton.menu.setItems()` did, is `splitButton.setItems()`. The select has no public way
  to change its `placement` after creation; `<m-select>`'s `placement` attribute still does.
- **The options 0.10 deprecated are removed**, first those it promised to remove in material 3.0.0. Migration:

  | 0.10 | material 3.0.0 |
  |---|---|
  | `createElement({ rawClass })` (`mtrl/core/dom`) | `class` or `className`, unprefixed since 0.10. `rawClass` was applied on 0.10.x. In material 3.0.0 `createElement` applies no class for it and, as for any option it does not know, writes it out as an attribute: `<div rawclass="legacy-a legacy-b">` (an array becomes `rawclass="a,b"`). The seven component configs that typed it (those extending `BaseComponentConfig`) never applied it, and a leftover there still does nothing, so for them only the type changes. |
  | a dialog button's `color` | nothing: it had no effect; M3's dialog actions are text buttons in the dialog's colours |
  | the tooltip's `rich` option | `variant: 'rich'`; `rich` was never read |
  | `TOOLTIP_DEFAULTS.RICH` (deprecated in 0.10.5) | nothing: it was the default of the removed `rich` option |
  | checkbox `variant`, and its type `CheckboxVariant` (deprecated in 0.10.5) | nothing: M3 has one checkbox style |
  | list `prefix` | nothing: the prefix is fixed at build time |
  | radios `rippleConfig` | nothing: never applied; the stylesheet draws the state layer |
  | tabs `ResponsiveConfig.smallScreen.maxVisibleTabs` | nothing: it never had an effect; for more than four tabs, use a scrollable row |
  | time picker `closeOnSelect`, `TIMEPICKER_DEFAULTS.CLOSE_ON_SELECT` | nothing: never applied; the picker is confirmed with OK, as M3 specifies |
  | `SLIDER_MEASUREMENTS.TRACK_RADIUS`, `SMALL_TRACK_EXTERNAL_RADIUS`, `LARGE_TRACK_RADIUS_RATIO`, `HANDLE_GAP_PRESSED_REDUCTION`, `CENTER_GAP`, `EDGE_PADDING` | nothing: not read; the stylesheet and `getExternalTrackRadius` give the geometry |
  | `TABS_DEFAULTS.INDICATOR_HEIGHT`, `INDICATOR_ANIMATION_DURATION`, `INDICATOR_ANIMATION_TIMING`, `ICON_SIZE` | `indicator.height` and `indicator.animationDuration` to override; nothing read these |
  | `TEXT_FIELD_CLASSES.LABEL_FLOATING` | nothing: a floating label is the field's `--populated` or `--focused` state |
  | `TIMEPICKER_SELECTORS.MODAL`, `DIAL_CANVAS`, `DIAL_HAND` | nothing: they matched no element (the dialog's `::backdrop`, the DOM dial, `__dial-track` and `__dial-handle`) |
  | FAB and extended FAB `variant: 'surface'`, `FAB_VARIANTS.SURFACE`, `EXTENDED_FAB_VARIANTS.SURFACE` (deprecated since 0.8) | a container or tone style (`'primary-container'`, `'primary'`, …). The `--surface` CSS is removed, so a leftover `'surface'` renders as the default `primary-container`. |
  | FAB `size: 'small'`, `FAB_SIZES.SMALL` (deprecated since 0.8); `FAB_CLASSES.SMALL`, `FAB_ICON_SIZES.SMALL` (deprecated in 0.10.5) | `'default'`, `'medium'` or `'large'`: M3 Expressive has no small FAB. The `--small` CSS is removed, so a leftover `'small'` renders at the default 56dp. The extended FAB's `small` size stays. |
  | a chip's `text` (`ChipConfig`, including a chip set's items) | `label`. A leftover `{ text }` now renders an empty chip, silently: no label and no error or warning. Search your chip configs and chip set items for `text:`. |
  | tabs `indicatorHeight`, `indicatorWidthStrategy` | `indicator.height`, `indicator.widthStrategy` (since 0.3.2). A leftover is ignored: the indicator falls back to its variant's height (3px on a primary row, 2px on a secondary one) and automatic width. |
  | shape names `'cookie4'`, `'cookie9'` (`materialShape`, the shapes) | `'cookie4Sided'`, `'cookie9Sided'`, Compose's names (since 0.10.2). `materialShape('cookie4')` now throws (`TypeError: byName[name] is not a function`). |
  | `rippleConfig.timing` and `rippleConfig.opacity` (button, icon button, FAB, extended FAB, button group, radios, tabs, and the core `RippleConfig`); their defaults `DEFAULT_RIPPLE_CONFIG.TIMING`, `.OPACITY` (button, icon button) and `BUTTON_GROUP_DEFAULTS.RIPPLE_TIMING`, `.RIPPLE_OPACITY` (deprecated in 0.10.5) | nothing: never applied; the stylesheet draws the wave's motion and opacity. `duration` stays. The core's `RIPPLE_CONFIG.timing`, `.opacity`, `RIPPLE_TIMING` and `RIPPLE_SCHEMA`, on no public entry, go with them. |

- **material 3.0.0 exports nothing deprecated.** What 0.10.0 deprecated and 0.10.x already replaced (or
  never used) is removed, and so is what was kept only for compatibility: material 3.0.0 has no deprecated
  export, member or event. Migration:

  | 0.10 | material 3.0.0 |
  |---|---|
  | `CHECKBOX_VARIANTS` (`mtrl/components/checkbox`, `/constants`) | nothing: M3 has one checkbox style, and `variant` had no effect |
  | `RADIO_VARIANTS`, `RADIO_LABEL_POSITIONS`, `RADIO_SIZES`, `RADIO_CLASSES` (`mtrl/components/radios`, `/constants`) | nothing: no component read them |
  | `RADIO_DEFAULTS.VARIANT`, `.LABEL_POSITION`, `.SIZE` (deprecated in 0.10.6) | nothing: the radios have no such options, and nothing read the keys. `RADIO_DEFAULTS.DIRECTION` stays. In JavaScript a removed key reads `undefined`. |
  | the icon button's DOM `toggle` event, from the factory's button and from `<m-icon-button>` (deprecated in 0.10.0) | `change`, which carries `{ selected, value }`. A leftover `toggle` listener never fires, with no error. In the React, Vue, Svelte and Solid components the icon button refuses `onToggle` (Svelte: `ontoggle`), and the compiler's error says what to do: `Type '() => void' is not assignable to type '"onToggle was removed in material 3.0.0: use onChange"'`. Without that guard the name would fall through to the host's native `toggle` handler, compile, and never fire. |
  | `TIMEPICKER_DIAL`, `TIMEPICKER_Z_INDEX` (`mtrl/components/timepicker`, `/constants`) | nothing: the dial is sized in CSS and the picker is a modal `<dialog>` in the top layer |
  | `TIMEPICKER_CLASSES` | `TIMEPICKER_SELECTORS` (public since 0.9.0), which is not a like-for-like swap: its values are prefixed selectors (`".mtrl-time-picker__dial"`) where the old were bare class names (`"time-picker__dial"`), and 13 of the 33 old keys have no selector of the same name (`ROOT`, `OPEN`, the six `DIALOG_*`, `DIAL_NUMBER_ACTIVE`, `PERIOD_ACTIVE`, `TOGGLE_TYPE`, `CANCEL`, `CONFIRM`) |
  | `getThemeColor('sys-color-X-rgb')` (`mtrl/core/utils`): the `'r, g, b'` triplet, derived | `getThemeColor('sys-color-X', { alpha })`. The `-rgb` name now returns `''` (or the `fallback`), as any undeclared variable does, so `rgba(${getThemeColor('sys-color-primary-rgb')}, 0.12)` now yields `rgba(, 0.12)`, an invalid colour that CSS and canvas drop silently: a missing colour, not an error. Use `getThemeColor('sys-color-primary', { alpha: 0.12 })`. A theme that declares its own `-rgb` properties is unaffected. |

- **Component subpaths export the component only, and are listed one by one.** The
  internals 0.10.5 deprecated on `mtrl/components/<name>` are gone, with no replacement: card's
  `withAPI`, `withLoading`, `withExpandable`, `withSwipeable`, `withElevation` (a no-op: the
  variant sets the elevation) and the `*Feature` types; tabs' `with*` features, `addScrollIndicators`, `createTabsState`,
  `createTabIndicator`, `updateTabPanels`, `setupKeyboardNavigation` and their config and
  component types; switch's `withSupportingText` and `SupportingTextComponent`. Datepicker's
  `DEFAULT_DATE_FORMAT` leaves the component's index but stays public in its constants:
  `import { DEFAULT_DATE_FORMAT } from 'material/components/datepicker/constants'`. `ChipConfig`
  loses `managedSelection` and `cell`, which only the chip set sets. `CardComponent`'s `loading`,
  `expandable` and `swipeable` members are removed; `createCard` never set them. Tabs'
  `ResponsiveConfig` and `TabIndicator` and datepicker's `CalendarAPI`, which public members are
  typed with, are now exported. The manifest's `./components/*` and `./components/*/constants`
  patterns become one entry per component (and per component with constants), so the folders
  inside a component no longer resolve. Each component's export list is pinned
  (`bun run component-exports:check`).
  Migration: these subpaths now throw `ERR_PACKAGE_PATH_NOT_EXPORTED`. They held internals, with
  no replacement; a single chip is `createAssistChip` and the other factories in
  `material/components/chips`, and `CHIP_CLASSES`/`CHIP_STATES` are internal class and state names:
  `mtrl/components/bottom-sheet/features`, `carousel/features`, `chips/chip`,
  `chips/chip/constants`, `chips/features`, `drawer/features`, `list/features`, `menu/features`,
  `progress/features`, `search/features` (the low-level `withInput`), `side-sheet/features`,
  `slider/features`, `textfield/features`. Every other `material/components/<name>` and
  `material/components/<name>/constants` that existed in 0.10 still resolves, except
  `segmented-button` and `segmented-button/constants`, removed with segmented buttons (see below).
- **Segmented buttons are removed.** `createSegmentedButton` and `createSegment`
  (deprecated since 0.8.0), their types, `mtrl/components/segmented-button`,
  `mtrl/styles/segmented-button` and the `--mtrl-segmented-button-*` properties are gone. M3
  replaced the segmented button with the connected button group. Migrate:

  ```ts
  createSegmentedButton({ mode: 'multi', density: 'compact',            // 0.10
    segments: [{ text: 'Day', value: 'day', checkmarkIcon }] });
  createButtonGroup({ kind: 'connected', selection: 'multi', density: 'compact', // material 3.0.0
    buttons: [{ text: 'Day', value: 'day', selectedIcon: checkmarkIcon }] });
  ```

  - `mode` is `selection` (`single`, `multi`, or `none` for plain actions); `segments` are
    `buttons`; `checkmarkIcon` is `selectedIcon`. `density`, `disabled`, `ripple`,
    `rippleConfig` and `on.change` keep their meaning.
  - `enableSegment(value)` / `disableSegment(value)` become `enableButton(index)` /
    `disableButton(index)`, or `getButtonById(id)` for one button.
  - The `change` event carries the selection; it has no `oldValue`, so keep the previous value
    if you need it.
  - The button group's `select(value)` now clears the selection when no button carries `value`,
    with a warning in development and no event, as the segmented button and the other selection
    components do.
    On a `required` group, which cannot be emptied, it warns and leaves the selection as it was.
- **The deprecated themes `material`, `winter`, `browngreen` and `legacy` are removed.** 0.10 deprecated them; their files, `mtrl/themes/<name>` entries and
  their rules in the full stylesheet are gone. A leftover `data-theme="winter"` (or any of the
  four) on the root element gets the baseline colours in the OS's colour scheme, and
  `data-theme-mode` and `data-theme-contrast` on that element are ignored: an app with its own
  dark toggle follows the OS until it renames the theme. The OS contrast preference
  (`prefers-contrast: more`) is not applied there either, so a user who asked for more contrast
  gets standard contrast. On a nested element a removed name matches no rule, so that element
  keeps its ancestor's colours. Migration: `material` → `baseline`,
  `winter` → `ocean`, `browngreen` → `brownbeige`; `legacy` has no replacement (pick any theme,
  or keep its colours as custom properties of your own).
- **The shape scale is M3's and nothing else.** The mtrl-only steps `extra-tiny` (1px),
  `tiny` (2px) and `pill` (100px) are removed from `$shape`, with their
  `--mtrl-sys-shape-corner-*` properties on `:root`. `v.shape('tiny')` and the rest now stop the
  build with an error naming the migration (as does any step not on the scale). Migrate:
  - `extra-tiny` and `tiny`: write the radius as a literal (`1px`, `2px`).
  - `pill`: use `full`, or half the component's height when its corners animate (a 9999px
    radius snaps when animated).
  - A theme setting `--mtrl-sys-shape-corner-pill` can drop it; nothing reads it.
- **`$mtrl-sys-shape` is removed from `abstract/theme`.** Nothing read it. Use
  `v.shape(<step>)`.

### Added

- **The list's `variant`: `'standard'` (the default) or `'segmented'`.** `createList({ variant })`,
  with the type `ListVariant` and the constant `LIST_VARIANTS` (`STANDARD`, `SEGMENTED`) from
  `material/components/list/constants` and `material/components/list`; an unknown value is the
  default. `<m-list variant="segmented">` is the attribute, reflected by the `variant` property,
  and the React, Vue, Svelte and Solid components take the same `variant` prop. The list's root
  carries `mtrl-list--standard` or `mtrl-list--segmented`. Two new custom properties:
  `--mtrl-list-segmented-gap` (2 px, the space between a segmented list's rows) and
  `--mtrl-list-item-container-color`, the unselected row's colour in both variants (`surface`
  by default in standard, `surface-container` in segmented); set it to `transparent` for rows
  without their own colour. Like the four shape properties, the list reads them and declares
  none, so set them on the list, on any ancestor, or on the `<m-list>` element.
- **`isOpen()` on the snackbar and the date picker**, as on every other overlay.
- **Split button `setItems(items)` and `getItems()`.** `setItems` replaces the menu's
  items and returns the split button; `getItems` returns them. A split button created without
  `items` has no menu and `getItems` returns `[]`: the first non-empty `setItems` creates the
  menu, which then works as one created with items (and opens at once if the split button is
  expanded). `setItems([])` empties the menu and keeps it. After `destroy()` it does nothing.
- **The navigation bar.** `createNavigationBar` and `<m-navigation-bar>` (with
  `<m-navigation-bar-item>`), and the React, Vue, Svelte and Solid components: M3 Expressive's bar
  for compact and medium windows, three to five destinations, from Compose's `ShortNavigationBar`.
  - **Geometry and colour:** 64dp on surface container; a 56×32 indicator on secondary container,
    the active icon on it, the active label in secondary.
  - **`itemLayout`:** `'auto'` puts the icon above the label, and beside it in a 40dp pill with the
    items centred once the bar itself is 600px wide (a container query, so a bar in a narrow pane
    stays vertical). `'vertical'` and `'horizontal'` fix it.
  - **Destinations:** links (`href`) or buttons, badges (a count or the dot) folded into the
    accessible name, `aria-current="page"` on the active one, in a named `nav` landmark. Every
    destination is a tab stop and the arrow keys move along the bar, as in the navigation rail,
    whose destination code the bar now shares.
  - **`hideOnScroll`:** off by default; it slides the bar away while the page scrolls down,
    without the slide under reduced motion, and focus inside always brings it back.
- **Every public `variant` option's type is exported from `material` and from its component's
  subpath.** New on both: `TextFieldVariant`, `SelectVariant`, `MenuVariant`, `ProgressVariant`,
  `TabsVariant`, `TooltipVariant`. New on `material` (already on the subpath): `BadgeVariant`,
  `CardVariant`, `CarouselVariant`, `DatePickerVariant`, `ExtendedFabVariant`, `FabVariant`,
  `IconButtonVariant`, `SearchVariant`, `SplitButtonVariant`, `ToolbarVariant`.
- **Framework components accept the host element's HTML attributes.**
  React, Vue, Svelte and Solid props take that framework's `HTMLAttributes` as well
  as the component's own props. Where a name is both, the component's type wins, so
  a switch's `checked` stays a boolean and a button's `type` stays a string. The same
  rule covers events. A component's `change`, `input` or `select` handler stays
  the element's `CustomEvent`, including in Vue, where those handlers come from emits and
  would otherwise be intersected with the host's `onChange` / `onInput` / `onSelect`. A global a supported release leaves off that interface is accepted too
  (`popover` on React 18 through 18.3.31 and on Vue through 3.5, `enterKeyHint` on React 18
  before 18.3.31, `nonce` on React 18.0.0, Vue and Svelte);
  a release that already declares the key keeps its own type. Vue spells `inputmode`
  and `itemprop`, and Solid and Svelte spell `enterkeyhint`.
- Search listener types on `material/components/search`, beside `SearchEvent`: `SearchEvents`
  (each event's listener, so `SearchEvents["expand"]` types a handler) and `SearchStateEvent`
  (what `expand` and `collapse` carry). `material/elements` adds `SearchElementEvents`, the same
  map with `<m-search>`'s names (`change`, `select`, `open`, `close`).
- Read-only `getValue()` aliases on carousel, tabs, drawer, navigation rail and
  button group; existing accessors remain. Button toggle `change`, card
  `expandedChanged`, list `keydown`, and interactive touch events now have their
  actual payload types, including both slider touch delivery shapes.
- `material/ssr`: `renderElement` renders elements as declarative shadow DOM on Node or Bun; server-only, with no runtime dependencies. `<m-toolbar>` renders a declarative shadow root like the other elements. Before upgrade, each toolbar item is its own tab stop; after upgrade, the toolbar is one. Carousel and FAB menu stay opted out. It inlines the CSS by default, or links the stylesheets in the same order as the browser and the inline styles (without adding build-manifest dependencies), renders nested elements, and applies the shared HTML policy; each call defines only the host tags it meets, including nested authored and factory-generated elements, instead of recreating all 36 classes. Asynchronous FAB-menu and submenu configurations use the host-only fallback. The identity HTML policy is not a sanitizer; configure a synchronous sanitizer for untrusted markup. The React, Svelte, Solid and Vue bridges render a host that carries ordinary HTML attributes (`popover`, `inputmode`, `enterkeyhint`, `itemprop`, `nonce`, `is`, and the rest of the host's HTML attributes): the framework emits those attributes on the host, and the shared renderer skips names outside its allowlist, including event-handler names and `srcdoc`, so they never enter the shadow markup. Calling `renderElement` directly rejects an unknown host attribute. Underneath are an internal detached element lifecycle, style registry seams, and a synchronous server DOM scope with inert scheduling and complete resource teardown. Worker and edge runtimes are unsupported in `material` 3.0.0. A resolver that tries `workerd` or `worker` before `browser` (Cloudflare Workers) loads the browser stub: `renderElement` throws "material/ssr is server-only", and importing `material/ssr/react`, `material/ssr/vue`, `material/ssr/svelte` or `material/ssr/solid` does nothing, so the page has no declarative roots and no error.
- `material/ssr/react`: an opt-in, server-only entry. Imported in the server bootstrap, it makes the React adapters emit styled declarative shadow roots during SSR (React 18 and 19), with no server code in the client bundle. Without it, React output is unchanged. A `Suspense` boundary inside a component contributes its fallback to the server-rendered shadow root: a button has no label slot with an empty fallback but has one with a text fallback; a boundary around a tab leaves the root without that tab with either fallback. Put the boundary outside the component when the server root needs resolved content. A child that suspends stays on the server: the static pass retries the host only when that render suspended, and the shadow root is built from the children once they can render. A child that throws is not retried: the page render reaches it, so the error is reported as it is without the bridge. When that separate render throws something other than a suspension, development logs one warning per host in the response, naming the element and the error; production logs nothing. Retries wait on a backoff (doubling to 250ms) and stop after 40 attempts, about eight seconds; past that the host has no shadow root and the page keeps streaming, so a slower child still arrives. The suspension is recognised from the throw site of whichever React build this process loaded, not from the error text, so a production build that minifies the message still retries. At the cap, development logs one warning naming the element; production logs nothing. When no stack frame can be read, development logs one warning that suspending children render without a server shadow root; production logs nothing. The server-rendered shadow root is built in a separate render, without the context of providers above the component. The page's own render (the light DOM) sees the provided value. Until upgrade, a child reading context with a default shows that default in the painted shadow root; a child requiring its context leaves this component without a declarative shadow root while the page still renders. Pass the resolved string as a prop or attribute, or accept client-rendered text until upgrade. A fix is planned for a later 3.x release. The Vue and Solid bridges see the provided value in both the shadow root and light DOM.
- `material/ssr/svelte`: an opt-in, server-only entry. Imported in the server bootstrap, it makes every generated Svelte component emit a styled declarative shadow root during SSR, on the same `Symbol.for("mtrl.ssr")` bridge as React, with no server code in the client bundle. Carousel and FAB menu emit no template. Without the import, Svelte output gains only the empty branch marker. Like React, its shadow root is built in a separate render without provider context; the page's light DOM sees the provided value. A child reading context with a default shows that default in the painted shadow root until upgrade. A child requiring context leaves that component without a declarative shadow root while the page still renders: the host falls back to light DOM, then upgrades normally in the browser. Development logs once per affected host in each response, naming the element and including the child render error; production logs nothing.
- `material/ssr/vue`: an opt-in, server-only entry. Imported in the server bootstrap, it makes every generated Vue component emit a styled declarative shadow root during SSR, on the same `Symbol.for("mtrl.ssr")` bridge as React, with no server code in the client bundle. Carousel and FAB menu emit no template. Without the import, Vue output is unchanged. A host's child may use `async setup()` under `Suspense`, including data created outside that child and `renderToWebStream`: the shadow bridge serializes those children once. A host whose `v-html` contains an unclosed `<template>` renders, and `material/ssr/vue` imports the server renderer from `vue/server-renderer`.
- `material/ssr/solid`: an opt-in, server-only entry. Imported in the server bootstrap, it makes every generated Solid component emit a styled declarative shadow root during SSR, on the same `Symbol.for("mtrl.ssr")` bridge as React, with no server code in the client bundle. Carousel and FAB menu emit no template. Without the import, Solid output is unchanged. Async and streaming SSR finish when a component inside a host creates a resource under an outer `Suspense`: the shadow bridge reuses the page's serialized children, preserving its resource ownership and hydration keys without rendering children twice.
- Per-element SSR opt-out: specs accept `ssr: false` or a synchronous host
  predicate. Carousel and FAB menu emit their host and light DOM without a
  declarative root; menu and split-button do the same for nested submenus. `<m-toolbar>`
  renders a declarative shadow root. Async
  button/card global defaults conservatively use this fallback for the whole render.
  Eligible light-DOM descendants still render their own roots. Pre-upgrade CSS keeps
  the host's box until browser upgrade, and these paths no longer throw. React SSR
  honors the same opt-out without emitting an empty declarative template.
- Element CSS also ships as `.css` files (`material/elements/css/<name>.css`, `hosts/<element>.css`), for server-rendered `<link>` styles.
- `ssr:check` (CI): server-rendered elements are checked in Chromium, Firefox and WebKit, for a styled first paint without JavaScript, pixel stability and no layout movement on upgrade, and the security reparse; markup parity stays in Chromium. Chromium security and per-node parity checks cover all 36 element defaults.
- `ssr:check` and `svelte-ssr:check` cover two more cases: a toolbar's server-rendered
  icon buttons are measured across the upgrade (pixels, layout, and each button keeping its
  parser-created root), and Svelte named snippets (card `headline` and `actions`, top app bar
  `leading` and `trailing`) are checked as slotted before script and adopted by hydration.
- **Every `material/components/<name>` entry exports its factory both ways:** as the default
  export and by its name (`import createButton from 'material/components/button'` and
  `import { createButton } from 'material/components/button'` are the same function, and the
  same one the root exports). 21 entries had only the default and gain the name; `chips` and
  `divider` had only the name and gain the default. Nothing is removed.

### Changed

- **Lists are the baseline list by default; the expressive style is `variant: 'segmented'`.**
  A list has two styles, as on m3.material.io ("The standard and segmented styles are a visual
  choice, and don't affect a list's behavior"). `standard`, the default, has square rows and
  square state layers in every state, and no gap. `segmented` is the expressive list, as
  Compose's `SegmentedListItem`: each row paints its own colour (`surface-container`;
  `secondary-container` when selected) and its own shape (4 px where it meets another row,
  16 px on the outer corners of the first and the last row, 12 px hovered, 16 px focused,
  pressed or selected), with 2 px between rows. A divider or a subheader ends a group: the rows
  beside it take their outer corners. A selected row is 16 px on every corner whatever its
  place in the list. The four shape properties (`--mtrl-list-item-shape`,
  `--mtrl-list-item-shape-outer`, `--mtrl-list-item-shape-hover`,
  `--mtrl-list-item-shape-active`) apply to a segmented list; a standard list does not read them.
  **The rounded list container of 3.0.0-next.1 is gone**, in both variants: the list has no
  background and no radius of its own, so `--mtrl-list-item-shape-outer` rounds rows only, and
  a list given a height scrolls in a square box.
- **Text field: the spacing follows the M3 measurements.** A field's layout shifts
  by the amounts below; nothing in the API changes. Sources: the measurement tables on
  m3.material.io's text fields page, and Compose's `TextFieldImpl.kt` for the positions the
  site gives only as diagrams.
  - **A filled field's text is 24px down under its label and 8px above the bottom edge**
    ("Top/bottom padding 8dp"; the label's 16dp line is between): it was 22px down and 10px
    above. The floated label's line is centred 16px down, 1.8px lower than it was. A select's
    text moves with it. **Without a label the text is centred,** 16px down
    (`contentPaddingWithoutLabel`): it kept the labelled field's place, 22px.
  - **An outlined field's text is 16px down** (was 15.5px), and its floated label is centred
    on the top edge (it sat 1.7px below it).
  - **A prefix or suffix is on the text's line** in every case; in a compact field it was
    1.5px above it, in an outlined one half a pixel below.
  - **Compact density, which M3 does not measure, keeps its own heights and takes the rules
    that are not numbers:** the outlined floated label centred on the edge (1.5px lower
    before), the text centred in an outlined or unlabelled field (10px down; it was 10.5px
    outlined, 13.5px filled without a label), and the insets around its 20px icon box, 12px
    and 16px.
  - **An icon is 12px in and what follows it 16px further** ("Left/right padding with icons
    12dp", "Padding between icons and text 16dp"): beside a leading icon the text and the
    label start 52px in, and before a trailing icon the text ends 52px in. Both were 44px (the
    outlined field's text 45px). At compact density, whose icon box is 20px, 48px (was 40px,
    and 41px outlined). A select's text ends 52px before its end, as it has a trailing icon.
  - **A filled field's floated label stays beside the leading icon,** 52px in, where the
    resting label is (Compose places both with one expression). It moved to 16px. The outlined
    field's floated label goes to the notch, 16px in, as before.
  - **A prefix starts where the content does,** 16px in (`TextFieldPadding`), or 52px beside a
    leading icon; it was 12px, and 44px. **An affix is 2px from the text**
    (`PrefixSuffixTextPadding`): the prefix was 4px from it (5px outlined), and the text
    touched the suffix.
  - **The label is not moved by a prefix** (Compose: "Prefix/suffix does not get applied to
    label"). Resting, it starts 16px in, where it was 25.5px beside a "$" (the prefix is hidden
    while the label rests). Floated in a filled field, 16px, where it was 12px.
  - **The outlined input has no border at its sides:** its transparent border is top and
    bottom only and its horizontal padding is 16px (was 15px beside a 1px border), so both
    variants place the text at the same pixel. The outline itself is unchanged.
  - **A multiline field's first line and label are where a single-line field has them**
    (Compose places the text with no single-line branch). The first line starts 24px down in a
    filled field with a label (was 12px) and 16px down in an outlined field or without a label
    (was 13px and 12px); the resting label is 16px down (was 12px), and the floated label is
    the single-line field's (4px lower than it was). Compact, which M3 does not measure, takes
    the compact single-line field's: the first line 14px down under a filled label (was 8px),
    10px otherwise (was 8px and 9px). The Sass map's `padding-top-multiline` is 16px (was
    12px) and `padding-top-multiline-compact` 10px (was 8px), with two new keys for the filled
    field's label, `padding-top-multiline-label` (24px) and
    `padding-top-multiline-compact-label` (14px). **The 100px minimum height stays:** M3 gives a
    text area no height ("Text areas are taller than text fields and wrap overflow text onto a
    new line … These should be used instead of multi-line fields on the web",
    m3.material.io/components/text-fields/guidelines, "Input text"); Compose's 56dp is its
    multi-line field, which starts as one line and grows.
- **SSR docs: what the two style modes cost.** Inline styles stay the default. The
  README's server-rendering section and `RenderOptions`' TSDoc now say what inline costs (gzip
  cannot see a repeat further back than its 32 KB window, so serve brotli or use link mode
  for pages with many selects, or that mix large roots (text fields, dialogs) in turn; and
  the HTML is 0.5 to 0.9 MB uncompressed for 30 to 44 roots) and link mode's caveat (WebKit paints the roots unstyled until the
  stylesheets arrive). No code changes.
- **What `open()` has done when it returns is documented and pinned by tests.** The
  surface may be painted after `open()` returns; the state is not deferred. On return: a
  select's `isOpen()` is true, its input has `aria-expanded="true"` and `open` has been emitted;
  a split button's `expand()` has set `isExpanded()` and emitted `expand` and `change`; a time
  picker's `isOpen` is true and `open` has been emitted; a date picker has emitted `open`; a
  dialog has run `beforeopen`, and with `layer: "top"` it is open and has emitted `open`. None
  of this changed in material 3.0.0. The first ArrowDown, ArrowUp, Enter, Space, Home, End or typed character on a closed
  select opens it and is not lost.
- **SSR docs.** The README names every attribute whose value is markup, including `avatar` and `leading-avatar`, which are not a person's name or an image URL; `FabMenuConfig.closeIcon` is markup too. The React and Svelte bridges build the server-rendered shadow root without the context of providers above the component.
- CI's Solid and Vue SSR runs on the lowest supported peer version are ordinary commands,
  `solid-ssr:floor` and `vue-ssr:floor`. Each reads the floor from `peerDependencies`,
  installs it without saving, runs the check and restores the installed version, so nothing after
  it runs on the floor version unnoticed.
- **CI runs the same checks in less time.** The browser checks run in five groups instead of
  three, the package checks no longer hold the browser groups back, and Playwright's browsers
  and their system packages come from a cache that every pull request can read (a slow Ubuntu
  mirror made one install step take 26 minutes). `test/build/ci-commands.test.ts` lists the
  commands CI runs and fails when one is dropped.
- **An `<m-text-field type="hidden">` takes no space, before upgrade or after.** The upgraded
  hidden field was an inline-block host taking a line box, with its `display: none` input inside;
  it is now not rendered at all, as an element with the `hidden` attribute is not. Its value still
  submits with its form and still reads from `value`. Every other type is unchanged.
- **An upgraded `<m-switch>` is shorter under a tall line height than in the 3.0.0 prereleases.**
  At a page's `font-size: 24px; line-height: 2` the upgraded switch is 52 × 56 → 52 × 48
  unlabelled, and 65 → 56 tall with supporting text, so in a flex row centred on it the text
  beside rises 4–4.5 px and what follows 8–9 px. At the default type nothing moves. Text beside
  an unlabelled `<m-switch>` no longer moves when the element upgrades. Its pre-upgrade
  baseline now matches the control's center; a supporting-text-only switch uses its text
  baseline. The upgraded switch host uses the control's box directly, so 12px or 24px
  surrounding text with line-height 1 or 2 cannot add an extra host line box. Inline and
  baseline/center flex layouts are checked in both text directions.
- **The package's README on npm is a short one.** `npm-readme.md` is packed as the package's
  `README.md` (install, one example, the component list, and links to md3.io); the full
  README stays on GitHub. Nothing in the API changes.
- **The slider's label takes the Body Large role, and a labelled horizontal slider is 4px
  taller.** The label on a slider is this library's — the specification puts no label
  on a slider — so the form controls' label role decides, as it does for the checkbox, radio
  and switch labels: the label's text is now 16px on a 24px line (was 18px on an inherited 20px
  line). A horizontal slider with a label is 4px taller: 72 → 76px at XS and S, 76 → 80 at M,
  92 → 96 at L, 132 → 136 at XL; a vertical slider's height is unchanged. A layout that
  reserved the old height gains 4px per labelled slider.
- **The element authoring API is experimental.** `defineElement`, `ElementSpec`,
  `registerStyles`, `hasStyles` and `SHADOW_BASE_STYLES` (from `material/elements`), the API
  for writing custom elements of your own on material's machinery, are tagged
  `@experimental` in their TSDoc and are outside semantic versioning in 3.x: they may change
  in a minor release. Nothing about them changes in this release. The elements material
  defines (`<m-button>`, `<m-text-field>` and the rest), their attributes, properties and
  events, and the `define…()` functions are covered by semantic versioning as before. If
  you build your own elements on this API, pin the minor version (`~3.0.0`).
- **Slider: the `components` bag is internal.** The slider's controller reads an older
  `components` object as a fallback for its elements; nothing in the library fills it, the
  public `SliderComponent` never had it, and it is now marked internal and outside the
  public contract: it may go in any release. Use the slider's own API (`setValue()`,
  `getValue()` and the rest of `SliderComponent`) and `slider.element`.
- **Tabs: `tab.badge` may be `undefined` until the badge is shown.** The type always allowed
  it (`badge?: BadgeComponent`); it is now the documented contract, on `tab.badge` and on
  `getBadgeComponent()`: a tab creates its badge no later than when it shows it, so a later
  release can create it only then. Nothing changes at run time in this release: the badge
  still exists from the first `setBadge()`, or from creation with the `badge` option. Use
  `setBadge()`, `getBadge()`, `showBadge()` and `hideBadge()`, which work whether the badge
  exists yet or not, and check `tab.badge` for `undefined` before reading it.
- **A short chip with a secondary action is wider, by the specification.** Material 3, Chips:
  "Secondary actions (such as a trailing icon button for Remove) must have a 48x48dp
  interaction target that doesn't interfere with the chip's primary action (such as Edit or
  Drag). To achieve this, apply a minimum width of 88dp to the chip, or 42dp to the label
  text." A chip with a remove or trailing button is therefore at least 88px wide, its label
  at least 42px: the last 48px of the chip are the secondary action's target, by the
  specification, and the chip's own action owns the rest, at least 40px. An input chip
  labelled "Label" is 88px (was 80.05) and one labelled "OK" 88px (was 64.5); a filter chip,
  whose action starts 16px in, measures 92px (was 84.05 for "Label" and 68.5 for "OK"). A
  chip whose label already filled the 88px floor is unchanged.
- **An extra-small button's space between its icon and its label is 4px.** It was 8px. Material 3's token `md.comp.button.xsmall.icon-label-space` is 4, and Compose's `ButtonDefaults.ExtraSmallIconSpacing` is 4.
- **An unsized select is 280px wide, as an unsized text field is.** `createSelect()` made a
  select that took its container's whole width (200px in a 200px container, 400px in a
  400px one), where the text field, on both paths, and `<m-select>` are 280px whatever holds
  them. The factory's select now sizes as they do. Migration: to keep a select filling its
  container, give it the width: `select.element.style.width = '100%'` or the rule
  `.mtrl-select { width: 100%; }`; for the element, `m-select { width: 100%; }`. There is
  no option for it.

### Fixed

- **A text field's leading or trailing icon with `hidden` is hidden (#60).** The parts' own
  `display: flex` is an author rule, so it beat the user agent's `[hidden] { display: none }`
  and the icon stayed displayed — 24×24 for a decorative icon, 40×40 for an interactive
  trailing one — and the two parts now take the hidden state themselves; the padding the icon
  reserved stays, as M3 has no hidden-icon state.
- **A FAB menu at `bottom-start` opens its items into the page (#59).** The list, its
  items and the FAB were anchored to the inline end, so at the start corner they
  grew off the screen. They are now anchored to the inline start: left to right the
  items open to the right, and right to left they open to the left.
- **Text field: with reduced motion, the filled field's focus indicator no longer fades.** Its 0.2s transition was not in the field's reduced-motion rule, where the
  label, the outline, the icons and the affixes are. It also runs on the motion tokens now
  (`duration-short4`, `easing-standard`: the same 0.2s, on the standard curve, where it was the
  browser's `ease`).
- **Text field, right to left: a compact filled field with a leading icon keeps its compact
  padding.** The right-to-left rule beside an icon set all four sides, so the
  field took the default density's top and bottom padding and its text sat 2.5px low.
- **A filled multiline text field's first line no longer runs under its floated label.** The textarea padded its text 12px from the top whatever the variant, and the
  floated label's box ends 19.2px down: they overlapped by 7.2px (13px at compact density).
  The first line now starts under the label, at the single-line field's text (the values are
  under "Changed"). `<m-text-field type="multiline">` reserves the same first line before it
  upgrades, so a sibling on its line does not move when the element is defined.
- **Text field: beside an icon, a prefix or a suffix no longer leaves the value under the icon.** The input's padding was sized from the affix alone. With a leading icon and a
  prefix the value began 25.5px in, under the icon (12 to 36px) and before the prefix (44px);
  a trailing icon with a suffix did the same at the other end; right to left, the padding was
  on the wrong side. The text now starts 2px after the prefix and ends 2px before the suffix,
  whatever stands outside them, in both variants, both densities and both directions
  (measured: with the icon, the text starts at 63.5px, after a 9.5px prefix at 52px). The
  script no longer writes `padding-left` and `padding-right` on the input or `left` on the
  label. It writes each affix's measured width on the field's root, as
  `--mtrl-text-field-prefix-width` and `--mtrl-text-field-suffix-width`, and the stylesheet
  adds the icon's inset. The insets themselves, the gap to the text and the label, which no
  longer follows the prefix, are under "Changed".
- **A top-layer dialog that refuses Escape stays open, however often it is pressed.** With `closeOnEscape: false` the third Escape closed it; with a `beforeclose`
  listener that refused, the third Escape made the browser close the `<dialog>` while
  `isOpen()` stayed true and no `close` was emitted (measured in Chromium, Firefox and
  WebKit: the browser lets a page refuse `cancel` twice in a row and forces the third). Escape
  is now a key press the dialog prevents, so no `cancel` is sent. And when the browser does
  close the `<dialog>` itself, the dialog's state follows: `isOpen()` is false and `close` is
  emitted, without `beforeclose`. The defect is also in 0.10.x; the fix is in material 3.0.0.
- **Escape with a menu open inside a default-layer dialog closes the menu only.** It
  closed the dialog as well, under the menu: the dialog's listener ran before the menu's.
- **Chips: a chip destroyed while it has focus hands focus to its neighbour.**
  `chip.destroy()` called directly on a focused chip of a set left focus on the page, so a
  keyboard user lost their place. Focus now moves to the chip that takes its place, or to
  the one before when it was the last, as it does when the set removes a chip.
- **A dialog destroyed right after `open()` no longer locks the page's scroll.** The
  default-layer dialog shows its surface 10 ms after `open()`. `destroy()` in that window left
  the timer running: it then set `overflow: hidden` on the body for a dialog that was gone,
  with nothing left to undo it. `destroy()` now cancels what `open()` and
  `close()` left pending, and removes the dialog's document listeners.
- **Snackbar: a queued snackbar dropped from the queue can be shown again.** One
  waiting behind another and then dropped by a `queueBehavior: 'replace'` snackbar or by
  `clearSnackbars()` kept `state` `"visible"` without ever being shown, and `show()` on it
  did nothing from then on. It is now hidden when dropped. The defect is also in 0.10.x; the
  fix is in material 3.0.0.
- **Date picker: `open()` called from a click outside a docked picker opens it.**
  The same click then reached the picker's outside-click listener and closed it at once. A
  click in the task that called `open()` no longer closes it. The defect is also in 0.10.x;
  the fix is in material 3.0.0.
- **Snackbar: destroying the one on screen lets the next take its turn.**
  `destroy()` on the visible snackbar left the queue waiting for it, so snackbars shown behind
  it stayed queued until some other snackbar was shown. The queue now moves on, after its
  usual gap.
- **Accessibility: scrolling from script honours reduced motion in the chips, the tabs and the
  search.** The chip set's `scrollToChip`, the tabs' scroll buttons and the search's
  arrow keys through the suggestions each asked for a smooth scroll explicitly, which overrides
  the stylesheet, so they glided with the reduced-motion preference on. They now name no
  behaviour: each scroller scrolls smoothly from its stylesheet (`scroll-behavior: smooth`,
  new on the tabs' scroller and the suggestion list), and jumps at once under reduced motion.
  A script of yours that scrolls the tabs' scroller or the suggestion list now scrolls it
  smoothly too.
- **A chip destroyed on its own leaves its chip set.** Calling `destroy()` on a chip, rather than removing it through the set, used to leave that chip in the set. The set could then count it as selected beside another chip, including two selected chips in a single-select set, and the arrow keys stopped on it. The set now drops that chip. Dropping it does not emit `remove` or `change`. Removing a chip through the set is unchanged.
- Checkboxes keep their check icon, and pre-upgrade element styles appear, when one process uses multiple documents.
- A multiline text field reserves its textarea box before it upgrades, so the field and the line beside it no longer jump when the element is defined.
- **Single-select chip sets keep one selected chip.** Adding a chip
  with `selected: true` selects it and deselects the previous chip, including
  initial factory config and `<m-chip selected>` declarations. The last selected
  chip wins; `add.value` reports the resulting selection. Programmatic additions
  emit `add` and no `change`. Selecting a chip through its `setSelected(true)`
  also replaces the previous selection silently. A chip the set has removed or
  destroyed no longer clears that selection: destroying the chip drops the set's
  hook. The public chip factories ignore a caller-supplied `onSelected`.
- **Progress indicators size their canvas when they are created.** A linear canvas is as tall as its track (4dp, 8dp thick, 10dp wavy at the default thickness) and fills its container; a circular one is its token size (40dp, 48dp wavy, or the configured size from 24dp to 240dp). The size comes from those tokens, not from measuring the element, so the canvas no longer reserves the default 300×150 until it upgrades.
- **Sliders, tabs and loading indicators take their first position from configuration.** A slider's track, stops and inset icon are a percentage of the value, so they no longer wait on a measurement that is 0 before layout. A tab's indicator anchors to the active label, or to the tab itself when it is secondary. A loading indicator's canvas is its token size (48dp, or the configured size) when it is created.
- Element upgrade removes leftover direct declarative shadow templates, including when definitions precede parsing; those templates no longer count as label content.
- Elements construct on a server DOM (linkedom) without browser-only APIs.
- Element teardown finishes cleanup after an individual cleanup throws.
- Text field and select placement cancel and reset their shared measurement timer when the
  last pending field is destroyed, allowing the next lifecycle to schedule again.
- Prefilled multiline text fields render in SSR, including inside another custom element.
- `consumer:check` no longer fails on the open split button's screenshot pair. One of the two
  captures sometimes blended the menu's shadow a few levels lighter where it falls on the buttons
  (26 to 29 pixels, either build). The comparison fixture now keeps an open menu on a compositor
  layer of its own, and a pair that differs in pixels only is captured once more before it counts.
- `ssr:check` no longer depends on whether the browser has applied `:hover` at the page origin
  when it captures. The fixture sat there, under a new page's resting pointer, and CI captured a
  button group hovered before the upgrade and not after. The stage now starts 32px down, and both
  passes assert that no control of the fixture is under the pointer.
- SSR parity now requires exact Chromium matches for progress, sliders, tabs and loading
  indicators after the initial-size and placement fixes; their 22 resolved exceptions are removed.
- Element CSS file and export checks run after the CI build, so unit tests pass without `dist/`.
- SSR security reparsing runs in the Chromium CI job while unit tests remain browser-free;
  SSR parity and benchmark tooling load the source renderer and source CSS registry.
- Source SSR reads the element CSS registry without resolving built package exports; source tests register real Sass output without mocking the CSS import.
- **A FAB in a corner keeps that corner in every state (#54).** The state layer's mixin set
  `position: relative` on its host. Written beside the state selector, that is `(0,2,0)`, so
  a corner FAB's `:hover` outranked its corner class's `position: fixed` `(0,1,0)`: computed
  `position` was `fixed` at rest and `relative` while hovered, focused or pressed, which took
  the button out of its corner and into the page's flow. The mixin now writes the declaration
  in `:where()`, which adds no specificity: any other position wins — the corner classes', or
  the position a page gives its own fixed, absolute or sticky host — while a static host still
  gets the position the layer's `::before` needs. The side sheet's close button, which had no
  position of its own, now carries `position: relative`: without it a page rule like
  `button { position: static }` made it static and anchored its state layer and its 48px target
  to the sheet's container. FAB and extended FAB, factory and element, four corners,
  left-to-right and right-to-left, the same at rest, hovered, focused and pressed.
- **A text button with an icon no longer moves when it upgrades.** The pre-upgrade
  stylesheet now reserves the same inline padding as the upgraded button at the
  default size and every explicit size, keeping the button and following content in
  place. It had moved 4 px at the default, `xs` and `s` sizes, and 24, 72 and 104 px
  at `m`, `l` and `xl`, where the layout-shift scores were 0.017, 0.091 and 0.180.
- **The text field's trailing icon button keeps its 48px target centred under `dir="rtl"`.**
  The `touch-target` mixin anchored its `::after` with `inset-inline-start: 50%` and then moved it
  with the physical `translate(-50%, -50%)`. Right-to-left, the logical inset pins the box's right
  edge at the button's centre and the translate then pushes it another 24px left: the 48 x 48 box
  sat with its centre 48px left of the button's centre and its right edge 4px left of the button's
  left edge, so the button's hit area was its own 40px box (plus the engine's one pixel), measured
  by walking `elementFromPoint` out from each edge in headless Chromium. The mixin now anchors with
  physical offsets (`left: 50%`), as the icon button's own rule does, so the physical translate
  centres it in both directions; left-to-right measures the same as before. Only the trailing-icon
  target rule changes in the compiled sheet (2,744 rules before and after, one changed). The
  mixin's only live user is the text field's trailing icon button, which only the factory renders
  (the `<m-text-field>` element has no attribute for the label that makes the icon a button).
- **The side sheet's and the dialog's close buttons reach 48 x 48.** Both were hand-built 40px
  buttons with no expanded target, so a pointer 4px outside an edge — the outer band of the M3
  target — hit nothing, left-to-right and right-to-left alike. Each now carries the icon button's
  own mechanism: a `::after` box 48 x 48 centred on it, so the reachable target is 48 x 48 while
  the button still paints 40 x 40, in place. M3 "Density": "The default target size should be at
  least 48x48 CSS pixels."
- **A multiline text field uses the value it was created with.** `createTextField({ type: 'multiline', value })` wrote that string as a `value` attribute. A textarea does not take its value from that attribute, so `getValue()` was empty, the label stayed down, and a reset restored nothing. The value is now the textarea's default value, which is its text: the field shows it, the label floats, and a reset restores it. A single-line field still uses the `value` attribute. `<m-text-field>` no longer sets the default a second time.
- **An unlabelled switch is its 52 x 48 track box, not the label's row.** With no label the root
  kept the label's 12px gap, so it was 64px wide (12 + the 52px track) and 56px tall: in a 48px
  slot the track ran 16px past the end and the checked 40px state layer 20px past it. The gap
  belongs between a label and the track, and with no label the root is now the track's width and
  48px tall with the 32px track centred. M3 "Switch" -> Specs -> Measurements gives the track
  32x52dp and "Target: Size 48dp", and no height for a label row; its Accessibility section:
  "Don't apply density to switches by default — this lowers their targets below our best
  practice of 48x48 CSS pixels." So the unlabelled row is 48 tall, and a labelled switch keeps
  its 56px row, unchanged. A switch with supporting text and no label is not unlabelled: its
  helper stands where the label would, keeping the 12px gap and the 56px row. A label made only
  of spaces is not empty, so the factory still treats `label: " "` as a labelled switch (the
  element trims its text, so this is the factory only). Factory and element, left-to-right and
  right-to-left. Before upgrade,
  write the tag with nothing between its tags: a whitespace-only text node (a space, a line
  break) is not `:empty`, so such a host keeps the labelled layout although the element then
  builds no label.
- **A radio row grows with a wrapping label, and the circle stays centred on the label block.** The row was a fixed 48px, so a three-line label painted 12px above and below it, and two adjacent wrapping labels overlapped. The row is now at least 48px (`min-height`) with 4px of vertical padding, so it grows with the text and a one-line row stays 48px (circle 14px from the top and 10px from the inline start, text 12px from the top, 8px gap). The circle stays centred on the label block, as a labelled checkbox's box is. A horizontal group keeps `align-items: flex-start` and sets no `align-self`: options on one line share the start edge, and the next line starts after the tallest row. The pre-upgrade `<m-radio>` reserves the same minimum (`min-height: 48px`); a short label stays 48px.
- **An unlabelled radio is centred in its 48px target.** The factory always appends `.mtrl-radios__text`, and an empty label still took the 8px inline-start margin, so the 40px control sat flush at the start: the 20px circle's centre was at 20 rather than 24 (inset 10/18) and the state layer's inset was 0/8. An empty text span now takes no space. The row would then be 40px wide, so the unlabelled row sets `min-width: 48px` and centres the control. The circle's inset is 14/14 and the state layer's inset is 4/4, in both directions. A label made only of spaces is not empty, so the factory still treats `label: " "` as a labelled option (the element trims its text, so this is the factory only). Material 3 radio button, Specs, Measurements: icon size 20dp, state layer size 40dp, target size 48dp.
- **An unlabelled checkbox centres its box in its 48px target, state layer inside.** The 18px
  box sat flush at the inline-start (start inset 0, end inset 30), so the 40px state layer
  (`::before`, centred on the box) spanned −11 to 29 — 11px outside the target — and the
  focus ring reached 16px before the root's edge. Factory and element, left-to-right and
  right-to-left. With no label the root is its own target, so the box now keeps 15px on both
  sides (M3 "Icon alignment Center-aligned", "Target size 48dp") and the state layer
  ("State-layer size 40dp") lies 4px inside the root on all sides. A labelled checkbox, whose
  root hugs box, gap and label, is unchanged. Before upgrade, write the tag with nothing between
  its tags: a whitespace-only text node (a space, a line break) is not `:empty`, so such a host
  keeps the labelled layout although the element then builds no label.
- **An `<m-icon-button>`'s icon keeps its size token.** The element's inner `<button>` kept Chrome's
  default padding, `1px 6px`, because the page reset's `button { padding: 0 }` is not in the shadow
  root's adopted stylesheets, while the factory, which the page's global stylesheet does reach,
  computes `0px`. Where the container left no room for icon and padding, the icon, a shrinkable flex
  item, was drawn under its token: outlined xs narrow 14 against 20, outlined s narrow 18 against 24,
  filled, tonal and standard xs narrow 16 against 20 and their s narrow 20 against 24, outlined xs
  default width 18 against 20. The component stylesheet the element adopts now repeats the reset.
- The package no longer contains a second copy of the README and licence under `dist/`.
- **Select: the menu, measured against the field in every layer.** Three defects from a
  measurement of the select, in the factory's default layer (the menu inside the select's
  element), with `layer: "top"`, and in `<m-select>`:
  - **Right to left, the selected option's check mark was drawn over its text.** It stayed at
    the item's right, where right-to-left text begins: 18px of overlap. It is at the item's
    end in both directions. The same holds for a selected item of any menu.
  - **The menu is its field's width in both layers.** In the default layer it kept a menu's
    280px maximum, so under a 400px field it was 280px wide and stopped 120px short; in the
    top layer it was 400px. The rule is one: the menu is as wide as its field (Compose's
    exposed dropdown matches its anchor's width), and never under the 112px the M3 site gives
    a menu as its minimum.
  - **The selected option has one look, the M3 token's:** secondary-container with
    on-secondary-container text (`md.comp.menu.list-item.selected.container.color` and
    `.label-text.color`). In the top layer, and so in `<m-select>`, it was the primary colour
    at 12% with primary text.
- **A button's asymmetric icon padding mirrors in right-to-left.** A size `s` button with a leading icon, and a text button at `xs` or `s` with a leading icon, keep 12px before the icon and 16px after the label in both directions. Under `dir="rtl"` those insets had stayed physical, so the start side was 16px and the end side 12px. The insets are logical and follow the direction the icon already follows, including into a shadow root whose `dir` ancestor is outside it.
- **`<m-text-field>` in a right-to-left page is mirrored.** A `dir="rtl"` on an
  ancestor is outside the element's shadow root, where the stylesheet's `[dir]` selectors do
  not reach, and the class that stands in for it was set for the outlined variant only: a
  filled `<m-text-field>` kept its left-to-right layout (label, icons, prefix and suffix on
  the wrong side, the text's padding unswapped), and an outlined one mirrored its label and
  its outline's corners only. A field now takes the `mtrl-text-field--rtl` class from its
  computed direction in both variants, and the stylesheet mirrors on that class or on an
  ancestor's `dir`. The same holds for a text field built by the factory inside a shadow
  root of your own. In the light DOM a plain filled field is still mirrored by the
  stylesheet alone, with no style read: it reads its direction only inside a shadow root,
  once, in the task that created it. **A plain filled field that is attached to a shadow
  root in a later task than the one that created it, or whose host is not yet connected
  when that task ends, is not mirrored until you call `updatePositions()`.** A direction
  changed afterwards is likewise picked up only by the field's next placement
  (`updatePositions()`, or a setter that places), as it was for the outlined variant; the
  field does not watch for either. Also fixed, in the light DOM too: **right to left, a
  field with both a leading and a trailing icon** padded its text 16px on the leading icon's
  side, under the icon; it is 52px on both.
- `preupgrade:check` fails a row when a sibling moves more than 0.5px on either axis,
  regardless of its layout-shift score. Known movements name the sibling, axis and signed
  measured value with a 0.5px tolerance; other movements in that row still fail. Filtered
  runs enforce the same checks, and a disappeared defect requires removing its exception.
  Consumer-typography switch cases also reject host movement or resizing over 0.5px.

## [3.0.0-next.1] - 2026-10-03

The second prerelease of 3.0.0, on the npm `next` tag (`npm install material@next`). Its full
entries are below; this is what changed since `3.0.0-next.0`.

**Breaking since next.0**

- `material/core/<area>` is an explicit list: `material/core` and its seven areas (`canvas`,
  `compose`, `dom`, `shapes`, `state`, `theme`, `utils`). `material/core/compose/features` no
  longer resolves: import the same names from `material/core/compose`.
- `ProgressComponent` no longer has `canvas`, `resize`, `track`, `indicator` and `buffer`
  (TS2339). For the canvas: `progress.element.querySelector('canvas')`.

**Layout changes since next.0: check your pages**

- A select made with `createSelect()` is 280px wide unless you size it; it filled its
  container. To keep that: `.mtrl-select { width: 100%; }`.
- A select's menu is as wide as its field in both layers (it stopped at 280px in the default
  layer).
- A chip with a remove or trailing button is at least 88px wide, its label at least 42px
  ("OK": 64.5 → 88px).
- A labelled horizontal slider is 4px taller (72 → 76px at XS and S, 76 → 80 at M, 92 → 96
  at L, 132 → 136 at XL); its label is 16px on a 24px line (was 18px).
- An unlabelled switch is 52 x 48 (was 64 x 56).
- An unlabelled checkbox's box is centred in its 48px target (15px on each side; it sat at
  the start). An unlabelled radio is centred the same way.
- A radio row grows with a wrapping label (it was a fixed 48px, and the text overflowed it);
  a one-line row stays 48px.
- An extra-small button has 4px between its icon and its label (was 8px).
- Right to left: a small button's icon padding, the text field's trailing icon button's
  target, a selected menu item's check mark and `<m-text-field>` are mirrored.

**Also since next.0**

- Every `material/components/<name>` entry exports its factory as the default export and by
  its name.
- The element authoring API (`defineElement`, `ElementSpec`, `registerStyles`, `hasStyles`,
  `SHADOW_BASE_STYLES`) is experimental: outside semantic versioning in 3.x.
- `tab.badge` may be `undefined` until the badge is shown; the slider's `components` object is
  internal.
- The side sheet's and the dialog's close buttons reach a 48 x 48 target; an
  `<m-icon-button>`'s icon keeps its size; a multiline text field uses the value it was
  created with; a select's selected option has one look in both layers; the package no
  longer carries a second README and licence under `dist/`.

### Migrating from 0.10.x

- **`material/core/<area>` only.** A path under an area no longer resolves:
  `mtrl/core/compose/features` becomes `material/core/compose`, which exports the same names
  (`withLifecycle` among them).
- **A select made with `createSelect()` no longer fills its container.** Unsized, it is
  280px wide, as a text field is; it was as wide as what held it. Nothing warns: a form
  whose selects spanned their column now shows them 280px wide. Search for `createSelect(`
  and give each select that should fill its container a width
  (`.mtrl-select { width: 100%; }`).

### Changed (breaking)

- **`material/core/<area>` is an explicit list: seven areas, and no path under them.**
  The export map listed `./core/*`, and a `*` in an exports pattern crosses slashes: besides
  the areas it resolved a folder inside one, `material/core/compose/features`, which the
  README's "Building your own components" imported `withLifecycle()` from (in 0.10.x too).
  The map now names `material/core` and its seven areas: `material/core/canvas`, `/compose`,
  `/dom`, `/shapes`, `/state`, `/theme` and `/utils`. Any other path under `material/core`
  throws `ERR_PACKAGE_PATH_NOT_EXPORTED`, and TypeScript reports the import (TS2307).
  Migration:

  | 0.10 | 3.0 |
  |---|---|
  | `import { withLifecycle } from 'mtrl/core/compose/features'` (and any other name from that path) | `import { withLifecycle } from 'material/core/compose'`: the same name, the same function |

  Every name `material/core/compose/features` exported is an export of
  `material/core/compose`, except `withBadge` and the types `BadgeComponent` and
  `BadgeConfig` of that feature, which no document named: they are internal; for a badge,
  use `createBadge` from `material`. `LabelManager`, the type of `LabelComponent`'s `label`,
  was only in the nested path and is now exported from `material/core/compose`.
- **Progress: `canvas`, `resize`, `track`, `indicator` and `buffer` are no longer on
  `ProgressComponent`.** They named how the indicator is drawn (one canvas; `track`,
  `indicator` and `buffer` were that same canvas under the names of an older SVG), which
  tied the public type to one way of drawing it. The objects are unchanged at run time;
  the type no longer promises them, and how the indicator is drawn may change in a later
  release. Reading `progress.canvas` in TypeScript is now an error (TS2339). Migration:
  for the canvas, `progress.element.querySelector('canvas')`; nothing replaces `resize()`,
  as the component observes its own size; `setBuffer()` and `getBuffer()`, the buffer's
  value, are unchanged.

### Added

- **Every `material/components/<name>` entry exports its factory both ways:** as the default
  export and by its name (`import createButton from 'material/components/button'` and
  `import { createButton } from 'material/components/button'` are the same function, and the
  same one the root exports). 21 entries had only the default and gain the name; `chips` and
  `divider` had only the name and gain the default. Nothing is removed.

### Changed

- **An `<m-text-field type="hidden">` takes no space, before upgrade or after.** The upgraded
  hidden field was an inline-block host taking a line box, with its `display: none` input inside;
  it is now not rendered at all, as an element with the `hidden` attribute is not. Its value still
  submits with its form and still reads from `value`. Every other type is unchanged.

- **An upgraded `<m-switch>` is shorter under a tall line height than in the 3.0.0 prereleases.**
  At a page's `font-size: 24px; line-height: 2` the upgraded switch is 52 × 56 → 52 × 48
  unlabelled, and 65 → 56 tall with supporting text, so in a flex row centred on it the text
  beside rises 4–4.5 px and what follows 8–9 px. At the default type nothing moves. Text beside
  an unlabelled `<m-switch>` no longer moves when the element upgrades. Its pre-upgrade
  baseline now matches the control's center; a supporting-text-only switch uses its text
  baseline. The upgraded switch host uses the control's box directly, so 12px or 24px
  surrounding text with line-height 1 or 2 cannot add an extra host line box. Inline and
  baseline/center flex layouts are checked in both text directions.
- **A list row takes the expressive shape.** A row is 4 px at rest, 16 px on the list's outer corners, 12 px hovered, and 16 px focused, pressed or selected. With the default colours nothing changes at rest on screen: the row and the list are both the surface colour. Hover, focus and press look different, and rows given their own background show the corners. Set `--mtrl-list-item-shape`, `--mtrl-list-item-shape-outer`, `--mtrl-list-item-shape-hover` and `--mtrl-list-item-shape-active` to `0` on the list, on any ancestor, or on the `<m-list>` element for square rows. M3 Lists specs: "Unselected corner radius: 4dp inner, 16dp outer" and "Selected corner radius: 16dp".
- **The list's container is rounded, 16 px, by the same property as the rows' outer corners** (`--mtrl-list-item-shape-outer`). It is visible at rest on a list placed over a background that is not the surface colour. Set `--mtrl-list-item-shape-outer` to `0` on the list, on any ancestor, or on the `<m-list>` element to square the container and the rows' outer corners. M3 Lists specs, read 2026-10-03 (https://m3.material.io/components/lists/specs): "An expressive list has a segmented style and round corners". That page gives the item's corners and no value for the container.
- **The package's README on npm is a short one.** `npm-readme.md` is packed as the package's
  `README.md` (install, one example, the component list, and links to md3.io); the full
  README stays on GitHub. Nothing in the API changes.
- **The slider's label takes the Body Large role, and a labelled horizontal slider is 4px
  taller.** The label on a slider is this library's — the specification puts no label
  on a slider — so the form controls' label role decides, as it does for the checkbox, radio
  and switch labels: the label's text is now 16px on a 24px line (was 18px on an inherited 20px
  line). A horizontal slider with a label is 4px taller: 72 → 76px at XS and S, 76 → 80 at M,
  92 → 96 at L, 132 → 136 at XL; a vertical slider's height is unchanged. A layout that
  reserved the old height gains 4px per labelled slider.
- **The element authoring API is experimental.** `defineElement`, `ElementSpec`,
  `registerStyles`, `hasStyles` and `SHADOW_BASE_STYLES` (from `material/elements`), the API
  for writing custom elements of your own on material's machinery, are tagged
  `@experimental` in their TSDoc and are outside semantic versioning in 3.x: they may change
  in a minor release. Nothing about them changes in this release. The elements material
  defines (`<m-button>`, `<m-text-field>` and the rest), their attributes, properties and
  events, and the `define…()` functions are covered by semantic versioning as before. If
  you build your own elements on this API, pin the minor version (`~3.0.0`).
- **Slider: the `components` bag is internal.** The slider's controller reads an older
  `components` object as a fallback for its elements; nothing in the library fills it, the
  public `SliderComponent` never had it, and it is now marked internal and outside the
  public contract: it may go in any release. Use the slider's own API (`setValue()`,
  `getValue()` and the rest of `SliderComponent`) and `slider.element`.
- **Tabs: `tab.badge` may be `undefined` until the badge is shown.** The type always allowed
  it (`badge?: BadgeComponent`); it is now the documented contract, on `tab.badge` and on
  `getBadgeComponent()`: a tab creates its badge no later than when it shows it, so a later
  release can create it only then. Nothing changes at run time in this release: the badge
  still exists from the first `setBadge()`, or from creation with the `badge` option. Use
  `setBadge()`, `getBadge()`, `showBadge()` and `hideBadge()`, which work whether the badge
  exists yet or not, and check `tab.badge` for `undefined` before reading it.
- **A short chip with a secondary action is wider, by the specification.** Material 3, Chips:
  "Secondary actions (such as a trailing icon button for Remove) must have a 48x48dp
  interaction target that doesn't interfere with the chip's primary action (such as Edit or
  Drag). To achieve this, apply a minimum width of 88dp to the chip, or 42dp to the label
  text." A chip with a remove or trailing button is therefore at least 88px wide, its label
  at least 42px: the last 48px of the chip are the secondary action's target, by the
  specification, and the chip's own action owns the rest, at least 40px. An input chip
  labelled "Label" is 88px (was 80.05) and one labelled "OK" 88px (was 64.5); a filter chip,
  whose action starts 16px in, measures 92px (was 84.05 for "Label" and 68.5 for "OK"). A
  chip whose label already filled the 88px floor is unchanged.
- **An extra-small button's space between its icon and its label is 4px.** It was 8px. Material 3's token `md.comp.button.xsmall.icon-label-space` is 4, and Compose's `ButtonDefaults.ExtraSmallIconSpacing` is 4.
- **An unsized select is 280px wide, as an unsized text field is.** `createSelect()` made a
  select that took its container's whole width (200px in a 200px container, 400px in a
  400px one), where the text field, on both paths, and `<m-select>` are 280px whatever holds
  them. The factory's select now sizes as they do. Migration: to keep a select filling its
  container, give it the width: `select.element.style.width = '100%'` or the rule
  `.mtrl-select { width: 100%; }`; for the element, `m-select { width: 100%; }`. There is
  no option for it.

### Fixed

- **A FAB in a corner keeps that corner in every state (#54).** The state layer's mixin set
  `position: relative` on its host. Written beside the state selector, that is `(0,2,0)`, so
  a corner FAB's `:hover` outranked its corner class's `position: fixed` `(0,1,0)`: computed
  `position` was `fixed` at rest and `relative` while hovered, focused or pressed, which took
  the button out of its corner and into the page's flow. The mixin now writes the declaration
  in `:where()`, which adds no specificity: any other position wins — the corner classes', or
  the position a page gives its own fixed, absolute or sticky host — while a static host still
  gets the position the layer's `::before` needs. The side sheet's close button, which had no
  position of its own, now carries `position: relative`: without it a page rule like
  `button { position: static }` made it static and anchored its state layer and its 48px target
  to the sheet's container. FAB and extended FAB, factory and element, four corners,
  left-to-right and right-to-left, the same at rest, hovered, focused and pressed.
- **A text button with an icon no longer moves when it upgrades.** The pre-upgrade
  stylesheet now reserves the same inline padding as the upgraded button at the
  default size and every explicit size, keeping the button and following content in
  place. It had moved 4 px at the default, `xs` and `s` sizes, and 24, 72 and 104 px
  at `m`, `l` and `xl`, where the layout-shift scores were 0.017, 0.091 and 0.180.
- **The text field's trailing icon button keeps its 48px target centred under `dir="rtl"`.**
  The `touch-target` mixin anchored its `::after` with `inset-inline-start: 50%` and then moved it
  with the physical `translate(-50%, -50%)`. Right-to-left, the logical inset pins the box's right
  edge at the button's centre and the translate then pushes it another 24px left: the 48 x 48 box
  sat with its centre 48px left of the button's centre and its right edge 4px left of the button's
  left edge, so the button's hit area was its own 40px box (plus the engine's one pixel), measured
  by walking `elementFromPoint` out from each edge in headless Chromium. The mixin now anchors with
  physical offsets (`left: 50%`), as the icon button's own rule does, so the physical translate
  centres it in both directions; left-to-right measures the same as before. Only the trailing-icon
  target rule changes in the compiled sheet (2,744 rules before and after, one changed). The
  mixin's only live user is the text field's trailing icon button, which only the factory renders
  (the `<m-text-field>` element has no attribute for the label that makes the icon a button).
- **The side sheet's and the dialog's close buttons reach 48 x 48.** Both were hand-built 40px
  buttons with no expanded target, so a pointer 4px outside an edge — the outer band of the M3
  target — hit nothing, left-to-right and right-to-left alike. Each now carries the icon button's
  own mechanism: a `::after` box 48 x 48 centred on it, so the reachable target is 48 x 48 while
  the button still paints 40 x 40, in place. M3 "Density": "The default target size should be at
  least 48x48 CSS pixels."
- **A multiline text field uses the value it was created with.** `createTextField({ type: 'multiline', value })` wrote that string as a `value` attribute. A textarea does not take its value from that attribute, so `getValue()` was empty, the label stayed down, and a reset restored nothing. The value is now the textarea's default value, which is its text: the field shows it, the label floats, and a reset restores it. A single-line field still uses the `value` attribute. `<m-text-field>` no longer sets the default a second time.
- **An unlabelled switch is its 52 x 48 track box, not the label's row.** With no label the root
  kept the label's 12px gap, so it was 64px wide (12 + the 52px track) and 56px tall: in a 48px
  slot the track ran 16px past the end and the checked 40px state layer 20px past it. The gap
  belongs between a label and the track, and with no label the root is now the track's width and
  48px tall with the 32px track centred. M3 "Switch" -> Specs -> Measurements gives the track
  32x52dp and "Target: Size 48dp", and no height for a label row; its Accessibility section:
  "Don't apply density to switches by default — this lowers their targets below our best
  practice of 48x48 CSS pixels." So the unlabelled row is 48 tall, and a labelled switch keeps
  its 56px row, unchanged. A switch with supporting text and no label is not unlabelled: its
  helper stands where the label would, keeping the 12px gap and the 56px row. A label made only
  of spaces is not empty, so the factory still treats `label: " "` as a labelled switch (the
  element trims its text, so this is the factory only). Factory and element, left-to-right and
  right-to-left. Before upgrade,
  write the tag with nothing between its tags: a whitespace-only text node (a space, a line
  break) is not `:empty`, so such a host keeps the labelled layout although the element then
  builds no label.
- **A radio row grows with a wrapping label, and the circle stays centred on the label block.** The row was a fixed 48px, so a three-line label painted 12px above and below it, and two adjacent wrapping labels overlapped. The row is now at least 48px (`min-height`) with 4px of vertical padding, so it grows with the text and a one-line row stays 48px (circle 14px from the top and 10px from the inline start, text 12px from the top, 8px gap). The circle stays centred on the label block, as a labelled checkbox's box is. A horizontal group keeps `align-items: flex-start` and sets no `align-self`: options on one line share the start edge, and the next line starts after the tallest row. The pre-upgrade `<m-radio>` reserves the same minimum (`min-height: 48px`); a short label stays 48px.
- **An unlabelled radio is centred in its 48px target.** The factory always appends `.mtrl-radios__text`, and an empty label still took the 8px inline-start margin, so the 40px control sat flush at the start: the 20px circle's centre was at 20 rather than 24 (inset 10/18) and the state layer's inset was 0/8. An empty text span now takes no space. The row would then be 40px wide, so the unlabelled row sets `min-width: 48px` and centres the control. The circle's inset is 14/14 and the state layer's inset is 4/4, in both directions. A label made only of spaces is not empty, so the factory still treats `label: " "` as a labelled option (the element trims its text, so this is the factory only). Material 3 radio button, Specs, Measurements: icon size 20dp, state layer size 40dp, target size 48dp.
- **An unlabelled checkbox centres its box in its 48px target, state layer inside.** The 18px
  box sat flush at the inline-start (start inset 0, end inset 30), so the 40px state layer
  (`::before`, centred on the box) spanned −11 to 29 — 11px outside the target — and the
  focus ring reached 16px before the root's edge. Factory and element, left-to-right and
  right-to-left. With no label the root is its own target, so the box now keeps 15px on both
  sides (M3 "Icon alignment Center-aligned", "Target size 48dp") and the state layer
  ("State-layer size 40dp") lies 4px inside the root on all sides. A labelled checkbox, whose
  root hugs box, gap and label, is unchanged. Before upgrade, write the tag with nothing between
  its tags: a whitespace-only text node (a space, a line break) is not `:empty`, so such a host
  keeps the labelled layout although the element then builds no label.
- **An `<m-icon-button>`'s icon keeps its size token.** The element's inner `<button>` kept Chrome's
  default padding, `1px 6px`, because the page reset's `button { padding: 0 }` is not in the shadow
  root's adopted stylesheets, while the factory, which the page's global stylesheet does reach,
  computes `0px`. Where the container left no room for icon and padding, the icon, a shrinkable flex
  item, was drawn under its token: outlined xs narrow 14 against 20, outlined s narrow 18 against 24,
  filled, tonal and standard xs narrow 16 against 20 and their s narrow 20 against 24, outlined xs
  default width 18 against 20. The component stylesheet the element adopts now repeats the reset.
- The package no longer contains a second copy of the README and licence under `dist/`.
- **Select: the menu, measured against the field in every layer.** Three defects from a
  measurement of the select, in the factory's default layer (the menu inside the select's
  element), with `layer: "top"`, and in `<m-select>`:
  - **Right to left, the selected option's check mark was drawn over its text.** It stayed at
    the item's right, where right-to-left text begins: 18px of overlap. It is at the item's
    end in both directions. The same holds for a selected item of any menu.
  - **The menu is its field's width in both layers.** In the default layer it kept a menu's
    280px maximum, so under a 400px field it was 280px wide and stopped 120px short; in the
    top layer it was 400px. The rule is one: the menu is as wide as its field (Compose's
    exposed dropdown matches its anchor's width), and never under the 112px the M3 site gives
    a menu as its minimum.
  - **The selected option has one look, the M3 token's:** secondary-container with
    on-secondary-container text (`md.comp.menu.list-item.selected.container.color` and
    `.label-text.color`). In the top layer, and so in `<m-select>`, it was the primary colour
    at 12% with primary text.
- **A button's asymmetric icon padding mirrors in right-to-left.** A size `s` button with a leading icon, and a text button at `xs` or `s` with a leading icon, keep 12px before the icon and 16px after the label in both directions. Under `dir="rtl"` those insets had stayed physical, so the start side was 16px and the end side 12px. The insets are logical and follow the direction the icon already follows, including into a shadow root whose `dir` ancestor is outside it.
- **`<m-text-field>` in a right-to-left page is mirrored.** A `dir="rtl"` on an
  ancestor is outside the element's shadow root, where the stylesheet's `[dir]` selectors do
  not reach, and the class that stands in for it was set for the outlined variant only: a
  filled `<m-text-field>` kept its left-to-right layout (label, icons, prefix and suffix on
  the wrong side, the text's padding unswapped), and an outlined one mirrored its label and
  its outline's corners only. A field now takes the `mtrl-text-field--rtl` class from its
  computed direction in both variants, and the stylesheet mirrors on that class or on an
  ancestor's `dir`. The same holds for a text field built by the factory inside a shadow
  root of your own. In the light DOM a plain filled field is still mirrored by the
  stylesheet alone, with no style read: it reads its direction only inside a shadow root,
  once, in the task that created it. **A plain filled field that is attached to a shadow
  root in a later task than the one that created it, or whose host is not yet connected
  when that task ends, is not mirrored until you call `updatePositions()`.** A direction
  changed afterwards is likewise picked up only by the field's next placement
  (`updatePositions()`, or a setter that places), as it was for the outlined variant; the
  field does not watch for either. Also fixed, in the light DOM too: **right to left, a
  field with both a leading and a trailing icon** padded its text 16px on the leading icon's
  side, under the icon; it is 52px on both.
- `preupgrade:check` fails a row when a sibling moves more than 0.5px on either axis,
  regardless of its layout-shift score. Known movements name the sibling, axis and signed
  measured value with a 0.5px tolerance; other movements in that row still fail. Filtered
  runs enforce the same checks, and a disappeared defect requires removing its exception.
  Consumer-typography switch cases also reject host movement or resizing over 0.5px.

### Security

- **A password or hidden field's value is no longer painted before it upgrades (#53).**
  `material` 3.0.0-next.0 and `mtrl` 0.10.0 to 0.10.7 show a password or a hidden field's value in
  clear text before the element upgrades; upgrading fixes it.

## [3.0.0-next.0] - 2026-10-02

The first prerelease of 3.0.0, on the npm `next` tag (`npm install material@next`).
`npm install material` gives `material` 1.0.4, the older 1.x library that lived under this
name (also the `legacy` tag), until 3.0.0 is released. Published without notes: its changes
are described under Unreleased.

## [0.10.6] - 2026-10-02

The release that announces 1.0.0. Everything decided for 1.0.0 as of this release that 0.10.x
had not yet marked is now told in the code, as `@deprecated` or as an "In 1.0 …" note in the
TSDoc, so your editor shows each one before you move to 1.0.0. Later decisions will be
announced in a further 0.10.x release before 1.0.0: upgrade to the latest 0.10.x first. None
of those notes changes anything at run time. Also three fixes: reduced motion inside the
elements (an accessibility fix), the button group's press, and the tooltip's placement.

### Deprecated

Comments only: nothing changes at run time. Each is removed or changed in 1.0.0.

- **`select.textfield`: 1.0 renames it `textField` and keeps no alias.** This corrects 0.10.5's
  note, which said `textfield` "remains as an alias through 1.x": in 1.0 `select.textfield` is
  `undefined`. 0.10.x has no `textField`, so rename it when you upgrade, as with
  `SELECT_CLASSES.TEXTFIELD` (#439).
- **The icon button's DOM `toggle` event** is removed in 1.0: listen to `change`, which the
  factory's button and `<m-icon-button>` have emitted since 0.10.0 (#270). The deprecation,
  until now only in 0.10.0's notes, is on the `toggle` option and on the element's event.
- **`RADIO_DEFAULTS.VARIANT`, `.LABEL_POSITION` and `.SIZE`** (`mtrl/components/radios/constants`):
  the radios have no such options, and nothing reads the keys. `DIRECTION` stays.
- **Told in the TSDoc, for 1.0:** `emit` on the card and the tabs accepts only the component's
  own events; the radio factory's `change` reports `null`, not `""`, when nothing is selected;
  `withInput`'s `change` reports the checked boolean as `value`, with the input's string value
  as `valueAttribute`.
- **`select.menu` and `splitButton.menu`** (the inner menu component) are removed in 1.0. Use
  the component's own methods and events: on the select `open()`, `close()`, `isOpen()`,
  `getOptions()`, `setOptions()` and `open`, `close`, `change`; on the split button `expand()`,
  `collapse()`, `isExpanded()` and `expand`, `collapse`, `select` (#468).
- **Told in the TSDoc, for 1.0, values and payloads:**
  - the radio factory's `getValue()` returns `null` when nothing is selected, and `setValue`
    accepts `null` to clear;
  - `withInput`'s `getValue()` and `setValue()` work on the checked boolean, the string is
    `getValueAttribute()` / `setValueAttribute()`, and `setValue` emits no `value` event;
  - the carousel's `change` carries the index as `value`, and `index` is gone.
- **Told in the TSDoc, for 1.0, the `on*` options that become their event's listener:** each
  receives what a listener passed to `on(event)` receives.
  - Time picker `onConfirm`: `{ value }`, not the time string.
  - Search `onSubmit` and `onInput`: the `SearchEvent` (the query is `event.value`), not the
    string. `onClear`: the `SearchEvent`. `onSuggestionSelect`: the `SearchEvent` (the
    suggestion is `event.suggestion`). `onExpand` and `onCollapse`: the event's object.
  - Navigation rail `onExpand` and `onCollapse`: `{ expanded: true }` and `{ expanded: false }`.
  - A chip's `onChange`: one object, `{ selected, chip, value }`, not `(selected, chip)`. A
    chip's `onClick`: `{ event, originalEvent, element }`, not the chip. The chip set's
    `onChange`: one object, `{ value, selected, changed }`, and it also hears
    `selectByValue(values, true)`.
- **Told in the TSDoc, for 1.0, the button group's `on` map** (`click`, `focus`, `blur`,
  `change`): on 0.10.x it is accepted and never called, so subscribe with
  `on(event, handler)` on the group. In 1.0 those handlers run, with the listener's argument.

### Fixed

- **Accessibility: reduced motion is honoured inside the elements (#471).** With the system's
  reduced-motion preference on, mtrl limits transitions to fades and ends animations at once,
  from a rule in the page's stylesheet. That rule did not reach an element's shadow root, so
  inside `<m-button>`, `<m-button-group>`, `<m-icon-button>`, `<m-fab>`, `<m-extended-fab>`,
  `<m-card>`, `<m-chips>`, `<m-tabs>`, `<m-slider>`, `<m-radios>`, `<m-tooltip>` and `<m-badge>`
  movement ran as if the preference were off (the button's corner morph, the button group's
  width and corner springs), and in the other elements only the parts their own stylesheet
  names were reduced. Every element's shadow root now carries the same rule. The ripple and
  the motion driven from script (progress, loading indicator, carousel, date picker, FAB menu)
  already honoured the preference, and so did the factories outside a shadow root.
- **Button group (#469):** Pressing a button in a standard group briefly showed an ellipsis
  on a neighbour's label. The neighbour's width and padding now ease together, and the width
  returns to the label's own size when the press ends. In a right-to-left page the
  neighbour's padding now gives way on the side facing the pressed button; it was the
  opposite side.
- **Tooltip placement (#455):** With motion enabled, a tooltip could settle 5% of its width off
  centre while animating in and be squeezed at the viewport edge. Placement now uses its full
  layout size; the first placement under reduced motion is unchanged.

## [0.10.5] - 2026-10-02

Preparing for 1.0.0, continued: every exported identifier writes "text field" as two words
(`createTextField`, `TextFieldConfig`, …), beside the old names, which are deprecated with the
other names and members 1.0.0 removes. Also contrast levels on every theme, opt-in wheel
scrolling on the carousel, and the text field's required asterisk, announced errors and trailing
icon button.

### Added

- **Canonical names (#400):** `createTextField`, `TextFieldConfig` and `TextFieldComponent` (M3
  writes "text field" as two words), `CardConfig`, `TopAppBarComponent` and
  `BottomAppBarComponent`, from `mtrl` and from each component's subpath. They are the same
  factory and types as the old names. `createTopAppBar` now returns the one public `TopAppBar`
  declaration (`top-app-bar.ts` had a second); assignability is unchanged.
- **"Text field" in two words everywhere in the API (#407):** `TextFieldDensity`,
  `TextFieldEvents`, `TextFieldValuePayload`, `TextFieldFocusPayload` and
  `TextFieldTrailingPayload` (`mtrl/components/textfield`); `TEXT_FIELD_VARIANTS`, `_STATES`,
  `_TYPES`, `_EVENTS`, `_DENSITY`, `_DEFAULTS` and `_CLASSES`
  (`mtrl/components/textfield/constants`); `textFieldElement`, `defineTextField`,
  `TextFieldSpec`, `TextFieldElement` and `TextFieldElementComponent` (`mtrl/elements`); and the
  `TextField` component in `mtrl/react`, `mtrl/solid` and `mtrl/svelte`, `MTextField` in
  `mtrl/vue`. Each is the same binding as the old spelling. Every exported identifier is two
  words; string values are unchanged: the `<m-textfield>` tag, CSS classes, event strings and
  the constants' values, as are folders.
- **API gaps from the 1.0 audit (#393).**
  - `isDisabled()` on every component that can be disabled and lacked it: button, icon button,
    FAB, extended FAB, checkbox, switch, text field, select, radios, button group and a tab.
  - Exported beside their factories: `ButtonEvents` (`mtrl/components/button`), `MenuEvents`,
    `SelectEvents`, the button group's `ButtonGroupKind`, `ButtonGroupSelection` and
    `ButtonGroupChangeEvent`, and `createTab` from `mtrl/components/tabs`.
  - Event maps that now declare what is already emitted: a toggle button's `change`
    (`{ selected }`), the card's `expandedChanged` and the list's `keydown`. The list's
    `scroll` is typed as the forwarded payload; its `component` field, never sent, is optional
    and deprecated (1.0 removes it).
  - The `mtrl/components/<name>/constants` subpaths' exports are pinned beside the indexes
    (`bun run component-exports:check`).
- **Contrast on every theme (#366).** `data-theme-contrast="standard"`, `"medium"`
  and `"high"` select M3 contrast levels in light and dark. Put the attribute on the
  same element as `data-theme`, including each nested theme. With no contrast attribute,
  `prefers-contrast: more` selects high on every themed element independently; explicit
  `standard` opts out on that element. A nested theme does not inherit an ancestor's
  contrast setting or opt-out. The unthemed root follows the OS color scheme and
  `.dark-theme` at every contrast level, ignoring `data-theme-mode`.
  Hand-authored medium and high palettes use each theme's documented seed, falling back
  to its light primary, and preserve the light secondary and tertiary hues and chroma.
  M3 supplies the contrast tones; neutral palettes come from the seed. Generated headers
  name all three inputs, and browser checks share the generator's input selection.
  Hand-authored standard colors and success, warning and info roles stay unchanged.
  The `highcontrast` theme is a theme in its own right and supports all three contrast settings.

- **Carousel: opt-in mouse wheel scrolling (#361).** Set `wheel: true`, call
  `setWheel(true)`, or add `<m-carousel wheel>` (also toggleable after creation).
  Horizontal layouts accumulate wheel momentum and preserve glide velocity to the snap
  point at or beyond that distance, at least one item per notch. Targets advance
  through whole items; 120 ms of quiet or a reversal starts a new gesture. Edges let
  the page scroll, horizontal trackpad gestures and zoom stay native, and reduced
  motion jumps straight to the target. Pointer, touch and keyboard input interrupt the
  glide; CSS snap resumes at rest. Full-screen carousels keep native vertical scrolling.

- **Every release gets its GitHub Release.** The release workflow published to npm only, so
  GitHub showed 0.9.8 as the latest release. Once npm has the version, it now creates the
  release for the tag from the version's CHANGELOG section, with links to npm, md3.io and this
  file; a pre-release (`-next.N`) is marked one and never becomes Latest. 0.10.0 to 0.10.4 were
  created by hand.
- **Text field: a required field's label ends in an asterisk (#336).** M3's text field
  guidelines mark a required field with an asterisk after its label; it is in the label's colour,
  as Material Web draws it, and hidden from screen readers, which the input's native `required`
  already tells. `setRequired()` and `isRequired()` move it with the input, and `<m-textfield>`'s
  `required` attribute does too. `noAsterisk: true` leaves it off, for a form that marks its
  optional fields instead.
- **Text field: an interactive trailing icon is a button (#336).** `trailingIconLabel` (or
  `setTrailingIcon(html, label)`) renders the trailing icon as a `<button>` with that accessible
  name, as Compose's trailing slot holds an `IconButton`: a 40dp state layer, a 48dp target, a
  keyboard focus ring, in the tab order after the input and disabled with the field. Activating
  it emits `trailing` with `{ value, event }` and calls `onTrailingClick`. Without a label the icon
  stays the decorative span it was. (`<m-textfield>` and the framework adapters follow in a later
  release.)
- **Text field: errors are announced when they appear (#336).** The supporting text is a polite
  live region, so an error set with `setError(true, message)` is read without the field being
  refocused. Its element now stays and its text changes in place.

### Changed

- **A plain filled text field sets no placement up (#350).** Every text field installed a
  class observer, a resize observer and a window `resize` listener, and scheduled a first
  measure, even a filled field with no prefix, suffix or leading icon, which has nothing to
  place. They now wait for the first setter that gives it something to place (variant, label,
  icons, affixes, required, density). Mounting 1,000 filled fields takes 16% less script time
  (49.9 to 41.8 ms; 192 to 165 ms at 4× CPU), with 1,000 fewer listeners. Nothing renders
  differently.
- **CI runs the same checks in less time.** The browser checks run in four groups instead of
  three, the package checks no longer hold the browser groups back, and Playwright's browser and
  its system packages come from a cache that every pull request can read (a slow Ubuntu mirror
  made one install step take 26 minutes). `test/build/ci-commands.test.ts` lists the commands CI
  runs and fails when one is dropped.

### Deprecated

- **The ripple defaults of options never applied (#223):** `DEFAULT_RIPPLE_CONFIG.TIMING` and
  `.OPACITY` (`mtrl/components/button/constants`, `mtrl/components/icon-button/constants`) and
  `BUTTON_GROUP_DEFAULTS.RIPPLE_TIMING` and `.RIPPLE_OPACITY`. They have no effect: the options they
  are the defaults of, `rippleConfig`'s `timing` and `opacity`, are never applied (deprecated in
  0.10.0). Removed in 1.0. Comments only; nothing changes at run time.

- **The small FAB's class and icon size:** `FAB_CLASSES.SMALL` and `FAB_ICON_SIZES.SMALL`
  (`mtrl/components/fab/constants`). The small size they belong to, `FAB_SIZES.SMALL`, is already
  deprecated (M3 Expressive). Removed in 1.0. Comments only; nothing changes at run time.

- **`CheckboxVariant`** (`mtrl/components/checkbox`): the type of the checkbox's `variant` option,
  deprecated in 0.10.0, which has no effect (M3 has one checkbox style). Removed in 1.0. Comments
  only.

- **`SELECT_CLASSES.TEXTFIELD`** (`mtrl/components/select/constants`): 1.0 renames the key
  `TEXT_FIELD`, as every text field name (#439). The class string, `select__textfield`, stays.
  Comments only; the new key is not on 0.10.x.

- **`select.textfield`** (the select's property): renamed `textField` in 1.0, as every text field
  name (#454); `textfield` remains as an alias through 1.x. Comments only.

- **`CardComponent`'s `loading`, `expandable` and `swipeable`** (`mtrl/components/card`): `createCard`
  never sets them; only the deprecated `withLoading`, `withExpandable` and `withSwipeable` features
  add them. Removed in 1.0 with those features (#448). Comments only.

- **The text field's Sass map and function: `$textfield` and `textfield()` (#437).** Use
  `$text-field` and `v.text-field()`, the same map: a theme may configure either name until 1.0
  removes the old one. The built CSS is unchanged.

- **The old names, renamed (#400):** `createTextfield` → `createTextField`, `TextfieldConfig` →
  `TextFieldConfig`, `TextfieldComponent` → `TextFieldComponent`, `CardSchema` → `CardConfig`,
  `TopAppBar` → `TopAppBarComponent`, `BottomAppBar` → `BottomAppBarComponent`; and the
  rest of the old text field spelling: `TextfieldDensity`, `TextfieldEvents`, the three
  `Textfield*Payload` types, the seven `TEXTFIELD_*` constants, `textfieldElement`,
  `defineTextfield`, `TextfieldSpec`, `TextfieldElement`, `TextfieldElementComponent`, the
  `Textfield` adapter component and Vue's `MTextfield`. Each is flagged
  where it is imported and removed in 1.0. Tags, CSS classes, folders and events keep their
  names.
- **Component internals on their subpaths (#359).** `mtrl/components/<name>` is public API, and
  some indexes re-exported implementation details. These are deprecated there and removed in
  1.0.0, with no replacement (they are internal):
  - **card:** `withAPI`, `withLoading`, `withExpandable`, `withSwipeable`, `withElevation`, and the
    types `LoadingFeature`, `ExpandableFeature`, `SwipeableFeature`;
  - **tabs:** `withTabsManagement`, `withScrollable`, `withDivider`, `withIndicator`,
    `addScrollIndicators`, `createTabsState`, `createTabIndicator`, `updateTabPanels`,
    `setupKeyboardNavigation`, and the types `TabsManagementConfig`, `TabsManagementComponent`,
    `ScrollableConfig`, `ScrollableComponent`, `DividerConfig`, `IndicatorFeatureConfig`,
    `IndicatorComponent`;
  - **switch:** `withSupportingText` and `SupportingTextComponent`;
  - **datepicker:** `DEFAULT_DATE_FORMAT`;
  - **chips:** `ChipConfig`'s `managedSelection` and `cell`, set by the chip set, leave `ChipConfig`.

  **Nested subpaths:** `./components/*` also matched folders inside a component, so these resolved
  and leave in 1.0.0, when the components are listed one by one: `mtrl/components/bottom-sheet/features`,
  `carousel/features`, `chips/chip`, `chips/features`, `drawer/features`, `list/features`,
  `menu/features`, `progress/features`, `search/features` (the low-level `withInput`),
  `side-sheet/features`, `slider/features`, `textfield/features`, and
  `mtrl/components/chips/chip/constants`.

  Kept public: `SlidesAPI`, `IconAPI`, `ToggleManager` and `IndicatorConfig`, which public members
  are typed with, and tabs' documented `setupResponsiveBehavior`. Each component's export list is
  now pinned (`bun run component-exports:check`).

- `TOOLTIP_DEFAULTS.RICH` is deprecated: the tooltip's `rich` option, already deprecated, has no
  effect, and 1.0 removes both (#435).

### Fixed

- Arrow keys used soon after opening a menu keep their selected focus when the initial-focus timer runs (#419). A menu opened with ArrowUp on its opener now keeps focus on the last item (it was pulled back to the first; #422).
- A search view dismissed before its opening focus frame runs stays closed (#419).
- The top-layer menu steps of `elements:check` no longer read focus before the menu has given it
  back. A menu returns focus to its opener in the animation frame after it closes; the check read
  the state after a fixed 450ms, and on a runner that produced no frame in that time it found
  focus nowhere. It now waits for the opener's focus, after the same 450ms.
- The menu keyboard step of `elements:check` no longer ends one item short when a runner pauses
  (#391). It waited a fixed 450ms after opening the menu with a key, then sent the arrows; it
  now waits for the first item to take focus, which is what the arrows depend on.
- The search check in `core:check` no longer times out when a frame arrives late (#390). It
  pressed the scrim before the view's opening had put focus back on the input, and that focus
  re-opened the view. The check now waits for the opening's frame, and reads the scrim press at
  once, which it could not tell from the input's blur before.
- **ArrowLeft and Escape work in a submenu whose parent item's id holds a quote or a backslash
  (#384).** They threw, or did nothing, because the id was put into a CSS selector.
- CI's `static` job prints the output of a failing check again. Under the job's shell a failing
  check ended before its status was recorded, and the step stopped with "exit code 1" and nothing
  else, so the failure could not be read from CI.
- The checkbox and switch change payload docs said setters emit `change`; they are silent, as
  they have been since #293 (#393).

- **Search keeps custom root classes (#381).** Both contained and divided
  search variants apply the `class` option, including space-separated classes.
- **Tabs with quotes or backslashes in their value no longer fail to link panels (#379).**
  Panel lookup compares `aria-labelledby` directly with the tab id, so values
  that are CSS selector syntax are handled as data.

- The carousel wheel check in `core:check` no longer fails when a CI runner stalls a frame. A
  283ms stall split its 30-event wheel gesture in two, and the carousel correctly went one slide
  further than the recording expected. A recording with a frame over 50ms is now taken again
  (three in a row fail); the assertions are unchanged (#374).
- **Status text meets 4.5:1 (#369).** Success, warning and info are one fixed
  pair per mode, shared by every theme. White on the light warning (`#DD6D06`)
  was 3.35:1. Each colour keeps its hue and chroma at the tones M3 uses for a
  role and its on-role (light tone 40 on 100, dark tone 80 on 20). Ratios, old
  then new: light success 5.28 → 6.45, warning 3.35 → 6.48, info 6.47 unchanged;
  dark success 7.08 → 7.76, warning 8.57 → 7.76, info 7.75 → 7.69.
- **Custom root classes survive configuration (#365).** Top and bottom app bars,
  button groups, segmented buttons, tabs and individual tabs, toolbars, FAB menus,
  and selects now apply the `class` option to their root element, including
  space-separated classes. They read the normalized `className` field or forward
  it to their underlying control.

- **Progress and loading indicators draw the theme of the section they're in, not only the
  page's (#356).** The progress canvas read its colours from `<body>` and `:root`, so in a
  themed section, a card or a dark panel it drew the page's colours: light ones in a dark section.
  It now reads them on its own element, where the section's theme (or a shadow host's) inherits.
  A `data-theme` or `data-theme-mode` change on any element, not only `<html>` and `<body>`,
  redraws both indicators. `getThemeColor` takes an `element` option to read the theme where that
  element sits.
- **`<m-dialog>`'s buttons and dividers are styled (#346).** A shadow root adopts only the sheets
  its element names, and the dialog named only its own: its action buttons (from `buttons` or the
  global defaults) rendered without the button stylesheet, 70 computed properties apart from the
  same button in the page, and its dividers without theirs. It now carries both. A new check,
  `shadow-styles:check`, fails on any component class drawn in a shadow root without its sheet,
  across all 36 elements.
- **A FAB or icon button opening a menu keeps its shape while the menu is open (#346).** The
  menu gave any `<button>` opener the button's `--active` class, whose pressed rule turned the FAB
  menu's FAB from 16 to 8px corners and took its shadow away (`presentation: 'menu'`). Only an mtrl
  button, such as the split button's trailing button, keeps its pressed shape now; other openers
  get `mtrl-menu__opener--active`.
- **Text field: the leading icon is hidden from screen readers (#336).** It is decorative; the
  label names the field.

## [0.10.4] - 2026-10-01

Preparing for 1.0.0: the internal helpers re-exported from the package root are deprecated there,
each with its subpath, so apps can move their imports before 1.0.0 removes them. The date
picker's range band now runs to the container edge where a range wraps a week, as in M3.

### Deprecated

- **137 internal names on the package root (#331).** Every root export is public API, and the
  root re-exported all of `mtrl/core`: the composition core, DOM and timing helpers, the store,
  the progress indicator's canvas code. In 1.0.0 the root keeps the components, `configureHTML`,
  the theme helpers (`schemeToTokens`, `THEME_ROLES`) and the global defaults; everything else
  leaves it. Each name is the same export at its subpath, so only the import changes, and the
  deprecation shows in your editor on the root import alone. The
  [migration table](https://github.com/floor/mtrl/blob/main/scripts/fixtures/root-exports.md)
  lists every name and its path; the largest group is the composition core:

  ```ts
  import { pipe, createBase, withEvents } from 'mtrl';            // deprecated
  import { pipe, createBase, withEvents } from 'mtrl/core/compose';
  ```

  **The subpaths are ESM-only, and 1.0.0 is ESM-only.** CommonJS (`require('mtrl')`) reaches only
  the root, so on 0.10.x a CommonJS app keeps its root imports and moves to ESM for 1.0.0.

  No runtime change: the root's runtime exports and the bundles are the same. The root's export
  list is now pinned (`bun run root-exports:check`).

### Fixed

- **Date picker: the range band runs to the container edge where it wraps a week.** As in
  m3.material.io's range picker, the row a range leaves runs the band out to the end edge and the
  row it continues on starts it from the start edge; it stopped at the day grid, 12dp short on
  each side. Docked, modal and full screen, mirrored right to left. The grid's inline padding is
  `--mtrl-datepicker-grid-inset` (12px), which the band follows. Days of another month shown in
  the grid are no longer in range (no band, `aria-selected="false"`): the band stays in the shown
  month.

## [0.10.3] - 2026-10-01

Text field fixes: a disabled, empty field no longer shows its placeholder over the label, and
prefix and suffix text wait for the label to float. The corner scale gains M3's two largest steps,
the search bar's corners follow the theme, and the three shape steps outside M3's scale are
deprecated ahead of 1.0.0.

### Added

- **M3's two largest corner steps (#327).** `extra-large-increased` (32px) and
  `extra-extra-large` (48px), from Compose's `ShapeTokens`, join the shape scale:
  `v.shape('extra-large-increased')` in Sass, `--mtrl-sys-shape-corner-extra-large-increased` and
  `--mtrl-sys-shape-corner-extra-extra-large` on `:root`, and both in the `ShapeStep` type.

### Fixed

- **A disabled, empty text field no longer shows its placeholder over the label (#329).** The
  disabled input's `-webkit-text-fill-color` was inherited by the placeholder and painted over its
  transparent colour, in both variants and in every engine. The placeholder now shows only while
  the label floats (or when there is no label), disabled or not.
- **A resting label no longer sits between the prefix and suffix (#329).** An empty, unfocused
  field with `prefixText` and `suffixText` showed "$ Name … USD". While the label rests in the input
  area it is now all that area shows; the prefix and suffix fade in as the label floats, in both
  variants, with or without an icon, enabled or disabled, and in `<m-textfield>`.
- **The search bar's corners follow the theme (#327).** The bar was rounded with the mtrl-only
  `pill` step (100px), so a theme's `--mtrl-sys-shape-corner-full` never reached it, and opening
  the view held the corners still before they snapped square. The bar is now M3's full corner
  as half its height, `min(var(--mtrl-sys-shape-corner-full, 9999px), 28px)`, and the corners
  ease from the first frame.
- **The checkbox's 2px corner is a literal (#327),** as `CheckboxTokens.ContainerShape` defines
  it outside the shape scale, instead of the mtrl-only `tiny` step.

### Deprecated

- **The shape steps `extra-tiny`, `tiny` and `pill` (#327)** are not on M3's scale and are
  removed in 1.0.0, with their `--mtrl-sys-shape-corner-*` properties. Write `extra-tiny` and
  `tiny` as a literal radius; replace `pill` with `full`, or with half the component's height when
  its corners animate.
- **The `$mtrl-sys-shape` map in `abstract/theme` (#327)** is unused and removed in 1.0.0. Use
  `v.shape()`.

## [0.10.2] - 2026-10-01

The full Material 3 Expressive shape library: all 35 of Compose's shapes in `mtrl/core/shapes`,
verified against Google's own geometry code, with the loading indicator's shapes now exact. Also
keyboard fixes in tabs and chips, and the chip set's keyboard switch typed.

### Added

- **The 35 Material 3 Expressive shapes in `mtrl/core/shapes` (#325).**
  - **Shapes:** every one of Compose Material 3's `MaterialShapes`, from `shapeCircle` and
    `shapeSquare` to `shapeCookie12Sided`, `shapePixelTriangle` and `shapeHeart`. Each is a
    `RoundedPolygon` normalised into the unit square, built once on first use.
  - **One export per shape,** so a bundle carries only the shapes it names: one shape and
    `polygonPath` are 2.6 KB gzip.
  - **`materialShape(name)` and `materialShapePath(name, size)`** look any shape up by name, and
    carry all 35 (4.2 KB gzip). `MaterialShapeName` lists Compose's names, camelCased; `'cookie4'`
    and `'cookie9'` stay as deprecated aliases of `'cookie4Sided'` and `'cookie9Sided'`.
  - **`polygonPath(polygon, size)`** gives a polygon's outline as an SVG path. Also new are
    `rectangle()` and `splitCubic()`.
  - **Verification:** a port of Compose (Apache 2.0) at androidx `080d2b3e`, held cubic for cubic
    to Compose's own builders run on graphics-shapes 1.0.1, the version Compose depends on
    (`test/fixtures/material-shapes.json`, from `scripts/generate-material-shapes.kt`).
  - **`radialProfile`** now throws for a shape that is not star-shaped around its centroid, rather
    than return a wrong profile. Of the Material shapes, `puffy` and `pixelTriangle` are not.
  - Not exported from the package root.
- **`chips.keyboard` is typed (#324).** A chip set had `keyboard.enable()` and
  `keyboard.disable()` at runtime without them in `ChipsComponent`, so TypeScript needed a cast to
  turn the arrow keys off.

### Fixed

- **The loading indicator's shapes match Compose exactly (#325).** Rounded polygons now start
  their outline in the middle of the first corner's arc, as graphics-shapes does. Normalised from
  that outline, each shape is up to about 1.6% larger, and its outline starts where Compose's does. Its
  shapes' names are now `'cookie9Sided'` and `'cookie4Sided'` in `LOADING_INDICATOR_SHAPES`.
- **Keyboard fixes in tabs and chips**, found while moving them onto `createRoving` (#323, not
  merged):
  - The arrows skip a tab marked `aria-disabled`, as they skip a disabled one.
  - In a right-to-left page, the arrows follow the reading direction inside `<m-chips>`: the
    chips read the direction with `:dir(rtl)`, which crosses the shadow root, where
    `closest("[dir]")` did not.
  - `keyboard.disable()` on a chip set stops the arrows. The set's own listener kept handling them.

## [0.10.1] - 2026-10-01

The first patch after 0.10.0: the FAB menu's open and close motion now follows Compose, its
`select` carries `value` like every other component, the dialog, time picker and sheets no longer
show their headline as a tooltip, and the published `package.json` is only what consumers use.

### Changed

- **The FAB menu's `select` also carries `value`** (the item's id, as `id` does). It matches the
  `value` in `<m-fab-menu>`'s `select` detail and the menu's own payload (#319), so one handler
  reads the same field from the factory and the element.

- **The published `package.json` carries only what consumers use (#321).** npm packs the
  repository's root manifest, which since 0.10.0 also held the repository's `eslintConfig` and
  `typedocOptions`, beside its `scripts`. The release now builds as its own step and drops those
  three fields before publishing. Nothing a consumer reads changes.

### Fixed

- **The dialog, the time picker and the sheets no longer show their headline as a tooltip
  (#318).** Their `title` option is the headline, and it was also written as the element's
  `title` attribute, so hovering anywhere in an open dialog showed the browser's native tooltip.
  The headline still names each surface through `aria-labelledby`. The dialog's role is
  unchanged: a basic dialog is an `alertdialog`, as the M3 site asks on the web, and a full-screen
  one is a `dialog`; `role` overrides it.
- **The FAB menu's motion follows Compose (#320).**
  - The close button's corner now morphs from the FAB's 16, 20 or 28dp to 28dp. It was animated
    towards the full-shape 9999px, so it went round in one frame, and on closing the spring's
    undershoot squared it for about 120ms.
  - The items reveal their width as pills, their content anchored to the end, with FastSpatial's
    overshoot. They were clipped with a square leading edge.
  - Colours move on the spring with its progress clamped, so they no longer pass their target.

## [0.10.0] - 2026-09-30

mtrl 0.10.0 is on npm `latest` (`npm install mtrl`), after four prereleases on `next`. Every
component now ships three ways from one implementation: the factory (`createButton`), a custom
element (`<m-button>`, from `mtrl/elements`) and React, Vue, Svelte and Solid components
(`mtrl/react`, `mtrl/vue`, `mtrl/svelte`, `mtrl/solid`), generated from the element specs, which
render on the server and hydrate. Overlays open in the browser's top layer. The M3 Expressive
toolbar and FAB menu are new, colour roles follow M3's current baseline with eight generated
scheme variants, and the typeface and corner shapes are themeable through tokens. The
documentation and playgrounds moved to [md3.io](https://md3.io).

This section lists what changed since 0.10.0-next.3; the prerelease sections below describe the
rest. Everything since 0.9.8 is in this release.

### Migrating from 0.9.x

Most apps need nothing. Check these if you use them:

- **Setters are silent.** `check()`, `setValue()`, `select()` and the like no longer emit
  `change`, `input` or `select`; only the user's input does, as on the platform. Update your own
  state where you call them. Exceptions: the carousel's navigation, the progress indicator's
  `setValue()`, the split button's `expand()` / `collapse()`.
- **Time picker events pass `{ value }`.** `(time) => …` becomes `({ value }) => …` for
  `change`, `input`, `onChange` and `onInput`; `confirm` still passes the string.
- **`--mtrl-sys-color-*-rgb` are gone.** `rgba(var(--mtrl-sys-color-X-rgb), N)` becomes
  `color-mix(in srgb, var(--mtrl-sys-color-X) N%, transparent)`.
- **Disabled non-form roots use `aria-disabled`.** Read `[aria-disabled="true"]` or the
  `--disabled` class instead of `[disabled]` on progress, date picker and other `div` roots.
- **Cards are `article`s.** A card that acts on activation sets `clickable`; `interactive` alone
  is visual. Tests reading `[role="region"]`, `[role="heading"]` or the subtitle's `h4` read the
  `article` role and the `__header-title` / `__header-subtitle` classes.
- **Text field DOM.** The label, input and outline sit in `__field`, and supporting text in
  `__supporting`: selectors like `.mtrl-textfield > .mtrl-textfield__input` go through
  `.mtrl-textfield__field`.
- **Deprecated, removed in 1.0:** the themes `material`, `winter`, `browngreen` and `legacy`
  (use `baseline` or a generated variant), the chips set's array payload, tooltip `rich`, dialog
  button `color`, card `withElevation`, `getThemeColor('…-rgb')`.

Each item's full entry, with the reason, is below.

### Added

- **FAB menu: M3 Expressive's FAB menu (#312).** `createFabMenu` makes a FAB that opens 2 to 6
  related actions, in two presentations, as m3.material.io lays them out:
  - **List (compact windows).** The FAB turns into a 56dp round close button, pinned to its top
    trailing corner. Pill items (56dp high, a 24dp icon and a title-medium label) rise above it,
    8dp away and 4dp apart. They stagger in from the one nearest the FAB, with delays taken from
    Compose's SlowEffects spring; under reduced motion they fade in without a stagger.
  - **Menu (the site's rule on the web).** The FAB opens the baseline menu, 4dp away. The menu is
    loaded with `import()` when first needed, and preloaded in a wide window or when the FAB is
    first pointed at or focused. `menu` lets an app bring its own.
  - **Choosing:** `presentation: 'auto'` (the default) takes the list below 600px and the menu from
    600px, and never switches while open.
  - **Options:** `color` is `primary`, `secondary` or `tertiary` (the FAB on the role's container,
    the close button on the role, the items on its container). `size` is `default`, `medium` or
    `large`. `placement: 'bottom-end' | 'bottom-start'` sits 16dp from the window edges, 24dp in
    large windows.
  - **Accessibility:** the FAB is a menu button (`aria-haspopup`, `aria-expanded`, `aria-controls`)
    named after the menu, and the items are `menuitem`s of a `menu`. Opening the list keeps focus
    on the close button. ArrowDown or Tab goes to the top item and ArrowUp to the nearest; in the
    list the arrows wrap and Home and End go to the ends. Escape or Tab out closes the list on the
    FAB, and so does choosing an item. A press outside closes it.
  - **Events:** `select` with the item's `id`, plus `open` and `close`.
- **`<m-fab-menu>` (#312).** The FAB menu as an element and in every adapter.
  - `<m-fab-menu-item value icon>Label</m-fab-menu-item>` children declare the actions.
  - `icon` and `aria-label` go to the FAB. `color`, `size`, `presentation` and `placement` are the
    factory's options.
  - `open` is state, as on `<m-menu>`: it reflects whether the menu is open, and setting it opens
    the menu.
  - `show()`, `hide()` and `toggle()`, and the events `open`, `close` and `select` (with
    `{ value }`).
  - The menu presentation's baseline menu renders in the element's shadow root, next to the FAB,
    in the top layer.
  - Pre-upgrade styles give the undefined host the closed FAB's box and colour.
- **Size budgets for lazy chunks.** `scripts/size.ts` budgets what a component loads with
  `import()` apart from its initial graph: the menu's submenu feature, and the FAB menu's menu.

- **Toolbar: M3 Expressive's docked and floating toolbars (#310).** `createToolbar` makes
  the docked toolbar (full width, 64dp, square corners, items spread or centred 32dp apart) or the
  floating one (a 64dp pill, 8dp padding, items 4dp apart, elevation level 1 unless
  `elevated: false`), horizontal or vertical, in `standard` (surface container) or `vibrant`
  (primary container) colour. `placement` docks it at the bottom, or floats it 16dp from the
  window edge (24dp when vertical). Items are icon button or button configs, or any element or
  component, such as a text field. A paired `fab` sits beside the toolbar, outside its tab stop.
  `overflow` adds a "more" button and hands it to a menu the caller builds
  (`(opener) => createMenu({ opener, items })`), so the toolbar does not pull in the menu.
  `scrollBehavior: 'exit'` moves it off screen, and out of the focus order, while the content
  scrolls forward (40px threshold, window or `scrollTarget`). The element with the `toolbar` role
  is one tab stop: the arrow keys along the layout, Home and End, disabled items skipped, the keys
  left to a text field's caret.
- **`<m-toolbar>` (#311).** The toolbar as an element and in every adapter.
  - Its children are the items (`<m-icon-button>`, `<m-button>`, a text field). The toolbar walks
    their hosts as one tab stop; each host delegates focus to its control.
  - `slot="fab"` takes a FAB, beside the toolbar and outside its tab stop.
  - `slot="overflow"` takes an `<m-menu>`, which the toolbar anchors to the "more" button it adds.
  - `variant`, `orientation`, `placement`, `arrangement`, `fab-position`, `scroll-behavior`,
    `scroll-threshold` and `overflow-label` are the factory's options. `color` and `flat` (no
    elevation) change in place.
  - `show()` and `hide()` dispatch `show` and `hide`.
  - Pre-upgrade styles give the undefined host its docked or floating box.
- **Colour hooks for icon buttons and text buttons.** `--mtrl-icon-button-standard-color`,
  `--mtrl-icon-button-selected-container`, `--mtrl-icon-button-selected-color` and
  `--mtrl-button-text-color` default to the M3 roles. A container can set them, and they reach
  into an element's shadow root. The vibrant toolbar uses them for its items.
- **`createRoving` in `mtrl/core/dom`.** The roving tab index behind the toolbar: one tab stop over
  a composite's targets, the arrow keys following the orientation and the reading direction,
  Home and End, disabled targets skipped (`disabled` or `aria-disabled`), text inputs keeping
  their keys.

- **React and Solid: named slots as props (#297).** A prop named after a slot the element
  declares takes nodes (`<Dialog actions={<Button>Discard</Button>}>`), rendered into a
  `<span slot="actions">` the component owns; `headerAction` is the `header-action` slot. A text
  prop of a slot's name (`headline` on the dialog, card and sheets, `subhead` on the card) takes
  its text, as the attribute, or nodes, into the slot. Typed per element, as in Svelte and Vue.
- **`mtrl/react/jsx` and `mtrl/solid/jsx`: the bare `m-*` tags in JSX (#297).** Types only,
  opt in once with `import type {} from "mtrl/react/jsx";` (or `mtrl/solid/jsx`): `<m-switch
  checked>` then type-checks, with each tag's attributes as markup writes them
  (`supporting-text`). Solid's entry also types `prop:` (the elements' live properties) and `on:`
  (their events). A separate entry, so an app without React or Solid is not affected.

- **Named slots in the specs and the adapters (#296).** An element spec declares `slots`, the
  named slots it reads (`slot="headline"`), and `describe()` lists them. Seven elements have them:
  the bottom app bar (`fab`), card (`avatar`, `header-action`, `headline`, `subhead`, `media`,
  `actions`), dialog (`headline`, `actions`), navigation rail (`header`), bottom and side sheet
  (`headline`) and top app bar (`leading`, `trailing`). Svelte takes each as a named snippet
  (`{#snippet actions()}`; `headerAction` for `header-action`), and a text prop of the same name
  (`headline` on the dialog, card and sheets, `subhead` on the card) takes its text or a snippet.
  Vue types them as the component's slots (`VueSlots`). check-elements proves every element renders
  exactly the slots it declares.
- **Svelte: `bind:this` reads the element (#296).** A component's `element` is its `<m-*>`
  element, as Vue's template ref exposes it.
- **The typeface and corner shapes are themeable (#295).** Components read
  `--mtrl-ref-typeface-brand` and `--mtrl-ref-typeface-plain` for their font family, following
  M3: display, headline and title roles use the brand face, and body and label use the plain
  one. They read `--mtrl-sys-shape-corner-*` for their corners. Each reference falls back to the
  compiled value, so nothing changes until an app or a theme sets a token:
  `:root { --mtrl-ref-typeface-plain: Inter, sans-serif; --mtrl-sys-shape-corner-medium: 4px; }`.
  - **Corners that follow a token:** those written through the shape scale, including the
    button's square and pressed shapes, and the card, chip and text field corners.
  - **Not yet:** the round button, which is half its height rather than a token so the press
    morph animates, and literal radii in 16 components: split button, badge, navigation rail,
    segmented button, dialog, tabs, list, menu, chips, slider, search, tooltip, drawer, switch,
    carousel and the icon button's sizes. Those are a follow-up. State-layer opacities stay
    compiled.
  - The full stylesheet grows by about 1% (494 bytes gzipped).

- **Elements: `::part` on every element (#293).** Each piece of a component is a CSS part named
  after its BEM class without the prefix: the block by its name (`mtrl-button` is
  `::part(button)`), an element by its element name (`mtrl-switch__track` is `::part(track)`);
  modifiers name none. The piece holding the slot also takes the slot attribute's name, so
  `m-button::part(label)` styles the button's label. Each element's module doc lists its parts.
- **Elements: `HTMLElementTagNameMap` entries for every `m-*` tag (#293).**
  `document.querySelector("m-switch")` returns a `SwitchElement`, and `createElement` likewise; a
  declaration child (`m-tab`, `m-radio`, …) is `HTMLElement` with its attributes. The default `m-`
  prefix only.

- **`inertOutside(element)` (`mtrl/core/dom`) (#287).** Makes everything but one element inert,
  across shadow roots, as `showModal()` does for a top-layer dialog, and returns the undo, which
  clears exactly what it set. The modal sheets use it outside the top layer.

- **Card: typed `on` / `off` and `CardEvents` (#285).** The card always emitted `click`
  (clickable), `mouseenter`, `mouseleave`, `keydown`, `focus`, `blur` (interactive), `dragstart`
  and `dragend` (draggable), but its type declared no `on`, so TypeScript couldn't listen to them.
- **Time picker: `format`, `type` and `orientation` take their string values (#285).**
  `format: '24h'`, `type: 'input'`, `orientation: 'horizontal'` and the setters' string forms
  type-check, as every other component's options do; the enums still work, and the getters
  still return them (`TimeFormat`, `TimePickerType`, `TimePickerOrientation`).

- **Switch: `setError()` and `isError()` (#284).** The switch's error state (its class and
  `aria-invalid`) now has one owner, as the text field's does.

- **M3's fixed colour roles, in every theme (#283).** `primary-fixed`, `primary-fixed-dim`,
  `on-primary-fixed`, `on-primary-fixed-variant`, and the same four for `secondary` and
  `tertiary`: the accents that stay the same in light and dark. Baseline takes Compose's
  values; the generated themes Google's; the hand-kept themes (ocean, forest, spring, sunset,
  autumn) tones 90, 80, 10 and 30 of their own primary, secondary and tertiary, written by the
  theme generator. `THEME_ROLES` and `schemeToTokens` include them.

- **Eight M3 scheme-variant themes, generated (#280).** `neutral`, `vibrant`, `expressive`,
  `fidelity`, `content`, `monochrome`, `rainbow` and `fruit-salad`, M3's dynamic-scheme variants
  from its baseline seed `#6750A4`, light and dark (Tonal Spot is `baseline`, within ΔE00 1.31).
  Each ships only as its own entry, `mtrl/themes/<name>`, so it costs nothing until imported;
  the full stylesheet's themes are unchanged.
- **`schemeToTokens` (`mtrl/core/theme`, also `mtrl/core`) (#280).** An M3 scheme's role
  colours in, the theme's `--mtrl-sys-color-*` declarations out, light and dark, one per role
  (no `-rgb` twins, #281). The themes are generated with it (`scripts/generate-themes.ts`, from Google's
  material-color-utilities, a devDependency only) and md3.io's theme builder uses it too.

- **Text field: a character counter (#278).** While the input has a `maxlength`, the
  supporting text row ends with `count/max`, as Material Web shows it. It follows typing,
  `setValue()` and a limit set or removed later (`<m-textfield maxlength>`), describes the input
  for screen readers, and takes the error colour while the field is in error.
- **Text field: `field` (#278).** The container under the root: the label, input, outline,
  icons and affixes, above the supporting text row. Anchor popovers to it.
- **Menu: `positionTarget` (#278).** The element a menu is placed against, when it is not
  its opener. The select passes its field, so the supporting text row never pushes the menu down.

- **Pre-upgrade styles for server-rendered elements (#273, SSR Phase A).** Until its script
  defines it, a server-rendered element no longer shows as unstyled text that then jumps: rules
  scoped to `:not(:defined)` give each of the 34 elements its upgraded box, set its label in the
  final type style, hide declaration children (`<m-tab>`, `<m-menu-item>`, …) while keeping
  their space, and hide overlays. They ship as `mtrl/elements/preupgrade.css` for a page's
  `<head>`, as `preupgradeStyles(prefix)` from `mtrl/elements/preupgrade` for another tag
  prefix, and inside each element's CSS module. `bun run preupgrade:check` measures the layout
  shift of every element and of a React server render, which must stay under 0.01.

- **Date picker: read-only, required and supporting text (#274).** `readOnly` /
  `setReadOnly()` keep the value and the calendar closed; `required` / `setRequired()` with
  `checkValidity()` and `reportValidity()`, as on native inputs (a modal variant's read-only
  input is otherwise outside constraint validation); `supportingText` / `setSupportingText()`
  replace the format hint, which returns without them. A range also takes `{ start, end }`.
  `<m-datepicker>` maps `readonly`, `required` and `supporting-text` to them in place of its
  own workarounds, so a read-only element's trigger is disabled.

### Changed

- **The documentation site is md3.io.** The package's `homepage`, the README and the contributing
  guide point to [md3.io](https://md3.io), which replaces mtrl.app; mtrl.app redirects there.

- **Corners follow the shape tokens in 16 more components (#300).** After #295's scale, the
  literal radii read `--mtrl-sys-shape-corner-*` too: badge and switch (`full`), plain tooltip
  (`extra-small`), list selected row and video, navigation rail indicator, badge and modal
  container, drawer container and indicators, slider handle, track and value indicator, carousel
  (`extra-large`), the icon button's square and pressed shapes, the button's square icon shape,
  the connected button group's inner and pressed corners, the split button's inner corners and
  the contained search view; and the pre-upgrade switch and search. Radii set from script follow
  as well (button group, slider track, carousel). Nothing set, they render as before. Values off
  the scale stay literal, each with its reason: the round shapes that morph on press (half their
  height), outer corners beside smaller inner ones, the tab indicator's 3dp, the segmented menu's
  24dp, the slider's 2dp inside corners, scrollbars. The full stylesheet grows by 120 bytes gzipped.

- **Event payloads carry the element's `value` (#289).** A handler reading `value` now works
  on the factory and on the element. The button group's `change` has `value`: a string or null for
  a single-select group, an array for a multi-select one. The split button's `select` has `value`,
  the chosen item's `id`. The chips set's `change` is one object with `value` (in the `value`
  property's shape), `selected` (the selected chips' values) and `changed` (the toggled chip's
  value, null for a method). The existing fields stay. Part 2: the navigation rail's and the drawer's `select` add `value` (the item's
  id), the menu's `select` too (the item's id, beside `itemId`), and the list's `select` the row's
  id as a string. The date picker's `change` adds `iso`, the value as ISO 8601 text, the
  `<m-datepicker>` element's `value`; the factory's `value` stays a `Date`. The element's `change`
  adds `date`, the factory's `Date` form, as a native input's `valueAsDate`. Search already
  carried the same `value`.

- **Tooltip colours per M3 (#288).** The plain tooltip is `inverse-surface` /
  `inverse-on-surface`, opaque and without elevation (`PlainTooltipTokens`); the `plain` variant
  had its own `surface-container-high` with an outline, and every tooltip showed at 90% opacity
  with a shadow. The rich variant is `surface-container` with `on-surface-variant` text, medium
  corners, elevation 2, Body Medium and 320px wide at most (`RichTooltipTokens`); it was only a
  padding.
- **Bottom sheet: the drag handle is a button (#288).** As Compose's, it is reachable by
  keyboard and activates: a partially open sheet expands, an expanded one closes. Its name says
  which ("Expand sheet" / "Close sheet"). It is 48dp tall, the bar in its middle, where it was
  36px of margin and bar.
- **Standard sheets close on Escape only from inside (#288).** A standard bottom or side sheet
  sits beside the page, so Escape pressed elsewhere (closing a menu, say) no longer closes it;
  modal sheets are unchanged.
- **Side sheet: the standard sheet is square (#288).** Only the modal sheet rounds, on the
  edge facing the page (MDC: docked `Corner.None`, modal `CornerLarge` inner edge).

- **Baseline on M3's current baseline values (#283).** It mixed the 2021 `surface`
  `#FFFBFE` with newer roles. Every role now is Compose's `ColorLightTokens` /
  `ColorDarkTokens` value (primary `#6750A4`). Eleven change: light `surface` and
  `surface-bright` `#FEF7FF` (ΔE00 2.95, 4.31), `on-surface` `#1D1B20` (1.04),
  `inverse-surface` `#322F35` (2.46), `inverse-on-surface` `#F5EFF7` (1.52); dark `surface`
  `#141218` (2.84), `outline-variant` `#49454F` (8.53, the one clearly visible), `on-surface`
  and `inverse-surface` `#E6E0E9` (2.45), `inverse-on-surface` `#322F35` (2.46),
  `surface-bright` `#3B383E` (0.60).
- **Typescale classes and `h1`–`h6`, `p` read the typescale tokens (#283).**
  `.mtrl-display-large` … `.mtrl-label-small` are emitted from the typescale map and set
  `font-family: var(--mtrl-sys-typescale-<role>-font)`, and the same for size, line height,
  tracking and weight, instead of `"Roboto", sans-serif` and pixel values; the document rules
  too. Setting `--mtrl-ref-typeface-brand` / `-plain`, or a size token, now reaches them.

- **Button: one state layer in `currentColor` (#281).** Each colour style and toggle state
  drew its own hover, focus and pressed layer in its content role; the button now has one
  `::before` in `currentColor`, whose opacity alone changes (0.08, 0.10, 0.10). Every style
  already painted the layer in its content colour, so nothing looks different; a page that sets
  its own `color` on a button now gets a state layer in that colour too. `button.css` goes from
  23,254 to 13,635 bytes (2,591 to 2,188 gzipped).

- **Themes regenerated from their seeds (#280).** `desert`, `summer`, `brownbeige`,
  `sageivory` and `tealcaramel` are now generated from their primary seeds with M3's tones, each
  keeping its second colour as a custom secondary; their hand-set values failed contrast (desert
  at 3.23:1, sageivory at 2.31:1). Every text pair now reaches 4.5:1. `highcontrast` is M3's
  high-contrast scheme (contrastLevel 1.0), 7:1 or more on every pair, which its old values missed.
  Their colours change. `autumn` drops its `quaternary-*` roles, which nothing used.

- **Text field: the field and its supporting text row (#278). DOM change.** The root now
  holds two children, as M3's anatomy has them: `__field`, the 56px container with the label,
  input, outline, icons and affixes, and, when there is supporting text or a counter,
  `__supporting`, a row in the flow under it with `__helper` at the start and `__counter` at the
  end. The helper was absolute, 18px under the field, so it overlapped what followed and never
  wrapped; now it pushes what follows down and wraps. A field without supporting text is still
  56px, and `element`, `input`, `supportingTextElement` and the setters are unchanged; the new
  `field` property is the container. Migration: selectors that assumed the old flat structure,
  such as `.mtrl-textfield > .mtrl-textfield__input` or `> .mtrl-textfield__label`, now go
  through the field (`.mtrl-textfield__field > …`); the filled indicator is
  `.mtrl-textfield__field::before`. The select's never-effective viewport scrim
  (`.mtrl-select--open::before`, which the old indicator squashed to a 2px strip) is removed;
  a click outside closes the menu, as before.

- **Menu: the submenu feature loads on demand (#279).** It is a chunk of its own, no
  longer part of every menu: 1.0–1.3 KB gzip less on the initial load of an app with a menu
  (Vite, `createMenu` and `<m-menu>`), and `bun run size` measures the menu at 12.0 KB
  instead of 12.8 KB. A menu with nested items starts loading the chunk when it is created,
  or when `setItems` gives it nested items; a menu without them never loads it. A click,
  hover or ArrowRight on a nested item before the chunk arrives is queued and run once it
  has. No API change: `MenuItem.submenu`, `hasSubmenu`, the submenu events and the options
  are as they were.

- **An unsized text field, select or date picker is 280px wide** (`TextFieldDefaults.MinWidth`),
  instead of as wide as its input's 20 average characters. Chrome measures that differently per
  platform for the same Roboto (167px on macOS, 220px on Linux), so the same page laid out
  differently, and no pre-upgrade style could match it (#273). A width from the page still
  applies.

- **Date picker: one `change` shape, one-day ranges, and a value typed by the mode
  (#274).** `change` carried `{ value, formattedValue }` from the API but
  `{ value: start, rangeEndDate }` from the calendar, and a docked range emitted once for its
  start and again for its end. Every `change` is now `{ value, rangeEndDate, formattedValue }`,
  `value` as `getValue()` returns it, and a docked range emits once, when whole. In range mode
  a lone date (`setValue(d)`, a config `value`, `<m-datepicker value="d">`) is the one-day
  range `[d, d]` (`d/d` on the element), not a range with only its start. `getValue()` and the
  payloads are `[Date, Date] | null` for `selectionMode: 'range'` and `Date | null`
  otherwise. Migration: read the range from `value` (`const [start, end] = value`), not from
  `value` plus `rangeEndDate`; a range with only its start now reads `[d, d]`.

- **Icon button: `change` with `{ selected }`, and `toggle` deprecated (#270).** A toggle
  icon button dispatched a DOM `toggle` on its element, which shares its name with the native
  ToggleEvent, so TypeScript typed its listeners wrongly. It now emits `change` through its
  emitter, as a switch or checkbox reports its state; `<m-icon-button>` dispatches `change`
  with `{ selected }`, as `<m-switch>` and `<m-checkbox>` do, and the adapters get
  `onChange` / `@change`. Migration: `<m-icon-button>` and `createIconButton`: `toggle` →
  `change` (`{ selected }`); `toggle` still fires, deprecated, until the next minor.

- **Progress: `on()` uses the emitter, and handlers get `{ value, max }` (#269).** They
  were DOM listeners on the element, handed a `CustomEvent` with the payload in `detail`,
  unlike every other component. Migration: `progress.on('change', (e) => e.detail.value)`
  becomes `progress.on('change', ({ value }) => value)`. `ProgressEvents` types the two
  events, `change` and `complete`.

### Changed (breaking, prerelease)

- **Card semantics (#308).** A card is an `article`, not a `region` landmark: one named region
  per card flooded landmark navigation. A `clickable` card stays a `button` with a tab stop, and
  Enter and Space activate it. `interactive` alone is now the hover and press states only: the
  card was a focusable `button` that did nothing on Enter or Space, and now takes no button role
  and no tab stop. The header drops `role="heading"`, so its title is the heading, its real `h3`;
  the subtitle is a `p`, not an `h4`. A content block takes no role (each was an unnamed region).
  Migration: a card that acts on activation sets `clickable`; a selector or test reading
  `[role="region"]`, `[role="heading"]` or the subtitle's `h4` reads the card's `article` role and
  the `__header-title` / `__header-subtitle` classes.
- **`disable()` on a root that is not a form control writes `aria-disabled`, not `disabled`
  (#307).** The shared disabled feature set a bare `disabled="true"` on a `div` root, which is
  not valid there and tells assistive technology nothing. It now sets `aria-disabled="true"`,
  removed by `enable()`, and `isDisabled()` reads it. One rule for every component: a native
  control (a button) keeps its own `disabled`, and a component with an inner input disables the
  input, as before. The progress indicator, which also wrote `aria-disabled` itself (#287), now
  gets it from the same rule; the date picker's root takes `aria-disabled` instead of `disabled`.
  Migration: a selector or a script reading `[disabled]` on these roots reads `[aria-disabled="true"]`
  (or the component's `--disabled` class, which is unchanged).

- **Time picker `change` and `input` pass `{ value }` (#294).** They passed the time as a
  string; they now pass one object, the same shape as every other component's and the
  `<m-timepicker>` element's (`TimePickerValueEvent`), and so do `onChange` and `onInput`.
  Migration: `(time) => …` becomes `({ value }) => …`. `confirm` still passes the string.

- **The `--mtrl-sys-color-*-rgb` custom properties are gone (#281).** Every theme declared
  each colour role twice, as `#6750a4` and as `103, 80, 164`, for `rgba(var(--…-rgb), a)`. No
  mtrl style reads the twins any more (`alpha()` builds on `color-mix` of the role), so the
  baseline, the status colours, the dark block and every theme in `mtrl/themes/*` drop them,
  and the internal Sass `rgb($key)` helper in `src/styles/abstract/_theme.scss`, which returned
  `var(--…-rgb)`, is removed with them. Migration: `rgba(var(--mtrl-sys-color-X-rgb), N)`
  becomes `color-mix(in srgb, var(--mtrl-sys-color-X) N%, transparent)` (N as a percentage).

- **Setters and selection methods no longer emit `change`, `input` or `select` (#293).** As on
  the platform, a change made by script is silent: only the user's click, key, drag or entry
  emits. A switch's `check()` emitted `change` while a text field's `setValue()` did not; they
  now agree. The methods whose behaviour changed:
  - checkbox and switch: `check()`, `uncheck()`, `toggle()`, `setValue()` (the shared
    `withCheckable` manager's `check`, `uncheck` and `toggle` with them);
  - radios: `setValue()` with a value no option carries (it still clears and warns);
  - select: `setValue()` with a value no option carries (it still clears and warns);
  - tabs: `setActiveTab()`, by tab or by value, known or not;
  - segmented button: `select()` and `deselect()`;
  - button group: `select()`, `deselect()` and `toggle()`;
  - chips: `setValue()`, `selectByValue()` (now silent by default; `selectByValue(values, true)`
    still emits, and the flag, which was dropped on the way to the controller, now reaches it)
    and `clearSelection()`;
  - slider: `setValue()` and `setSecondValue()` (silent by default; pass `true` to emit);
  - search: `setValue()` no longer emits `input` by default (pass `true` to emit), and `clear()`
    emits neither `input` nor `clear` (the clear button still emits both);
  - date picker: `setValue()` and `clear()` (clearing the field by hand still emits);
  - time picker: `setValue()`, which no longer calls `onChange` either.

  The custom elements already set their properties silently; their methods (`toggle()`,
  `check()` and `uncheck()` on `<m-switch>` and `<m-checkbox>`) are now silent too, and their form
  value and default-attribute tracking follow them without the event. Code that listened for
  `change` after calling one of these methods updates its own state instead, as it would after
  setting a native input's `checked` or `value`. Unchanged on purpose: the carousel's `goTo()`,
  `next()` and `prev()` emit `change` (the index follows the scroll position, and a scroll by
  script fires `scroll` natively too); the progress indicator's `setValue()` emits `change` (it
  has no user input, so the event is its value's only notification); the split button's
  `expand()` and `collapse()` emit (an expanded state, as `<details>` fires `toggle` when its
  `open` is set by script).

### Fixed

- **A closed `<m-menu>` is out of the tab order (#311).** The element keeps its closed menu in
  its shadow root, where the first item kept `tabindex="0"`: Tab stopped inside a menu nobody
  could see. A closed menu is now `visibility: hidden`, which also takes it out of the
  accessibility tree. A transition keeps it visible while it opens and closes.
- **Menu and select: a long list stays in the viewport (#306).** A select with a few hundred
  options ran past the bottom of the screen: a menu mounted in its field (the select's default)
  skipped the viewport checks, and one flipped above its anchor kept its full height and was
  clamped over it. A menu above or below its anchor is now capped to the room on that side, the
  side with more room when the list fits on neither, and scrolls; in the page, in a container and
  in the top layer alike. An open menu also follows its anchor when a panel around it scrolls,
  not only the window; its own list scrolling does not move it.

- **Menu: the divider no longer collapses in a menu that scrolls (#305).** The list is a flex
  column, and the divider, the one item without a minimum size, shrank to 0 once the list was
  taller than the menu: a long select showed the divider's margins but no line.

- **Checkbox: the check icon without the HTML sink, and form sync without repeated validity
  (#304).** Each checkbox parsed the icon's markup through `innerHTML`; it is now built once with
  DOM APIs and cloned, the same nodes, so no Trusted Types policy is involved. A web component set
  its validity on its internals on every property set; it now skips it while the control stays
  valid, and the form value and validity still read exactly right straight after a set.
- **Progress: the indeterminate circular indicator keeps its track (#303).** It drew only the
  moving arc. M3 shows indeterminate indicators moving along a fixed track, and the Expressive
  `CircularWavyProgressIndicator` draws one; the track now runs around the rest of the circle,
  clear of both ends of the arc by the determinate gap, turning with it and never waved, flat and
  wavy alike.
- **Text field: no computed-style read per field, and one layout pass for many (#302).** Each
  field started a timer that read `getComputedStyle(input)` to guess an autofill from its
  background colour, a forced style recalculation per field. The stylesheet already runs an
  `onAutoFillStart` animation on `:-webkit-autofill`, which the input listens for; it now runs on
  `:autofill` too, and the check reads the `:autofill` state, not styles, so the timer is gone.
  The label still floats on autofill (the stylesheet's `:has(:autofill)`). The placement of the
  outlined notch and of prefix and suffix is batched: fields scheduled together are all measured,
  then all written, instead of one forced layout each.

- **Svelte: callbacks are not snippets (#299).** Any function prop but `children` and a
  lower-case `on…` was rendered as a named snippet, so `onClick`, `onChange` or a callback in a
  spread object was called during render. Only a prop named after a slot the element declares is
  a snippet now, as in React and Solid.
- **`mtrl/react/jsx` and `mtrl/solid/jsx`: the slot attribute, and React's events (#299).**
  `<m-button label="Save">` type-checks: the slot attribute (`label`) is markup too. On a bare tag
  React 19 gives an `on<event>` prop in lower case the element's own event, so
  `onchange={(e) => e.detail.checked}` is typed; `onChange` stays React's synthetic event, which
  has no `detail`. React 18 sets no event props on a custom element.
- **Solid: named slots keep their wrappers (#299).** New default-slot children rebuilt every
  named slot's wrapper; each is rebuilt only when its own prop changes now.

- **Adapters: named slots and snippets are no longer dropped (#296).** Vue rendered only the
  default slot, so `<template #actions>` disappeared; each named slot's nodes now carry
  `slot="<name>"`, and text is wrapped to carry it. Svelte passed a snippet to the attribute of its
  name (`headline`) and rendered none; each named snippet now renders into its slot. Svelte
  attachments (`{@attach}`) reach the element: they are symbol-keyed props, which the spread
  skipped.

- **Elements: a slot's `label` is a real property (#293).** `button.label = "Save"` created a
  plain JavaScript property and changed nothing (Solid, which always sets properties, hit it).
  On `<m-button>`, `<m-extended-fab>`, `<m-switch>` and `<m-checkbox>` the property now reads the
  `label` attribute, else the element's text, as `label` on a native `<option>`; setting it
  writes the attribute, which updates the text, also on an element created without one.

- **Baseline declares the status colours (#291).** The default theme had no `success`,
  `warning` or `info` role, nor their `on-` pairs, which every generated theme has, so
  `createBadge({ color: 'success' })` (and warning, info) had no background under it. Baseline
  now declares them light and dark, in `mtrl/styles/base` and `mtrl/themes/baseline`, with the
  generated themes' values (one `status-roles-*` mixin in `_base-theme.scss` for both).

- **`surface-variant` is a theme role (#291).** The disabled filled card's container reads
  it (Compose's `FilledCardTokens.DisabledContainerColor`), and no theme declared it, so that
  card lost its background. It is in `THEME_ROLES` now, so `schemeToTokens` requires it (as
  `surfaceVariant` from material-color-utilities). The generated themes take
  material-color-utilities' value. Baseline takes Compose's (`#E7E0EC` light, `#49454F`
  dark), and each hand-kept theme takes tones 90 and 30 of its own neutral variant palette.

- **The framework adapters tree-shake (#290).** One component from `mtrl/react`, `mtrl/vue`,
  `mtrl/solid` or `mtrl/svelte` shipped the whole library: the switch was 174.9 KB gzip against
  11.7 KB for its element. Each adapter component is now its own module, importing only its
  element and that element's CSS; the index only re-exports, and the calls are `/*#__PURE__*/`.
  The switch is now 12.6 KB, and every component's adapter import is within 2 KB of its element's.
  `bun run adapters:size` checks it in CI with Bun (every component) and Vite (the switch, and a
  switch with a button).

- **Divider insets follow the writing direction (#288).** They were physical margins, so in
  right-to-left the start inset landed on the end; they are logical margins now.

- **A small badge is visible when created (#287).** Its empty label, a dot's normal state,
  counted as nothing to show, so `createBadge({ variant: 'small' })` started hidden;
  `setLabel` already knew better.
- **Progress: one disabled state (#287).** Created disabled, the bar had `aria-disabled`;
  `disable()` later set only the class, and `enable()` left a creation-time `aria-disabled`
  behind. Both ways now set and clear the same state.
- **Modal sheets outside the top layer are modal (#287).** A bottom or side sheet with
  `variant: 'modal'` and no `layer: 'top'` kept neither Tab inside nor the page inert. While
  open, the page is inert and Tab wraps in the sheet; closing or destroying it restores the page.
- **Dialog buttons: `size` applies (#287).** It was accepted and dropped.

- **Dialog: `confirm()` settles however the dialog closes, confirms last, and shows its message as
  text (#286).** It resolved only through its two buttons, so closing the dialog with Escape,
  the scrim or `close()` left the promise pending forever; it now resolves `false` then. The
  confirming button came first; it now comes last, as M3 orders a dialog's actions. The message
  went into `innerHTML`; it is text now, so a message carrying user input can't inject markup.
- **Progress: a value past the range is clamped everywhere (#286).** `setValue(150)` drew 100
  but reported 150 in `aria-valuenow`, the label, `getValue()` and `change`; and a value past the
  range at creation was stored as given. The value is clamped to 0…max once, and that value is
  the one drawn, announced, labelled and emitted.

- **Dead declarations removed (#285).** The card wrote a `--mtrl-card-elevation` property on
  hover, drag and creation that no stylesheet read; elevation comes from the card's classes, so
  the writes and the unread default are gone. The bottom app bar's corners referenced an
  undefined `--mtrl-sys-shape-medium` (they rendered square, which is M3's); the declarations
  are gone.

- **`<m-switch>`: `error` updates, and supporting text no longer ends the error (#284).** The
  `error` attribute had no update, so setting or removing it after creation did nothing; and
  `setSupportingText()` / `removeSupportingText()` set the error state themselves, so changing
  the text ended an error the switch was still in. `setError()` owns it now;
  `setSupportingText(text, true)` colours the text only, and a helper on screen follows the
  switch's error state.
- **Extended FAB: `collapse` and `expand` reach `on()`, `<m-extended-fab>` and the adapters
  (#284).** They were only DOM events on the inner element, without `composed`, so they never
  left the element's shadow root and the emitter never had them. They now also go through the
  emitter (`ExtendedFabEvents` types them), the element re-dispatches them from the host, and
  the adapters get `onCollapse` / `onExpand`.

- **Checkbox and switch: Space (and Enter, with `enterToggles`) activate the control as a click
  does (#282).** The key handler set `checked` by hand, so on a checkbox in the mixed state it
  left `indeterminate` true, keeping the dash and the mixed class, and it fired `change` with no
  `input` before it. It now clicks the input: `indeterminate` clears, `checked` toggles, `input`
  then `change` fire once, and a disabled control stays as it is.

- **`--mtrl-sys-state-focus-state-layer-opacity` and `…-pressed-…` read 0.1, not 0.12
  (#281).** The baseline theme wrote the state opacities out by hand, with the Material 2
  0.12 for focus and pressed, while every component compiles in M3's 0.1 from `$state`. Only
  CSS that read the custom properties saw 0.12. The theme now emits them from `$state`, so the
  two cannot drift again.

- **Text field colours and states, per the M3 tokens (#277).** The placeholder was always
  transparent; it shows in on-surface-variant while the field is focused or has no label. The
  outlined label rested at 50% opacity (under 4.5:1); it is on-surface-variant at full strength.
  The filled indicator is on-surface-variant, not outline; the filled field has a hover state (an
  on-surface 8% layer and an on-surface indicator), and in error the indicator is 1dp at rest,
  2dp only when focused, with on-error-container on hover, as the outlined label and trailing
  icon now have too; the outlined label turns on-surface on hover. Only the label, the trailing
  icon and the caret take the error colour, not the leading icon or the affixes; prefix and
  suffix are on-surface-variant. The caret is primary (error in error). Icons are 24px at full
  colour, not 20px at 85%. Disabled text is on-surface at 38% rather than the whole input faded,
  so the filled container is the 4% it should be and the outlined field gets none; the
  supporting text dims too.

- **Text field: label rules that never matched, and supporting text and error state out of step
  (#276).** The label comes before the input, so every `input ~ label` rule matched nothing:
  a value the script hadn't seen, or autofill, left the label resting over the text, and an input
  disabled directly kept a full-strength label. They key off the field with `:has()` now; the
  wrong autofill colours and backgrounds they carried are gone. `supportingTextElement` is the
  element on screen, not the one the field was created with; ending an error restores helper
  text set through the API; and replacing or removing the supporting text no longer ends the
  field's error state, which `setError()` alone owns (`setSupportingText(text, true)` colours
  the text only). `density` reaches the input. `<m-textfield>` drops its workaround for the
  error class.

- **Event handlers typed `never` (#275).** `EventCallback`, the handler type of every
  `on()` that doesn't name its events, was `(...args: never[]) => void`, so a handler's
  inferred parameter was `never` and no payload could be read without a cast. It now gets
  `unknown`, to narrow; a handler that declares its payload type is accepted as before.
  `withEvents<Events>()` and `EventComponent<Events>` take an optional event map, so a factory
  built on them (mtrl-addons' form and color picker, for one) gets `on` and `off` that check
  each event's name and payload. Without a map nothing changes.

- **Types the runtime already took (#271).** `DrawerConfig` has `ariaLabel`, which the drawer
  always read; a segmented button's `mode` takes `'single'` / `'multi'` as well as the enum, as
  its `density` already did.
- **Select's menu class and Progress's duplicate classes (#268).** Found by md3.io's docs
  audit. Since `class` stopped being prefixed, the select passed `select__menu` bare, so
  `.mtrl-select__menu` matched nothing; it is prefixed now, and the rules under it, which never
  applied (a 460px max width, a 4px margin, fade classes nothing set), are gone. Progress roots
  no longer carry unprefixed `progress progress--linear` copies of their classes.

### Deprecated

- **Chips set `change`: the array and the second argument (#289).** The payload is still the
  array of selected values, and the changed value still comes second, so `(selectedValues,
  changedValue)` handlers keep working. Read `selected` and `changed` instead: both go in the next
  prerelease.

- **Tooltip: `rich` (#288).** It was never read. A rich tooltip is `variant: 'rich'`, and the
  content is always text. Removed in 1.0.

- **Dialog buttons: `color` (#287).** It never had an effect: the button has no colour option,
  and M3's dialog actions are text buttons in the dialog's own colours. Removed in 1.0.

- **Card: `withElevation` (#285).** It only wrote the unread `--mtrl-card-elevation`; it is a
  no-op now, and the card no longer composes it. Removed in 1.0.

- **Themes `material`, `winter`, `browngreen` and `legacy` (#280).** Still importable and in
  the full stylesheet in 0.10, removed in 1.0. Use `baseline` for `material` (which never matched
  it), `ocean` for `winter` and `brownbeige` for `browngreen`, their near-duplicates; `legacy` has
  no replacement.

- **Text field:** `TEXTFIELD_CLASSES.LABEL_FLOATING`, applied and styled nowhere (#268).
- **`getThemeColor('sys-color-X-rgb')`** (`mtrl/core/utils`): the `-rgb` twins are no longer
  declared (#281), so the call now derives the `'r, g, b'` triplet from `sys-color-X`. It
  keeps working until the next major; read `getThemeColor('sys-color-X', { alpha })` instead.

### Removed

- **`_bluekhaki.scss` and `_greenbeige.scss` (#280).** Two theme sources that were never
  built, exported or referenced.

## [0.10.0-next.3] - 2026-09-29

The third prerelease of 0.10.0, on the npm `next` tag (`npm install mtrl@next`); `latest`
stays at 0.9.8. Every component now ships as a custom element with React, Vue, Svelte and
Solid components: 20 more since next.2, among them the overlays (menu, select, split button,
tooltip, snackbar, dialog, sheets, the modal drawer and rail), which open in the browser's top
layer from inside their shadow root through a new `layer: "top"` option on their factories.
The element API gained state events, which leave a form value untouched, and the options
md3.io's playgrounds needed. On the conformance side, search is reworked (contained style,
combobox semantics, top layer), the time picker edits a draft until OK, and focus is read from
the component's own root in every factory, inside shadow roots too.

### Added

- **Elements: state events that leave the model clean.** An event spec with `state: true`
  reports a change beside the model (`open`, `expanded`): dispatching it does not mark the
  element dirty, so the model's attribute still moves it. The open and close events of
  `<m-dialog>`, the sheets, `<m-menu>`, `<m-snackbar>` and `<m-drawer>` are state events;
  `<m-drawer>`'s marked its `value` dirty before.
- **Elements: `<m-navigation-rail>` `expand` and `collapse` events (#257).** Dispatched when the
  user or a method changes `expanded`, after the attribute reflects it, and not when the
  attribute is what changed. They leave the rail clean, so frameworks can keep `expanded` as
  state and drive a modal rail from it.
- **Elements: `<m-dialog>` `size`, `close-button`, `subtitle`, `divider`, `footer-alignment`,
  `no-close-on-scrim-click` and `no-close-on-escape` (#257).** The factory's `size`,
  `closeButton`, `subtitle`, `divider`, `footerAlignment`, `closeOnOverlayClick: false` and
  `closeOnEscape: false`; `cancel` is still dispatched on Escape.
- **Elements: `<m-bottom-sheet>` `expanded`, with `expand` and `collapse` events (#257).**
  `expanded` reflects the full height as `open` reflects showing; set while closed, the sheet
  opens expanded. The events come from the user and the methods, closing from the full height
  included, and leave the element clean.
- **Elements: `<m-side-sheet>` `width` (#257).** The factory's `width`, in pixels.
- **Elements: `no-close-on-scrim-click` and `no-close-on-escape` on the sheets and
  `<m-drawer modal>` (#257).** The sheets' `closeOnScrimClick: false` and `closeOnEscape:
  false`; on the drawer, whose factory has one `dismissible` for both, each is refused on its
  own, in place.
- **Elements: `<m-menu>` `color`, `no-close-on-select`, and `<m-menu-item gap>` (#257).** The
  factory's `color` (`vibrant` for the vertical menu), `closeOnSelect: false`, and its gap
  items, which split the vertical menu into groups; `<m-split-button>` reads gap items too.
- **Elements: `<m-tooltip>` `no-show-on-hover` and `no-show-on-focus` (#257).** The factory's
  `showOnHover: false` and `showOnFocus: false`.

- **Elements: `<m-search>` with `<m-search-suggestion>`.** Form-associated: the query is
  `value`, the model and the form value, under the host's `name`. Suggestions are declared
  as children (`value`, text or `label`, `icon`, `group`) and redrawn in place once per
  change, not at all when they come back the same, so an app can replace them as the user
  types. `placeholder`, `variant`, `view-mode` (`docked`/`fullscreen`), `full-width`,
  `disabled`, `aria-label` and `open` (reflected) update in place; `leading-icon`,
  `trailing-icon`, `avatar` and their labels recreate it. Events: `input`, `change` on
  Enter, `select`, `open`, `close`, and `action` for the trailing icon and avatar; methods
  `show()`, `close()` and `focus()`. The open view is the factory's, in the top layer.
- **Tooltip: `layer: "top"`.** With the option the tooltip renders after its target instead
  of on `document.body` (or stays where its owner put it), in the target's tree, a shadow
  root's included, and is shown in the top layer as a `popover="manual"` element, placed in
  viewport coordinates. It leaves the top layer after its exit transition. Without popover
  support the option does nothing. The default tooltip is unchanged.
- **Snackbar: `layer: "top"`.** With the option the snackbar is a `popover="manual"` element,
  shown in the top layer where its owner put it or on the body, at its usual place. While a
  modal `<dialog>` is open, the rest of the page is inert, so it opens inside the topmost
  one (found from focus, or in the document and its open shadow roots), carried in a shadow
  root with its own root's stylesheets when it comes from another tree. It follows the
  modals while it shows: into one that opens, back to the one below or home when its modal
  closes, staying open with its timer running and closing once. Without popover support the
  option does nothing. The default snackbar is unchanged.
- **Elements: `<m-tooltip>`.** The target is `for` (an id in the element's root, then the
  document) or the `target` property; the text is `text` or the element's text; `position`,
  `variant`, `show-delay`, `hide-delay`, and `show()`/`hide()`. The surface stays in the
  element's shadow root, in the top layer. The target is described by the text: its
  `aria-describedby` names the host, which carries the text as an `aria-hidden` label.
- **Elements: `<m-snackbar>`.** The message is `message` or the element's text; `action`,
  `dismissible`, `close-label`, `duration`, `position`, `queue-behavior`, the `open`
  property, `show()`/`hide()`, and the `open`, `action` and `close` events (`detail.reason`).
  It shares the factory's queue and opens in the top layer, above modal dialogs.
- **Menu: `layer: "top"`**, and a top-layer helper in `mtrl/core/dom`. With the option the
  menu renders next to its opener instead of on `document.body` or `container`, and is shown
  in the browser's top layer as a `popover="manual"` element: above any z-index, out of any
  clipping parent, and inside the opener's shadow root with that root's styles. It is placed
  in viewport coordinates with the same flip and clamp, keeps its own dismissal (a close
  emits `close` once), and closes if something else hides it; submenus open in the top layer
  too. Without popover support the option does nothing. The helper is `showInTopLayer`
  (`popover-auto`, `popover-manual` or `modal`), `hideFromTopLayer`, `onTopLayerClose`, which
  reports the browser's own closes, and `supportsTopLayer`. The default menu is unchanged.
- **Menu: a top-layer menu in another shadow root than its opener** stays open when focus
  moves into it. The opener's blur names the shadow host there, not the menu, and closed it
  right after a pointer opened it. Menus without `layer` are unchanged.
- **Select: `layer: "top"`**, passed to its menu: the listbox renders beside the field, in the
  field's tree, and opens in the top layer; focus moving into it does not count as leaving
  the select. The default select is unchanged.
- **Split button: `layer: "top"`**, passed to its menu, which then renders beside the trailing
  button in the top layer. The default split button is unchanged.
- **Elements: `<m-menu>` with `<m-menu-item>` children**, and `Menu` and `MenuItem` in the
  adapters. Items declare `value`, their text or `label`, `icon`, `shortcut`,
  `supporting-text`, `disabled`, or `divider`; nested items are a submenu. `anchor` is the
  opener's id (the menu's root first, then the document), or as a property an element. The
  surface stays in the element's shadow root and opens in the top layer. `open` reflects the
  state as on `<details>`, with `show()`, `hide()` and `toggle()`; `open`, `close` and
  `select` (`{ value }`) are dispatched. Items update in place.
- **Elements: `<m-select>` with `<m-select-option>` children**, and `Select` and
  `SelectOption` in the adapters. A form-associated select: `value` is the model and the form
  value, with `change`; `label`, `variant`, `required` (reported as `valueMissing`),
  `disabled`, `supporting-text`, reset, restore and `<label for>` as on `<m-textfield>`.
  Options declare `value`, their text or `label`, `icon` and `disabled`, and update in place.
  The listbox opens in the top layer.
- **Elements: `<m-split-button>`**, with `<m-menu-item>` children as its menu, and
  `SplitButton` in the adapters. The text or `label` is the leading action, whose native
  `click` is the element's; a chosen item dispatches `select` (`{ value }`). `variant`,
  `size`, `disabled` and `icon`; the menu opens in the top layer.
- **Dialog: `layer: "top"`**. The dialog itself becomes a `<dialog>`, rendered in place in
  `container` and kept there when it closes, and opens with `showModal()`: in the top layer,
  the page outside inert (a shadow root's page too), the scrim its `::backdrop`, fading as
  the overlay did; the overlay element is not used. Escape arrives as the dialog's `cancel`
  and closes it through `close()`, once; a press and release on the backdrop closes it as a
  click on the overlay did; focus goes in on open and back to the opener; Tab wraps through
  slotted content. It animates out in the top layer. Without `showModal()` the option does
  nothing, and the default dialog is unchanged.
- **Bottom sheet: `layer: "top"`** for the modal variant: the root is a `<dialog>` shown with
  `showModal()`, the scrim its `::backdrop`, Escape its `cancel`, a click beside the sheet the
  scrim's click, Tab wrapped inside; the sheet slides as before, in and out of the top layer.
  Standard sheets and the default modal sheet are unchanged.
- **Side sheet: `layer: "top"`** for the modal variant, as for the bottom sheet.
- **Drawer: `layer: "top"`** for the modal variant: the root is a `<dialog>` shown with
  `showModal()`, which makes the whole page inert where the drawer's own `inert` walk stopped at
  a shadow root (#249); the scrim is its `::backdrop`, Escape its `cancel`, and a drawer opened
  before it is on the page is shown once it is. The standard drawer and the default modal
  drawer are unchanged.
- **Elements: `<m-dialog>`**, and `Dialog` in the adapters. The top-layer dialog in the
  element's shadow root. Slots: `headline` (the `headline` attribute is its fallback), which
  names it, the default slot, which describes it, and `actions`. `open` shows it and reflects
  it, as on `<dialog open>`; `fullscreen` is the full-screen dialog; `aria-label` names one
  without a headline. `show()` and `close()`; `open`, `close`, and `cancel` on Escape, which
  `preventDefault()` refuses.
- **Elements: `<m-bottom-sheet>`**, and `BottomSheet` in the adapters. Slots `headline` and
  the default one; `open` (reflected), `modal` (the top-layer modal sheet; standard without
  it), `headline`, `no-drag-handle`, `aria-label`; `show()`, `close()`, `expand()`,
  `collapse()`; `open` and `close` events.
- **Elements: `<m-side-sheet>`**, and `SideSheet` in the adapters. Slots `headline` and the
  default one; `open` (reflected), `modal`, `headline`, `position`, `no-close-button`,
  `aria-label`; `show()` and `close()`; `open` and `close` events.
- **Elements: `<m-drawer modal>`**: the modal drawer in the top layer. `open` reflects it
  closing on Escape or the backdrop, and the drawer dispatches `open` and `close`.
- **Elements: `<m-navigation-rail layout="modal">`**: the modal rail, a `<dialog>` shown with
  `showModal()` while expanded; `expanded` reflects Escape and the backdrop collapsing it.
- **Elements: `<m-navigation-rail>` with `<m-navigation-rail-item>` children**, and
  `NavigationRail` and `NavigationRailItem` in the React, Vue, Svelte and Solid adapters.
  The standard rail: a navigation landmark named by `aria-label`, each item a button, or a
  link with `href`, declaring `value`, `icon`, `selected-icon`, `badge` (empty for the dot),
  `badge-label` and `disabled`. `value` is the model, with `change` on a click or Enter;
  `expanded` reflects the menu button as `open` does on `<details>`, `no-toggle` drops it,
  and `slot="header"` takes a FAB. Items update in place.
- **Elements: `<m-drawer>` with `<m-drawer-item>` children**, and `Drawer` and `DrawerItem`
  in the adapters. The standard (in-page) drawer, named by its `headline` or `aria-label`:
  items declare `value`, `icon`, `badge` and `disabled`, or with `type="section"` and
  `type="divider"` a section headline and a divider. `value` is the model, with `change`;
  `open` and `headline` apply in place, `position`, `width` and `dense` recreate it.
- **Elements: `<m-top-app-bar>`**, and `TopAppBar` in the adapters. Children are the
  headline (`headline` is the text when there are none), `slot="leading"` the navigation
  icon button and `slot="trailing"` the actions. `type` (`small`, `center`, `medium`,
  `large`) changes in place; `scroll-threshold`, `no-scroll` and `no-compress` set the
  scrolled state, and `scroll-target` follows an element's scroll instead of the window,
  as `setScrollState()` does from script.
- **Elements: `<m-bottom-app-bar>`**, and `BottomAppBar` in the adapters. Children are the
  actions and `slot="fab"` the FAB, at the end or with `fab-position="center"` in the
  middle; `auto-hide` hides it on a scroll down, `show()` and `hide()` from script.
- **Elements: `<m-button-group>` with `<m-button-group-item>` children**, and `ButtonGroup`
  and `ButtonGroupItem` in the React, Vue, Svelte and Solid adapters (`MButtonGroup` and
  `MButtonGroupItem` in Vue). Each item declares a button (its text or `label`, `value`,
  `icon`, `selected-icon`, `aria-label`, `disabled`, `selected`); the group takes the
  factory's `variant`, `kind`, `selection`, `required`, `size`, `shape`, `labels`,
  `orientation`, `density`, `equal-width` and `disabled`, and is named by `aria-label`. With
  `selection="single"` or `"multi"`, `value` is the default selection (comma-separated when
  multi) and the live property (a string, or an array when multi), with `change` and
  `{ value }`; every press dispatches `action` with `{ value, index }`. Items relabelled,
  given an icon or disabled update the group in place; the rest rebuilds it, keeping the
  selection.
- **Elements: `<m-chips>` with `<m-chip>` children**, and `Chips` and `Chip` in the React,
  Vue, Svelte and Solid adapters (`MChips` and `MChip` in Vue). Each `<m-chip>` declares a
  chip (its text or `label`, `value`, `variant`: filter by default, assist, input or
  suggestion, `icon`, `trailing-icon`, `avatar`, `remove-label`, `selected`, `disabled`,
  `elevated`); the set is a grid with one Tab stop, named by `aria-label` or its `label`,
  multi-select unless `selection="single"`, with `selection-required`, `scrollable`,
  `vertical` and `label-position`. `value` is the default selection (comma-separated when
  multi) and the live property (an array, or a string when single), with `change` and
  `{ value }`; removing an input chip dispatches `remove` with `{ value }`. Chips added at the
  end, removed, relabelled or disabled update the set in place. In-place updates of any
  element's children no longer re-dispatch what they make the factory emit.
- **Elements: `<m-list>` with `<m-list-item>`**, and `List` and `ListItem` in the React,
  Vue, Svelte and Solid adapters. Each item declares a row (its text or `headline`,
  `overline`, `supporting-text`, a leading icon, avatar or image, a trailing icon or text,
  `value`, `disabled`, `selected`), or a divider or subheader with `kind`. `selection` is
  `single`, `multiple` or `none`; `value` is the live selection and the model, `values` all
  of it, and a row dispatches `activate` and then `change`. Items update in place.
- **Elements: `<m-card>`**, and `Card` in the adapters. A container whose regions are
  slots: `media`, the header's `avatar`, `headline`, `subhead` and `header-action`, the
  default slot for supporting content, and `actions`. `variant`, `clickable` (a button
  named by its headline), `full-width`, `disabled` and `aria-label`.
- **Elements: `<m-carousel>` with `<m-carousel-item>`**, and `Carousel` and `CarouselItem`
  in the adapters. Items declare `src`, `alt`, a label, `description`, `button-text`,
  `button-url` and `value`; the carousel takes the layout `variant` and the item sizing
  attributes, with the current `index` as the model, `change` as it moves, and `next`,
  `prev` and `goTo`. Items update in place.
- **Elements: `<m-datepicker>`**, and `Datepicker` in the adapters. A form-associated date
  picker whose own field is its trigger: `value` is the model and the form value, an ISO date
  (`YYYY-MM-DD`), or with `selection-mode="range"` a `start/end` interval, with `change`
  (`{ value }`) on commit: Save in the `modal`, `modal-input` and `fullscreen` variants, which
  open in the top layer, and each date chosen in the `docked` one. `min`, `max`,
  `date-format`, `label`, `supporting-text`, `required` (reported as `valueMissing`),
  `disabled`, `readonly`; reset, restore and `<label for>`. `open` reflects the calendar as on
  `<dialog open>`, with `show()` and `close()`, and `open` and `close` are dispatched.
- **Elements: `<m-timepicker>`**, and `Timepicker` in the adapters. A form-associated time
  picker with no field of its own, opened by `show()`, the `open` attribute (reflected) or a
  `<label for>`, in the top layer. `value` is the model and the form value, a 24-hour
  `HH:MM` (`HH:MM:SS` with a `step` under a minute) as on `<input type=time>`, or `""`
  until one is set or confirmed. The dial edits the factory's draft (#262): `input`
  (`{ value }`) as it moves, `change` (`{ value }`) when OK commits a different time (or
  fills an empty picker), and Cancel, Escape or the backdrop discard it. `format`, `type` (dial or input) and `orientation` change in place; `min`,
  `max` and `step` (seconds, as the minute or second step); `label`, `required`
  (`valueMissing`), `disabled`; reset and restore; `open` and `close` events.
- **Elements: the remaining factory options (#263).** `<m-dialog>` `animation` (`scale`,
  `slide-up`, `slide-down`, `fade`); `<m-bottom-sheet>` `max-width` (pixels, 640 by default);
  `<m-navigation-rail>` `no-ripple`; `<m-timepicker>` `show-seconds`, which shows seconds
  with a minute `step` (`HH:MM:SS`); `<m-datepicker>` `initial-view` (`day`, `month`, `year`)
  and `close-on-select`. The factories read each once: a change recreates the component.

### Fixed

- **Keyboard and focus inside a shadow root (#244).** Factories found the focused element
  with `document.activeElement`, which is the shadow host when focus is inside a shadow
  root: the navigation rail's and the drawer's arrow keys did nothing there, a menu's arrows
  jumped back to the first item, a chip removed from the keyboard dropped focus, a list or
  rail rendering again lost the focused item, a select lost its focused styling, a search
  collapsed with focus back in its field, a modal drawer or rail let Tab out, and a
  dialog, modal sheet, modal drawer or snackbar returned focus to the host rather than its
  opener. They now read their own root through
  `activeElementOf(node)` in `core/dom`, and an overlay saves the focused element through
  open shadow roots with `deepActiveElement()`. `<m-navigation-rail>` and `<m-drawer>` drop
  the key handlers that covered for it.
- **Search: events and controls found building `<m-search>` (#264).** Enter on the
  suggestion the arrows reached selects it without first submitting the typed text; a click
  or a keystroke in an input that already has focus reopens the view; emptying the query
  (the clear button, Escape, `clear()`) emits `input` with the empty value before `clear`;
  `trailingItems[].onClick` is wired, and `setLeadingIcon`, `setTrailingItems`,
  `addTrailingItem` and `removeTrailingItem` work (they only warned); an avatar is a
  button when it has `onClick`, and otherwise an image out of the tab order (it was a
  focusable div with no role); suggestions take `supportingText`, as a 72dp two-line item;
  the icon buttons inherit the font inside a shadow root.
  `<m-search>` drops its two workarounds (the Enter filter, and `clear` mapped to `input`),
  its avatar is a button, and it takes `min-width` / `max-width` (pixels or a CSS length, in
  place), `no-clear-button`, `no-expand-on-focus` and `no-collapse-on-blur` (#263).
- **Search: `minWidth` and `maxWidth` apply (#261).** They were documented and given
  defaults, and nothing read them: the stylesheet's 360dp and 720dp applied whatever was
  passed. They now set `--mtrl-search-min-width` and `--mtrl-search-max-width` on the root.
- **Search: the open view no longer moves or covers the page (#256).** A docked view grew
  in the page's flow and pushed everything below it down; a full-screen search covered the
  whole page even as a bar. Opening now shows the bar and its results in the top layer,
  over the bar's place, which the page keeps: docked under the bar over a 0.32 scrim (a
  press on it closes the view), full screen as a modal `<dialog>` (`showModal()`: the page
  is inert, Escape cancels). A clipping parent no longer hides the results. Moving focus to
  the view's own back or clear button no longer closes it, and hovering a suggestion no
  longer selects it for the next Tab.
- **Search: accessibility and M3 tokens (#258).** The input is a combobox that controls
  the suggestions listbox (`role="combobox"`, `aria-expanded`, `aria-controls`,
  `aria-autocomplete="list"`), and the arrows move `aria-activedescendant` through the
  options; a polite status announces how many suggestions show. The icon buttons are 48dp
  tap targets (they were 24dp) with 8% hover and 10% focus and pressed layers and the 3dp
  `secondary` focus ring; the bar has an 8% hover layer. Suggestions are 56dp one-line list
  items, and the option the arrows reach looks focused. The divider is `outline`. The
  suggestions listbox stays in the DOM, hidden, while the search is a bar.
- **Elements: `<m-drawer>` keeps its default `value` when items are completed after
  upgrade.** An item without a label is left out until it has one; a clean drawer now takes
  its `value` attribute again when the items are reconciled, as the rail does (#247).
- **Elements: `<m-list>` `activate` and `<m-button-group>` `action` leave the model clean.**
  They report a press, and `change` carries the selection; they marked the element dirty, so
  its `value` attribute stopped moving it. `<m-chips>` `remove` still does: removing a
  selected chip changes the selection, and no `change` comes with it.
- **Bottom sheet: `peekHeight` sets the partial height.** The option was declared, with a
  documented default of 56, and did nothing: the partial sheet was always its content up to
  half the screen. Set, it is now the partial state's height in pixels; unset, the partial
  state is unchanged. `<m-bottom-sheet>` takes it as `peek-height`.
- **Elements: `<m-navigation-rail>` keeps its default `value` when items are completed after
  upgrade (#247).** An item without an icon is left out until it has one, as frameworks set
  attributes after creating the child; a clean rail now takes its `value` attribute again when
  the items are reconciled, so the default destination is selected once its item is complete.
- **Time picker: `minTime`, `maxTime`, `minuteStep` and `secondStep` are applied
  (#254).** They were accepted and documented, and did nothing. Dial numbers and AM/PM
  that cannot be reached are disabled (at 38%), a pointer between labels picks the nearest
  step, a picked time outside the limits moves to the nearest one inside, and a typed time
  is held to them when committed (on change or Enter), not while typing. `setValue` is not
  held to them.
- **Time picker: focus inside a shadow root (#254).** The dial kept focus on its numbers
  when its face changed, and closing returned focus to the opener, only when the document
  could see them; inside a web component it saw the host.
- **Time picker: M3 sizes and colours in every variant (#250).** Dial mode's boxes are
  96x80dp in Display Large (114dp wide in the 24-hour vertical layout), the colon 24dp and
  on-surface. Input mode's fields are 96x72dp in Display Medium, labelled Hour and Minute
  below them, and the focused one turns primary-container inside a 2dp primary outline (the
  selected colours never showed: the number-field rule overrode them). AM/PM is 52x80dp
  (52x72 in input mode, 216x38 lying flat in the horizontal layout), 12dp from the time,
  with a 1dp outline and divider; the unselected half is transparent. In right-to-left
  layouts the time still reads left to right and AM/PM moves to the other side. Dark
  colours come from the theme: the `prefers-color-scheme` overrides and the surface-tint
  overlay are gone, and so is the phone-width shrink of the fields.
- **Date picker: focus inside a shadow root (#253).** It read `document.activeElement`,
  which stops at the shadow host, so inside a web component Tab no longer wrapped in the
  modal, a swipe or the growing full-screen list lost the focused day, and closing could
  return focus to the host rather than the control that opened it. It now reads focus from
  its own root, and the opener through open shadow roots.

### Changed

- **Search: the contained style by default, with `variant: 'divided'` for the baseline
  (#259).** M3 marks the divided style "not recommended, use contained" in M3 Expressive,
  and it was the only one mtrl drew. Contained keeps the bar's pill and filled container
  when focused and gives the results their own container: docked 2dp below the bar with
  12dp corners, full screen on `surface-container-low` with the bar inset 12dp. `variant:
  'divided'` (and `setVariant()`) keeps the look apps had. The results reveal on the
  emphasized decelerate curve, not with reduced motion; the never-driven `--expanding` and
  `--collapsing` classes are gone.
- **Time picker: edits are a draft until OK (#260).** Every move of the dial was the value,
  with a `change` each time, and Cancel kept it; in M3, Cancel discards and OK commits, as
  the date picker already did. While open, the dial, fields and AM/PM edit a draft,
  reported by a new `input` event (and `onInput`). OK commits it with one `change` (if it
  differs), then `confirm`, both while the picker is still open, then `close`; Cancel,
  Escape and the backdrop put the committed value back and emit `cancel` before `close`.
  `getValue()`, `getTimeObject()` and the form value are the committed time throughout;
  `setValue` still commits directly. The dialog now stays in the component's element
  (it was appended to `document.body`; `open()` adds an element the app never placed to
  the page), so the root's `click` and `keydown` leave out the dialog's own, and Enter in
  its fields does not submit a surrounding form. New `disabled`, `enable()`, `disable()`
  and `isDisabled()`: a disabled picker does not open.
- **Time picker: `change` fires once per new value (#254).** `setFormat` no longer emits
  `change` (the value is 24-hour whatever the display, and it emitted without calling
  `onChange`), and `setValue` notifies only when the value differs, with the event and
  `onChange` together.

### Deprecated

- **Time picker (#254):** `closeOnSelect` (never applied; the picker is confirmed with
  OK), `TIMEPICKER_DIAL` (not the dial's geometry, which is CSS), `TIMEPICKER_Z_INDEX`
  (the native top layer needs none), `TIMEPICKER_CLASSES` (use `TIMEPICKER_SELECTORS`;
  its `DIAL_CENTER` and `PERIOD_ACTIVE` now name the classes the picker uses), and the
  selectors `MODAL`, `DIAL_CANVAS` and `DIAL_HAND`, which match nothing.

## [0.10.0-next.2] - 2026-09-29

The second prerelease of 0.10.0, on the npm `next` tag (`npm install mtrl@next`); `latest`
stays at 0.9.8. Fourteen components now ship as custom elements with React, Vue, Svelte
and Solid components: icon button, FAB, extended FAB, checkbox, radios, slider, text field,
progress, loading indicator, badge and divider join button, switch and tabs, and every
element's model attribute now behaves as on native controls. On the conformance side, the
time picker gets an accessible dial and a native modal, the date picker a full-screen
variant and a scrolling year picker, and the outlined text field an M3 notched outline.

### Added

- **Date picker: a full-screen variant, `variant: 'fullscreen'`.** The m3.material.io
  full-screen picker, recommended on compact screens and the range picker's form: the whole
  viewport, no corners, a close (x) icon button and **Save** above a Title Large headline,
  one weekday row, and the months in a vertically scrolling list with Title Small subheads
  ("To navigate across months, scroll vertically"). The list renders a window of months
  around the focused one, within `minDate` and `maxDate`, and extends it by a year as it
  nears either end without moving what is shown. Selections are drafts until Save, as in
  the modal (#229).
- **Elements: `<m-progress>`, `<m-loading-indicator>`, `<m-badge>` and `<m-divider>`**, and
  `Progress`, `LoadingIndicator`, `Badge` and `Divider` in the React, Vue, Svelte and Solid
  adapters. Progress takes `value` and `indeterminate` as live properties, the loading
  indicator `size`, `contained` and `value`, both named by `aria-label`; the badge is
  standalone, labelled by its text or `label` and capped by `max`, with a live `visible`;
  the divider takes `orientation`, `variant`, insets, `thickness` and `color`.
- **Elements: `<m-icon-button>`, `<m-fab>`, `<m-extended-fab>` and `<m-checkbox>`**, with
  their React, Vue, Svelte and Solid components (`IconButton`, `Fab`, `ExtendedFab`,
  `Checkbox`). The icon button and the FAB are named by `aria-label`; the extended FAB and the
  checkbox by their children. A toggle icon button has a live `selected` property and a
  `toggle` event; the button-like elements' `type="submit"` and `type="reset"` act on the
  host's form. The checkbox is a form control like `<m-switch>` (`checked` as default and
  live state, `indeterminate` as a property, `change`, form value, reset, validity, `<label
  for>`, state restore).
- **Elements: `<m-slider>`**, with `Slider` in the React, Vue, Svelte and Solid adapters. A
  form control: `value` is the default as an attribute and the live state as a property,
  `range` adds a second handle with `second-value` / `secondValue`, and both ends submit
  under the host's `name`. `input` fires while the value moves and `change` when an
  interaction ends, with `{ value }` (and `secondValue` on a range). `aria-label` names the
  handles; `min`, `max`, `step`, `ticks`, `show-value`, `color` and `size` update in place.
  Form elements can now submit several values: `FormSpec.value` may return `FormData`.
- **Elements: `<m-textfield>`**, and `Textfield` in the React, Vue, Svelte and Solid
  adapters. A form control like a native input: the `value` attribute is the default and the
  `value` property the live text, bound by `v-model` and `bind:value`; `input` on each
  keystroke and `change` on commit, both with `{ value }`; form value, reset, validity from
  `required`, `maxlength`, `pattern` and `type`, `<label for>` and state restore. Named by
  its `label`; `variant`, `supporting-text`, `prefix-text`, `suffix-text`, the icons,
  `error`, `readonly` and `disabled` update in place, `type="multiline"` renders a textarea.
- **Elements: `<m-radios>` with `<m-radio>` children**, and `Radios` and `Radio` in the
  React, Vue, Svelte and Solid adapters (`MRadios` and `MRadio` in Vue). Each `<m-radio>`
  declares an option (`value`, `disabled`, its text or `label` as the label); the group is
  named by `aria-label` and takes `value` as its default selection and live property,
  `disabled`, `required` and `direction`. It dispatches `change` with `{ value }` on a click
  or an arrow key and is a form control (form value, reset, `required` validity, disabled
  fieldset, state restore). Children added at the end, removed, relabelled or disabled
  update the group in place.

### Changed

- **Time picker: an accessible DOM dial (#237).** The clock dial is no longer a canvas
  hidden from assistive tech: it is a listbox of its numbers ("9 o'clock", "20 hours",
  "15 minutes"), reachable by Tab, moved through with the arrows and selected with Enter or
  Space, and a pointer can click or drag it. The hand, its 48dp handle and the on-primary
  label under it move together on the default spatial spring, the short way round, and the
  dial moves on to minutes once a pointer has picked the hour. Its colours come from the
  theme. In 24-hour mode noon and midnight now sit on the inner and outer rings at the top
  (the hand pointed at 00 at noon).
- **Time picker: the dial's hour and minute boxes are radios (#239).** In dial mode they
  choose which part the dial sets, so they are a radiogroup of buttons named as Compose names
  them, with their value ("Select hour: 9 o'clock", "Select minutes: 35 minutes"): one tab
  stop, the arrows move the check. They are filled surface-container-highest, primary-container
  when checked, with state layers and the focus ring. Typing a time is the input mode's; the
  dial mode's boxes were number fields.
- **Date picker: the year picker scrolls.** It lists every year from `minDate` to `maxDate`
  (1900 to 2100 by default) in a vertically scrolling grid the height of the calendar, opened
  on the selected year, as the m3.material.io guidelines have it ("To navigate across
  years, scroll vertically"). It was ±10 years paged by the arrows, which the year view no
  longer shows (#227).
- **Elements: the model attribute is the default, as natively.** On `<m-switch>`,
  `<m-checkbox>`, `<m-radios>`, `<m-icon-button>`, `<m-slider>` (`value` and `second-value`),
  `<m-tabs>` and `<m-textfield>`, a change of `checked`, `selected` or `value` moves the live
  state only until it is dirty: changed by the user, or set by script through the property
  or a method. Then the attribute is only the default `form.reset()` returns to, which also
  makes the element clean again; a restored form state is dirty. The attribute used to move
  the live state always, and `<m-tabs>` never.

### Fixed

- **Extended FAB: no manufactured `aria-label` (#232).** It is set only from `ariaLabel`. The
  factory copied `text` into it, which named `<m-extended-fab>`'s button
  "[object HTMLSlotElement]" until the element removed it again, and gave an extended FAB
  with no text the name "action", as the FAB did before #148. The visible text is the
  name. A segmented button's text segment no longer copies its text into `aria-label`
  either; an icon-only segment is still named by its value.
- **Text field: the outlined variant's floating label sits in a notch of the outline
  (#234).** The outline is drawn in three segments, and while the label floats the middle
  one drops its top edge: the label's floated width plus 4dp on each side, starting 12dp
  in. Nothing is painted behind the label any more. It used to copy the nearest ancestor's
  background onto the label, which found `document.body` from inside `<m-textfield>`'s
  shadow root, covered any card that is not one flat colour, and kept a mutation observer
  per ancestor and a `themechange` listener for each field. The notch follows the label's
  text, density and direction; the outline is 1dp in `outline` at rest, `on-surface` on
  hover and 2dp `primary` on focus, in `error` for errors and `on-surface` at 12% disabled.
- **Selection controls: one label type (#238).** The checkbox, radio and switch labels are all Body
  Large, a list item's headline. The radio label was Body Medium with a 1.2 line height, and
  the switch label Title Medium enlarged to 18px.
- **Time picker: a native modal dialog (#233).** It opens with `showModal()`, over a
  0.32 scrim, with the page inert; it takes focus on open and returns it on close. Escape and
  a click on the backdrop cancel that picker only (Escape closed every open picker, and the
  backdrop did not emit `cancel`). Each picker's title has its own id, the mode toggle keeps
  focus, and `isOpen: true` opens the picker as documented. `modalElement` is now the dialog
  itself.
- **Date picker, measured against the M3 tokens (#230).** Days show 0.08 hover, 0.10
  pressed and 0.10 focus layers in `on-surface-variant` (`on-primary` on the selected day),
  with the 3dp focus ring. The docked calendar has 16dp corners, outside-month days are
  `on-surface` at 38%, in-range days `on-secondary-container`, and the range band starts
  and ends square at the centre of its endpoints. The modal is 568dp tall. In right-to-left
  layouts the arrow keys follow the reading direction and the chevrons mirror.
- `<m-tab>` has a property for each attribute it declares (`value`, `label`, `icon`, `badge`,
  `disabled`), writing the attribute. Solid sets a custom element's props as properties, so a
  `<Tab value="…">` rendered in the browser lost its value and the tabs reported its label.
- `<m-tab>` values set before the elements are defined are kept: a client-rendered Solid app
  sets them before it registers the elements on mount. `defineTabs` also defines `<m-tab>`
  before `<m-tabs>`, so the tabs read upgraded children.
- Slider: keys and the pointer work in the task that creates it (#236). The listeners were
  attached a task later, so input right after `createSlider()`, a form reset or toggling
  `range` on `<m-slider>` was ignored. Placing the handles for a right-to-left layout now
  follows the slider's first layout, as the track's measurement already did.

## [0.10.0-next.1] - 2026-09-29

A prerelease of 0.10.0, the conformance and frameworks release, on the npm `next` tag
(`npm install mtrl@next`); `latest` stays at 0.9.8. It covers everything since 0.9.8,
including `0.10.0-next.0`, which shipped without notes. 0.10.x carries on with both lines of
work, and 1.0.0 follows when they are finished.

### Added

- **Web components (experimental).** `mtrl/elements` defines `<m-button>`, `<m-switch>`,
  `<m-tabs>` and `<m-tab>` over the existing factories: shadow DOM, slotted content, form
  association (value, validity, reset, state restore), attributes as defaults and properties
  as live state. Their CSS ships as modules, `mtrl/elements/css` or one component's
  `mtrl/elements/css/<name>`. Every module imports safely on a server.
- **Framework adapters (experimental).** `mtrl/react` (React 18 and 19), `mtrl/vue`,
  `mtrl/svelte` (Svelte 5) and `mtrl/solid`, generated from the elements: typed props and
  events, two-way binding (`checked`/`onChange`, `v-model`, `bind:checked`), refs to the
  element, and server rendering with hydration. Each framework is an optional peer dependency.
- Button `text` and switch `label` accept a DOM node as well as a string.
- Slider: M3 tokens, variants and motion, the inset icon, vertical orientation and the centred
  variant.
- Chips: the filter chip's trailing action and the dragged state.
- Date picker: swipe horizontally between months.

### Changed

- **Breaking:** class names. `addClass` and the element builders no longer prefix, and element
  classes are BEM (`mtrl-dialog__header`, not `mtrl-dialog-header`); `getClass` is the one
  place a prefix is applied.
- **Breaking:** inline styles are an object of properties, never a CSS string.
- **Breaking:** a boolean attribute set to `false` is left off instead of written `"false"`.
- **Breaking:** typed event maps. `on()` and `off()` take each component's own event names and
  payloads (button, FAB, extended FAB, icon button, snackbar, switch, radios, checkbox,
  textfield, time and date pickers, carousel, drawer, chips), so a misspelled event no longer
  compiles.
- **Breaking:** one rule for setting a selection by code, across radios, segmented button,
  select and tabs.
- **Breaking:** tab ids carry their group, and panel updates stay inside it.
- **Breaking:** chips follow Material: four chip factories, chip sets as an ARIA grid with a
  3px focus ring, Material's selection defaults, input chips always removable.
- **Breaking:** the list has the full Material anatomy; the date picker's calendar and input
  are conformant; the slider's and time picker's options, setters, callbacks and form values
  agree.

### Deprecated

- `rippleConfig` timing and opacity, which were never applied. The ripple is the press.

### Removed

- **Breaking:** the legacy navigation component (`createNavigation`, `createNavigationSystem`).
  Use the navigation rail, the drawer or tabs.

### Fixed

- M3 conformance. Checkbox: the box, state layers, focus ring, error, Space only. Radios: the
  2dp ring, 10dp dot, state layers, keyboard-only focus. Switch: the RTL handle, icons, states,
  focus and label side. Tabs: the indicator, inactive colours, focus ring, manual activation,
  names for icon-only tabs, the responsive layout. Time picker: colour roles, headline type,
  AM/PM as a radiogroup, an accessible text-input mode. Badge: empty labels, overflow and
  positioning.
- Themes: every theme has its inverse colour roles; baseline has its error-container roles.
- Slider: range handles stop at each other, PageUp moves by a tenth, RTL, the handles'
  listeners are removed on destroy, and no stray piece of track at a short end.
- Types: `noImplicitAny`, `strictNullChecks` and `noImplicitThis` are on for the whole
  library, and the four flagship factories declare what they return.

## [0.10.0-next.0] - 2026-09-21

The first prerelease of 0.10.0, published without notes. Its changes are described
under 0.10.0-next.1.

## [0.9.8] - 2026-09-20

The types and security patch that closed the 0.9 line, including the
changes planned for 0.9.7.

### Added

- Search, time picker and slider take part in forms under a name.

### Fixed

- Core: one markup sink with a consumer policy for sanitizing and Trusted
  Types; a throwing listener no longer stops the others;
  lifecycle.destroy works whatever its receiver.
- Reduced motion stops movement and keeps fades.
- Time picker: a second picker works, and AM/PM answer the keyboard.
- Tabs: aria-controls points at a panel that exists.
- Textfield: the icon, prefix and suffix setters create their slot.
- Slider and menu: element lookups are scoped to their own component.
- Types: a types condition for mtrl/styles; select, menu, core, tabs,
  chips, progress and more pass strictNullChecks.

## [0.9.6] - 2026-09-17

The accessibility release, with the motion the review found on the way.

### Added

- Menu: a listbox option renders it as the listbox popup of a combobox,
  for select and for any consumer building one.
- Dialog: afteropen and afterclose, and the overlay's removal, wait for the
  motion (500 and 150ms) unless animationDuration is set.

### Changed

- Motion durations were 1.5 to 2 times their M3 tokens; short3 was 250ms
  where the token is 150ms. Every duration token now carries its M3 value,
  with medium3, medium4, long3, long4 and extra-long1 to 4 added, and
  easing-emphasized, which equalled easing-standard, is now the emphasized
  curve. Every component that uses the tokens is quicker as a result.
- Drawer, side sheet and bottom sheet open on the expressive spatial spring
  and close on the fast effects spring, as Compose does, with the scrim
  following the sheet and a guard over the overshoot at the docked edge.
- Dialog: the scrim fades in, the dialog grows in height from 35% over
  500ms on emphasized while its headline, content and actions fade in one
  after another, and it closes in 150ms on emphasized accelerate, as
  material-web does. It used to appear and vanish at once.
- Menu: closing runs the opening motion in reverse.

### Fixed

- Switch: the label was never linked to its input, so clicking it did
  nothing. Switch and checkbox also carried an aria-label copied from the
  label text, which outranked the label and went stale after setLabel();
  it is dropped, and an explicit ariaLabel now wins over the label text.
- Textfield: supporting text describes the input through aria-describedby,
  keeping ids the page set, and the input is aria-invalid while the field
  is in error. Select, built on textfield, gets the same.
- Tabs: arrow keys move between tabs, skipping disabled ones and wrapping,
  Home and End reach the ends, and left and right follow the reading
  direction. Only the active tab is a tab stop; the stop follows the
  selection and added or removed tabs. Up and Down are left to the page.
- Tooltip: Escape hides it without moving focus, and the pointer can rest
  on it (WCAG 1.4.13); leaving it hides after hideDelay.
- Button: a loading button is aria-busy.
- Select: a select with flat options is a select-only combobox. The input
  is role="combobox" with aria-expanded, keeps focus and owns the keyboard
  (arrows, Home, End, PageUp, PageDown, Enter, Space, Escape, Tab,
  type-to-find); the popup is a listbox of options named through
  aria-activedescendant. A select whose options have submenus keeps the
  menu button.

## [0.9.5] - 2026-09-17

A patch from porting component tests off their mocks. Fourteen suites had
asserted against copies of the components written in the test files; each
now drives the real component, and nearly every port found a defect the copy
had hidden.

### Fixed

- Button: setLoading(true, text) kept the old label and stored nothing to
  restore, so setLoading(false) could not bring it back.
- Radios: disable() styled the group as disabled while every radio stayed
  usable. Change handlers ran twice per selection, the second time with no
  payload, and off() removed nothing. setValue() with a value no option
  carries now clears the selection instead of reporting a value nothing shows.
- Tooltip: position, showDelay, hideDelay, showOnHover and showOnFocus were
  ignored in favour of fixed defaults. The tooltip also overwrote or removed a
  target's existing aria-describedby and left an old target described after
  setTarget(); it now adds and removes only its own id.
- Search: suggestions passed in config were never rendered, and the
  onExpand and onCollapse callbacks were never called.
- Tabs: change handlers ran twice per click, setActiveTab() selected a
  disabled tab, and handlers passed as config.on were never registered.
- Top and bottom app bars: destroy() left the window scroll listener in
  place, so a destroyed bar kept calling onScroll or onVisibilityChange. The
  bottom bar's show() and hide() did not call onVisibilityChange.
- Textfield: readonly was ignored, so a readonly field stayed editable.
  setError(false) left the error message showing as helper text; the helper
  text it displaced is now restored.
- Select: the open event fired only when opening from the keyboard, and
  open() opened a disabled select.
- Slider: in a range slider the second handle kept announcing its initial
  value after setSecondValue() or keyboard input. A valueFormatter now reaches
  assistive technology through aria-valuetext.
- Badge: setVariant() kept the ARIA of the variant it left, so a small badge
  switched to large stayed aria-hidden and its count was never announced.
  removeClass() threw.
- Divider: every setter worked only from the state the divider was created
  with. Getters went stale after setOrientation() and setVariant(), switching
  back left both modifier classes, setInset() did nothing after setVariant(),
  setThickness() sized the wrong axis after setOrientation(), and an inset set
  later overflowed its parent. A vertical divider now carries
  aria-orientation="vertical".
- Card: aria: { role } was written as an aria-role attribute and left the
  card with no role. A header title never named its card, and every title
  shared one id; titles now get unique ids and setHeader() labels the card
  unless it already has a name. setHeader() placed the header below the
  content on a card with media at the bottom.

### Tests

- Button, radios, tooltip, search, tabs, both app bars, textfield, select,
  slider, badge, divider, card and drawer are tested against the real
  components, and navigation, which is deprecated, keeps a smoke test of what
  mtrl.app uses. Only chips, list, time picker and date picker still test
  mocks; they wait for M3 conformance work before their behaviour is tested.

## [0.9.4] - 2026-09-17

### Removed

- SWITCH_LABEL_POSITION in switch/types.ts, an unused duplicate of
  SWITCH_LABEL_POSITIONS that was never exported from the package.

### Fixed

- Components no longer put their name on the root element. createElement wrote
  name onto whatever it built, so the root of most components carried it on a
  div, nav, aside or span, where the attribute is invalid. For checkbox,
  switch, textfield, select, datepicker and radios, both the root and the input
  were named, so form.querySelector('[name="x"]') and getElementsByName found
  the component's root before the control that submits the value. name is now
  written only on elements HTML defines it for; components whose root is a
  button keep it.
- Switch: SWITCH_DEFAULTS.LABEL_POSITION said end while a switch with no
  labelPosition rendered its label at the start. The label leads, as in M3
  settings rows, so the constant is now START and the switch reads its default
  from it. No switch changes appearance; code that passed the constant
  explicitly will now see its label at the start.

## [0.9.3] - 2026-09-17

A patch from porting component tests off their mocks. The switch and checkbox
suites had asserted against copies of the components defined in the test
files, and each copy implemented the methods that were broken in the real one.

### Fixed

- Switch and checkbox: setLabel() and getLabel() read a key the component
  never had, so getLabel() returned an empty string even for a rendered label
  and setLabel() changed nothing.
- Switch: supportingTextElement was a value captured when the component was
  created, so it went on reporting the old element after setSupportingText()
  or removeSupportingText(). It reads the live element now.
- Checkbox: the indeterminate class was set separately from the input's
  indeterminate state and drifted from it. From config the state was set but
  not the class; after a user click cleared the state, the class stayed. The
  class now follows the input.

### Tests

- The test tree is type-checked in CI. Its configuration had never run, and
  two local declarations of bun:test had typed every assertion as any. The
  component suites that still test mocks are listed by name, and the list can
  only shrink.
- Switch and checkbox are tested against the real components.

## [0.9.2] - 2026-09-17

A test-integrity patch. Two core suites had never run, and running them found
a defect in shipped code.

### Fixed

- Disabled state: on a component whose root is not a form element, disable()
  recorded the state as a class and an attribute, while isDisabled() read only
  the element's disabled property, which a div does not have. It answered false
  permanently, and toggle(), which branches on it, disabled once and never
  enabled again. Progress publishes isDisabled directly, so a disabled progress
  indicator reported itself enabled. isDisabled() now reads the attribute that
  disable() writes. Inputs and button roots are unchanged.

### Tests

- The withCheckable and withDisabled suites were saved without the .test.ts
  suffix, so the runner never collected their 24 tests. They run now. Six
  asserted an API the enhancer never had and were corrected, and one passed
  only because the class it checked for could never appear.
- CI now fails any file under test/ that defines tests the runner would not
  collect.

## [0.9.1] - 2026-09-16

A security patch. Five places rendered untrusted input as markup, or assigned a
URL without checking its scheme. Component configuration is frequently
CMS-shaped, so none of these values are reliably author-controlled.

**Not changed:** The carousel's content option still accepts a string of markup. That is
  documented behaviour with a node alternative beside it, so narrowing it is a
  breaking change rather than a fix, and it waits for a version that can carry
  one.

### Added

- safeUrl and isSafeUrl in core utils, an allowlist of http, https, mailto, tel,
  ftp and sms. Relative URLs, fragments and query-only URLs have no scheme and
  pass, since they cannot execute. A refused URL yields an empty string, leaving
  an inert control rather than breaking the page around it.

### Fixed

- Card: text was interpolated into innerHTML, so an app binding comments or CMS
  copy to it had an XSS sink with no way to opt out. It is set as text now. The
  html option is untouched: that is the documented markup path, and text was
  never documented as accepting markup.
- Search: the suggestion label and the query were wrapped in <strong> as a
  string and fed to innerHTML. The highlight is built from text nodes now. The
  exploitable case was a suggestion that did not match the query, where the text
  was passed through unchanged.
- Carousel and navigation rail: the slide buttonUrl, the slide image and the
  destination href accepted javascript: URLs, which turn a styled control into
  one that runs script when a user clicks it.
- createElement: the options spread wrote every unreserved key as an attribute,
  so spreading CMS-shaped props could attach onclick or onerror. Keys matching
  /^on[a-z]/i are refused; listeners belong on forwardEvents or addEventListener.
- Attributes: href, src and action are scheme-checked at every path that sets
  them, not at the call sites — the single-attribute fast path, the
  multi-attribute loop, the batched operations, and a fourth setter in
  core/dom/utils that also attached on* keys as real listeners.

## [0.9.0] - 2026-09-16

The M3 audit release. Every component that had never been checked against
its Material 3 tokens was audited, and the findings that were defects
rather than drift are fixed. Nothing here is a new API: it is the library
doing what its own tokens already said.

### Changed

- Tabs: the stylesheet addressed classes the component never emits, so the
  icon sizing, the label rules, the icon-only label hiding and the badge
  offsets were all inert. They apply now, and tab icons are 24dp rather
  than the button's 20px. The active indicator is 3dp in both variants and
  takes the primary colour (the secondary variant was 2px and on-surface),
  a tab paints one state layer instead of two, a non-scrollable row shares
  its width evenly, and a scrollable row is padded 52dp at both edges.
- Tooltip: no tooltip CSS shipped at all. The stylesheet was registered in
  neither the full bundle nor the selective manifest, so every consumer got
  a working component with no styling. It ships now.
- Checkbox: the interactive size is 48dp, up from a 40px row that had no
  minimum width, so an unlabelled checkbox was as wide as its 18px icon.
- Checkbox, radios and switch: disabled states use the per-role tokens
  instead of one opacity over the whole control. The switch's disabled
  track is 12% and its selected handle is Surface at full opacity; radios
  no longer compound two dimmers to roughly 23% against a specified 38%.
- State layers: seventeen rules across chips, datepicker, dialog, radios,
  tabs and timepicker used 0.12, the Material 2 figure, where M3 specifies
  0.08 hover and 0.10 focus and pressed. 0.12 is kept where M3 asks for it,
  on disabled containers and on selected container fills.

### Fixed

- Badge: a badge created through a tab or through withBadge rendered empty,
  because the hosts passed content where the config reads label.
- Date picker: the calendar surface had no shadow. v.elevation('level3')
  missed the hyphenated map key, so Sass dropped the declaration outright.
- Divider: an inset divider overflowed its parent, having been given
  margins on top of width 100%.
- Date picker: the outside-click listener is taken off the document on
  destroy.

### Internal

- No ESLint findings in src, and lint runs in CI. pipe and compose are
  typed with overloads, guarded by a compile-fail fixture proving the rest
  overload cannot swallow a mismatched pipe.
- The touch-target mixin states its offsets rather than over-constraining
  them; the over-constrained form anchored the target off-centre under RTL.

## [0.8.0] - 2026-09-15

The Material 3 expressive release. Components are aligned with the M3
expressive tokens, several are new or rebuilt, and the package ships ESM
modules with selective stylesheets.

### Added

- Components: bottom sheet, side sheet, split button, loading indicator,
  standalone navigation rail (collapsed, expanded, modal), vertical menu
  variant.
- Button: toggle buttons with the M3 selected colours and shape swap,
  shape hooks, toggleOnClick. Button group: connected kind, single and
  multi selection, size tokens, labels on the selected button only.
- FAB: medium size. Extended FAB: small, medium and large sizes.
- Select: menu options that escape a clipping container.
- Styles: M3 spring motion tokens; shape scale and typescale as custom
  properties; selective style entry points (mtrl/styles/*) and themes
  (mtrl/themes/*); a legacy theme.

Changed and fixed, by component

- Button, icon button, button group, split button: sizes, shapes, colours,
  states and press morph from the M3 tokens; icon button round shapes are
  pills whose press morph animates, the 48dp target of the two small sizes
  takes the pointer, and the toggle listener is released on destroy. In a
  standard button group every neighbour makes room for a pressed button, and
  connected groups press without flashing square corners.
- FAB and extended FAB: elevation 3/4/3/3 (lowered 1/2/1/1), disabled
  styles from real theme roles, large icon 32px, initial value and user
  classes kept.
- Carousel: rebuilt on the M3 keyline strategy with native scrolling.
- Drawer: expressive active indicator, navigation semantics and modal
  lifecycle. Navigation rail: expressive selection and expansion motion.
- Menu, dialog, snackbar, progress, slider, card, textfield: M3 tokens,
  accessibility and listener cleanup on destroy.
- Core: components own their cleanup; setup overhead reduced.
- Theme: state layers with color-mix; data-theme observed on <html>.
- Package: component barrels re-export their types as types; the exports
  map describes what is published.

### Changed

- **Breaking:** createSheet, SheetConfig and SheetComponent are removed. The component
  never worked (open and close threw). Use createBottomSheet or
  createSideSheet.
- **Breaking:** FAB and extended FAB: variant 'primary', 'secondary' and 'tertiary' now
  mean the tone styles (primary on on-primary, and so on). The former look
  is 'primary-container', 'secondary-container' and 'tertiary-container',
  and 'primary-container' is the default. 'surface' is deprecated.
- **Breaking:** Extended FAB: the label uses title-medium at the default small size
  (was label-large), and iconPosition 'end' now places the icon after the
  label (it was ignored before).
- **Breaking:** Segmented button: deprecated in favour of createButtonGroup with
  kind 'connected'. SegmentedButtonEvent now declares the payload the
  component sends, { selected, value, oldValue }. Default, comfortable and
  compact heights are 40, 36 and 32px (4px taller than before).
- **Breaking:** Slider: decoration is DOM and CSS; the .mtrl-slider-canvas element is
  gone, so styles targeting it must be updated.
- **Breaking:** Package: the 'development' export condition that resolved to src is
  removed; every entry resolves to dist. sideEffects lists the CSS, SCSS
  and style modules instead of false, so bundlers keep stylesheet imports.
- **Breaking:** Custom properties: every component custom property is
  --mtrl-<component>-<name>, with no aliases for the old names. Renamed:
  --button-group-gap, -height, -icon, -inner-corner, -pressed-corner and
  -radius to --mtrl-button-group-*; --card-elevation to
  --mtrl-card-elevation; --checkmark-color to --mtrl-chip-checkmark-color;
  --drawer-width to --mtrl-drawer-width; --extended-fab-gap, -height,
  -icon-size, -padding and -radius to --mtrl-extended-fab-*; --item-offset
  to --mtrl-list-item-offset; --segment-* to --mtrl-segmented-button-*.
  --mtrl-carousel-corner, --mtrl-carousel-fade, --mtrl-slider-color and
  --mtrl-slider-on-color keep their names.
- **Breaking:** Typescale: title-large uses weight 400 (was 500), as M3 specifies. The
  medium extended FAB, full-screen dialog title, card header title, side
  sheet title, top app bar headline and h4 follow.

### Internal

- CI runs types, tests, build, package size and browser checks on every
  push and pull request; releases publish to npm with trusted publishing
  from a version tag.

[Unreleased]: https://github.com/floor/material/compare/v3.17.3...HEAD
[3.17.3]: https://github.com/floor/material/compare/v3.17.2...v3.17.3
[3.17.3-next.0]: https://github.com/floor/material/compare/v3.17.2...v3.17.3-next.0
[3.17.2]: https://github.com/floor/material/compare/v3.17.1...v3.17.2
[3.17.1]: https://github.com/floor/material/compare/v3.17.0...v3.17.1
[3.17.0]: https://github.com/floor/material/compare/v3.16.19...v3.17.0
[3.17.0-next.11]: https://github.com/floor/material/compare/v3.17.0-next.10...v3.17.0-next.11
[3.17.0-next.10]: https://github.com/floor/material/compare/v3.17.0-next.9...v3.17.0-next.10
[3.17.0-next.9]: https://github.com/floor/material/compare/v3.17.0-next.8...v3.17.0-next.9
[3.17.0-next.8]: https://github.com/floor/material/compare/v3.17.0-next.7...v3.17.0-next.8
[3.17.0-next.7]: https://github.com/floor/material/compare/v3.17.0-next.6...v3.17.0-next.7
[3.17.0-next.6]: https://github.com/floor/material/compare/v3.17.0-next.5...v3.17.0-next.6
[3.17.0-next.5]: https://github.com/floor/material/compare/v3.17.0-next.4...v3.17.0-next.5
[3.17.0-next.4]: https://github.com/floor/material/compare/v3.17.0-next.3...v3.17.0-next.4
[3.17.0-next.3]: https://github.com/floor/material/compare/v3.17.0-next.2...v3.17.0-next.3
[3.17.0-next.2]: https://github.com/floor/material/compare/v3.17.0-next.1...v3.17.0-next.2
[3.17.0-next.1]: https://github.com/floor/material/compare/v3.16.12...v3.17.0-next.1
[3.16.19]: https://github.com/floor/material/compare/v3.16.18...v3.16.19
[3.16.18]: https://github.com/floor/material/compare/v3.16.17...v3.16.18
[3.16.17]: https://github.com/floor/material/compare/v3.16.16...v3.16.17
[3.16.16]: https://github.com/floor/material/compare/v3.16.15...v3.16.16
[3.16.15]: https://github.com/floor/material/compare/v3.16.14...v3.16.15
[3.16.14]: https://github.com/floor/material/compare/v3.16.13...v3.16.14
[3.16.13]: https://github.com/floor/material/compare/v3.16.12...v3.16.13
[3.16.12]: https://github.com/floor/material/compare/v3.16.11...v3.16.12
[3.16.11]: https://github.com/floor/material/compare/v3.16.10...v3.16.11
[3.16.10]: https://github.com/floor/material/compare/v3.16.9...v3.16.10
[3.16.9]: https://github.com/floor/material/compare/v3.16.8...v3.16.9
[3.16.8]: https://github.com/floor/material/compare/v3.16.7...v3.16.8
[3.16.7]: https://github.com/floor/material/compare/v3.16.6...v3.16.7
[3.16.6]: https://github.com/floor/material/compare/v3.16.5...v3.16.6
[3.16.5]: https://github.com/floor/material/compare/v3.16.4...v3.16.5
[3.16.4]: https://github.com/floor/material/compare/v3.16.3...v3.16.4
[3.16.3]: https://github.com/floor/material/compare/v3.16.2...v3.16.3
[3.16.2]: https://github.com/floor/material/compare/v3.16.1...v3.16.2
[3.16.1]: https://github.com/floor/material/compare/v3.16.0...v3.16.1
[3.16.0]: https://github.com/floor/material/compare/v3.15.3...v3.16.0
[3.15.3]: https://github.com/floor/material/compare/v3.15.2...v3.15.3
[3.15.2]: https://github.com/floor/material/compare/v3.15.1...v3.15.2
[3.15.1]: https://github.com/floor/material/compare/v3.15.0...v3.15.1
[3.15.0]: https://github.com/floor/material/compare/v3.14.2...v3.15.0
[3.14.2]: https://github.com/floor/material/compare/v3.14.1...v3.14.2
[3.14.1]: https://github.com/floor/material/compare/v3.14.0...v3.14.1
[3.14.0]: https://github.com/floor/material/compare/v3.13.1...v3.14.0
[3.13.1]: https://github.com/floor/material/compare/v3.13.0...v3.13.1
[3.10.1]: https://github.com/floor/material/compare/v3.10.0...v3.10.1
[3.9.0]: https://github.com/floor/material/compare/v3.8.2...v3.9.0
[3.8.2]: https://github.com/floor/material/compare/v3.8.1...v3.8.2
[3.8.1]: https://github.com/floor/material/compare/v3.8.0...v3.8.1
[3.8.0]: https://github.com/floor/material/compare/v3.7.3...v3.8.0
[3.7.3]: https://github.com/floor/material/compare/v3.7.2...v3.7.3
[3.7.2]: https://github.com/floor/material/compare/v3.7.1...v3.7.2
[3.7.1]: https://github.com/floor/material/compare/v3.7.0...v3.7.1
[3.7.0]: https://github.com/floor/material/compare/v3.6.0...v3.7.0
[3.6.0]: https://github.com/floor/material/compare/v3.5.4...v3.6.0
[3.5.4]: https://github.com/floor/material/compare/v3.5.3...v3.5.4
[3.5.3]: https://github.com/floor/material/compare/v3.5.2...v3.5.3
[3.5.2]: https://github.com/floor/material/compare/v3.5.1...v3.5.2
[3.5.1]: https://github.com/floor/material/compare/v3.5.0...v3.5.1
[3.5.0]: https://github.com/floor/material/compare/v3.4.3...v3.5.0
[3.4.3]: https://github.com/floor/material/compare/v3.4.2...v3.4.3
[3.4.2]: https://github.com/floor/material/compare/v3.4.1...v3.4.2
[3.4.1]: https://github.com/floor/material/compare/v3.4.0...v3.4.1
[3.4.0]: https://github.com/floor/material/compare/v3.3.4...v3.4.0
[3.3.4]: https://github.com/floor/material/compare/v3.3.3...v3.3.4
[3.3.3]: https://github.com/floor/material/compare/v3.3.2...v3.3.3
[3.3.2]: https://github.com/floor/material/compare/v3.3.1...v3.3.2
[3.3.1]: https://github.com/floor/material/compare/v3.3.0...v3.3.1
[3.3.0]: https://github.com/floor/material/compare/v3.2.7...v3.3.0
[3.2.7]: https://github.com/floor/material/compare/v3.2.6...v3.2.7
[3.2.6]: https://github.com/floor/material/compare/v3.2.5...v3.2.6
[3.2.5]: https://github.com/floor/material/compare/v3.2.4...v3.2.5
[3.2.4]: https://github.com/floor/material/compare/v3.2.3...v3.2.4
[3.2.3]: https://github.com/floor/material/compare/v3.2.2...v3.2.3
[3.2.2]: https://github.com/floor/material/compare/v3.2.1...v3.2.2
[3.2.1]: https://github.com/floor/material/compare/v3.2.0...v3.2.1
[3.2.0]: https://github.com/floor/material/compare/v3.1.0...v3.2.0
[3.1.0]: https://github.com/floor/material/compare/v3.0.6...v3.1.0
[3.0.6]: https://github.com/floor/material/compare/v3.0.5...v3.0.6
[3.0.5]: https://github.com/floor/material/compare/v3.0.4...v3.0.5
[3.0.4]: https://github.com/floor/material/compare/v3.0.3...v3.0.4
[3.0.3]: https://github.com/floor/material/compare/v3.0.2...v3.0.3
[3.0.2]: https://github.com/floor/material/compare/v3.0.1...v3.0.2
[3.0.1]: https://github.com/floor/material/compare/v3.0.0...v3.0.1
[3.0.0]: https://github.com/floor/material/compare/v3.0.0-next.1...v3.0.0
[3.0.0-next.1]: https://github.com/floor/material/compare/v3.0.0-next.0...v3.0.0-next.1
[3.0.0-next.0]: https://github.com/floor/material/releases/tag/v3.0.0-next.0
[0.10.6]: https://github.com/floor/mtrl/compare/v0.10.5...v0.10.6
[0.10.5]: https://github.com/floor/mtrl/compare/v0.10.4...v0.10.5
[0.10.4]: https://github.com/floor/mtrl/compare/v0.10.3...v0.10.4
[0.10.3]: https://github.com/floor/mtrl/compare/v0.10.2...v0.10.3
[0.10.2]: https://github.com/floor/mtrl/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/floor/mtrl/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/floor/mtrl/compare/v0.10.0-next.3...v0.10.0
[0.10.0-next.3]: https://github.com/floor/mtrl/compare/v0.10.0-next.2...v0.10.0-next.3
[0.10.0-next.2]: https://github.com/floor/mtrl/compare/v0.10.0-next.1...v0.10.0-next.2
[0.10.0-next.1]: https://github.com/floor/mtrl/compare/v0.10.0-next.0...v0.10.0-next.1
[0.10.0-next.0]: https://github.com/floor/mtrl/compare/v0.9.8...v0.10.0-next.0
[0.9.8]: https://github.com/floor/mtrl/compare/v0.9.6...v0.9.8
[0.9.6]: https://github.com/floor/mtrl/compare/v0.9.5...v0.9.6
[0.9.5]: https://github.com/floor/mtrl/compare/v0.9.4...v0.9.5
[0.9.4]: https://github.com/floor/mtrl/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/floor/mtrl/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/floor/mtrl/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/floor/mtrl/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/floor/mtrl/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/floor/mtrl/compare/v0.7.1...v0.8.0
