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

[3.17.0 preview history](changelog/3.17-previews.md)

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

[Unreleased]: https://github.com/floor/material/compare/v3.17.3...HEAD
[3.17.3]: https://github.com/floor/material/compare/v3.17.2...v3.17.3
[3.17.2]: https://github.com/floor/material/compare/v3.17.1...v3.17.2
[3.17.1]: https://github.com/floor/material/compare/v3.17.0...v3.17.1
[3.17.0]: https://github.com/floor/material/compare/v3.16.19...v3.17.0
