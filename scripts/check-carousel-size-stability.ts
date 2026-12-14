#!/usr/bin/env bun
// Carousel image size stability during scroll (#1595).
//
// M3 Carousel specs & guidelines (vault snapshot 2026-11-19, read 2026-12-12):
// - https://m3.material.io/components/carousel/overview (lines 47-48):
//   "Shape: Dynamic carousel items change shape when scrolled"
//   "Motion: Carousel items move at a different speed than their content,
//   creating a parallax effect"
// - https://m3.material.io/components/carousel/guidelines (lines 91, 227):
//   uncontained: "Since items don't change size, this layout can be customized
//   to show more text or other UI above or below each item without the text
//   being masked or cropped."
//   scrolling: "Carousel items have a parallax effect when they're scrolled."
// - https://m3.material.io/components/carousel/specs (line 186):
//   full-screen shows one edge-to-edge large item at a time and scrolls vertically.
//
// Verifies in Chromium and WebKit across all six layouts (multi-browse, hero,
// hero-center, uncontained, uncontained multi-aspect, full-screen) using real
// <img> slides with known natural sizes (640x480), driven by wheel deltas,
// pointer drag, and scrollLeft/scrollTop steps:
//   (a) uncontained, uncontained multi-aspect, full-screen: neither the item
//       box nor the <img> rendered box changes size during or after scroll.
//   (b) multi-browse, hero, hero-center: the item mask may change width as M3
//       specifies, but the <img> keeps its laid-out size (only the mask changes).
//
//   bun run scripts/check-carousel-size-stability.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Browser, type BrowserContext } from "playwright";
import { compileString, Logger } from "sass";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;
const css = [compile("themes/baseline"), compile("base/reset"), compile("components/carousel")].join("\n");

const entry = "carousel-size-stability-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "carousel-size-stability-fixture",
    setup(build) {
      build.onResolve({ filter: /^carousel-size-stability-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      build.onLoad({ filter: /carousel-size-stability-entry\.ts$/ }, () => ({
        contents: `
          import { createCarousel } from "./src/components/carousel";
          window.createCarousel = createCarousel;
        `,
        loader: "ts",
      }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
const client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

const colors = ["#1976d2", "#388e3c", "#f57c00", "#7b1fa2", "#c2185b", "#00796b"];
const svgImage = (index: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">` +
  `<rect width="640" height="480" fill="${colors[index % colors.length]}"/>` +
  `<circle cx="320" cy="240" r="140" fill="#ffffff" fill-opacity="0.3"/>` +
  `<text x="320" y="255" text-anchor="middle" font-size="64" fill="#fff">${index + 1}</text></svg>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    const match = /^\/img\/(\d+)\.svg$/.exec(path);
    if (match) {
      return new Response(svgImage(Number(match[1])), {
        headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    return new Response(
      '<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body style="margin:0"></body></html>',
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  },
});
const baseUrl = `http://localhost:${server.port}/`;

interface LayoutSpec {
  name: string;
  variant: "multi-browse" | "hero" | "hero-center" | "uncontained" | "full-screen";
  vertical: boolean;
  fixedItemBox: boolean;
  hostWidth: number;
  hostHeight: number;
  itemWidth?: number;
  slideWidths?: number[];
  dir?: "ltr" | "rtl";
  customContent?: boolean;
}

const LAYOUTS: readonly LayoutSpec[] = [
  { name: "multi-browse", variant: "multi-browse", vertical: false, fixedItemBox: false, hostWidth: 720, hostHeight: 320 },
  { name: "hero", variant: "hero", vertical: false, fixedItemBox: false, hostWidth: 720, hostHeight: 320 },
  { name: "hero-center", variant: "hero-center", vertical: false, fixedItemBox: false, hostWidth: 720, hostHeight: 320 },
  { name: "uncontained", variant: "uncontained", vertical: false, fixedItemBox: true, hostWidth: 720, hostHeight: 320, itemWidth: 240 },
  { name: "uncontained-multi-aspect", variant: "uncontained", vertical: false, fixedItemBox: true, hostWidth: 720, hostHeight: 320, slideWidths: [280, 180, 320, 200, 260, 220] },
  { name: "full-screen", variant: "full-screen", vertical: true, fixedItemBox: false, hostWidth: 420, hostHeight: 600 },
  { name: "full-screen-custom-content", variant: "full-screen", vertical: true, fixedItemBox: false, customContent: true, hostWidth: 420, hostHeight: 600 },
  { name: "full-screen-custom-content-rtl", variant: "full-screen", vertical: true, fixedItemBox: false, customContent: true, hostWidth: 420, hostHeight: 600, dir: "rtl" },
  { name: "multi-browse-rtl", variant: "multi-browse", vertical: false, fixedItemBox: false, hostWidth: 720, hostHeight: 320, dir: "rtl" },
  { name: "multi-browse-custom-content", variant: "multi-browse", vertical: false, fixedItemBox: false, customContent: true, hostWidth: 720, hostHeight: 320 },
];

interface ItemTrack {
  index: number;
  samples: number;
  minItemW: number;
  maxItemW: number;
  minItemH: number;
  maxItemH: number;
  minImgW: number;
  maxImgW: number;
  minImgH: number;
  maxImgH: number;
  minImgShift: number;
  maxImgShift: number;
  minContentLeft: number;
  maxContentLeft: number;
  minContentRight: number;
  maxContentRight: number;
}

const TOLERANCE_PX = 1.0;
const failures: string[] = [];

const runLayout = async (context: BrowserContext, engine: string, spec: LayoutSpec): Promise<void> => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(10_000);
  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });

    await page.evaluate(({ spec, baseUrl }) => {
      if (spec.dir) document.documentElement.setAttribute("dir", spec.dir);
      const host = document.createElement("div");
      host.id = "host";
      host.style.cssText = `width:${spec.hostWidth}px;height:${spec.hostHeight}px;margin:16px`;
      document.body.append(host);
      const slides = Array.from({ length: 6 }, (_, i) => {
        if (spec.customContent && i < 2) {
          const photo = new Image();
          photo.src = `${baseUrl}img/${i}.svg`;
          photo.alt = `Slide ${i + 1}`;
          photo.style.cssText = "width:100%;height:100%;display:block;object-fit:cover";
          return { content: photo };
        }
        return {
          image: `${baseUrl}img/${i}.svg`,
          title: `Slide ${i + 1}`,
          alt: `Slide ${i + 1}`,
          loading: "eager" as const,
          ...(spec.slideWidths ? { itemWidth: spec.slideWidths[i] } : {}),
        };
      });
      const c = (window as unknown as {
        createCarousel: (cfg: object) => { element: HTMLElement };
      }).createCarousel({
        variant: spec.variant,
        slides,
        ...(spec.itemWidth ? { itemWidth: spec.itemWidth } : {}),
      });
      host.append(c.element);
    }, { spec, baseUrl });

    // Wait for mounted images (built-in and custom content) to decode with their known 640x480 natural size.
    await page.waitForFunction(() => {
      const imgs = [...document.querySelectorAll<HTMLImageElement>(".mtrl-carousel__item img")];
      return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth === 640 && img.naturalHeight === 480);
    });
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

    // Install per-frame sampler covering motion (~500ms+) and post-settle.
    await page.evaluate(() => {
      const tracks = new Map<number, ItemTrack>();
      const sample = () => {
        const scroller = document.querySelector<HTMLElement>(".mtrl-carousel__scroller");
        if (!scroller) return;
        const sb = scroller.getBoundingClientRect();
        for (const item of scroller.querySelectorAll<HTMLElement>(".mtrl-carousel__item")) {
          const style = getComputedStyle(item);
          if (style.visibility === "hidden" || style.display === "none" || item.hasAttribute("data-offscreen")) continue;
          const ir = item.getBoundingClientRect();
          if (ir.width <= 0 || ir.height <= 0) continue;
          if (ir.right <= sb.left + 0.5 || ir.left >= sb.right - 0.5 || ir.bottom <= sb.top + 0.5 || ir.top >= sb.bottom - 0.5) continue;
          const img = item.querySelector<HTMLImageElement>("img");
          if (!img) continue;
          const mr = img.getBoundingClientRect();
          if (mr.width <= 0 || mr.height <= 0) continue;
          const content = item.querySelector<HTMLElement>(".mtrl-carousel__content");
          const cr = content?.getBoundingClientRect();
          const index = Number(item.getAttribute("data-index"));
          const prev = tracks.get(index);
          if (!prev) {
            tracks.set(index, {
              index,
              samples: 1,
              minItemW: ir.width, maxItemW: ir.width,
              minItemH: ir.height, maxItemH: ir.height,
              minImgW: mr.width, maxImgW: mr.width,
              minImgH: mr.height, maxImgH: mr.height,
              minImgShift: mr.left - ir.left, maxImgShift: mr.left - ir.left,
              minContentLeft: cr ? cr.left - ir.left : 0, maxContentLeft: cr ? cr.left - ir.left : 0,
              minContentRight: cr ? cr.right - ir.right : 0, maxContentRight: cr ? cr.right - ir.right : 0,
            });
          } else {
            prev.samples += 1;
            prev.minItemW = Math.min(prev.minItemW, ir.width);
            prev.maxItemW = Math.max(prev.maxItemW, ir.width);
            prev.minItemH = Math.min(prev.minItemH, ir.height);
            prev.maxItemH = Math.max(prev.maxItemH, ir.height);
            prev.minImgW = Math.min(prev.minImgW, mr.width);
            prev.maxImgW = Math.max(prev.maxImgW, mr.width);
            prev.minImgH = Math.min(prev.minImgH, mr.height);
            prev.maxImgH = Math.max(prev.maxImgH, mr.height);
            prev.minImgShift = Math.min(prev.minImgShift, mr.left - ir.left);
            prev.maxImgShift = Math.max(prev.maxImgShift, mr.left - ir.left);
            if (cr) {
              prev.minContentLeft = Math.min(prev.minContentLeft, cr.left - ir.left);
              prev.maxContentLeft = Math.max(prev.maxContentLeft, cr.left - ir.left);
              prev.minContentRight = Math.min(prev.minContentRight, cr.right - ir.right);
              prev.maxContentRight = Math.max(prev.maxContentRight, cr.right - ir.right);
            }
          }
        }
      };
      let running = true;
      const tick = () => {
        sample();
        if (running) requestAnimationFrame(tick);
      };
      sample();
      requestAnimationFrame(tick);
      (window as unknown as {
        __stopSampler: () => ItemTrack[];
        __sampleNow: () => void;
      }).__sampleNow = sample;
      (window as unknown as {
        __stopSampler: () => ItemTrack[];
      }).__stopSampler = () => {
        running = false;
        sample();
        return [...tracks.values()].sort((a, b) => a.index - b.index);
      };
    });

    const box = await page.locator(".mtrl-carousel__scroller").boundingBox();
    assert(box, `${engine} ${spec.name}: missing scroller bounding box`);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    // In RTL the scroller's offsets are negative (scrollLeft in [-max, 0]),
    // so every driver must push toward the negative end, not past 0.
    const rtl = spec.dir === "rtl";

    // 1. Wheel deltas.
    await page.mouse.move(cx, cy);
    const wheelX = spec.vertical ? 0 : rtl ? -90 : 90;
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(wheelX, spec.vertical ? 140 : 0);
      await page.waitForTimeout(45);
    }

    // 2. Pointer drag.
    const startX = spec.vertical ? cx : box.x + box.width * (rtl ? 0.25 : 0.75);
    const startY = spec.vertical ? box.y + box.height * 0.75 : cy;
    const endX = spec.vertical ? cx : box.x + box.width * (rtl ? 0.75 : 0.25);
    const endY = spec.vertical ? box.y + box.height * 0.25 : cy;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(180);

    // 3. Direct scrollLeft / scrollTop steps.
    await page.evaluate(async ({ vertical, rtl }: { vertical: boolean; rtl: boolean }) => {
      const scroller = document.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
      const prop = vertical ? "scrollTop" : "scrollLeft";
      const max = vertical ? scroller.scrollHeight - scroller.clientHeight : scroller.scrollWidth - scroller.clientWidth;
      const sign = vertical || !rtl ? 1 : -1;
      for (const frac of [0.15, 0.35, 0.55, 0.75, 0.4, 0.0]) {
        scroller[prop] = Math.round(sign * max * frac);
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      }
    }, { vertical: spec.vertical, rtl });

    // Wait for motion to settle (~350 ms) and take final settled sample.
    await page.waitForTimeout(350);
    const tracks = await page.evaluate(() =>
      (window as unknown as { __stopSampler: () => ItemTrack[] }).__stopSampler(),
    );

    assert(tracks.length > 0, `${engine} ${spec.name}: no visible items sampled`);
    let maxItemDelta = 0;
    let maxImgDelta = 0;
    for (const t of tracks) {
      const itemDelta = Math.max(t.maxItemW - t.minItemW, t.maxItemH - t.minItemH);
      const imgDelta = Math.max(t.maxImgW - t.minImgW, t.maxImgH - t.minImgH);
      maxItemDelta = Math.max(maxItemDelta, itemDelta);
      maxImgDelta = Math.max(maxImgDelta, imgDelta);
      if (spec.fixedItemBox && itemDelta > TOLERANCE_PX) {
        failures.push(
          `${engine} ${spec.name} item #${t.index}: item box resized during scroll ` +
          `(W ${t.minItemW.toFixed(1)}..${t.maxItemW.toFixed(1)}, H ${t.minItemH.toFixed(1)}..${t.maxItemH.toFixed(1)})`,
        );
      }
      if (imgDelta > TOLERANCE_PX) {
        failures.push(
          `${engine} ${spec.name} item #${t.index}: <img> resized during scroll ` +
          `(W ${t.minImgW.toFixed(1)}..${t.maxImgW.toFixed(1)}, H ${t.minImgH.toFixed(1)}..${t.maxImgH.toFixed(1)})`,
        );
      }
      // The content frame is pinned at the item's physical left in both
      // directions, so it must cover the box from its left to its right edge:
      // in RTL a signed offset would leave the leading inset px without scrim.
      if (!spec.vertical && t.maxContentLeft > TOLERANCE_PX) {
        failures.push(
          `${engine} ${spec.name} item #${t.index}: content block starts ${t.maxContentLeft.toFixed(1)}px inside the box (left edge uncovered)`,
        );
      }
      if (!spec.vertical && t.minContentRight < -TOLERANCE_PX) {
        failures.push(
          `${engine} ${spec.name} item #${t.index}: content block ends ${(-t.minContentRight).toFixed(1)}px short of the box's right edge`,
        );
      }
      // Full-screen's keyline is the vertical clip: the image stays on the item.
      // A sideways shift of the mask would show the item's surface beside the photo.
      if (spec.vertical && Math.max(Math.abs(t.minImgShift), Math.abs(t.maxImgShift)) > TOLERANCE_PX) {
        failures.push(
          `${engine} ${spec.name} item #${t.index}: <img> shifted sideways ` +
          `(${t.minImgShift.toFixed(1)}..${t.maxImgShift.toFixed(1)}px off the item)`,
        );
      }
    }
    // The RTL case must actually scroll: a transitioning slide's mask changes
    // main-axis span mid-motion, so a constant span proves the drivers never
    // moved the scroller off its clamped start edge.
    if (rtl) {
      assert.ok(
        tracks.some((t) => (spec.vertical ? t.maxItemH - t.minItemH : t.maxItemW - t.minItemW) > 1),
        `${engine} ${spec.name}: RTL case never scrolled mid-motion ` +
        `(maxItemΔ=${maxItemDelta.toFixed(1)}px across ${tracks.length} items)`,
      );
    }
    console.log(
      `${engine} ${spec.name}: items=${tracks.length} maxItemΔ=${maxItemDelta.toFixed(1)}px maxImgΔ=${maxImgDelta.toFixed(1)}px`,
    );
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};

const runWindowResize = async (context: BrowserContext, engine: string): Promise<void> => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(10_000);
  try {
    await page.setViewportSize({ width: 900, height: 750 });
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });

    await page.evaluate((url) => {
      const host = document.createElement("div");
      host.style.cssText = "width:100%;height:320px";
      document.body.append(host);
      const slides = Array.from({ length: 6 }, (_, i) => ({
        image: `${url}img/${i}.svg`,
        title: `Slide ${i + 1}`,
        alt: `Slide ${i + 1}`,
        loading: "eager" as const,
      }));
      const c = (window as unknown as {
        createCarousel: (cfg: object) => { element: HTMLElement };
      }).createCarousel({ variant: "multi-browse", slides });
      host.append(c.element);
    }, baseUrl);

    await page.waitForFunction(() => {
      const imgs = [...document.querySelectorAll<HTMLImageElement>(".mtrl-carousel__image")];
      return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth === 640 && img.naturalHeight === 480);
    });
    // Resize window 900 -> 640 and let ResizeObserver settle.
    await page.setViewportSize({ width: 640, height: 750 });
    await page.waitForTimeout(200);
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

    await page.evaluate(() => {
      const tracks = new Map<number, { minImgW: number; maxImgW: number; minImgH: number; maxImgH: number }>();
      const sample = () => {
        const scroller = document.querySelector<HTMLElement>(".mtrl-carousel__scroller");
        if (!scroller) return;
        const sb = scroller.getBoundingClientRect();
        for (const item of scroller.querySelectorAll<HTMLElement>(".mtrl-carousel__item")) {
          const style = getComputedStyle(item);
          if (style.visibility === "hidden" || style.display === "none" || item.hasAttribute("data-offscreen")) continue;
          const ir = item.getBoundingClientRect();
          if (ir.width <= 0 || ir.right <= sb.left + 0.5 || ir.left >= sb.right - 0.5) continue;
          const img = item.querySelector<HTMLImageElement>("img");
          if (!img) continue;
          const mr = img.getBoundingClientRect();
          if (mr.width <= 0 || mr.height <= 0) continue;
          const index = Number(item.getAttribute("data-index"));
          const prev = tracks.get(index);
          if (!prev) tracks.set(index, { minImgW: mr.width, maxImgW: mr.width, minImgH: mr.height, maxImgH: mr.height });
          else {
            prev.minImgW = Math.min(prev.minImgW, mr.width);
            prev.maxImgW = Math.max(prev.maxImgW, mr.width);
            prev.minImgH = Math.min(prev.minImgH, mr.height);
            prev.maxImgH = Math.max(prev.maxImgH, mr.height);
          }
        }
      };
      let running = true;
      const tick = () => { sample(); if (running) requestAnimationFrame(tick); };
      sample();
      requestAnimationFrame(tick);
      (window as unknown as { __stopResizeSampler: () => Array<[number, { minImgW: number; maxImgW: number; minImgH: number; maxImgH: number }]> }).__stopResizeSampler = () => {
        running = false;
        sample();
        return [...tracks.entries()].sort((a, b) => a[0] - b[0]);
      };
    });

    await page.evaluate(async () => {
      const scroller = document.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
      const max = scroller.scrollWidth - scroller.clientWidth;
      for (const frac of [0.2, 0.5, 0.8, 0.3, 0.0]) {
        scroller.scrollLeft = Math.round(max * frac);
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      }
    });
    await page.waitForTimeout(250);
    const entries = await page.evaluate(() =>
      (window as unknown as { __stopResizeSampler: () => Array<[number, { minImgW: number; maxImgW: number; minImgH: number; maxImgH: number }]> }).__stopResizeSampler(),
    );
    let maxImgDelta = 0;
    for (const [index, t] of entries) {
      const d = Math.max(t.maxImgW - t.minImgW, t.maxImgH - t.minImgH);
      maxImgDelta = Math.max(maxImgDelta, d);
      if (d > TOLERANCE_PX) {
        failures.push(
          `${engine} window-resize multi-browse item #${index}: <img> resized during scroll after resize ` +
          `(W ${t.minImgW.toFixed(1)}..${t.maxImgW.toFixed(1)}, H ${t.minImgH.toFixed(1)}..${t.maxImgH.toFixed(1)})`,
        );
      }
    }
    console.log(`${engine} window-resize(900->640) multi-browse: items=${entries.length} maxImgΔ=${maxImgDelta.toFixed(1)}px`);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};

const options = { viewport: { width: 900, height: 750 }, reducedMotion: "no-preference" } as const;
try {
  const chromium = await launchChromium({ headless: true, ...options });
  try {
    for (const spec of LAYOUTS) await runLayout(chromium, "chromium", spec);
    await runWindowResize(chromium, "chromium");
  } finally {
    await chromium.close();
  }
  const webkitBrowser: Browser = await webkit.launch({ headless: true });
  try {
    const webkitContext = await webkitBrowser.newContext(options);
    try {
      for (const spec of LAYOUTS) await runLayout(webkitContext, "webkit", spec);
      await runWindowResize(webkitContext, "webkit");
    } finally {
      await webkitContext.close();
    }
  } finally {
    await webkitBrowser.close();
  }
} finally {
  server.stop(true);
}

assert.equal(failures.length, 0, failures.join("\n"));
console.log("Passed: carousel image sizes stay stable during and after scroll.");
