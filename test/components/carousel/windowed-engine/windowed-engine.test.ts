// test/components/carousel/windowed-engine/windowed-engine.test.ts
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";
import { snapshotGlobals, restoreGlobals } from "../../../dom-globals";

let dom: JSDOM;
let frames: FrameRequestCallback[];
// bun test shares one global object across files: put the swapped realm and
// the observer shim back exactly as found, even if close() throws.
const GLOBALS = ["window", "document", "HTMLElement", "Element", "Node", "Event",
  "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver", "ResizeObserver"] as const;
let saved: ReturnType<typeof snapshotGlobals>;
let now: number;
let width: number;
let resized: Array<() => void>;

beforeEach(() => {
  saved = snapshotGlobals(GLOBALS);
  dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: "http://localhost/", pretendToBeVisual: true });
  const g = globalThis as any;
  g.window = dom.window;
  g.document = dom.window.document;
  for (const name of ["HTMLElement", "Element", "Node", "Event", "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver"]) g[name] = (dom.window as any)[name];
  width = 360;
  resized = [];
  g.ResizeObserver = class { constructor(run: () => void) { resized.push(run); } observe() {} disconnect() {} };
  frames = [];
  now = 1000;
  (dom.window as any).requestAnimationFrame = (frame: FrameRequestCallback) => frames.push(frame);
  (dom.window as any).cancelAnimationFrame = (id: number) => { frames[id - 1] = () => {}; };
  Object.defineProperty(dom.window, "performance", { value: { now: () => now }, configurable: true });
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientWidth", { get: () => width, configurable: true });
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientHeight", { get: () => 200, configurable: true });
});
afterEach(() => {
  try {
    dom.window.close();
  } finally {
    restoreGlobals(saved);
  }
});

import { createCarousel, type CarouselConfig } from "../../../../src/components/carousel";
import { windowedEngine } from "../../../../src/components/carousel/windowed-engine";
import { ahead, nearestToEnd, wholePages } from "../../../../src/core/scroll/landing";
import { createLayout } from "../../../../src/components/carousel/engine/geometry";
import { endlessStops, finiteStops, stopBefore } from "../../../../src/core/scroll/track";

const slides = (count: number) => Array.from({ length: count }, (_, i) => ({ title: `Slide ${i + 1}` }));
const create = (options: CarouselConfig = {}) => {
  const carousel = createCarousel({ engine: windowedEngine, slides: slides(40), ...options });
  document.body.append(carousel.element);
  return carousel;
};
/** Runs the frames until there are none left */
const settle = (step = 16) => {
  let guard = 0;
  while (frames.length && guard++ < 2000) {
    const batch = frames;
    frames = [];
    now += step;
    for (const frame of batch) frame(now);
  }
};
const pointer = (type: string, target: EventTarget, x: number, at: number, extra: { buttons?: number; clientY?: number; pointerType?: string } = {}) => {
  const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, buttons: 1, ...extra });
  Object.defineProperty(event, "pointerId", { value: 1 });
  Object.defineProperty(event, "isPrimary", { value: true });
  Object.defineProperty(event, "pointerType", { value: extra.pointerType ?? "mouse" });
  Object.defineProperty(event, "timeStamp", { value: at });
  target.dispatchEvent(event);
  return event;
};

describe("stops", () => {
  test("of a strip with ends: before, nearest and ahead", () => {
    const snaps = [0, 100, 200, 250];
    const stops = finiteStops(snaps, 250, 100);
    expect([-5, 0, 99, 100, 230, 999].map((at) => stopBefore(snaps, at))).toEqual([0, 0, 0, 1, 2, 3]);
    expect([0, 49, 50, 224, 225, 999].map(stops.nearest)).toEqual([0, 0, 100, 200, 250, 250]);
    // Landing A: at least one page, then as many whole pages as it travels.
    expect(stops.ahead(20, 1, 50)).toBe(100);
    expect(stops.ahead(20, 1, 250)).toBe(200);
    expect(stops.ahead(180, -1, 50)).toBe(100);
    expect(stops.ahead(220, -1, 250)).toBe(100);
    expect(stops.ahead(220, 1, 900)).toBe(250);
    expect(stops.ahead(20, -1, 900)).toBe(0);
    expect([stops.next(200, 1), stops.next(250, 1), stops.next(0, -1)]).toEqual([250, undefined, undefined]);
    // Slides that share a stop: the last of them, or the one that is selected.
    const shared = finiteStops([0, 100, 150, 150], 150, 100);
    expect([shared.indexAt(150, 0), shared.indexAt(150, 2)]).toEqual([3, 2]);
  });
  test("a finite layout looks up a stop without building a map", () => {
    const RealMap = globalThis.Map;
    let maps = 0;
    class CountingMap<K, V> extends RealMap<K, V> {
      constructor(entries?: Iterable<readonly [K, V]> | null) {
        super(entries);
        maps += 1;
      }
    }
    globalThis.Map = CountingMap as typeof Map;
    let stops: ReturnType<typeof finiteStops>;
    try {
      stops = finiteStops([0, NaN, 100, 100, NaN], 100, 100);
    } finally {
      globalThis.Map = RealMap;
    }
    expect(maps).toBe(0);
    expect(stops.indexAt(100, 2)).toBe(2);
    expect(stops.indexAt(100, 0)).toBe(3);
    expect(stops.indexAt(75, 2)).toBe(2);
    expect(stops.indexAt(NaN, 1)).toBe(4);
  });

  test("the two landings: whole pages from the stop behind, or the stop nearest where the throw ends", () => {
    const ends = [endlessStops(200, 100), finiteStops([0, 100, 200, 300, 400, 500, 600, 640], 640, 100)];
    for (const stops of ends) {
      // A drops the part of a page that was dragged; B rounds where it ends. Both go at least one on.
      expect([wholePages(stops, 280, 1, 230), nearestToEnd(stops, 280, 1, 230)]).toEqual([400, 500]);
      expect([wholePages(stops, 320, -1, 230), nearestToEnd(stops, 320, -1, 230)]).toEqual([200, 100]);
      expect([wholePages(stops, 210, 1, 20), nearestToEnd(stops, 210, 1, 20)]).toEqual([300, 300]);
      expect([wholePages(stops, 290, -1, 20), nearestToEnd(stops, 290, -1, 20)]).toEqual([200, 200]);
      // From a stop itself, B's throw back leaves it.
      expect([wholePages(stops, 300, -1, 20), nearestToEnd(stops, 300, -1, 20)]).toEqual([300, 200]);
      expect([wholePages(stops, 300, 1, 20), nearestToEnd(stops, 300, 1, 20)]).toEqual([400, 400]);
    }
    const [, finite] = ends;
    expect([nearestToEnd(finite!, 590, 1, 900), nearestToEnd(finite!, 640, 1, 900), nearestToEnd(finite!, 50, -1, 900), nearestToEnd(finite!, 0, -1, 900)]).toEqual([640, 640, 0, 0]);
    // The product's, until it is chosen.
    expect(ahead).toBe(wholePages);
  });

  test("of a strip without ends: both ways across 0", () => {
    const stops = endlessStops(5, 100);
    expect(stops.bounds).toBe(null);
    expect([-101, -100, -1, 0, 499, 500].map(stops.before)).toEqual([-200, -100, -100, 0, 400, 500]);
    expect([-60, -40, 960].map(stops.nearest)).toEqual([-100, -0, 1000]);
    expect([stops.ahead(-20, 1, 50), stops.ahead(-20, -1, 50), stops.ahead(20, -1, 320)]).toEqual([0, -100, -200]);
    expect([-100, 0, 500, 1300].map((stop) => stops.indexAt(stop, 0))).toEqual([4, 0, 0, 3]);
    // The occurrence nearest where the strip is
    expect([stops.of(4, 0), stops.of(1, 0), stops.of(0, 1010), stops.of(3, -900)]).toEqual([-100, 100, 1000, -700]);
    expect([stops.next(0, -1), stops.next(400, 1)]).toEqual([-100, 500]);
    // A pitch that is no whole number: a stop is before itself, at any lap.
    const odd = endlessStops(41, 286 + 2 / 3);
    for (let i = -500; i < 500; i++) expect(odd.before(i * (286 + 2 / 3))).toBeCloseTo(i * (286 + 2 / 3), 6);
  });

  test("every slide that paints is in the window, slivers too", () => {
    const missing: string[] = [];
    const out = { start: 0, inset: 0, fade: 1, offscreen: false };
    for (const variant of ["multi-browse", "hero", "hero-center", "full-screen"] as const) for (const reduced of [false, true])
      for (const itemWidth of [undefined, 100, 186, 280, 326.4, 420]) for (let size = 120; size <= 1400; size += 11) for (const count of [3, 8, 40]) for (const padding of [0, 16, 40]) for (const loop of [false, true]) {
        const layout = createLayout({ config: { itemWidth }, variant, gap: 8, padding, size, count, reduced, loop });
        if (!layout) continue;
        const { bounds } = layout.stops;
        for (const share of [0, 0.01, 0.3, 0.5, 0.99, 1]) {
          const position = (bounds ? bounds[1] : count * layout.itemSize) * share;
          const [first, last] = layout.range(position);
          if (!bounds && last - first >= count) missing.push(`${variant} ${size}: a slide twice`);
          const place = layout.place(position);
          for (let at = bounds ? 0 : first - 12; at < (bounds ? count : last + 12); at++) {
            if (at >= first && at <= last) continue;
            place(at, out);
            const band = Math.min(out.start + layout.itemSize - out.inset, size) - Math.max(out.start + out.inset, 0);
            if (band > 0.01) missing.push(`${variant} ${reduced ? "reduced " : ""}${loop ? "loop " : ""}${itemWidth} in ${size}, ${count} slides, ${padding} at ${share}: ${at} shows ${band} px, window ${first} to ${last}`);
          }
        }
      }
    expect(missing.slice(0, 3)).toEqual([]);
  });

  test("a strip has no ends when there are slides enough for none to show twice", () => {
    const options = { config: {}, gap: 8, padding: 16, reduced: false, loop: true };
    for (const variant of ["multi-browse", "uncontained", "hero", "hero-center", "full-screen"] as const) for (const size of [200, 360, 900, 1600]) for (let count = 1; count <= 120; count++) {
      const layout = createLayout({ ...options, variant, size, count })!;
      if (layout.stops.bounds) {
        expect(count).toBeLessThan(12);
        continue;
      }
      const pitch = layout.stops.next(0, 1)!;
      for (const at of [0, 0.25, 0.5, 0.999, -0.3, count - 0.5, -count + 0.1]) {
        const [first, last] = layout.range(at * pitch);
        expect(last - first + 1).toBeLessThanOrEqual(count);
        // What is out of the window is out of the container.
        const place = layout.place(at * pitch);
        const out = { start: 0, inset: 0, fade: 1, offscreen: false };
        for (const occurrence of [first - 1, last + 1]) {
          place(occurrence, out);
          const from = out.start + out.inset, to = out.start + layout.itemSize - out.inset;
          expect(to <= 0.001 || from >= size - 0.001).toBe(true);
        }
      }
    }
  });

  test("an item short of the end does not share the previous stop", () => {
    // A 760px strip with 16px on both sides, when that padding is removed twice.
    // Specs read 2026-12-11: https://m3.material.io/components/carousel/specs
    // Each item snaps on its own until the strip ends. Only the end is shared.
    const layout = createLayout({ config: {}, variant: "multi-browse", gap: 8, padding: 16, size: 696, count: 8, reduced: false })!;
    const snaps = Array.from({ length: 8 }, (_, i) => layout.stops.of(i, 0));
    const end = layout.stops.bounds?.[1] ?? 0;
    expect(snaps[4]).toBeCloseTo(1039.68, 1);
    expect(snaps[5] ?? 0).toBeGreaterThan((snaps[4] ?? 0) + 1);
    expect(snaps[5] ?? 0).toBeLessThan(end);
    const inside = snaps.filter((stop) => stop < end - 0.5);
    expect(new Set(inside).size).toBe(inside.length);
  });

  test("the strip ends where the real number of slides ends", () => {
    for (const variant of ["multi-browse", "uncontained", "hero", "hero-center", "full-screen"] as const) for (const count of [1, 2, 3, 5, 8, 40]) {
      const layout = createLayout({ config: {}, variant, gap: 8, padding: 16, size: 360, count, reduced: false })!;
      const { of, bounds } = layout.stops;
      const snaps = Array.from({ length: count }, (_, i) => of(i, 0));
      expect(snaps[0]).toBe(0);
      expect(bounds).toEqual([0, snaps[count - 1]!]);
      expect(Math.max(...snaps)).toBe(snaps[count - 1]!);
    }
  });

  test("there is nothing to lay out without a size or a slide", () => {
    const options = { config: {}, variant: "hero" as const, gap: 8, padding: 16, size: 0, count: 3, reduced: false };
    expect(createLayout(options)).toBe(null);
    expect(createLayout({ ...options, size: 300, count: 0 })).toBe(null);
  });
});

describe("windowedEngine", () => {
  test("a 760 host with 16px on both sides lays out a 728 content box", () => {
    // Specs read 2026-12-11: https://m3.material.io/components/carousel/specs
    // The scroller is the padded strip. Its clientWidth includes the 16dp
    // on both sides, so the content box is 760 minus that padding, once.
    width = 760;
    const carousel = create({ slides: slides(8) });
    const scroller = carousel.element.querySelector(".mtrl-carousel__scroller") as HTMLElement;
    scroller.style.paddingLeft = "16px";
    scroller.style.paddingRight = "16px";
    resized.forEach((run) => run());
    const laidOut = createLayout({ config: {}, variant: "multi-browse", gap: 8, padding: 16, size: 728, count: 8, reduced: false })!;
    const item = carousel.slides.getElements()[0]!;
    expect(parseFloat(item.style.width)).toBeCloseTo(laidOut.itemSize, 1);
  });

  test("only the slides near the position are in the page, in order", () => {
    const carousel = create({ slides: slides(10000) });
    expect(carousel.slides.getCount()).toBe(10000);
    const first = carousel.slides.getElements();
    expect(first.length).toBeLessThanOrEqual(18);
    expect(first.map((el) => el.dataset.index)).toEqual(first.map((_, i) => String(i)));
    carousel.goTo(5000);
    settle();
    const far = carousel.slides.getElements().map((el) => Number(el.dataset.index));
    expect(far).toContain(5000);
    expect(far.length).toBeLessThanOrEqual(18);
    expect(far).toEqual([...far].sort((a, b) => a - b));
    expect([...carousel.element.querySelectorAll(".mtrl-carousel__item")].length).toBe(far.length);
  });

  test("the first slide keeps its element when it leaves and returns to the window", () => {
    const carousel = create();
    const first = carousel.slides.getElements()[0]!;
    carousel.goTo(20);
    settle();
    expect(carousel.element.contains(first)).toBe(false);
    carousel.goTo(0);
    settle();
    expect(carousel.slides.getElements()[0]).toBe(first);
    carousel.lifecycle.destroy();
  });
  test("keeps the carousel's markup, names and API", () => {
    const carousel = create({ slides: [{ title: "Alpha" }, { image: "a.jpg", alt: "Beta" }, { content: "<p>x</p>" }], initialSlide: 1 });
    expect(carousel.element.getAttribute("role")).toBe("region");
    const items = carousel.slides.getElements();
    expect(items.map((el) => el.getAttribute("aria-label"))).toEqual(["Alpha, 1 of 3", "Beta, 2 of 3", "3 of 3"]);
    // The total follows the collection, on the slides in the page and on those that come back.
    carousel.addSlide({ title: "Delta" });
    expect(carousel.slides.getElements().map((el) => el.getAttribute("aria-label"))).toEqual(["Alpha, 1 of 4", "Beta, 2 of 4", "3 of 4", "Delta, 4 of 4"]);
    carousel.removeSlide(3);
    carousel.slides.updateSlide(0, { title: "Alpha" });
    // A drawn slide is a tab stop; one the engine has drawn off screen is not.
    expect(items.every((el) => el.getAttribute("role") === "group" && el.tabIndex === (el.hasAttribute("data-offscreen") ? -1 : 0))).toBe(true);
    expect(items[1]!.querySelector("img")!.getAttribute("loading")).toBe("lazy");
    expect([carousel.getValue(), carousel.getCurrentSlide(), carousel.getVariant()]).toEqual([1, 1, "multi-browse"]);
    expect(carousel.next()).toBe(carousel);
    expect(carousel.getValue()).toBe(2);
    carousel.lifecycle.destroy();
  });

  test("goTo reports its target once, and comes to rest", () => {
    const carousel = create();
    const changes: number[] = [];
    carousel.on("change", ({ value }) => changes.push(value));
    carousel.goTo(7);
    settle();
    carousel.goTo(7);
    settle();
    carousel.goTo(99);
    settle();
    expect(changes).toEqual([7, 39]);
    expect(frames).toEqual([]);
  });

  test("a throw lands ahead and reports its landing at the release; nothing runs after", () => {
    const carousel = create();
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    const changes: number[] = [];
    carousel.on("change", ({ value }) => changes.push(value));
    pointer("pointerdown", strip, 300, 0);
    for (let i = 1; i <= 5; i++) pointer("pointermove", strip, 300 - i * 20, i * 16);
    expect(carousel.element.dataset.dragging).toBe("true");
    pointer("pointerup", strip, 200, 80, { buttons: 0 });
    expect(carousel.element.dataset.dragging).toBe(undefined);
    expect(changes).toEqual([1]);
    settle();
    expect(changes).toEqual([1]);
    expect(frames).toEqual([]);
  });

  // On a fake clock. A throw at the hand's top speed, and a tick against it at 100 ms.
  for (const variant of ["multi-browse", "uncontained"] as const) test(`a wheel turned back during a throw takes no step in its direction, ${variant}`, () => {
    const carousel = create({ variant, snap: true });
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    pointer("pointerdown", strip, 900, 0);
    for (let i = 1; i <= 4; i++) pointer("pointermove", strip, 900 - i * 140, i * 16);
    pointer("pointerup", strip, 340, 64, { buttons: 0 });
    /** Every slide's place in a frame */
    const places = () => new Map(carousel.slides.getElements().map((el) => [el, parseFloat(/translate3d\((-?[\d.]+)px/.exec(el.style.transform)![1]!)]));
    const frame = (): number => {
      const before = places();
      const batch = frames;
      frames = [];
      now += 16;
      for (const run of batch) run(now);
      // The step of the slide that moved most: positive is the throw's direction.
      let step = 0;
      for (const [el, at] of places()) {
        const moved = before.has(el) ? before.get(el)! - at : 0;
        if (Math.abs(moved) > Math.abs(step)) step = moved;
      }
      return step;
    };
    let last = 0;
    for (let i = 0; i < 6; i++) last = frame();
    expect(last).toBeGreaterThan(20);
    const before = places();
    strip.dispatchEvent(new dom.window.WheelEvent("wheel", { deltaX: -120, bubbles: true, cancelable: true }));
    // The spring starts in place and never inherits forward momentum.
    expect(places()).toEqual(before);
    const steps: number[] = [];
    for (let i = 0; i < 200 && frames.length; i++) steps.push(frame());
    expect(Math.max(...steps)).toBeLessThan(0.01);
    expect(Math.min(...steps)).toBeLessThan(-1);
  });

  const notch = (strip: Element, delta: number, vertical = false, stamp = now): void => {
    const event = new dom.window.WheelEvent("wheel", { [vertical ? "deltaY" : "deltaX"]: delta, bubbles: true, cancelable: true });
    Object.defineProperty(event, "timeStamp", { value: stamp });
    strip.dispatchEvent(event);
  };
  for (const [label, options, way, vertical] of [
    ["multi-browse", {}, 1, false], ["multi-browse in a loop", { loop: true }, 1, false],
    ["hero", { variant: "hero" }, 1, false], ["hero-center", { variant: "hero-center" }, 1, false], ["full-screen", { variant: "full-screen" }, 1, true],
  ] as Array<[string, CarouselConfig, number, boolean]>) test(`an isolated notch reaches the next stop on a spring: ${label}`, () => {
    const carousel = create({ ...options, initialSlide: 4 });
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    settle();
    const changes: number[] = [];
    carousel.on("change", ({ value }) => changes.push(value));
    for (const [size, to] of [[100, 5], [53, 6], [120, 7], [-100, 6]] as const) {
      notch(strip, way * size, vertical);
      expect(frames.length).toBe(1);
      settle();
      expect(carousel.getValue()).toBe(to);
    }
    expect(changes).toEqual([5, 6, 7, 6]);
  });
  // At 16 ms spacing the second 100 px event projects to 668.75 px,
  // the third to 1096.875 px. A single event has no speed estimate.
  for (const loop of [false, true]) for (const [itemWidth, deltas, slides] of [
    [279, [1], 0], [279, [1, 1, 1], 1], [279, [30], 1], [279, [100], 1], [279, [287], 1], [279, [288], 1],
    [279, [300], 1], [279, [316], 1], [279, [317], 1], [279, [430], 1], [279, [431], 2], [279, [600], 2], [279, [604], 2],
    [279, [100, 100], 2], [279, [100, 100, 100], 4], [279, [120, 120, 120], 5], [279, [53, 53, 53], 2],
    [279, [-100, -100, -100], -4], [279, [-100], -1], [279, [-300], -1], [279, [-320], -1], [279, [100, -100], -1],
    [100, [53], 1], [100, [100], 1], [100, [120], 1], [100, [137], 1], [100, [138], 1], [100, [161], 1], [100, [162], 2],
    [100, [108, 108], 7], [100, [120, 120], 7], [100, [130, 130], 8], [100, [-130, -130], -8], [100, [-120], -1],
  ] as Array<[number, number[], number]>) test(`turns of ${deltas.join(", ")} px at pitch ${itemWidth + 8}${loop ? " in a loop" : ""} go ${slides}`, () => {
    const carousel = create({ variant: "uncontained", snap: true, itemWidth, loop, initialSlide: 10 });
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    settle();
    const place = (index: number) => carousel.slides.getElements().find(el => el.dataset.index === String(index))!.style.transform;
    const start = place(10);
    deltas.forEach((delta, i) => notch(strip, delta, false, now + i * 16));
    expect(place(10)).toBe(start);
    settle();
    expect(carousel.getValue()).toBe(10 + slides);
    expect(place(10 + slides)).toBe(start);
  });
  // Each separate turn counts from the last stop even during a spring.
  for (const [size, count] of [[100, 2], [53, 3], [120, 2], [-100, 2]] as const) test(`${count} turns of ${size} px 150 ms apart each advance one stop`, () => {
    const carousel = create({ variant: "uncontained", snap: true, itemWidth: 279, initialSlide: 10 });
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    settle();
    for (let i = 0; i < count; i++) {
      notch(strip, size);
      for (let at = 0; at < 150; at += 15) {
        const batch = frames;
        frames = [];
        now += 15;
        for (const frame of batch) frame(now);
      }
    }
    settle();
    expect(carousel.getValue()).toBe(10 + count * Math.sign(size));
  });
  test("a wheel turn during goTo starts from the current position, not goTo's destination", () => {
    const carousel = create({ variant: "uncontained", snap: true, itemWidth: 279, initialSlide: 10 });
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    settle();
    carousel.goTo(30);
    // Advance a few frames so the strip is moving toward 30 but still near 10.
    for (let i = 0; i < 3; i++) {
      const batch = frames;
      frames = [];
      now += 15;
      for (const frame of batch) frame(now);
    }
    notch(strip, 18);
    settle();
    expect(carousel.getValue()).toBeLessThan(30);
  });
  test("at an end a notch does nothing, and with snap off it is its delta alone", async () => {
    const carousel = create({ initialSlide: 39 });
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    settle();
    const places = () => carousel.slides.getElements().map((el) => el.style.transform).join();
    const at = places();
    notch(strip, 100);
    await new Promise((done) => setTimeout(done, 80));
    settle();
    expect([places(), carousel.getValue()]).toEqual([at, 39]);
    const free = create({ snap: false, initialSlide: 4 });
    const freeStrip = free.element.querySelector(".mtrl-carousel__scroller")!;
    const freePlaces = () => free.slides.getElements().map((el) => el.style.transform).join();
    settle();
    const before = freePlaces();
    notch(freeStrip, 100);
    const moved = freePlaces();
    expect(moved).not.toBe(before);
    await new Promise((done) => setTimeout(done, 200));
    settle();
    expect(freePlaces()).toBe(moved);
  });

  for (const how of ["throw", "coast", "tail", "goTo"] as const) test(`a resize during a ${how} keeps its speed, and its slide`, () => {
    const carousel = create(how === "coast" || how === "tail" ? { variant: "uncontained" } : { variant: "uncontained", snap: true });
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    if (how === "goTo") carousel.goTo(12);
    else {
      pointer("pointerdown", strip, 900, 0);
      for (let i = 1; i <= 4; i++) pointer("pointermove", strip, 900 - i * 40, i * 16);
      pointer("pointerup", strip, 740, 64, { buttons: 0 });
    }
    const changes: number[] = [];
    carousel.on("change", ({ value }) => changes.push(value));
    const places = () => new Map(carousel.slides.getElements().map((el) => [el, parseFloat(/translate3d\((-?[\d.]+)px/.exec(el.style.transform)![1]!)]));
    const frame = (): number => {
      const before = places();
      const batch = frames;
      frames = [];
      now += 16;
      for (const run of batch) run(now);
      const [el, at] = [...places()].find(([el]) => before.has(el))!;
      return before.get(el)! - at;
    };
    let speed = 0;
    for (let i = 0; i < 4; i++) speed = frame();
    // Slower than a throw, and not at rest.
    while (how === "tail" && speed > 4) speed = frame();
    expect(speed).toBeGreaterThan(how === "tail" ? 2 : 8);
    const to = carousel.getValue();
    const at = places();
    width = 300;
    resized.forEach((run) => run());
    const [held, place] = [...places()].find(([el]) => at.has(el))!;
    expect(Math.abs(at.get(held)! - place)).toBeLessThan(0.01);
    const next = frame();
    expect(next).toBeGreaterThan(speed * 0.6);
    expect(next).toBeLessThan(speed * 1.6);
    settle();
    expect(frames).toEqual([]);
    if (how === "coast" || how === "tail") return;
    expect(carousel.getValue()).toBe(to);
    expect(changes).toEqual([]);
  });

  // A flick: six samples 8 ms apart, at a speed along the strip and an angle from it.
  const flick = (count: number, speed: number, angle: number, pointerType = "mouse") => {
    const carousel = create({ slides: slides(count), initialSlide: 2 });
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    const changes: number[] = [];
    carousel.on("change", ({ value }) => changes.push(value));
    const step = speed * 0.008;
    const extra = (i: number) => ({ clientY: 100 + i * step * Math.tan(angle * Math.PI / 180), pointerType });
    pointer("pointerdown", strip, 900, 0, extra(0));
    for (let i = 1; i <= 6; i++) pointer("pointermove", strip, 900 - i * step, i * 8, extra(i));
    pointer("pointerup", strip, 900 - 6 * step, 48, { ...extra(6), buttons: 0 });
    const drawn: string[] = [];
    const draw = () => drawn.push(carousel.slides.getElements().map((el) => `${el.dataset.index} ${el.style.transform} ${el.style.clipPath}`).join());
    draw();
    for (let i = 0; i < 400 && frames.length; i++) {
      const batch = frames;
      frames = [];
      now += 16;
      for (const run of batch) run(now);
      draw();
    }
    const value = carousel.getValue();
    carousel.destroy();
    return { value, changes, drawn };
  };
  for (const count of [8, 40, 200]) test(`a mouse's flick at an angle is the flick along the strip, ${count} slides`, () => {
    for (const speed of [1000, 1500, 2500, 5000, 8000]) {
      const straight = flick(count, speed, 0);
      expect(straight.value).toBeGreaterThan(2);
      for (const angle of [45, 60, 75]) {
        const { value, changes, drawn } = flick(count, speed, angle);
        expect(`${speed} at ${angle}: ${value} ${changes}`).toBe(`${speed} at ${angle}: ${straight.value} ${straight.changes}`);
        expect(drawn).toEqual(straight.drawn);
      }
    }
  });

  test("a finger or a pen that goes across is the page's, and one at 45 degrees the strip's", () => {
    for (const pointerType of ["touch", "pen"]) {
      expect(flick(40, 2500, 60, pointerType).value).toBe(2);
      expect(flick(40, 2500, 75, pointerType).changes).toEqual([]);
      expect(flick(40, 2500, 45, pointerType).value).toBe(flick(40, 2500, 0, pointerType).value);
    }
  });

  test("a mouse that goes across alone moves nothing, and its press is still a click", () => {
    const carousel = create({ initialSlide: 2 });
    const item = carousel.slides.getElements().find((el) => el.dataset.index === "3")!;
    const at = item.style.transform;
    pointer("pointerdown", item, 300, 0, { clientY: 100 });
    for (let i = 1; i <= 6; i++) pointer("pointermove", item, 300 - i * 0.8, i * 8, { clientY: 100 + i * 20 });
    expect(carousel.element.dataset.dragging).toBe(undefined);
    pointer("pointerup", item, 295, 48, { clientY: 220, buttons: 0 });
    settle();
    expect(item.style.transform).toBe(at);
    item.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    expect(carousel.getValue()).toBe(3);
  });

  for (const pointerType of ["mouse", "touch", "pen"]) test(`a ${pointerType} that catches a moving strip and lifts does not click the slide under it`, () => {
    const carousel = create({ slides: slides(200) });
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    pointer("pointerdown", strip, 900, 0);
    for (let i = 1; i <= 6; i++) pointer("pointermove", strip, 900 - i * 24, i * 8);
    pointer("pointerup", strip, 756, 48, { buttons: 0 });
    for (let i = 0; i < 6; i++) {
      const batch = frames;
      frames = [];
      now += 16;
      for (const run of batch) run(now);
    }
    expect(frames.length).toBe(1);
    // The slide farthest along the window, as one under the pointer.
    const under = carousel.slides.getElements().at(-2)!;
    const held = carousel.slides.getElements().map((el) => el.style.transform);
    pointer("pointerdown", under, 300, 400, { pointerType });
    settle();
    expect(carousel.slides.getElements().map((el) => el.style.transform)).toEqual(held);
    pointer("pointerup", under, 300, 460, { pointerType, buttons: 0 });
    const landing = carousel.getValue();
    const click = new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 });
    under.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    settle();
    expect(carousel.getValue()).toBe(landing);
    expect(landing).not.toBe(Number(under.dataset.index));
    // The next press, on a strip at rest, is a click again.
    pointer("pointerdown", under, 300, 900, { pointerType });
    pointer("pointerup", under, 300, 960, { pointerType, buttons: 0 });
    under.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    expect(carousel.getValue()).toBe(Number(under.dataset.index));
  });

  describe("a tap that catches a moving strip", () => {
    /** How much of a slide the strip paints, along it */
    const painted = (el: HTMLElement): number => {
      if (el.style.visibility === "hidden") return 0;
      const start = Number(/translate3d\((-?[\d.]+)px/.exec(el.style.transform)?.[1]);
      const clip = el.style.clipPath;
      if (/inset\(\s*50%\s*\)/.test(clip)) return 0;
      const parts = /inset\(([^)]+)\)/.exec(clip)?.[1]?.split(/\s+round\s+/)[0]?.trim().split(/\s+/) ?? [];
      const px = (s: string | undefined) => (s && s.endsWith("px") ? parseFloat(s) : 0);
      const right = parts.length >= 2 ? px(parts[1]) : px(parts[0]);
      const left = parts.length >= 4 ? px(parts[3]) : right;
      return Math.max(0, Math.min(start + parseFloat(el.style.width) - right, width) - Math.max(start + left, 0));
    };
    const name = (i: number) => `Slide ${i + 1}, ${i + 1} of 200`;
    /** The slide the focus is on, by its index: elements are not compared, their diff is the whole page */
    const focusAt = () => {
      const item = (document.activeElement as HTMLElement | null)?.closest?.(".mtrl-carousel__item") as HTMLElement | null;
      return item ? Number(item.dataset.index) : document.activeElement?.tagName ?? null;
    };
    /** Thrown, or sent by a timer, and stopped on its way: the slides a finger can reach, and what is told from the press on. */
    const caught = (options: CarouselConfig = {}, sent?: (carousel: ReturnType<typeof create>) => void) => {
      const carousel = create({ slides: slides(200), ...options });
      const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
      if (sent) sent(carousel);
      else {
        pointer("pointerdown", strip, 900, 0);
        for (let i = 1; i <= 6; i++) pointer("pointermove", strip, 900 - i * 24, i * 8);
        pointer("pointerup", strip, 756, 48, { buttons: 0 });
      }
      for (let i = 0; i < 6; i++) {
        const batch = frames;
        frames = [];
        now += 16;
        for (const run of batch) run(now);
      }
      expect(frames.length).toBe(1);
      const changes: number[] = [];
      carousel.on("change", ({ value }) => changes.push(value));
      const at = (el: HTMLElement) => Number(/translate3d\((-?[\d.]+)px/.exec(el.style.transform)?.[1]);
      // Painted now, in the strip's order: the last is the farthest along.
      const shown = carousel.slides.getElements().filter((el) => painted(el) >= 1).sort((a, b) => at(a) - at(b));
      const under = shown.at(-1)!;
      const item = (i: number) => carousel.slides.getElements().find((el) => Number(el.dataset.index) === i)!;
      return { carousel, strip, shown, under, item, changes, index: Number(under.dataset.index), live: carousel.element.querySelector("[aria-live]")! };
    };
    /** The order of a finger's tap: its lift, the focus, and then the click. */
    const tap = (target: HTMLElement, pointerType: string, at: number) => {
      pointer("pointerdown", target, 300, at, { pointerType });
      if (pointerType === "mouse") target.focus();
      pointer("pointerup", target, 300, at + 60, { pointerType, buttons: 0 });
      if (pointerType !== "mouse") target.focus();
      const click = new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 });
      target.dispatchEvent(click);
      return click;
    };

    for (const pointerType of ["mouse", "touch", "pen"]) for (const loop of [false, true])
      test(`${pointerType}, ${loop ? "without" : "with"} ends: rests on the nearest stop with one change, the focus on the slide it rests on, and the next tap selects`, async () => {
        const { carousel, under, item, changes, index, live } = caught({ loop });
        const lead = carousel.getValue();
        expect(tap(under, pointerType, 400).defaultPrevented).toBe(true);
        const landing = carousel.getValue();
        expect(landing).not.toBe(index);
        settle();
        await Promise.resolve();
        expect([carousel.getValue(), changes]).toEqual([landing, landing === lead ? [] : [landing]]);
        // The tapped slide has left the strip: its focus goes to the slide it rests on, which the focus tells, once.
        expect(painted(under)).toBe(0);
        expect(focusAt()).toBe(landing);
        expect(live.textContent).toBe("");
        // A tap on the next slide in view selects it.
        const next = item(landing + 1);
        expect(painted(next)).toBeGreaterThan(0);
        expect(tap(next, pointerType, 2000).defaultPrevented).toBe(false);
        settle();
        expect([carousel.getValue(), changes.at(-1), focusAt()]).toEqual([landing + 1, landing + 1, landing + 1]);
      });

    for (const pointerType of ["mouse", "touch", "pen"]) test(`${pointerType}: a tapped slide still in view keeps the focus, one the strip has left gives it to the slide it rests on`, async () => {
      const seen = { kept: 0, moved: 0 };
      for (const variant of ["multi-browse", "hero"] as const) for (let which = 0; ; which++) {
        const { carousel, shown, live } = caught({ variant });
        const under = shown[which];
        if (!under) {
          carousel.element.remove();
          break;
        }
        tap(under, pointerType, 400);
        settle();
        await Promise.resolve();
        const at = carousel.getValue();
        const kept = painted(under) >= 1;
        seen[kept ? "kept" : "moved"]++;
        expect([variant, which, focusAt()]).toEqual([variant, which, kept ? Number(under.dataset.index) : at]);
        expect([variant, which, live.textContent]).toEqual([variant, which, kept ? name(at) : ""]);
        carousel.element.remove();
      }
      expect(seen.kept && seen.moved).toBeGreaterThan(0);
    });

    test("with the focus on the slide already: the same change, or none", () => {
      for (const focused of [false, true]) {
        const { carousel, under, changes, index } = caught();
        if (focused) {
          // As after a drag, whose focus does not move the strip.
          pointer("pointerdown", under, 300, 300, { pointerType: "touch" });
          under.focus();
          pointer("pointerup", under, 300, 310, { pointerType: "touch", buttons: 0 });
          expect(frames.length).toBeGreaterThan(0);
          changes.length = 0;
        }
        const before = carousel.getValue();
        tap(under, "touch", 400);
        settle();
        expect(carousel.getValue()).not.toBe(index);
        expect(changes).toEqual(carousel.getValue() === before ? [] : [carousel.getValue()]);
      }
    });

    for (const pointerType of ["touch", "pen"]) test(`${pointerType}, snap off: the strip stays where it was caught, with the focus on the tapped slide`, () => {
      const { carousel, under, index } = caught({ variant: "uncontained" });
      const held = carousel.slides.getElements().map((el) => el.style.transform);
      tap(under, pointerType, 400);
      settle();
      expect(carousel.slides.getElements().map((el) => el.style.transform)).toEqual(held);
      expect(carousel.getValue()).not.toBe(index);
      expect(focusAt()).toBe(Number(under.dataset.index));
    });

    test("one that a timer moves is told where the hand stopped it", async () => {
      const { carousel, under, index, live } = caught({}, (one) => one.goTo(20));
      expect(carousel.getValue()).toBe(20);
      tap(under, "touch", 400);
      settle();
      await Promise.resolve();
      const at = carousel.getValue();
      expect(at).toBeLessThan(20);
      expect(at).not.toBe(index);
      // By the live region, or by the focus that goes there.
      if (painted(under) >= 1) expect(live.textContent).toBe(name(at));
      else expect([focusAt(), live.textContent]).toEqual([at, ""]);
    });

    test("at rest, a tap selects by its focus", () => {
      const { carousel, changes, item } = caught();
      settle();
      changes.length = 0;
      const next = item(carousel.getValue() + 1);
      pointer("pointerdown", next, 300, 2000, { pointerType: "touch" });
      pointer("pointerup", next, 300, 2060, { pointerType: "touch", buttons: 0 });
      next.focus();
      expect(changes).toEqual([Number(next.dataset.index)]);
    });

    test("the keyboard's focus goes to its slide after one", () => {
      const { carousel, under, item } = caught();
      tap(under, "touch", 400);
      settle();
      const next = item(carousel.getValue() + 1);
      next.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      next.focus();
      expect(carousel.getValue()).toBe(Number(next.dataset.index));
    });

    test("a script's focus goes to its slide after a mouse's", () => {
      const { carousel, under, item } = caught();
      tap(under, "mouse", 400);
      settle();
      const next = item(carousel.getValue() + 1);
      expect(focusAt()).not.toBe(Number(next.dataset.index));
      next.focus();
      expect(carousel.getValue()).toBe(Number(next.dataset.index));
    });

    test("a script's focus goes to its slide after a finger's, once its focus was handed on", () => {
      const { carousel, under, item } = caught();
      // Its focus comes while it is pressed: nothing takes the pointer's guard away but the hand-over.
      pointer("pointerdown", under, 300, 400, { pointerType: "touch" });
      under.focus();
      pointer("pointerup", under, 300, 460, { pointerType: "touch", buttons: 0 });
      settle();
      expect(focusAt()).toBe(carousel.getValue());
      const next = item(carousel.getValue() + 1);
      next.focus();
      expect(carousel.getValue()).toBe(Number(next.dataset.index));
    });

    test("a field's press is the field's, on a moving strip too", () => {
      const { carousel, under, index } = caught();
      const input = document.createElement("input");
      under.append(input);
      pointer("pointerdown", input, 300, 400, { pointerType: "touch" });
      pointer("pointerup", input, 300, 460, { pointerType: "touch", buttons: 0 });
      input.focus();
      settle();
      expect(carousel.getValue()).toBe(index);
    });

    test("no one's focus moves without a catch: a timer, a field, the wheel", async () => {
      for (const how of ["a timer", "a field", "the wheel"]) {
        const carousel = create({ slides: slides(200), initialSlide: 2 });
        const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
        settle();
        const slide = carousel.slides.getElements().find((el) => el.dataset.index === "2")!;
        let focused: HTMLElement = slide;
        if (how === "a field") slide.append((focused = document.createElement("input")));
        slide.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
        focused.focus();
        if (how === "the wheel") {
          for (let i = 0; i < 6; i++) strip.dispatchEvent(new dom.window.WheelEvent("wheel", { deltaX: 120, bubbles: true, cancelable: true }));
          await new Promise((done) => setTimeout(done, 200));
        } else carousel.goTo(12);
        settle();
        // It went elsewhere, and the focused slide with it, out of the strip.
        expect([how, carousel.getValue() > 3, painted(slide)]).toEqual([how, true, 0]);
        expect([how, document.activeElement === focused]).toEqual([how, true]);
        carousel.element.remove();
      }
    });
  });

  test("a press that stays short of a drag moves nothing, however fast", () => {
    const carousel = create();
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    const at = carousel.slides.getElements().map((el) => el.style.transform);
    pointer("pointerdown", strip, 300, 0);
    pointer("pointermove", strip, 296, 2);
    pointer("pointerup", strip, 296, 4, { buttons: 0 });
    settle();
    expect(carousel.slides.getElements().map((el) => el.style.transform)).toEqual(at);
    expect(carousel.getValue()).toBe(0);
  });

  test("a throw at the end stays on it", () => {
    const carousel = create({ slides: slides(5), initialSlide: 4 });
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    const last = () => carousel.slides.getElements().at(-1)!.style.transform;
    const before = last();
    const seen = new Set([before]);
    pointer("pointerdown", strip, 300, 0);
    for (let i = 1; i <= 5; i++) pointer("pointermove", strip, 300 - i * 40, i * 8);
    pointer("pointerup", strip, 100, 40, { buttons: 0 });
    for (let i = 0; i < 100 && frames.length; i++) {
      const batch = frames;
      frames = [];
      now += 16;
      for (const frame of batch) frame(now);
      seen.add(last());
    }
    expect([...seen]).toEqual([before]);
    expect(carousel.getValue()).toBe(4);
  });

  for (const how of ["hidden", "empty"] as const) test(`goTo in a drag ends it while the carousel is ${how}, and the wheel moves the strip after`, async () => {
    const carousel = create();
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
    pointer("pointerdown", strip, 300, 0);
    for (let i = 1; i <= 3; i++) pointer("pointermove", strip, 300 - i * 20, i * 16);
    expect(carousel.element.dataset.dragging).toBe("true");
    const resize = (to: number) => {
      width = to;
      resized.forEach((run) => run());
    };
    if (how === "hidden") resize(0);
    else while (carousel.slides.getCount()) carousel.removeSlide(0);
    carousel.goTo(3);
    expect(carousel.element.dataset.dragging).toBe(undefined);
    if (how === "hidden") resize(360);
    else carousel.addSlides(slides(40));
    settle();
    const from = carousel.getValue();
    const turn = new dom.window.WheelEvent("wheel", { deltaX: 120, bubbles: true, cancelable: true });
    strip.dispatchEvent(turn);
    expect(turn.defaultPrevented).toBe(true);
    await new Promise((done) => setTimeout(done, 80));
    settle();
    expect(carousel.getValue()).toBe(from + 1);
  });

  test("goTo is announced only with evidence of a person", async () => {
    const said = async (isActive: boolean | undefined): Promise<string> => {
      Object.defineProperty(dom.window.navigator, "userActivation", { value: isActive === undefined ? undefined : { isActive }, configurable: true });
      const carousel = create();
      carousel.goTo(4);
      carousel.next();
      settle();
      await Promise.resolve();
      return carousel.element.querySelector("[aria-live]")!.textContent!;
    };
    expect(await said(undefined)).toBe("");
    expect(await said(false)).toBe("");
    expect(await said(true)).toBe("Slide 6, 6 of 40");
  });

  for (const [label, options] of [["snap on", {}], ["snap off", { snap: false }], ["uncontained", { variant: "uncontained" }], ["hero, snap off", { variant: "hero", snap: false }]] as Array<[string, CarouselConfig]>) {
    test(`a swipe is announced once, when it has come to rest: ${label}`, async () => {
      const carousel = create({ ...options, initialSlide: 4 });
      settle();
      const live = carousel.element.querySelector("[aria-live]")!;
      const said: string[] = [];
      new dom.window.MutationObserver(() => { if (live.textContent) said.push(live.textContent); }).observe(live, { childList: true, characterData: true, subtree: true });
      const strip = carousel.element.querySelector(".mtrl-carousel__scroller")!;
      for (const delta of [4, 20, 60, 90, 120, 90, 60, 40, 20, 9, 3]) strip.dispatchEvent(new dom.window.WheelEvent("wheel", { deltaX: delta, bubbles: true, cancelable: true }));
      expect(live.textContent).toBe("");
      await new Promise((done) => setTimeout(done, 80));
      expect(live.textContent).toBe("");
      await new Promise((done) => setTimeout(done, 120));
      settle();
      await new Promise((done) => setTimeout(done, 200));
      const { length } = said;
      expect(length).toBe(1);
      expect(said[0]).toBe(`Slide ${carousel.getValue() + 1}, ${carousel.getValue() + 1} of 40`);
      expect(live.getAttribute("aria-live")).toBe("polite");
      expect(carousel.element.querySelector("[aria-busy]")).toBe(null);
    });
  }

  test("a control in a slide keeps its arrows", () => {
    const input = document.createElement("input");
    const carousel = create({ slides: [{ content: input }, ...slides(4)] });
    input.focus();
    const event = new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(carousel.getValue()).toBe(0);
  });

  test("slides added before the selected one move its index, and report it", () => {
    const carousel = create({ initialSlide: 3 });
    const changes: number[] = [];
    carousel.on("change", ({ value }) => changes.push(value));
    carousel.addSlides(slides(2), 0);
    expect(carousel.getValue()).toBe(5);
    carousel.removeSlide(0);
    expect(changes).toEqual([5, 4]);
    carousel.removeSlide(20);
    expect(changes).toEqual([5, 4]);
  });

  test("a slide that comes back soon is the same element", () => {
    const carousel = create();
    const first = carousel.slides.getElements()[0]!;
    carousel.goTo(12);
    settle();
    expect(first.isConnected).toBe(false);
    carousel.goTo(0);
    settle();
    expect(carousel.slides.getElements()[0]).toBe(first);
  });

  test("teardown pairs the idle and active-drag listeners in their original order", () => {
    const prototype = dom.window.EventTarget.prototype;
    const add = prototype.addEventListener;
    const remove = prototype.removeEventListener;
    const media = new dom.window.EventTarget();
    Object.defineProperty(dom.window, "matchMedia", { value: () => media });
    type Listener = Parameters<EventTarget["addEventListener"]>[1];
    type Options = Parameters<EventTarget["addEventListener"]>[2];
    type Call = [target: EventTarget, type: string, listener: Listener, options: Options];
    const added: Call[] = [];
    const removed: Call[] = [];
    prototype.addEventListener = function (type, listener, options) {
      added.push([this, type, listener, options]);
      add.call(this, type, listener, options);
    };
    prototype.removeEventListener = function (type, listener, options) {
      removed.push([this, type, listener, options]);
      remove.call(this, type, listener, options);
    };
    try {
      const carousel = create();
      const scroller = carousel.element.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
      const targets = new Set<EventTarget>([scroller, dom.window as unknown as Window, document, media]);
      const types = new Set(["pointerdown", "click", "dragstart", "wheel", "keydown", "focusin", "focusout", "change",
        "pointermove", "pointerup", "pointercancel", "lostpointercapture", "blur", "visibilitychange"]);
      const relevant = ([target, type]: Call) => targets.has(target) && types.has(type);
      const idle = added.filter(relevant);
      const withoutCallback = ([target, type, , options]: Call) => [target, type, options];
      expect(idle.map(withoutCallback)).toEqual([
        [scroller, "pointerdown", undefined],
        [scroller, "click", { capture: true }],
        [scroller, "dragstart", undefined],
        [scroller, "wheel", { passive: false }],
        [dom.window, "keydown", { capture: true }],
        [scroller, "keydown", undefined],
        [scroller, "focusin", undefined],
        [scroller, "focusout", undefined],
        [scroller, "click", { capture: true }],
        [dom.window, "keydown", { capture: true }],
        [media, "change", undefined],
      ]);

      added.length = 0;
      pointer("pointerdown", scroller, 100, now);
      const drag = added.filter(relevant);
      expect(drag.map(withoutCallback)).toEqual([
        [dom.window, "pointermove", true],
        [dom.window, "pointerup", true],
        [dom.window, "pointercancel", true],
        [scroller, "lostpointercapture", true],
        [dom.window, "blur", true],
        [document, "visibilitychange", true],
      ]);

      removed.length = 0;
      carousel.destroy();
      const expected = [...idle.slice(5), ...drag, ...idle.slice(0, 5)];
      expect(removed.filter(relevant)).toEqual(expected);
      carousel.destroy();
      expect(removed.filter(relevant)).toEqual(expected);
    } finally {
      prototype.addEventListener = add;
      prototype.removeEventListener = remove;
    }
  });

  test("destroy stops a movement and lets go of the window", () => {
    const carousel = create();
    carousel.goTo(20);
    expect(frames.length).toBe(1);
    const at = carousel.slides.getElements().map((el) => el.style.transform);
    carousel.destroy();
    settle();
    expect(carousel.slides.getElements().map((el) => el.style.transform)).toEqual(at);
  });
});
