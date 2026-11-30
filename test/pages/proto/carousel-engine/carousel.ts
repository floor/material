// test/pages/proto/carousel-engine/carousel.ts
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
} from "../../../../src/components/carousel/strategy";
import { multiBrowseKeylines, type KeylineRules } from "../../../../src/components/carousel/keylines";
import { CAROUSEL_DEFAULTS } from "../../../../src/components/carousel/constants";
import { createEngine } from "./engine";

export interface ProtoRecord {
  title: string;
  image: string;
  alt: string;
}

export interface ProtoReadout {
  mounted: number;
  index: number;
  velocity: number;
  step: number;
  restMs: number;
  phase: string;
  folds: number;
}

export interface ProtoOptions {
  recordCount: number;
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

// Served by the prototype's own server: the carousel refuses a data: URL,
// so both panels load the same real HTTP images.
export const imageFor = (index: number): string => `/img/${String(index)}.svg`;
export const imageSvg = (index: number): string => {
  const hue = (index * 47) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="320"><rect width="560" height="320" fill="hsl(${hue} 55% 78%)"/><text x="280" y="180" font-family="sans-serif" font-size="72" text-anchor="middle" fill="hsl(${hue} 45% 25%)">${String(index + 1)}</text></svg>`;
};

export const records = (count: number): ProtoRecord[] =>
  Array.from({ length: count }, (_, index) => ({ title: `Item ${String(index + 1)}`, image: imageFor(index), alt: `Item ${String(index + 1)}` }));

const mod = (value: number, n: number): number => ((value % n) + n) % n;

export const createProtoCarousel = (options: ProtoOptions) => {
  const { container } = options;
  const data = records(options.recordCount);
  const count = data.length;
  container.style.position = "relative";
  container.style.overflow = "hidden";
  container.style.touchAction = "pan-y pinch-zoom";
  const layer = document.createElement("div");
  layer.style.cssText = "position:absolute;inset:0;pointer-events:none";
  container.append(layer);

  let width = Math.max(1, container.clientWidth);
  const preferred = CAROUSEL_DEFAULTS.ITEM_WIDTH;
  const gap = CAROUSEL_DEFAULTS.GAP;
  const padding = CAROUSEL_DEFAULTS.PADDING;
  const strategyCount = Math.max(count, 40);
  let strategy = createStrategy(multiBrowseKeylines(width, preferred, gap, strategyCount, rules), width, gap, padding, padding);
  let unit = strategy.itemSize + strategy.gap;
  let lap = count * unit;
  let finiteMax = Math.max(0, maxScrollOffset(strategy, strategyCount));
  // The keyline solver works in the carousel's scroll coordinates, which
  // start at the first snap: without this the focal band sits a slot off.
  let offsetAtStart = -snapPositionOffset(strategy, 0, strategyCount);

  const shells = new Map<number, HTMLElement>();
  const placement = { size: 0, center: 0 };
  let folds = 0;
  let stepMax = 0;
  let lastPosition = 0;
  let moveStarted = 0;
  let restMs = 0;
  let paintedFrames = 0;

  const sign = (): number => (options.rtl ? -1 : 1);

  const landing = (position: number, projected: number, velocity: number): number => {
    const raw = position / unit;
    const fast = Math.abs(velocity) >= 0.4;
    if (options.landing === "A") {
      const page = Math.floor(raw);
      const pages = Math.trunc(Math.abs(projected - position) / unit);
      const steps = Math.max(fast ? 1 : 0, pages);
      return fast ? (velocity > 0 ? page + steps : page + 1 - steps) * unit : Math.round(raw) * unit;
    }
    const index = Math.round(projected / unit);
    if (!fast) return Math.round(raw) * unit;
    return (velocity > 0 ? Math.max(index, Math.floor(raw) + 1) : Math.min(index, Math.ceil(raw) - 1)) * unit;
  };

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

  const shellFor = (index: number) => {
    let shell = shells.get(index);
    if (shell) return shell;
    if (shells.size >= 18) {
      const [oldIndex, old] = shells.entries().next().value as [number, HTMLElement];
      shells.delete(oldIndex);
      shell = old;
    } else {
      shell = document.createElement("div");
      shell.style.cssText = "position:absolute;left:0;display:flex;flex-direction:column;background:#fff;border-radius:28px;overflow:hidden;will-change:transform";
      layer.append(shell);
    }
    const record = data[mod(index, count)]!;
    shell.dataset.index = String(index);
    shell.innerHTML = "";
    const img = document.createElement("img");
    img.src = record.image;
    img.alt = record.alt;
    img.setAttribute("loading", "lazy");
    img.style.cssText = "width:100%;height:70%;object-fit:cover;display:block";
    const caption = document.createElement("div");
    caption.textContent = record.title;
    caption.style.cssText = "padding:8px 12px;font:500 14px system-ui";
    shell.append(img, caption);
    shells.set(index, shell);
    return shell;
  };

  const paint = (position: number, velocity: number, phase: string): void => {
    const logical = options.loop ? mod(position, lap) : position;
    const fold = options.loop ? Math.floor(position / lap) : 0;
    if (fold !== folds && options.loop) {
      folds = fold;
      for (const shell of shells.values()) shell.remove();
      shells.clear();
    }
    const scroll = logical + offsetAtStart;
    const keylines = keylinesForScrollOffset(strategy, scroll, finiteMax, false);
    const first = Math.floor(logical / unit) - 5;
    const last = first + 13;
    const best = new Map<number, { shell: HTMLElement; distance: number }>();
    const seen = new Set<number>();
    for (let index = first; index <= last; index += 1) {
      placeItemInto(strategy, keylines, index, scroll, placement);
      const left = placement.center - strategy.itemSize / 2;
      const visible = Math.max(0, Math.min(strategy.itemSize, placement.size));
      const inset = Math.max(0, (strategy.itemSize - visible) / 2);
      if (left > width + strategy.itemSize || left + strategy.itemSize < -strategy.itemSize) continue;
      const shell = shellFor(index);
      seen.add(index);
      // The carousel's own placement: the slot is itemSize wide, the visible
      // width comes from the keyline, and the clip cuts the difference.
      const slotLeft = placement.center - strategy.itemSize / 2;
      shell.style.width = `${strategy.itemSize}px`;
      shell.style.height = `${Math.max(120, Math.round(strategy.itemSize * 0.62))}px`;
      shell.style.top = "16px";
      const x = sign() === 1 ? slotLeft : width - slotLeft - strategy.itemSize;
      shell.style.transform = `translateX(${x}px)`;
      shell.style.clipPath = inset > 0 ? `inset(0 ${Math.round(inset)}px round 28px)` : "";
      shell.style.opacity = visible <= 0 ? "0" : "";
      const recordIndex = mod(index, count);
      const distance = Math.abs(placement.center - width / 2);
      const current = best.get(recordIndex);
      if (!current || distance < current.distance) best.set(recordIndex, { shell, distance });
    }
    for (const [index, shell] of shells) {
      if (!seen.has(index)) {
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
      if (isRepresentative) shell.removeAttribute("inert");
      else shell.setAttribute("inert", "");
    }
    paintedFrames += 1;
    const step = paintedFrames > 1 ? Math.abs(position - lastPosition) : 0;
    stepMax = Math.max(stepMax, step);
    if (phase !== "idle" && !moveStarted) moveStarted = performance.now();
    if (phase === "idle" && moveStarted) {
      restMs = Math.round(performance.now() - moveStarted);
      moveStarted = 0;
    }
    lastPosition = position;
    options.onReadout({
      mounted: shells.size,
      index: mod(Math.round(logical / unit), count),
      velocity: Math.round(Math.abs(velocity) * 1000),
      step: Math.round(stepMax * 10) / 10,
      restMs,
      phase,
      folds,
    });
    stepMax = 0;
  };

  container.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" && event.pointerType !== "touch") return;
    container.setPointerCapture(event.pointerId);
    engine.begin(event.pointerId, sign() * event.clientX, event.clientY, event.timeStamp);
  });
  container.addEventListener("pointermove", (event) => {
    engine.move(event.pointerId, sign() * event.clientX, event.clientY, event.timeStamp);
  });
  container.addEventListener("pointerup", (event) => engine.end(event.pointerId, event.timeStamp));
  container.addEventListener("pointercancel", (event) => engine.end(event.pointerId, event.timeStamp));
  container.addEventListener("wheel", (event) => {
    if (!event.deltaX) return;
    event.preventDefault();
    const mode = event.deltaMode === 1 ? "line" : event.deltaMode === 2 ? "page" : "pixel";
    engine.wheel(sign() * event.deltaX, mode, event.timeStamp);
  }, { passive: false });

  const rebuild = (): void => {
    width = Math.max(1, container.clientWidth);
    strategy = createStrategy(multiBrowseKeylines(width, preferred, gap, strategyCount, rules), width, gap, padding, padding);
    unit = strategy.itemSize + strategy.gap;
    lap = count * unit;
    finiteMax = Math.max(0, maxScrollOffset(strategy, strategyCount));
    offsetAtStart = -snapPositionOffset(strategy, 0, strategyCount);
    for (const shell of shells.values()) shell.remove();
    shells.clear();
    paint(engine.position, 0, engine.phase);
  };
  new ResizeObserver(rebuild).observe(container);
  paint(0, 0, "idle");

  return {
    engine,
    get lap() { return lap; },
    goTo(index: number): void {
      const target = index * unit;
      engine.jump(options.loop ? mod(target, lap) : Math.max(0, Math.min(finiteMax, target)));
    },
    // A step settles on a spring from rest, never a one-frame jump.
    // A rapid repeat accumulates on the destination a settle is heading to,
    // so three quick presses step three times (vlist's snap deadline idea).
    next(): void { engine.retarget(engine.destination + (sign() === 1 ? unit : -unit)); },
    prev(): void { engine.retarget(engine.destination - (sign() === 1 ? unit : -unit)); },
    destroy(): void { layer.remove(); },
  };
};
