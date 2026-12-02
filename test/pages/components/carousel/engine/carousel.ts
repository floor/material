// test/pages/components/carousel/engine/carousel.ts
//
// The prototype carousel: Material's multi-browse keylines (reused from the
// component's own solver) driven by the synthetic engine's logical position,
// with a bounded shell pool, an opt-in loop (whole-lap fold), an RTL sign at
// input and paint, and the A/B landing rule from the throw work. Prototype
// only; never packaged.
import {
  createStrategy,
  keylinesForScrollOffset,
  maxScrollOffset,
  placeItemInto,
  snapPositionOffset,
} from "../../../../../src/components/carousel/strategy";
import { multiBrowseKeylines, type KeylineRules } from "../../../../../src/components/carousel/keylines";
import { effectiveZoom } from "../../../../../src/core/dom/zoom";
import { flingDistance, release } from "./release";
import { CAROUSEL_DEFAULTS } from "../../../../../src/components/carousel/constants";
import { createCarousel } from "../../../../../src/components/carousel/index";
import { createEngine } from "./engine";

export interface ProtoRecord {
  title: string;
  image: string;
  alt: string;
}

export interface ProtoReadout {
  mounted: number;
  index: number;
  /** The position this frame painted, rounded to a tenth. */
  position: number;
  velocity: number;
  step: number;
  largestStep: number;
  releaseSpeed: number;
  afterRelease: number;
  peak: number;
  restMs: number;
  phase: string;
  folds: number;
}

export interface ProtoOptions {
  recordCount: number;
  /** Records to show instead of the generated ones (photographs). */
  slides?: ProtoRecord[];
  loop: boolean;
  rtl: boolean;
  landing: "A" | "B";
  omega: number;
  container: HTMLElement;
  onReadout: (readout: ProtoReadout) => void;
}

const rules: KeylineRules = {
  minSmallSize: CAROUSEL_DEFAULTS.MIN_SMALL_ITEM_WIDTH,
  maxSmallSize: CAROUSEL_DEFAULTS.MAX_SMALL_ITEM_WIDTH,
  anchorSize: 10,
  mediumLargeThreshold: 0.85,
};

const imageFor = (index: number): string => `./slide/${String(index)}.svg`;

export const records = (count: number): ProtoRecord[] =>
  Array.from({ length: count }, (_, index) => ({ title: `Item ${String(index + 1)}`, image: imageFor(index), alt: `Item ${String(index + 1)}` }));

const mod = (value: number, n: number): number => ((value % n) + n) % n;

export const createProtoCarousel = (options: ProtoOptions) => {
  const { container } = options;
  const data = options.slides ?? records(options.recordCount);
  const count = data.length;
  container.style.position = "relative";
  container.style.overflow = "hidden";
  container.style.touchAction = "pan-y pinch-zoom";
  const layer = document.createElement("div");
  layer.style.cssText = "position:absolute;inset:0;pointer-events:none";
  // Loop has no ends, so the neighbouring item's edge sits at the leading
  // edge where native shows its 16 px padding. Hide that sliver behind the
  // same padding: the seam then reads like today's rest, on purpose.
  layer.style.clipPath = options.loop ? (options.rtl ? "inset(0 16px 0 0)" : "inset(0 0 0 16px)") : "";
  container.append(layer);

  let width = Math.max(1, container.clientWidth);
  const preferred = CAROUSEL_DEFAULTS.ITEM_WIDTH;
  const gap = CAROUSEL_DEFAULTS.GAP;
  const padding = CAROUSEL_DEFAULTS.PADDING;
  // A loop has no ends: its keylines are those of a strip long enough that a
  // whole lap stays in the interior, so the start and end shift ranges never
  // engage inside it (with the real count a 2-3 item lap is longer than the
  // finite range left after the end shift). A finite strip uses its real
  // count, so the end keylines and the last stop are the product's.
  const strategyCount = options.loop ? Math.max(count, 40) : count;
  let strategy = createStrategy(multiBrowseKeylines(width, preferred, gap, strategyCount, rules), width, gap, padding, padding);
  let unit = strategy.itemSize + strategy.gap;
  let lap = count * unit;
  // The product's scroll range: the last item's own snap (its end-keyline
  // stop), not the raw content length — with few items the end keyline
  // leaves that item at the trailing edge past where the content ends.
  const endStop = (): number => (count <= 1 ? 0 : Math.max(0, (count - 1) * unit - snapPositionOffset(strategy, count - 1, count) + snapPositionOffset(strategy, 0, count)));
  // The keyline solver's range is the product's own argument: the max scroll
  // offset for the real count (the virtual strip's while looping).
  let keylineMax = Math.max(0, maxScrollOffset(strategy, strategyCount));
  let finiteMax = options.loop ? keylineMax : endStop();
  // The keyline solver works in the carousel's scroll coordinates, which
  // start at the first snap: without this the focal band sits a slot off.
  let offsetAtStart = -snapPositionOffset(strategy, 0, count);

  const shells = new Map<number, HTMLElement>();
  const placement = { size: 0, center: 0 };
  let folds = 0;
  let stepMax = 0;
  let largestStep = 0;
  let releaseVelocity = 0;
  let firstFrameAfterRelease = 0;
  let peakAfterRelease = 0;
  let releasePending = false;
  let released = false;
  const trail: Array<[number, number]> = [];
  // The shared release driver: one frame clock, one landing, and the engine
  // synced to the last written position when anything else takes over.
  let releaseFrame = 0;
  let lastRelease = 0;
  const showFrame = (_name: string, step: () => void): number => window.requestAnimationFrame(step);
  // The engine takes the driver's position only when the driver has written
  // one the engine has not seen; an engine motion of its own (a Next settle)
  // is never jumped back to a stale release position.
  let driverWritten = false;
  const stopRelease = (sync = true): void => {
    if (releaseFrame) window.cancelAnimationFrame(releaseFrame);
    releaseFrame = 0;
    if (sync && driverWritten) {
      engine.jump(lastRelease);
      driverWritten = false;
    }
  };
  let lastPosition = 0;
  let moveStarted = 0;
  let restMs = 0;
  let paintedFrames = 0;

  const sign = (): number => (options.rtl ? -1 : 1);

  // The product's snap set: one stop per item — the interior on the pitch, the
  // last on its end-keyline stop, never behind the end and never decreasing
  // (the product's multi-browse mapping caps late stops at the last). A
  // release at rest picks the nearest stop, so the end stop is a stop of its
  // own even when it sits a fraction of a pitch past the last interior snap.
  let snaps: number[] = [];
  const buildSnaps = (): void => {
    const list: number[] = [];
    let previous = 0;
    for (let index = 0; index < count; index += 1) {
      const raw = index * unit - snapPositionOffset(strategy, index, count) + snapPositionOffset(strategy, 0, count);
      const snap = Math.min(finiteMax, Math.max(previous, raw));
      list.push(snap);
      previous = snap;
    }
    snaps = list;
  };
  const nearestSnap = (position: number): number => {
    let best = snaps[0] ?? 0;
    let bestDistance = Math.abs(best - position);
    for (const snap of snaps) {
      const distance = Math.abs(snap - position);
      if (distance < bestDistance) {
        best = snap;
        bestDistance = distance;
      }
    }
    return best;
  };

  const landing = (position: number, projected: number, velocity: number): number => {
    const raw = position / unit;
    const fast = Math.abs(velocity) >= 400;
    if (options.landing === "A") {
      const page = Math.floor(raw);
      const pages = Math.trunc(Math.abs(projected - position) / unit);
      const steps = Math.max(fast ? 1 : 0, pages);
      return fast ? (velocity > 0 ? page + steps : page + 1 - steps) * unit : options.loop ? Math.round(raw) * unit : nearestSnap(position);
    }
    const index = Math.round(projected / unit);
    if (!fast) return options.loop ? Math.round(raw) * unit : nearestSnap(position);
    return (velocity > 0 ? Math.max(index, Math.floor(raw) + 1) : Math.min(index, Math.ceil(raw) - 1)) * unit;
  };
  buildSnaps();

  const engine = createEngine({
    min: options.loop ? null : 0,
    max: options.loop ? null : finiteMax,
    lap: options.loop ? lap : null,
    reducedMotion: () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    omega: () => options.omega,
    snapTarget: (position, projected, velocity) => {
      let target = landing(position, projected, velocity);
      if (!options.loop) return Math.max(0, Math.min(finiteMax, target));
      const current = mod(position, lap);
      const wanted = mod(target, lap);
      const half = lap / 2;
      const delta = wanted - current > half ? wanted - current - lap : current - wanted > half ? wanted - current + lap : wanted - current;
      void target;
      return position + delta;
    },
    onFrame: (position, velocity, phase) => paint(position, velocity, phase),
  });

  // The APG carousel region: named, and carrying a polite live region that
  // speaks a user navigation once it comes to rest (the feed pattern's
  // aria-busy marks the windows that change under the reader).
  container.setAttribute("role", "region");
  container.setAttribute("aria-roledescription", "carousel");
  container.setAttribute("aria-label", "Carousel");
  const live = document.createElement("div");
  live.setAttribute("aria-live", "polite");
  live.setAttribute("aria-atomic", "false");
  live.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap";
  container.append(live);
  let announced = -1;

  // The carousel's own slide markup is the shell: one hidden single-record
  // carousel is the factory, and each mounted occurrence is a clone of its
  // item with the record's data written in, so corners, the full-height image
  // and the title overlay are the component's own markup and CSS.
  let itemTemplate: HTMLElement | null = null;
  let itemHeight = 0;
  let itemTop = 0;
  const template = (): HTMLElement => {
    if (itemTemplate) return itemTemplate;
    const holder = document.createElement("div");
    holder.style.cssText = `position:absolute;left:-9999px;top:0;width:${String(container.clientWidth)}px;height:${String(container.clientHeight)}px`;
    container.append(holder);
    const factory = createCarousel({ variant: "multi-browse", slides: [{ image: imageFor(0), alt: "Item", title: "Item" }] });
    holder.append(factory.element);
    itemTemplate = factory.element.querySelector(".mtrl-carousel__item") as HTMLElement | null;
    if (itemTemplate) {
      const itemRect = itemTemplate.getBoundingClientRect();
      const holderRect = holder.getBoundingClientRect();
      itemHeight = Math.round(itemRect.height);
      itemTop = Math.round(itemRect.top - holderRect.top);
    }
    holder.remove();
    if (!itemTemplate) throw new Error("no slide markup from the carousel renderer");
    return itemTemplate;
  };
  // Images of slides that left the window, kept with their decoded bitmap in a
  // bounded set (about one window), so a second pass reuses the picture instead
  // of showing a blank while it loads again.
  const KEEP_IMAGES = 24;
  const kept = new Map<number, HTMLImageElement>();
  const imageRecord = new WeakMap<HTMLImageElement, number>();
  // Loop: a shell and its picture belong to the record, not to the lap's raw
  // index, so crossing a fold keeps both and the frame does not change.
  const keyOf = (index: number): number => (options.loop ? mod(index, count) : index);
  const takeImage = (index: number, record: ProtoRecord, like: HTMLImageElement): HTMLImageElement => {
    const key = keyOf(index);
    const cached = kept.get(key);
    if (cached) {
      kept.delete(key);
      kept.set(key, cached);
      cached.alt = record.alt;
      return cached;
    }
    const image = like.cloneNode(false) as HTMLImageElement;
    image.src = record.image;
    image.alt = record.alt;
    image.setAttribute("loading", "lazy");
    imageRecord.set(image, key);
    return image;
  };
  const keepImage = (shell: HTMLElement): void => {
    const image = shell.querySelector(".mtrl-carousel__image") as HTMLImageElement | null;
    if (!image) return;
    const index = imageRecord.get(image);
    if (index === undefined) return;
    kept.set(index, image);
    while (kept.size > KEEP_IMAGES) {
      const oldest = kept.keys().next().value as number;
      if (oldest === index) break;
      kept.delete(oldest);
    }
  };
  const shellFor = (index: number) => {
    const key = keyOf(index);
    let shell = shells.get(key);
    if (shell) return shell;
    if (shells.size >= 18) {
      const [oldIndex, old] = shells.entries().next().value as [number, HTMLElement];
      shells.delete(oldIndex);
      shell = old;
      shell.parentElement?.append(shell);
    } else {
      shell = template().cloneNode(true) as HTMLElement;
      shell.removeAttribute("style");
      layer.append(shell);
    }
    const record = data[mod(index, count)]!;
    shell.dataset.index = String(index);
    const img = shell.querySelector(".mtrl-carousel__image") as HTMLImageElement | null;
    if (img) {
      // The shell's previous picture goes back to the kept set, and this record
      // takes its own decoded node when one is kept.
      keepImage(shell);
      const replacement = takeImage(index, record, img);
      if (replacement !== img) img.replaceWith(replacement);
    }
    const title = shell.querySelector(".mtrl-carousel__title");
    if (title) title.textContent = record.title;
    shells.set(keyOf(index), shell);
    return shell;
  };

  const paint = (position: number, velocity: number, phase: string): void => {
    const logical = options.loop ? mod(position, lap) : position;
    const fold = options.loop ? Math.floor(position / lap) : 0;
    if (fold !== folds && options.loop) folds = fold;
    const scroll = logical + offsetAtStart;
    const keylines = keylinesForScrollOffset(strategy, scroll, keylineMax, false);
    // One slide of overscan in the direction of travel; two each side at rest.
    const lead = velocity > 0 ? 1 : velocity < 0 ? -1 : 0;
    const first = Math.floor(logical / unit) - 5 + lead;
    const last = first + 13;
    const shellsBefore = shells.size;
    const best = new Map<number, { shell: HTMLElement; distance: number }>();
    const seen = new Set<number>();
    for (let index = first; index <= last; index += 1) {
      if (!options.loop && (index < 0 || index >= count)) continue;
      placeItemInto(strategy, keylines, index, scroll, placement);
      const left = placement.center - strategy.itemSize / 2;
      const visible = Math.max(0, Math.min(strategy.itemSize, placement.size));
      const inset = Math.max(0, (strategy.itemSize - visible) / 2);
      if (left > width + strategy.itemSize || left + strategy.itemSize < -strategy.itemSize) continue;
      const shell = shellFor(index);
      seen.add(keyOf(index));
      // The carousel's own placement: the slot is itemSize wide, the visible
      // width comes from the keyline, and the clip cuts the difference.
      const slotLeft = placement.center - strategy.itemSize / 2;
      shell.style.width = `${strategy.itemSize}px`;
      shell.style.height = `${String(itemHeight)}px`;
      shell.style.top = `${String(itemTop)}px`;
      const x = sign() === 1 ? slotLeft : width - slotLeft - strategy.itemSize;
      shell.style.transform = `translateX(${x}px)`;
    container.dataset.position = String(Math.round(position * 1000) / 1000);
    container.dataset.kept = String(kept.size);
      shell.style.clipPath = inset > 0 ? `inset(0 ${Math.round(inset)}px round 28px)` : "";
      shell.style.opacity = visible <= 0 ? "0" : "";
      const recordIndex = mod(index, count);
      const distance = Math.abs(placement.center - width / 2);
      const current = best.get(recordIndex);
      if (!current || distance < current.distance) best.set(recordIndex, { shell, distance });
    }
    for (const [index, shell] of shells) {
      if (!seen.has(index)) {
        keepImage(shell);
        shell.remove();
        shells.delete(index);
      }
    }
    // One occurrence per record is the accessible representative; the other
    // occurrences (loop repeats) are visual shells only.
    for (const shell of shells.values()) {
      const recordIndex = mod(Number(shell.dataset.index), count);
      const representative = best.get(recordIndex)?.shell;
      const isRepresentative = options.loop ? shell === representative : true;
      shell.setAttribute("aria-hidden", isRepresentative ? "false" : "true");
      if (isRepresentative) {
        shell.removeAttribute("inert");
        shell.setAttribute("role", "group");
        shell.setAttribute("aria-roledescription", "slide");
        // ARIA 1.2 gives posinset and setsize to article, listitem, menuitem,
        // option, radio, row, tab and treeitem — not to group (read today), so
        // the "n of N" name carries the position and the count.
        shell.setAttribute("aria-label", `${String(recordIndex + 1)} of ${String(count)}`);
      } else {
        shell.setAttribute("inert", "");
      }
    }
    // A window that grew or shrank is a batch update: busied while it happens,
    // never left busy (the feed pattern is explicit about the clearing).
    if (shells.size !== shellsBefore) {
      container.setAttribute("aria-busy", "true");
      container.setAttribute("aria-busy", "false");
    }
    const inView = mod(Math.round(logical / unit), count);
    if (phase === "idle" && inView !== announced) {
      announced = inView;
      live.textContent = `slide ${String(inView + 1)} of ${String(count)}`;
    }
    paintedFrames += 1;
    const step = paintedFrames > 1 ? Math.abs(position - lastPosition) : 0;
    stepMax = Math.max(stepMax, step);
    largestStep = Math.max(largestStep, step);
    if (releasePending) {
      firstFrameAfterRelease = Math.abs(velocity);
      releasePending = false;
    }
    if (released && phase !== "tracking" && phase !== "pending") peakAfterRelease = Math.max(peakAfterRelease, Math.abs(velocity));
    if (phase !== "idle" && !moveStarted) {
      moveStarted = performance.now();
      largestStep = 0;
      peakAfterRelease = 0;
      released = false;
    }
    if (phase !== "idle") released = true;
    if (phase === "idle" && moveStarted) {
      restMs = Math.round(performance.now() - moveStarted);
      moveStarted = 0;
    }
    lastPosition = position;
    options.onReadout({
      mounted: shells.size,
      position: Math.round(position * 10) / 10,
      largestStep: Math.round(largestStep * 10) / 10,
      releaseSpeed: Math.round(releaseVelocity),
      afterRelease: Math.round(firstFrameAfterRelease),
      peak: Math.round(peakAfterRelease),
      index: mod(Math.round(logical / unit), count),
      velocity: Math.round(Math.abs(velocity)),
      step: Math.round(stepMax * 10) / 10,
      restMs,
      phase,
      folds,
    });
    stepMax = 0;
  };

  // A pointer delta is in the page's zoomed pixels; the strip moves its own,
  // so the delta is divided by the effective zoom (the carousel's drag rule).
  let dragOrigin = 0;
  let dragZoom = 1;
  let dragging = false;
  let activePointer: number | null = null;
  const along = (clientX: number): number => sign() * (dragOrigin + (clientX - dragOrigin) / dragZoom);
  // Every listener on the shared container hangs off this: a proto that is
  // destroyed takes its listeners with it, or a remount stacks a second
  // driver on the same pointer and the two release against each other.
  const listeners = new AbortController();
  const endDrag = (given?: number, now = performance.now()): void => {
    if (!dragging) return;
    dragging = false;
    if (activePointer !== null && container.hasPointerCapture(activePointer)) container.releasePointerCapture(activePointer);
    activePointer = null;
    // The hand's speed over the last 100 ms of samples on the event clock, as
    // the picker's onUp: dispatch delay cannot make a throw look rested. An
    // end without a lift (a lost capture, a blur, a hidden document, a release
    // outside the frame) is a rest: no throw, and the strip settles to the
    // nearest stop instead of staying under a pointer that no longer exists.
    let hand = given;
    if (hand === undefined) {
      const lastSample = trail[trail.length - 1];
      const recent = trail.filter(([time]) => now - time <= 100);
      let [first, last] = [recent[0], recent[recent.length - 1]];
      let span = first && last ? last[0] - first[0] : 0;
      if (span < 20 && lastSample && now - lastSample[0] <= 100) {
        // A burst of coalesced samples: take the last few that do span time.
        const tail = trail.slice(-8);
        [first, last] = [tail[0], tail[tail.length - 1]];
        span = first && last ? last[0] - first[0] : 0;
      }
      if (lastSample && now - lastSample[0] > 100) span = 0;
      const raw = span > 0 ? ((first[1] - last[1]) / span) * 1000 : 0;
      hand = Math.max(-8000, Math.min(8000, raw));
    }
    releaseVelocity = Math.abs(hand);
    releasePending = true;
    peakAfterRelease = 0;
    // Day 4: the release is the shared pure file (the carousel's own rule),
    // not the engine's internal motion: one landing, one change, no third path.
    stopRelease(false);
    engine.cancel();
    const start = engine.position;
    const finiteEnd = options.loop ? Number.MAX_SAFE_INTEGER : finiteMax;
    const projected = start + Math.sign(hand) * flingDistance(Math.abs(hand));
    const target = landing(start, projected, hand);
    let landingPosition: number;
    if (options.loop) {
      const current = mod(start, lap);
      const wanted = mod(target, lap);
      const half = lap / 2;
      const delta = wanted - current > half ? wanted - current - lap : current - wanted > half ? wanted - current + lap : wanted - current;
      landingPosition = start + delta;
    } else {
      landingPosition = Math.max(0, Math.min(finiteMax, target));
    }
    // Reduced motion: the landing is written, no frames run.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      releasePending = false;
      lastRelease = landingPosition;
      engine.jump(landingPosition);
      return;
    }
    // The release's own clock: every frame samples the elapsed time since
    // this instant, clamped at zero, so the first write cannot run ahead.
    const releasedAt = performance.now();
    const motion = release({ position: start, velocity: hand, landing: landingPosition, end: finiteEnd });
    lastRelease = start;
    // The kind, so a case can tell a throw from a settle: a settle may exceed
    // a slower hand, a throw never may.
    container.dataset.release = `${motion.kind}:${Math.round(start)}:${Math.round(landingPosition)}`;
    const step = (): void => {
      releaseFrame = 0;
      if (!container.isConnected) return;
      // Sample at callback entry: the rAF argument can lag the callback's own
      // clock, and the elapsed time is what the motion is measured against.
      const t = Math.max(0, (performance.now() - releasedAt) / 1000);
      // The file's own end: write the landing once with the idle phase and
      // stop. Nothing at the end is a paint, not a missing frame.
      if (t >= motion.duration) {
        lastRelease = motion.at(motion.duration);
        paint(lastRelease, 0, "idle");
        driverWritten = true;
        return;
      }
      const x = motion.at(t);
      const epsilon = 1e-3;
      const v = (motion.at(t + epsilon) - motion.at(t - epsilon)) / (2 * epsilon);
      lastRelease = x;
      driverWritten = true;
      paint(x, v, motion.kind === "settle" ? "settle" : "decay");
      releaseFrame = showFrame("driver", step);
    };
    releaseFrame = showFrame("driver", step);
  };
  container.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" && event.pointerType !== "touch") return;
    // Only the primary button of the primary pointer drags the strip: a right
    // or middle press is a context menu or an auto-scroll, not a carousel drag.
    if (!event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    stopRelease();
    container.setPointerCapture(event.pointerId);
    dragging = true;
    activePointer = event.pointerId;
    dragOrigin = event.clientX;
    dragZoom = effectiveZoom(container) || 1;
    trail.length = 0;
    trail.push([event.timeStamp, along(event.clientX)]);
    engine.begin(event.pointerId, along(event.clientX), event.clientY, event.timeStamp);
  }, { signal: listeners.signal });
  container.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    // The drag's own button is gone. A lift the page could not see (outside
    // the frame) reports no buttons at all; a left+right chord reports the
    // right only, because pointerup waits for the last button, so the bit for
    // the primary button is what decides.
    if (event.pointerType === "mouse" && (event.buttons & 1) === 0) {
      endDrag(0);
      return;
    }
    trail.push([event.timeStamp, along(event.clientX)]);
    if (trail.length > 80) trail.shift();
    engine.move(event.pointerId, along(event.clientX), event.clientY, event.timeStamp);
  }, { signal: listeners.signal });
  container.addEventListener("pointerup", (event) => endDrag(undefined, event.timeStamp), { signal: listeners.signal });
  container.addEventListener("pointercancel", () => endDrag(0), { signal: listeners.signal });
  // Capture can be taken away (the element removed, the OS gesture, a frame
  // boundary): the drag ends instead of waiting for a lift that never comes.
  container.addEventListener("lostpointercapture", () => endDrag(0), { signal: listeners.signal });
  // A window that loses focus (an app switch, another window) and a document
  // that goes hidden (a tab switch, the phone's app switcher) end it too.
  window.addEventListener("blur", () => endDrag(0), { signal: listeners.signal });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") endDrag(0); }, { signal: listeners.signal });
  // A native drag (an image, a link) would swallow the pointer stream: while
  // the strip is under the hand, its content cannot start one.
  container.addEventListener("dragstart", (event) => { if (dragging) event.preventDefault(); }, { signal: listeners.signal });
  container.addEventListener("wheel", (event) => {
    if (!event.deltaX) return;
    event.preventDefault();
    stopRelease();
    const mode = event.deltaMode === 1 ? "line" : event.deltaMode === 2 ? "page" : "pixel";
    engine.wheel(sign() * event.deltaX, mode, event.timeStamp);
  }, { passive: false, signal: listeners.signal });

  const rebuild = (): void => {
    width = Math.max(1, container.clientWidth);

    // Loop only: a 16 px seam mask at the leading edge (trailing in RTL), so
    // the last record can never paint beside the first at the lap junction.
    const mask = options.loop
      ? `linear-gradient(to ${sign() === 1 ? "right" : "left"}, transparent 0, #000 16px)`
      : "";
    container.style.maskImage = mask;
    container.style.webkitMaskImage = mask;
    strategy = createStrategy(multiBrowseKeylines(width, preferred, gap, strategyCount, rules), width, gap, padding, padding);
    unit = strategy.itemSize + strategy.gap;
    // The pitch is published for the case files: no magic number, no
    // inference through a motion a loaded machine could delay.
    container.dataset.unit = String(unit);
    lap = count * unit;
    keylineMax = Math.max(0, maxScrollOffset(strategy, strategyCount));
    finiteMax = options.loop ? keylineMax : endStop();
    offsetAtStart = -snapPositionOffset(strategy, 0, count);
    buildSnaps();
    for (const shell of shells.values()) shell.remove();
    shells.clear();
    itemTemplate = null;
    paint(engine.position, 0, engine.phase);
  };
  // The observer defers the rebuild by a frame: writing layout inside its
  // callback is what the browser reports as an undelivered notification loop.
  // A layout change is one of the ways out: the release stops first, at the
  // position it last wrote, and the rebuild repaints that (one pitch no longer
  // writes into another).
  new ResizeObserver(() => requestAnimationFrame(() => { stopRelease(); rebuild(); })).observe(container);
  paint(0, 0, "idle");

  return {
    engine,
    get lap() { return lap; },
    /** The strip's own position: where the finger left it at a release. */
    get position(): number { return engine.position; },
    goTo(index: number): void {
      const target = index * unit;
      engine.jump(options.loop ? mod(target, lap) : Math.max(0, Math.min(finiteMax, target)));
    },
    // A step settles on a spring from rest, never a one-frame jump.
    // A rapid repeat accumulates on the destination a settle is heading to,
    // so three quick presses step three times (vlist's snap deadline idea).
    // The page's own controls stop the shared release driver first, so the
    // engine steps from the position the driver last wrote.
    // A step goes from the slot nearest where the strip is, not from a
    // mid-release pixel: a click during a throw must leave the strip aligned.
    // A step is logical in every direction: next goes to the later record, in
    // RTL as in LTR (the product's next() steps the index the same way; only
    // the arrow keys are physical).
    next(): void { stopRelease(); engine.retarget(Math.round(engine.destination / unit) * unit + unit); },
    prev(): void { stopRelease(); engine.retarget(Math.round(engine.destination / unit) * unit - unit); },
    destroy(): void { stopRelease(false); engine.cancel(); listeners.abort(); layer.remove(); },
  };
};
