# Scroll engine design — Mistral (2026-12-13)

Independent design for the owner's request: one clean, modular, efficient scroll
engine shared by the carousel, the scroll field and (via it) the time picker.
Sources read today: `origin/next` (`62a226f53`) sources named below;
m3.material.io/components/scroll-fields (overview/specs/guidelines/accessibility,
"Scroll fields select different units of measurement": role=spinbutton, the centre
value is selected, values snap into place when released, touch/wheel/drag/tap/keys
up/down, PageUp/Down, Home/End; read 2026-12-13) and time-pickers/guidelines
(scroll mode: hour/minute scroll fields, no wrap-around). Prior drafts:
`briefs/design-1505-scroll-core-20261210.md`, `briefs/design-1505b-timepicker-scrollfield-20261210.md`.
Feel reference: the owner's tested preset, prototype `88ddf40f0`
(branch `keep/carousel-engine-88ddf40f0`, "rest on unseen end" off).

## 1. Layers

- **`core/scroll`** — one headless engine (`createScrollEngine`). Covers input
  sessions (pointer via `startDragSession`, wheel, keys), release velocity,
  motion (spring, decay, glide), track (finite bounds or loop) and the frame
  scheduler. A snap strategy plugs in as `(position, velocity) => target`.
  No component knowledge: no element, no layout, no axis semantics.
- **Carousel** — an adapter over the engine. Keylines are its `snap`; windowed
  slide placement is its `onFrame`. `carousel/engine/*` folds into `carousel/`.
- **Scroll field** — a standalone public component (`createScrollField` factory +
  `<m-scroll-field>` element) on `core/scroll`: uniform-row snap, finite or loop,
  numbers/decimals/strings, text-input mode with caret, keyboard, per the M3
  scroll-fields spec.
- **Time picker** — composes scroll fields for hours, minutes, period. Its own
  motion code in `timepicker/scroll.ts` is deleted.
- **Date picker** — later; named only here.

## 2. `core/scroll` internal API (types)

Landed as `src/core/scroll/engine.ts` (contract: `briefs/scroll-engine-contract.md`):

```ts
type ScrollAxis = "x" | "y";
type ScrollTrackKind = "finite" | "loop";

interface ScrollEngineOptions {
  axis: ScrollAxis;
  track: ScrollTrackKind;
  snap: (position: number, velocity: number) => number; // pluggable strategy
  bounds: () => readonly [number, number] | null;       // null = no ends (loop)
  reducedMotion: () => boolean;
  connected: () => boolean;
  onFrame: (position: number) => void;
  onRest: (position: number) => void;
}

interface ScrollEngine extends Motion {          // Motion = today's position state machine
  readonly axis: ScrollAxis;
  readonly track: ScrollTrackKind;
  snapAt(position: number, velocity: number): number;
  scrollTo(target: number, opts?: { instant?: boolean; rate?: number }): void;
  stop(): void;
  attachInput(target: HTMLElement, bind: (engine, target) => () => void): void;
  detachInput(target: HTMLElement): void;
}
createScrollEngine(options: ScrollEngineOptions): ScrollEngine;
```

Existing modules map onto it unchanged: `motion.ts` (position/phases/slop/velocity/
spring/release playback/wheel) is the engine core; `release.ts` (throw/settle/coast
closed forms) its release motion; `track.ts` (`Stops`, finite/endless) the track;
`landing.ts` (`Ahead`) becomes the `snap` parameter; `input.ts` (`startDragSession`)
the pointer lifecycle behind `attachInput`.

## 3. `<m-scroll-field>` public API (new; 3.19 minor on next only)

Options (factory) — generalised from today's `timepicker/scroll.ts` `ScrollFieldOptions`:
`values` (ordered, finite or `loop: true`), `value`, `text(value) => string`,
`allowed?(value) => boolean`, `label`, `onSelect(value, final)`, `onTyped?()`,
`onLost?()`, plus `loop`, `decimals?`/`format?` for numbers vs strings, and
`input: boolean` for text-input mode with a caret. Element `<m-scroll-field>`
attributes mirror them (`values` as a property, `value`, `label`, `loop`, `input`);
properties `value`, `moving`; events `change` (`{value}`). Keyboard per M3:
up/down, PageUp/Down, Home/End, digits type into text mode, Enter confirms.

## 4. File-by-file move table

| today | new home | fate |
| --- | --- | --- |
| `core/scroll/motion.ts` (277) | engine core inside `core/scroll/engine.ts` | kept, wrapped by the contract |
| `core/scroll/release.ts` (119), `landing.ts` (23), `track.ts` (91), `input.ts` (157) | unchanged in `core/scroll/` | shared as-is |
| `carousel/engine/input.ts` (237) | `core/scroll` generic input + thin carousel policy | split: generic press/wheel/keys move; `takes`/`onPress`/`onWheel` policy stays with the carousel |
| `carousel/engine/windowed.ts` motion parts (701) | engine consumer | carousel keeps layout/selection/focus/ARIA; motion calls go through `ScrollEngine` |
| `carousel/engine/geometry.ts`, `slides.ts`, `preview.ts`, `focus.ts`, `announce.ts` | `carousel/` (engine dir folded) | carousel-only, moved as-is |
| `timepicker/scroll.ts` (566) | `components/scroll-field/` | split: motion+row maths deleted (engine owns them); DOM/ARIA/keys/policies become the scroll field |
| timepicker `scroll.ts` spring/glide/decay | — | **deleted**; the engine's release/spring is the only one |

Duplicated today and now shared: release velocity, spring/decay/glide, wheel
notch classification, drag sessions, stop/landing maths (carousel `release.ts`/`landing.ts`
vs timepicker `spring`/`glide`/`decay`).

## 5. Feel must not change

The carousel feel reference is the owner's tested preset (88ddf40f0 prototype,
"rest on unseen end" off). Proof per slice:

- **Position curves AND smoothness**: record `position(t)` during drag/fling/settle
  on the owner's test pages (`test/pages/...`) before and after each slice; curves
  must match within frame quantization, and frame-time variance/landing identical
  (same rAF scheduler, same spring constants — the code moves, the maths does not).
- **Owner's test pages** run before each merge into `feat/scroll-engine`; the owner
  judges locally after each slice.

## 6. Slices (each a behaviour-neutral PR into next)

1. **Extract**: `core/scroll/engine.ts` behind the contract; carousel consumes it
   with keylines as `snap`. Checks: `ts:check`, `build`, `lint`, carousel browser
   picks (`carousel:check`, size-stability, ssr-preview). Size effect: neutral-to-slightly-down
   (one entry point; no new code).
2. **Scroll field**: new `components/scroll-field/` + element + exports + owner
   test page. Checks: `ts:check`, `build`, `lint`, new component tests + ssr.
   Size: +new component row (its own budget), engine shared.
3. **Time picker on scroll-field**: switch, delete its motion copy. Checks:
   timepicker tests + browser picks. Size: **shrinks** (the 566-line scroll.ts
   collapses to a thin composition).
4. **Fold `carousel/engine/`** into `carousel/`. Checks: `ts:check`, `build`,
   `ids:check`, name checks. Size: neutral (paths only).

Overall size SHRINKS: one motion implementation instead of two.

## 7. Risks and open questions (with recommendations)

- **Feel regression during the move** — risk high if maths is touched. *Recommendation:*
  move code verbatim, gate each slice on the position-curve diff, owner test pages first.
- **Scroll-field vs time-picker semantics differ** (time picker loops, skips disallowed
  values, has text mode). *Recommendation:* scroll field supports `loop`, `allowed`,
  `input` as options; time picker passes them — no special cases in the engine.
- **Native CSS scroll-snap** (M3 time-picker scroll mode uses it) vs our engine.
  *Recommendation:* keep the engine (feel parity, SSR preview, reduced motion);
  note the difference in the scroll-field docs.
- **SSR preview for the scroll field** — does the server need a preview style like
  the carousel's? *Open question for the owner; recommendation:* yes, same pattern,
  added in slice 2.
- **Public API freeze risk**: new API ships in 3.19 minor on next only.
  *Recommendation:* land the engine internal first (no public surface), then the
  element in the same minor.

## 8. Owner addendum: virtualisation in the shared engine, and the future list

**(1) A generic `core/scroll` window layer.** Today only the carousel virtualises
(`carousel/engine/slides.ts`: records are data; only items inside the window get an
element; the focused item is pinned; a leaving item loses its element). The engine
gains a window layer, not the component:

```ts
interface WindowLayerOptions {
  /** count of items and their sizes: uniform pitch, or a sizes() accessor for variable */
  count: number;
  extent: () => number;                    // viewport length along the axis
  sizes?: () => readonly number[];         // variable sizes (carousel keylines, list rows)
  range: (position: number) => readonly [first: number, last: number]; // window from position+extent+sizes
  mount: (index: number) => void;          // an item enters the window
  unmount: (index: number) => void;        // an item leaves it (recycle hook = same callback pair)
  pin?: (index: number) => boolean;        // pinned items never unmount (focus)
  loop?: boolean;                          // loop tracks: occurrences wrap by period
  ssr?: { limit: number };                 // server preview window (carousel preview.ts pattern)
}
```

The engine calls `range(position)` each `onFrame`, diffs against the mounted set,
and fires `mount`/`unmount` (pins excepted). `slides.ts` becomes a consumer: its
`reconcile(first, last, endless, pins)` maps to `range`+`mount`/`unmount`, with
variable sizes from keylines. The scroll field uses the same layer for long value
lists (uniform pitch, `range` = position/rowHeight .. +extent). SSR keeps the
carousel's existing preview-window behavior via `ssr.limit`.

**(2) Fit check for the material list.** A vertical list of thousands of rows is:
`axis: "y"`, `track: "finite"`, variable `sizes()` (measured row heights),
`snap: (pos) => pos` (free scrolling, no snap), window layer for rows, input =
default wheel/touchpad/keys. The API fits **unchanged**: no-snap is just an
identity `snap`, free scrolling is `track: "finite"` without landing, and
wheel/touchpad feel comes from the engine's existing gesture code. Per the owner's decision (2026-12-13), `core/scroll` is synthetic only — no native mode, no auto hand-over — so the list runs on the synthetic engine like every other surface.
What moves: the list's row pool becomes the window layer; its own scroll handling
deletes. Slice: after slice 2 (scroll field proves the layer), as its own PR into
next. Risk to carousel feel: none from the API (carousel already uses this layer
with keyline snap); the risk is only if the window diff runs per frame with
expensive `sizes()` — mitigate by caching sizes and re-running `range` on
resize/collection change, not per frame.

## 9. Owner addendum: what to adopt from vlist's synthetic mode (read 2026-12-13, vlist HEAD 7d268bb, read-only)

vlist's core idea (RFC-014/015): interchangeable input providers — native scroll or a
synthetic driver — feeding one virtualisation core through a `LogicalScrollHandler`
(`setLogical`/`getLogical`/`refresh`), with items rendered at `getOffset(i) - baseOffset`
so the content element never approaches the browser's size cap; `auto` hands native over
to synthetic past that cap via a switching handler that waits for idle. Plus: a
Float64Array prefix-sum size cache, a node pool (acquire/release, trimmed on idle), and
wrap folds that shift the logical position by whole laps and re-key mounted nodes.

**Adopt, and where it lands in `core/scroll`:**

- **The logical-position engine as the only input** — we already have it (`motion.ts`
  owns position; components never read a native scroll offset). No duality needed.
- **`baseOffset` rendering in the window layer** (section 8): render items at
  `offset(i) - baseOffset`, folding `baseOffset` by whole laps on loops — this is the
  wrap-fold trick, and it keeps loop tracks from growing the DOM without bound.
  Lands in the window layer, slice 1 (carousel loop) and slice 2 (scroll field).
- **Size cache** (prefix sums, O(log n) offset lookup) behind the window layer's
  `sizes()` for variable-size lists. Lands with the window layer, slice 2+ (list).
- **Node pool** behind `mount`/`unmount`: components acquire/release item elements,
  pool trims to the mounted count on `onRest`. Lands with the window layer.

**Do NOT adopt, and why:**

- **Native|synthetic input providers and the RFC-015 auto hand-over** (`scroll-source.ts`,
  `switching.ts`): Material's surfaces are custom and never natively scrolled — always
  synthetic — so a native provider would be dead code doubling the input path.
- **The plugin/RFC plumbing** (`create.ts`, plugin registry): two internal consumers
  don't need it.
- **Importing vlist**: zero runtime deps is a hard rule — adapt the code with the
  existing `core/scroll/NOTICE-vlist` credit, exactly as `motion.ts` already does.

**Slice changes:** slice 1 (engine + window layer) gains `baseOffset`/loop folds for
the carousel's existing loop; the size cache and pool land with slice 2's scroll field
and are reused by the list later. No new motion code — all of it stays in `core/scroll`.
