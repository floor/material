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

Older releases:

- [3.16.x](changelog/3.16.md)
- [3.15.x](changelog/3.15.md)
- [3.14.x](changelog/3.14.md)
- [3.13.x](changelog/3.13.md)
- [3.12.x](changelog/3.12.md)
- [3.11.x](changelog/3.11.md)
- [3.10.x](changelog/3.10.md)
- [3.9.x](changelog/3.9.md)
- [3.8.x](changelog/3.8.md)
- [3.7.x](changelog/3.7.md)
- [3.6.x](changelog/3.6.md)
- [3.5.x](changelog/3.5.md)
- [3.4.x](changelog/3.4.md)
- [3.3.x](changelog/3.3.md)
- [3.2.x](changelog/3.2.md)
- [3.1.x](changelog/3.1.md)
- [3.0.x](changelog/3.0.md)
- [0.10.x](changelog/0.10.md)
- [0.9.x](changelog/0.9.md)
- [0.8.x](changelog/0.8.md)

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

[Unreleased]: https://github.com/floor/material/compare/v3.17.3...HEAD
[3.17.3]: https://github.com/floor/material/compare/v3.17.2...v3.17.3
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
