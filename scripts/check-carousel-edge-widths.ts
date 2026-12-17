#!/usr/bin/env bun
// scripts/check-carousel-edge-widths.ts
/**
 * Contained carousel edge-item witness (#1871).
 *
 * Samples every animation frame during slow drags, throws and along-axis wheel
 * turns in both directions across Chromium and WebKit for `multi-browse` and
 * `hero`. For every item whose clipped box has any visible pixel:
 *   (a) the item's own layout width stays at or above the 40dp small-item
 *       minimum while it slides past the container's clipped edge;
 *   (b) the visible (clipped) width changes per frame by at most the scroll
 *       delta of that frame plus 1px (no pop, no jump; entering from 0);
 *   (c) no opacity or visibility switching on edge items.
 * `uncontained` and `full-screen` resting boxes stay unchanged.
 *
 * The strip's scroll position is read through the carousel probe of
 * `scripts/carousel-faults.ts`, as the page has no scroll position of its own.
 *
 *   bun run scripts/check-carousel-edge-widths.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { plantFault } from "./carousel-faults";

const root = resolve(import.meta.dir, "..");
const css = sass.compileString('@use "components/carousel";', {
  loadPaths: [resolve(root, "src/styles")],
  logger: sass.Logger.silent,
}).css;

const bundle = await Bun.build({
  entrypoints: [resolve(root, "src/components/carousel/index.ts")],
  minify: true,
  target: "browser",
  plugins: plantFault({}, { probe: true }),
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
  /** Unclipped layout width of the item's own box */
  layoutW: number;
  /** Width after the item's clip-path */
  clipW: number;
  /** Width painted inside the container's content box */
  visibleW: number;
  visibility: string;
  display: string;
  opacity: string;
  offscreen: boolean;
}

interface Frame {
  position: number;
  items: FrameItem[];
}

const installSampler = async (page: Page) => {
  await page.evaluate(() => {
    interface WItem { idx: number; layoutW: number; clipW: number; visibleW: number; visibility: string; display: string; opacity: string; offscreen: boolean }
    interface WFrame { position: number; items: WItem[] }
    const w = window as unknown as {
      __sampling: boolean;
      __samples: WFrame[];
      __startSample: () => void;
      __stopSample: () => WFrame[];
    };
    const insetWidth = (clip: string, rectW: number): number => {
      if (!clip || clip === "none") return rectW;
      if (/inset\(\s*50%\s*\)/.test(clip)) return 0;
      const m = clip.match(/inset\(([^)]+)\)/);
      if (!m) return rectW;
      const parts = m[1]!.split(/\s+round\s+/)[0]!.trim().split(/\s+/);
      const px = (s: string | undefined, full: number) => {
        if (!s) return 0;
        if (s.endsWith("%")) return (parseFloat(s) / 100) * full;
        return parseFloat(s) || 0;
      };
      // inset(top right bottom left)
      const top = px(parts[0], 0);
      const right = parts.length >= 2 ? px(parts[1], rectW) : parts.length === 1 ? px(parts[0], rectW) : 0;
      const bottom = parts.length >= 3 ? px(parts[2], 0) : parts.length === 1 ? top : px(parts[0], 0);
      const left = parts.length >= 4 ? px(parts[3], rectW) : right;
      void top; void bottom;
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
      const strip = (root as unknown as { __strip?: () => { position: number } }).__strip?.();
      const items: WItem[] = [];
      root.querySelectorAll<HTMLElement>(".mtrl-carousel__item").forEach((el, domIdx) => {
        const idxAttr = el.getAttribute("data-index");
        const idx = idxAttr !== null ? Number(idxAttr) : domIdx;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const clipW = insetWidth(cs.clipPath, r.width);
        const boxW = Math.max(0, Math.min(r.right, visR) - Math.max(r.left, visL));
        items.push({
          idx,
          layoutW: r.width,
          clipW,
          visibleW: Math.min(clipW, boxW),
          visibility: cs.visibility,
          display: cs.display,
          opacity: cs.opacity,
          offscreen: el.hasAttribute("data-offscreen"),
        });
      });
      w.__samples.push({ position: strip ? strip.position : NaN, items });
      requestAnimationFrame(tick);
    };
    w.__startSample = () => { w.__samples = []; w.__sampling = true; requestAnimationFrame(tick); };
    w.__stopSample = () => { w.__sampling = false; return w.__samples; };
  });
};

interface Cell {
  minLayoutW: number;
  maxEntryW: number;
  maxJump: number;
  switches: number;
  detail: string;
}

const analyze = (frames: Frame[]): Cell => {
  let minLayoutW = Infinity;
  let maxEntryW = 0;
  let maxJump = 0;
  let switches = 0;
  let detail = "";
  let prev = new Map<number, { visibleW: number; state: string }>();
  let prevPos = NaN;
  for (let f = 0; f < frames.length; f++) {
    const frame = frames[f]!;
    const delta = f === 0 || !Number.isFinite(prevPos) || !Number.isFinite(frame.position)
      ? 0
      : Math.abs(frame.position - prevPos);
    const cur = new Map<number, { visibleW: number; state: string }>();
    for (const it of frame.items) {
      const visibleW = it.visibleW > 0.02 ? it.visibleW : 0;
      const state = `${it.visibility}|${it.display}|${(parseFloat(it.opacity) || 0).toFixed(3)}|${it.offscreen ? 1 : 0}`;
      cur.set(it.idx, { visibleW, state });
      if (visibleW <= 0.05) continue;
      if (it.layoutW < minLayoutW) minLayoutW = it.layoutW;
      if (it.layoutW < 39.5 && !detail) detail = `idx=${it.idx} layoutW=${it.layoutW.toFixed(2)} visibleW=${visibleW.toFixed(2)}`;
      if (it.visibility !== "visible" || it.display === "none" || parseFloat(it.opacity) < 0.99 || it.offscreen) {
        switches++;
        if (!detail) detail = `idx=${it.idx} visibleW=${visibleW.toFixed(2)} state=${state} while visible`;
      }
      if (f === 0) continue;
      const before = prev.get(it.idx);
      const prevVis = before ? before.visibleW : 0;
      if (prevVis <= 0.05 && visibleW > 0.05) maxEntryW = Math.max(maxEntryW, visibleW);
      if (before && before.visibleW > 0.05 && before.state !== state) {
        switches++;
        if (!detail) detail = `idx=${it.idx} state ${before.state} -> ${state} while visible`;
      }
      const jump = Math.abs(visibleW - prevVis) - delta;
      if (jump > maxJump) maxJump = jump;
      if (jump > 1.02 && !detail) detail = `idx=${it.idx} visible ${prevVis.toFixed(2)}->${visibleW.toFixed(2)} scrollDelta=${delta.toFixed(2)}`;
    }
    // An item that leaves the DOM or is hidden while it had visible pixels jumps to 0.
    for (const [idx, before] of f === 0 ? [] : prev) {
      if (cur.has(idx)) continue;
      const jump = Math.abs(0 - before.visibleW) - delta;
      if (jump > maxJump) maxJump = jump;
      if (jump > 1.02 && !detail) detail = `idx=${idx} visible ${before.visibleW.toFixed(2)}->0 (gone) scrollDelta=${delta.toFixed(2)}`;
    }
    prev = cur;
    prevPos = frame.position;
  }
  return { minLayoutW, maxEntryW, maxJump, switches, detail };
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
          host.append(w.__createCarousel({ variant: ly, slides: w.__slides }).element);
        }, layout);
        await page.waitForTimeout(200);

        const box = await page.locator("#host .mtrl-carousel").boundingBox();
        assert(box);
        const cx = box.x + box.width * 0.5;
        const cy = box.y + box.height * 0.5;

        const runGesture = async (name: string, fn: () => Promise<void>) => {
          await page.evaluate(() => (window as unknown as { __startSample: () => void }).__startSample());
          await fn();
          const frames = await page.evaluate(() => (window as unknown as { __stopSample: () => Frame[] }).__stopSample());
          const { minLayoutW, maxEntryW, maxJump, switches, detail } = analyze(frames);
          console.log(`[${engineName}/${layout}/${name}] frames=${frames.length} minLayoutW=${minLayoutW.toFixed(2)} maxEntryW=${maxEntryW.toFixed(2)} maxJumpOverScroll=${maxJump.toFixed(2)} switches=${switches}${detail ? ` (${detail})` : ""}`);
          if (minLayoutW < 39.5) failures.push(`${engineName}/${layout}/${name}: layout width ${minLayoutW.toFixed(2)} < 39.5 while visible (${detail})`);
          if (maxJump > 1.02) failures.push(`${engineName}/${layout}/${name}: visible width jumped ${maxJump.toFixed(2)}px over the frame's scroll delta + 1px (${detail})`);
          if (switches > 0) failures.push(`${engineName}/${layout}/${name}: ${switches} visibility/opacity switch(es) on visible edge items (${detail})`);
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
        await runGesture("throw-fwd", async () => {
          await page.mouse.move(cx + 160, cy);
          await page.mouse.down();
          for (let i = 1; i <= 8; i++) { await page.mouse.move(cx + 160 - i * 36, cy); await page.waitForTimeout(8); }
          await page.mouse.up();
          await page.waitForTimeout(500);
        });
        await runGesture("throw-bwd", async () => {
          await page.mouse.move(cx - 160, cy);
          await page.mouse.down();
          for (let i = 1; i <= 8; i++) { await page.mouse.move(cx - 160 + i * 36, cy); await page.waitForTimeout(8); }
          await page.mouse.up();
          await page.waitForTimeout(500);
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
          const c = win.__createCarousel({ variant: ly, slides: win.__slides });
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
