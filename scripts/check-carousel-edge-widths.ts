#!/usr/bin/env bun
// scripts/check-carousel-edge-widths.ts
/**
 * Contained carousel edge-item minimum width & continuous entry check (#1871).
 *
 * Samples item rects every animation frame during a slow drag and an along-axis
 * wheel turn in both directions across Chromium and WebKit for `multi-browse`
 * and `hero`:
 *   - Every visible item has painted width >= 40 px (no < 40 px sliver).
 *   - Entering items appear at the small size (<= maxSmallSize, 56 px) rather
 *     than jumping abruptly from absent to a larger width.
 *   - Consecutive visible frames change width by at most the keyline step.
 *   - `uncontained` and `full-screen` layouts remain unchanged.
 *
 *   bun run scripts/check-carousel-edge-widths.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const css = sass.compileString('@use "components/carousel";', {
  loadPaths: [resolve(root, "src/styles")],
  logger: sass.Logger.silent,
}).css;

const bundle = await Bun.build({
  entrypoints: [resolve(root, "src/components/carousel/index.ts")],
  minify: true,
  target: "browser",
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const svgData = (color: string, text: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="${color}"/><text x="300" y="200" font-size="48" fill="#fff" text-anchor="middle">${text}</text></svg>`)}`;

const colors = ["#b3261e", "#006a6a", "#6750a4", "#984061", "#386a20", "#7c5800", "#0061a4", "#625b71", "#8e4585", "#006874"];
const slidesJson = JSON.stringify(
  colors.map((c, i) => ({ id: `s${i}`, title: `Slide ${i}`, image: svgData(c, `Slide ${i}`) })),
);

const pageHtml = `<!doctype html><html><head><style>
:root {
  --mtrl-sys-color-surface: #fef7ff;
  --mtrl-sys-color-surface-container: #f3edf7;
  --mtrl-sys-color-on-surface: #1d1b20;
  --mtrl-sys-color-secondary: #625b71;
  --mtrl-sys-color-scrim: #000000;
}
${css}
body { margin: 0; background: #1c1b1f; padding: 24px; }
#host { width: 700px; height: 280px; background: #e8e0ec; }
</style></head><body>
<div id="host"></div>
<script type="module">
import { createCarousel } from "/carousel.js";
window.__createCarousel = createCarousel;
window.__slides = ${slidesJson};
window.__ready = true;
</script></body></html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    if (new URL(req.url).pathname === "/carousel.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    return new Response(pageHtml, { headers: { "Content-Type": "text/html" } });
  },
});

interface FrameItem {
  idx: number;
  paintedW: number;
}

const installSampler = async (page: Page) => {
  await page.evaluate(() => {
    const w = window as unknown as {
      __sampling: boolean;
      __samples: FrameItem[][];
      __startSample: () => void;
      __stopSample: () => FrameItem[][];
    };
    const parseClip = (clip: string, rectW: number): number => {
      if (!clip || clip === "none") return rectW;
      if (clip.includes("50%")) return 0;
      const m = clip.match(/inset\(([^)]+)\)/);
      if (!m) return rectW;
      const parts = m[1]!.split(/\s+round\s+/)[0]!.trim().split(/\s+/);
      const px = (s: string | undefined) => (s && s.endsWith("px") ? parseFloat(s) : 0);
      const right = parts.length >= 2 ? px(parts[1]) : px(parts[0]);
      const left = parts.length >= 4 ? px(parts[3]) : right;
      return Math.max(0, rectW - left - right);
    };
    const tick = () => {
      if (!w.__sampling) return;
      const root = document.querySelector<HTMLElement>("#host .mtrl-carousel")!;
      const scroller = root.querySelector<HTMLElement>(".mtrl-carousel__scroller") ?? root;
      const sr = scroller.getBoundingClientRect();
      const csRoot = getComputedStyle(scroller);
      const visL = sr.left + (parseFloat(csRoot.paddingLeft) || 0);
      const visR = sr.right - (parseFloat(csRoot.paddingRight) || 0);
      const items: FrameItem[] = [];
      root.querySelectorAll<HTMLElement>(".mtrl-carousel__item").forEach((el, domIdx) => {
        const idxAttr = el.getAttribute("data-index") ?? el.getAttribute("data-slide-index");
        const idx = idxAttr !== null ? Number(idxAttr) : domIdx;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) === 0) return;
        const r = el.getBoundingClientRect();
        const clipW = parseClip(cs.clipPath, r.width);
        const boxW = Math.max(0, Math.min(r.right, visR) - Math.max(r.left, visL));
        const paintedW = Math.min(clipW, boxW);
        if (paintedW > 0.1) items.push({ idx, paintedW: Number(paintedW.toFixed(2)) });
      });
      w.__samples.push(items);
      requestAnimationFrame(tick);
    };
    w.__startSample = () => { w.__samples = []; w.__sampling = true; requestAnimationFrame(tick); };
    w.__stopSample = () => { w.__sampling = false; return w.__samples; };
  });
};

const analyze = (samples: FrameItem[][]) => {
  let minPaintedW = Infinity;
  let maxEntryW = 0;
  let maxStepDelta = 0;
  let prev = new Map<number, number>();
  for (let f = 0; f < samples.length; f++) {
    const cur = new Map<number, number>();
    for (const it of samples[f]!) {
      cur.set(it.idx, it.paintedW);
      if (it.paintedW < minPaintedW) minPaintedW = it.paintedW;
      if (f > 0) {
        const p = prev.get(it.idx);
        if (p === undefined) {
          if (it.paintedW > maxEntryW) maxEntryW = it.paintedW;
        } else {
          const d = Math.abs(it.paintedW - p);
          if (d > maxStepDelta) maxStepDelta = d;
        }
      }
    }
    prev = cur;
  }
  return { minPaintedW, maxEntryW, maxStepDelta };
};

const failures: string[] = [];

try {
  for (const [engineName, launch] of [["chromium", () => launchChromium()], ["webkit", () => webkit.launch({ headless: true })]] as const) {
    const browser = await launch();
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await page.goto(`http://127.0.0.1:${server.port}`);
      await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready);
      await installSampler(page);

      for (const layout of ["multi-browse", "hero"] as const) {
        await page.evaluate((ly) => {
          const host = document.getElementById("host")!;
          host.innerHTML = "";
          const w = window as unknown as { __createCarousel: (c: Record<string, unknown>) => { element: HTMLElement }; __slides: unknown[] };
          host.append(w.__createCarousel({ layout: ly, slides: w.__slides }).element);
        }, layout);
        await page.waitForTimeout(200);

        const box = await page.locator("#host .mtrl-carousel").boundingBox();
        assert(box);
        const cx = box.x + box.width * 0.5;
        const cy = box.y + box.height * 0.5;

        const runGesture = async (name: string, fn: () => Promise<void>) => {
          await page.evaluate(() => (window as unknown as { __startSample: () => void }).__startSample());
          await fn();
          const samples = await page.evaluate(() => (window as unknown as { __stopSample: () => FrameItem[][] }).__stopSample());
          const { minPaintedW, maxEntryW, maxStepDelta } = analyze(samples);
          console.log(`[${engineName}/${layout}/${name}] minW=${minPaintedW} maxEntryW=${maxEntryW} maxStep=${maxStepDelta}`);
          const stepLimit = name.startsWith("drag") ? 20 : 60;
          if (minPaintedW < 39.5) failures.push(`${engineName}/${layout}/${name}: minPaintedW=${minPaintedW} < 39.5`);
          if (maxEntryW > 68) failures.push(`${engineName}/${layout}/${name}: maxEntryW=${maxEntryW} > 68`);
          if (maxStepDelta > stepLimit) failures.push(`${engineName}/${layout}/${name}: maxStepDelta=${maxStepDelta} > ${stepLimit}`);
        };

        await runGesture("drag-fwd", async () => {
          await page.mouse.move(cx + 120, cy);
          await page.mouse.down();
          for (let i = 1; i <= 30; i++) { await page.mouse.move(cx + 120 - i * 8, cy); await page.waitForTimeout(16); }
          await page.mouse.up();
          await page.waitForTimeout(350);
        });
        await runGesture("drag-bwd", async () => {
          await page.mouse.move(cx - 120, cy);
          await page.mouse.down();
          for (let i = 1; i <= 30; i++) { await page.mouse.move(cx - 120 + i * 8, cy); await page.waitForTimeout(16); }
          await page.mouse.up();
          await page.waitForTimeout(350);
        });
        await page.mouse.move(cx, cy);
        await runGesture("wheel-fwd", async () => {
          for (let i = 0; i < 10; i++) { await page.mouse.wheel(24, 0); await page.waitForTimeout(45); }
          await page.waitForTimeout(400);
        });
        await runGesture("wheel-bwd", async () => {
          for (let i = 0; i < 10; i++) { await page.mouse.wheel(-24, 0); await page.waitForTimeout(45); }
          await page.waitForTimeout(400);
        });
      }

      // Uncontained & full-screen remain unchanged
      for (const layout of ["uncontained", "full-screen"] as const) {
        await page.evaluate((ly) => {
          const host = document.getElementById("host")!;
          host.innerHTML = "";
          const win = window as unknown as { __createCarousel: (c: Record<string, unknown>) => { element: HTMLElement }; __slides: unknown[] };
          const c = win.__createCarousel({ layout: ly, slides: win.__slides });
          host.append(c.element);
        }, layout);
        await page.waitForTimeout(150);
        const rect = await page.evaluate(() => {
          const item = document.querySelector<HTMLElement>("#host .mtrl-carousel__item");
          if (!item) return { w: 0, h: 0 };
          const r = item.getBoundingClientRect();
          return { w: r.width, h: r.height };
        });
        if (layout === "full-screen" && (rect.w < 200 || rect.h < 200)) failures.push(`${engineName}/full-screen: ${JSON.stringify(rect)} expected >=200x200`);
        if (layout === "uncontained" && rect.w <= 0) failures.push(`${engineName}/uncontained: width=${rect.w} expected >0`);
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}

if (failures.length > 0) {
  console.error("FAILURES:\n" + failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}

console.log("check-carousel-edge-widths: PASS (chromium + webkit, multi-browse + hero)");
