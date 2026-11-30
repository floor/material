#!/usr/bin/env bun
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "./build-styles";

const output = await Bun.build({
  entrypoints: [resolve("src/components/carousel/index.ts")],
  target: "browser",
  format: "esm",
});
assert(output.success, String(output.logs));
const script = await output.outputs[0]!.text();
const css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;

const html = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/styles.css">
<button id="before">Before carousel</button><div id="mount"></div><button id="after">After carousel</button>
<script type="module">
import { createCarousel } from "/carousel.js";
const mount = document.querySelector("#mount");
let carousel, root, strip, items, changes, requests, destinations, trusted, cancelled, hold, timers;
const verticalStrip = () => strip.scrollHeight > strip.clientHeight && strip.scrollWidth === strip.clientWidth;
const snapOffset = index => {
  const marker = strip.querySelectorAll(".mtrl-carousel__snap")[index];
  if (!marker) return null;
  if (verticalStrip()) return Math.min(parseFloat(marker.style.top), strip.scrollHeight - strip.clientHeight);
  const side = getComputedStyle(strip).direction === "rtl" ? "right" : "left";
  return Math.min(parseFloat(marker.style[side]), strip.scrollWidth - strip.clientWidth);
};
const focusTimers = new Map();
window.fixture = {
  async mount({variant = "hero", count = 30, width = 720, zoom = 1, rtl = false, shadow = false, start, paint = false, itemWidth, snap}) {
    carousel?.destroy();
    mount.replaceChildren();
    const host = document.createElement("div");
    host.style.cssText = "width:" + width + "px;height:340px;zoom:" + zoom;
    host.dir = rtl ? "rtl" : "ltr";
    mount.append(host);
    root = shadow ? host.attachShadow({mode:"open"}) : document;
    if (shadow) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(await fetch("/styles.css").then(response => response.text()));
      root.adoptedStyleSheets = [sheet];
    }
    carousel = createCarousel({variant, initialSlide:start ?? (count === 30 ? 8 : 1), wheel:true, itemWidth, snap,
      slides:Array.from({length:count}, (_, index) => {
        const content = document.createElement("div");
        if (paint) content.style.cssText = "height:280px;background:" + (index === count - 1 ? "#ff00ff" : "#c8e4ed");
        const link = document.createElement("a");
        link.href = "#slide-" + index;
        link.textContent = "Details " + index;
        content.append(link);
        if (index === count - 1) {
          const field = document.createElement("input");
          field.setAttribute("aria-label", "Last slide field");
          content.prepend(field);
        }
        if (index === 8) {
          const field = document.createElement("input");
          field.value = "abcdef";
          content.append(field);
        }
        return {title:"Slide " + (index + 1), content};
      })});
    (shadow ? root : host).append(carousel.element);
    strip = carousel.element.querySelector(".mtrl-carousel__scroller");
    items = carousel.slides.getElements();
    changes = []; requests = []; destinations = []; trusted = []; cancelled = []; hold = false; timers = new Set();
    carousel.on("change", ({value}) => changes.push(value));
    const nativeScroll = strip.scrollTo;
    strip.scrollTo = function(options) {
      requests.push(options.behavior);
      destinations.push(Math.abs(options.left ?? options.top ?? 0));
      if (!hold || options.behavior !== "smooth") nativeScroll.call(this, options);
    };
    strip.addEventListener("keydown", event => {
      trusted.push(event.isTrusted);
      cancelled.push(event.defaultPrevented);
    });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  },
  state(index) {
    const active = root.activeElement;
    const item = items[index];
    const box = strip.getBoundingClientRect();
    const rect = item?.getBoundingClientRect();
    const focused = items.findIndex(slide => slide.contains(active));
    return {selected:carousel.getValue(), focused, inCarousel:strip.contains(active), outside:document.activeElement?.id,
      visible:active?.matches(":focus-visible"), changes:[...changes], requests:[...requests], destinations:[...destinations],
      trusted:[...trusted], cancelled:[...cancelled], offset:Math.abs(strip.scrollLeft) + strip.scrollTop,
      destination:snapOffset(index), timers:timers.size,
      hidden:item ? getComputedStyle(item).visibility === "hidden" : false,
      intersects:!!rect && rect.right > box.left && rect.left < box.right && rect.bottom > box.top && rect.top < box.bottom,
      transform:item?.style.transform};
  },
  focus(index) { items[index].focus({preventScroll:true}); },
  field() { const field = items[8].querySelector("input"); field.focus(); field.setSelectionRange(1,1); },
  reset() { changes.length = 0; requests.length = 0; destinations.length = 0; trusted.length = 0; cancelled.length = 0; },
  go(index) { carousel.goTo(index); },
  next() { carousel.next(); },
  snap(index) {
    const position = snapOffset(index);
    if (verticalStrip()) strip.scrollTop = position;
    else strip.scrollLeft = position * (getComputedStyle(strip).direction === "rtl" ? -1 : 1);
    strip.dispatchEvent(new Event("scroll"));
  },
  redirect(kind) {
    items[9].addEventListener("focusin", () => {
      if (kind === "navigation") carousel.goTo(12);
      else if (kind === "original") this.focus(8);
      else document.querySelector("#after").focus({preventScroll:true});
    }, {once:true});
  },
  flip() { mount.firstElementChild.style.direction = "rtl"; },
  stall() {
    hold = true;
    strip.style.scrollSnapType = "none";
    const startTimer = window.setTimeout, stopTimer = window.clearTimeout;
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 1000) return startTimer(callback, delay, ...args);
      const id = startTimer(() => { timers.delete(id); callback(...args); }, delay);
      timers.add(id);
      return id;
    };
    window.clearTimeout = id => { timers.delete(id); stopTimer(id); };
  },
  holdFocusScroll() {
    let nextId = 1_000_000;
    const startTimer = window.setTimeout, stopTimer = window.clearTimeout;
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 120) return startTimer(callback, delay, ...args);
      const id = nextId++;
      focusTimers.set(id, () => callback(...args));
      return id;
    };
    window.clearTimeout = id => { if (!focusTimers.delete(id)) stopTimer(id); };
  },
  pendingFocusScrolls() { return focusTimers.size; },
  releaseFocusScroll() {
    const pending = [...focusTimers.values()];
    focusTimers.clear();
    for (const callback of pending) callback();
  },
  markPaintFrames() {
    const marker = document.createElement("div");
    marker.style.cssText = "position:fixed;top:2px;left:2px;width:4px;height:4px;z-index:10000";
    document.body.append(marker);
    let frame = 0;
    const mark = () => {
      marker.style.backgroundColor = "rgb(" + ++frame + ", 200, 125)";
      requestAnimationFrame(mark);
    };
    requestAnimationFrame(mark);
  },
  remove() { while (carousel.slides.getElements().length) carousel.removeSlide(0); },
  scrollStart() { strip.scrollLeft = 0; },
  detach() { carousel.element.remove(); },
  stalledLayout() { strip.dispatchEvent(new Event("scroll")); },
  wheel(ctrlKey) { strip.dispatchEvent(new WheelEvent("wheel", {bubbles:true,cancelable:true,deltaY:-40,ctrlKey})); },
};
</script>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    switch (new URL(request.url).pathname) {
      case "/carousel.js": return new Response(script, { headers: { "content-type": "application/javascript" } });
      case "/styles.css": return new Response(css, { headers: { "content-type": "text/css" } });
      default: return new Response(html, { headers: { "content-type": "text/html" } });
    }
  },
});

interface Mount {
  variant?: string;
  count?: number;
  width?: number;
  zoom?: number;
  rtl?: boolean;
  shadow?: boolean;
  start?: number;
  paint?: boolean;
  itemWidth?: number;
  snap?: boolean;
}
interface State {
  selected: number;
  focused: number;
  inCarousel: boolean;
  outside: string;
  visible: boolean;
  changes: number[];
  requests: string[];
  destinations: number[];
  trusted: boolean[];
  cancelled: boolean[];
  offset: number;
  destination: number | null;
  timers: number;
  hidden: boolean;
  intersects: boolean;
  transform: string;
}
interface Fixture {
  mount(options: Mount): Promise<void>;
  state(index?: number): State;
  focus(index: number): void;
  field(): void;
  reset(): void;
  go(index: number): void;
  next(): void;
  snap(index: number): void;
  redirect(kind: string): void;
  flip(): void;
  stall(): void;
  holdFocusScroll(): void;
  pendingFocusScrolls(): number;
  releaseFocusScroll(): void;
  markPaintFrames(): void;
  remove(): void;
  scrollStart(): void;
  detach(): void;
  stalledLayout(): void;
  wheel(ctrlKey: boolean): void;
}
declare global { interface Window { fixture: Fixture } }

const mount = (page: Page, options: Mount = {}) => page.evaluate(options => window.fixture.mount(options), options);
const read = (page: Page, index?: number) => page.evaluate(index => window.fixture.state(index), index);
const focus = (page: Page, index: number) => page.evaluate(index => {
  window.fixture.focus(index);
  window.fixture.reset();
}, index);

async function capturePaint(page: Page, frame: number) {
  await page.clock.runFor(16);
  const png = await page.screenshot({ scale: "css" });
  const result = await page.evaluate(async screenshot => {
    const bytes = Uint8Array.from(atob(screenshot), byte => byte.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const marker = Array.from(context.getImageData(3, 3, 1, 1).data.slice(0, 3));
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    let slidePixels = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i]! > 220 && pixels[i + 1]! < 30 && pixels[i + 2]! > 220) slidePixels++;
    }
    return { marker, slidePixels };
  }, png.toString("base64"));
  assert.deepEqual(result.marker, [frame, 200, 125], `compositor captured paint frame ${frame}`);
  return result.slidePixels;
}

let failures = 0;
const selectedCase = process.argv.find(arg => arg.startsWith("--case="))?.slice(7);
const run = async (engine: string, browser: Awaited<ReturnType<typeof chromium.launch>>) => {
  let passed = 0;
  const check = async (name: string, test: (page: Page) => Promise<void>) => {
    if (selectedCase && !name.includes(selectedCase)) return;
    const page = await browser.newPage({ viewport: { width: 1100, height: 650 } });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    try {
      await page.goto(server.url.href);
      await page.waitForFunction(() => !!window.fixture);
      await test(page);
      assert.deepEqual(errors, []);
      passed++;
    } catch (error) {
      console.error(`${engine} / ${name}\n${error}`);
      failures++;
    } finally { await page.close(); }
  };

  const layouts = [
    { width: 720, zoom: 1, rtl: false },
    { width: 720, zoom: 1.25, rtl: true },
    { width: 360, zoom: 1, rtl: true },
  ];
  for (const variant of ["multi-browse", "uncontained", "hero", "hero-center", "full-screen"]) {
    await check(`${variant} Home and End at desktop, zoom and phone widths`, async page => {
      const mismatches: string[] = [];
      for (const layout of layouts) for (const count of [3, 30]) for (const key of ["Home", "End"]) {
        const start = count === 3 ? 1 : 8;
        const target = key === "Home" ? 0 : count - 1;
        await mount(page, { ...layout, variant, count, shadow: variant === "hero-center" });
        await focus(page, start);
        await page.keyboard.press(key);
        const state = await read(page, target);
        if (state.focused !== target || !state.visible || state.changes.join() !== String(target) ||
            state.trusted.join() !== "true" || state.requests.join() !== "smooth") {
          mismatches.push(`${JSON.stringify(layout)} ${count} ${key}: ${JSON.stringify(state)}`);
        }
      }
      assert.deepEqual(mismatches, []);
    });
  }

  await check("shadow destination stays focused throughout a smooth End and is placed offscreen first", async page => {
    await mount(page, { shadow: true });
    await focus(page, 8);
    await page.evaluate(() => {
      const fixture = window.fixture;
      const samples: State[] = [];
      (window as Window & { focusFrames?: State[] }).focusFrames = samples;
      const probe = () => { samples.push(fixture.state(29)); requestAnimationFrame(probe); };
      document.addEventListener("keydown", event => {
        if (event.key === "End") requestAnimationFrame(probe);
      }, { once: true });
    });
    await page.keyboard.press("End");
    const immediate = await read(page, 29);
    assert.equal(immediate.focused, 29);
    assert.equal(immediate.visible, true);
    assert.ok(immediate.transform, "the destination has been placed before the paint");
    assert.equal(immediate.intersects, false, "the distant destination is placed outside the viewport");
    await page.waitForFunction(() => {
      const state = window.fixture.state(29);
      return state.intersects && Math.abs(state.offset - state.destination!) < 1;
    }, { }, { timeout: 3500 });
    const frames = await page.evaluate(() => (window as Window & { focusFrames?: State[] }).focusFrames!);
    assert.ok(frames.length > 1);
    assert.ok(frames.every(frame => frame.focused === 29), "every recorded frame keeps destination focus");
    assert.deepEqual((await read(page)).changes, [29], "the real smooth scroll reports just its destination");
    await page.keyboard.press("Tab");
    const entered = await read(page);
    assert.equal(entered.focused, 29, `Tab enters the destination slide: ${JSON.stringify(entered)}`);
  });

  await check("an offscreen focused group stays focusable and is hidden when focus leaves at rest", async page => {
    await mount(page);
    await focus(page, 8);
    await page.evaluate(() => { window.fixture.go(29); window.fixture.snap(29); });
    let state = await read(page, 8);
    assert.equal(state.focused, 8);
    assert.equal(state.hidden, false);
    assert.equal(state.intersects, false);
    await page.locator("#after").focus();
    state = await read(page, 8);
    assert.equal(state.outside, "after");
    assert.equal(state.hidden, true);
  });

  for (const kind of ["navigation", "outside", "original"]) {
    await check(`a synchronous app ${kind} redirect wins`, async page => {
      await mount(page);
      await focus(page, 8);
      await page.evaluate(kind => window.fixture.redirect(kind), kind);
      await page.keyboard.press("ArrowRight");
      const state = await read(page);
      assert.deepEqual(state.changes, kind === "navigation" ? [12] : []);
      if (kind === "outside") assert.equal(state.outside, "after");
      if (kind === "original") assert.equal(state.focused, 8);
    });
  }

  await check("reduced motion places and focuses End in the key task", async page => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mount(page);
    await focus(page, 8);
    await page.keyboard.press("End");
    const state = await read(page, 29);
    assert.equal(state.focused, 29);
    assert.equal(state.visible, true);
    assert.equal(state.intersects, true);
    assert.deepEqual(state.requests, ["auto"]);
  });

  await check("a CSS direction flip before ArrowLeft reads the new direction", async page => {
    await mount(page);
    await focus(page, 8);
    await page.evaluate(() => window.fixture.flip());
    await page.keyboard.press("ArrowLeft");
    assert.equal((await read(page)).focused, 9);
  });

  await check("input End remains the field's native action", async page => {
    await mount(page);
    await page.evaluate(() => { window.fixture.field(); window.fixture.reset(); });
    await page.keyboard.press("End");
    const state = await read(page);
    assert.equal(state.focused, 8);
    assert.deepEqual(state.cancelled, [false]);
    assert.deepEqual(state.changes, []);
  });

  const waitForInitialSnap = async (page: Page) => {
    // The first ResizeObserver delivery can come after the mount's two
    // animation frames. Finish the initial snap before intercepting motion.
    const { selected } = await read(page);
    await page.waitForFunction(index => {
      const state = window.fixture.state(index);
      return state.destination !== null && Math.abs(state.offset - state.destination) < 1;
    }, selected);
  };
  const controlled = async (page: Page, options: Mount = {}) => {
    await page.clock.install();
    await mount(page, options);
    await waitForInitialSnap(page);
    await page.evaluate(() => window.fixture.stall());
  };

  if (engine === "chromium") {
    await check("End never paints the destination at a stale position", async page => {
      await controlled(page, { paint: true });
      await focus(page, 8);
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
      await page.evaluate(() => window.fixture.markPaintFrames());
      assert.equal(await capturePaint(page, 1), 0, "the destination starts offscreen");
      await page.keyboard.press("End");
      const state = await read(page, 29);
      assert.deepEqual(state.trusted, [true]);
      assert.equal(state.focused, 29);
      for (let frame = 2; frame <= 9; frame++) {
        assert.equal(await capturePaint(page, frame), 0, `destination pixels before arrival on frame ${frame}`);
      }
      await page.evaluate(() => window.fixture.snap(29));
      assert.ok(await capturePaint(page, 10) > 10_000, "destination pixels are visible on arrival");
    });
  }

  for (const viaKey of [true, false]) {
    await check(`${viaKey ? "End" : "goTo"} publishes one change during motion longer than a second`, async page => {
      await controlled(page);
      if (viaKey) {
        await focus(page, 8);
        await page.keyboard.press("End");
      } else {
        await page.evaluate(() => window.fixture.go(29));
      }
      await page.clock.runFor(750);
      await page.evaluate(() => window.fixture.snap(17));
      await page.clock.runFor(400);
      await page.evaluate(() => window.fixture.snap(28));
      await page.clock.runFor(300);
      await page.evaluate(() => window.fixture.snap(29));
      assert.deepEqual((await read(page)).changes, [29]);
      assert.equal((await read(page)).timers, 0);
    });
  }

  await check("a zero-distance request leaves no pending timer", async page => {
    await controlled(page);
    await page.evaluate(() => window.fixture.go(8));
    assert.equal((await read(page)).timers, 0);
  });
  await check("stationary layout leaves the idle deadline intact", async page => {
    await controlled(page);
    await page.evaluate(() => window.fixture.go(29));
    for (let i = 0; i < 4; i++) {
      await page.clock.runFor(350);
      await page.evaluate(() => window.fixture.stalledLayout());
    }
    assert.equal((await read(page)).timers, 0);
    await page.evaluate(() => window.fixture.snap(12));
    assert.equal((await read(page)).selected, 12);
  });
  await check("removing the last slide clears pending immediately", async page => {
    await controlled(page, { variant: "uncontained", count: 1, start: 0, width: 200 });
    await page.evaluate(() => window.fixture.scrollStart());
    await page.waitForFunction(() => {
      const state = window.fixture.state(0);
      return state.offset === 0 && state.destination! > 1;
    });
    const [before, after] = await page.evaluate(() => {
      const fixture = window.fixture;
      fixture.go(0);
      const before = fixture.state(0).timers;
      fixture.remove();
      return [before, fixture.state().timers];
    });
    assert.equal(before, 1, "the only slide is wider than the viewport and its snap is pending");
    assert.equal(after, 0);
  });
  await check("a detached stalled request releases on idle", async page => {
    await controlled(page);
    await page.evaluate(() => { window.fixture.go(29); window.fixture.detach(); });
    await page.clock.runFor(1050);
    assert.equal((await read(page)).timers, 0);
  });
  for (const ctrlKey of [false, true]) {
    await check(`ignored ${ctrlKey ? "zoom" : "outward edge"} wheel retains the pending request`, async page => {
      await controlled(page, { start: 0 });
      await page.evaluate(ctrlKey => {
        window.fixture.go(29);
        window.fixture.wheel(ctrlKey);
        window.fixture.snap(10);
        window.fixture.snap(29);
      }, ctrlKey);
      assert.deepEqual((await read(page)).changes, [29]);
    });
  }

  // The hero strategies can share a stop between nonadjacent slides.
  const sharedStops = [
    { variant: "multi-browse", count: 6, width: 900, start: 2 },
    { variant: "uncontained", count: 3, width: 720, start: 0, itemWidth: 230.25 },
    { variant: "uncontained", count: 3, width: 720, start: 0, itemWidth: 230.25, snap: true },
    { variant: "hero", count: 6, width: 900, start: 2, itemWidth: 280 },
    { variant: "hero-center", count: 6, width: 900, start: 2, itemWidth: 280 },
    { variant: "full-screen", count: 3, width: 720, start: 1 },
  ];
  for (const options of sharedStops) for (const rtl of [false, true]) {
    const { variant, count, start } = options;
    const label = `${variant}${options.snap ? " snapped" : ""} ${rtl ? "RTL" : "LTR"}`;
    const target = start + 1, last = count - 1;
    const sharesStop = variant !== "full-screen";
    await check(`${sharesStop ? "shared stop" : "distinct stop"} in ${label} keeps each explicitly requested slide`, async page => {
      await controlled(page, { ...options, rtl });
      const stop = (await read(page, target)).destination;
      assert.notEqual(stop, null);
      assert.equal(stop, (await read(page, last)).destination);
      assert.notEqual(stop, (await read(page, start)).destination);
      const failures = [];
      for (const action of ["Arrow", "goTo", "next", "End"]) {
        await page.evaluate(index => {
          window.fixture.go(index);
          window.fixture.snap(index);
        }, start);
        await focus(page, start);
        const expected = action === "End" ? last : target;
        if (action === "Arrow" || action === "End") {
          const key = action === "End" ? "End" : variant === "full-screen" ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight";
          await page.keyboard.press(key);
        } else if (action === "goTo") {
          await page.evaluate(index => window.fixture.go(index), expected);
        } else {
          await page.evaluate(() => window.fixture.next());
        }
        // Render the arrival, then deliver a second scroll at exactly the
        // same stop as native scrolling can do after clearing pending.
        await page.evaluate(index => {
          window.fixture.snap(index);
          window.fixture.snap(index);
        }, expected);
        const state = await read(page, expected);
        const keyAction = action === "Arrow" || action === "End";
        if (state.selected !== expected || state.changes.length !== 1 || state.changes[0] !== expected ||
          Math.abs(state.offset - stop!) >= 1 || state.timers !== 0 || (keyAction && (state.focused !== expected || !state.trusted[0]))) {
          failures.push({ action, expected, state });
        }
      }
      assert.deepEqual(failures, [], "one selection per explicit request at the stop");
    });
    if (!sharesStop) continue;
    await check(`wheel approaches the shared stop in ${label} at its last slide`, async page => {
      await controlled(page, { ...options, rtl });
      const scroller = page.locator(".mtrl-carousel__scroller");
      const box = (await scroller.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 1200);
      await page.waitForFunction(index => {
        const state = window.fixture.state(index);
        return state.destination !== null && Math.abs(state.offset - state.destination) < 1;
      }, last);
      await page.evaluate(index => window.fixture.snap(index), last);
      const state = await read(page, last);
      assert.equal(state.selected, last, JSON.stringify(state));
      assert.deepEqual(state.changes, [last], JSON.stringify(state));
    });
  }

  const enterByTab = async (page: Page) => {
    await page.locator("#before").focus();
    await page.evaluate(() => window.fixture.reset());
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const state = await read(page);
    assert.ok(state.focused >= 0);
    assert.equal(state.selected, state.focused);
    return state.focused;
  };
  for (const variant of ["hero", "hero-center"]) {
    await check(`Tab aligns focus and visible slide in ${variant}`, async page => {
      await mount(page, { variant });
      const focused = await enterByTab(page);
      try {
        await page.waitForFunction(focused => {
          const state = window.fixture.state(focused);
          return state.intersects && Math.abs(state.offset - state.destination!) < 1;
        }, focused, { timeout: 3500 });
      } catch {
        assert.fail(`focused slide ${focused} never reached its snap: ${JSON.stringify(await read(page, focused))}`);
      }
      const state = await read(page, focused);
      assert.equal(state.focused, focused);
      assert.equal(state.selected, focused);
      assert.equal(state.changes.filter(value => value === focused).length, 1);
      const requests = state.destinations.filter(offset => Math.abs(offset - state.destination!) < 1);
      assert.ok(requests.length >= 1 && requests.length <= 2, "one request and at most one correction");
    });
  }
  await check("Tab leaving the carousel cancels its correction before quiet", async page => {
    await mount(page);
    await waitForInitialSnap(page);
    // Hold only the quiet callback. Native keyboard focus scrolling still runs.
    await page.evaluate(() => window.fixture.holdFocusScroll());
    const focused = await enterByTab(page);
    assert.equal(await page.evaluate(() => window.fixture.pendingFocusScrolls()), 1, "Tab queued a correction");
    for (let steps = 0; steps < 4 && (await read(page)).inCarousel; steps++) {
      await page.keyboard.press("Shift+Tab");
    }
    const before = await page.evaluate(() => {
      window.fixture.stall();
      window.fixture.snap(8);
      return window.fixture.state(8);
    });
    const target = await read(page, focused);
    assert.equal(before.inCarousel, false, "trusted Shift+Tab leaves the carousel");
    assert.ok(Math.abs(before.offset - before.destination!) < 1, "the strip reached the seeded snap");
    assert.ok(Math.abs(before.offset - target.destination!) > 1000, "a late correction would move the strip");
    const after = await page.evaluate(() => {
      window.fixture.releaseFocusScroll();
      return window.fixture.state(8);
    });
    assert.equal(after.inCarousel, false);
    assert.equal(after.outside, before.outside);
    assert.deepEqual(after.destinations, before.destinations, "no late correction after focus leaves");
  });
  await check("Tab correction yields to a subsequent public goTo", async page => {
    await mount(page);
    await enterByTab(page);
    await page.evaluate(() => window.fixture.go(12));
    await page.waitForFunction(() => {
      const state = window.fixture.state(12);
      return state.intersects && Math.abs(state.offset - state.destination!) < 1;
    }, { }, { timeout: 3500 });
    const state = await read(page, 12);
    assert.equal(state.selected, 12);
    assert.equal(state.destinations.at(-1), state.destination);
  });
  console.log(`${engine}: ${passed} cases passed`);
};

try {
  const selectedEngine = process.argv.find(arg => arg.startsWith("--engine="))?.slice(9);
  for (const [name, engine] of Object.entries({ chromium, firefox, webkit })) {
    if (selectedEngine && name !== selectedEngine) continue;
    const browser = await engine.launch();
    try { await run(name, browser); } finally { await browser.close(); }
  }
} finally { server.stop(true); }
assert.equal(failures, 0, "carousel keyboard regressions");
console.log("Carousel keyboard focus check passed.");
