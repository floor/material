#!/usr/bin/env bun
/**
 * Reduced-motion hero & centred-hero carousel check (#1573).
 *
 * M3 Carousel accessibility (vault snapshot 2026-11-19, read 2026-12-11):
 * - "All items are the same size."
 * - "Make sure carousels with reduced motion reach the edges of the window to
 *   avoid clipping visuals."
 * - "For hero carousels with reduced motion, the small carousel item is only
 *   partially shown on screen."
 *
 * Verifies in Chromium, Firefox, and WebKit (LTR and RTL, hero and hero-center,
 * factory and element) that under prefers-reduced-motion: reduce:
 * 1. Slide 0 and Slide 1 have the same layout width (no 10px anchor).
 * 2. Slide 1 is partially visible inside the scroller (>= 40px) and clipped at
 *    the container edge.
 * 3. Slide 0 starts at 16px leading padding with an 8px gap to Slide 1, and at
 *    scroll end the last slide ends at 16px trailing padding.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { firefox, webkit, type Browser, type BrowserContext, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { registerStyles } from "../src/elements/styles";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(source, {
  loadPaths: [resolve(root, "src/styles")], style: "compressed",
}).css;
const theme = compile('@use "themes/baseline"; @use "base/reset";');
const sheets = {
  carousel: compile('@use "components/carousel";'),
  ripple: compile('@use "utilities/ripple";'),
};
registerStyles(sheets);

const entry = "carousel-reduced-hero-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry], target: "browser", format: "iife",
  plugins: [{
    name: "carousel-reduced-hero",
    setup(plugin) {
      plugin.onResolve({ filter: /^carousel-reduced-hero-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      plugin.onLoad({ filter: /carousel-reduced-hero-entry\.ts$/ }, () => ({
        contents: `
          import { createCarousel } from "./src/components/carousel";
          import { defineCarousel } from "./src/elements/carousel";
          import { registerStyles } from "./src/elements/styles";
          registerStyles(${JSON.stringify(sheets)});
          defineCarousel();
          Object.assign(window, { createCarousel });
        `,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const html = `<!doctype html>
<meta charset="utf-8">
<style>${theme}${sheets.carousel}
body { margin: 0; padding: 16px; background: #fff; }
.host { width: 682px; height: 240px; }
</style>
<div id="stage"></div>
<script src="/bundle.js"></script>
<script>
window.mountHero = ({ variant, dir, mode }) => {
  const stage = document.getElementById("stage");
  stage.innerHTML = "";
  stage.setAttribute("dir", dir);
  const wrap = document.createElement("div");
  wrap.className = "host";
  stage.appendChild(wrap);
  if (mode === "element") {
    wrap.innerHTML = \`<m-carousel variant="\${variant}" style="width:100%;height:100%">
      <m-carousel-item label="Slide 1"></m-carousel-item>
      <m-carousel-item label="Slide 2"></m-carousel-item>
      <m-carousel-item label="Slide 3"></m-carousel-item>
      <m-carousel-item label="Slide 4"></m-carousel-item>
    </m-carousel>\`;
    const el = wrap.querySelector("m-carousel");
    window.__carousel = el;
    window.__scroller = el.shadowRoot.querySelector(".mtrl-carousel__scroller");
  } else {
    const c = window.createCarousel({
      variant,
      slides: [1, 2, 3, 4].map((n) => ({
        label: "Slide " + n,
        content: '<div style="width:100%;height:100%;background:#1976d2"></div>',
      })),
    });
    wrap.appendChild(c.element);
    window.__carousel = c;
    window.__scroller = c.element.querySelector(".mtrl-carousel__scroller");
  }
};
window.readHero = () => {
  const scroller = window.__scroller;
  const rtl = getComputedStyle(scroller).direction === "rtl";
  const box = scroller.getBoundingClientRect();
  const readSlide = (idx) => {
    const el = scroller.querySelector(\`.mtrl-carousel__item[data-index="\${idx}"]\`);
    if (!el) return null;
    const style = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const start = rtl ? box.right - r.right : r.left - box.left;
    const end = rtl ? box.right - r.left : r.right - box.left;
    const visible = style.visibility !== "hidden" && style.display !== "none"
      ? Math.max(0, Math.min(end, box.width) - Math.max(start, 0))
      : 0;
    return { width: r.width, start, end, visible, visibility: style.visibility };
  };
  return { boxWidth: box.width, s0: readSlide(0), s1: readSlide(1), s3: readSlide(3) };
};
</script>`;

const server = Bun.serve({
  port: 0,
  fetch(req) {
    if (new URL(req.url).pathname === "/bundle.js") {
      return new Response(js, { headers: { "content-type": "text/javascript; charset=utf-8" } });
    }
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
  },
});

const frames = (page: Page, count = 4) =>
  page.evaluate((n) => new Promise<void>((done) => {
    const step = () => (--n <= 0 ? done() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  }), count);

const withContext = async <T>(
  engine: "chromium" | "firefox" | "webkit",
  fn: (ctx: BrowserContext) => Promise<T>,
): Promise<T> => {
  const opts = { viewport: { width: 900, height: 400 }, reducedMotion: "reduce" as const };
  let browser: Browser | undefined;
  const ctx = engine === "chromium"
    ? await launchChromium(opts)
    : await (browser = await (engine === "firefox" ? firefox : webkit).launch()).newContext(opts);
  try {
    return await fn(ctx);
  } finally {
    await ctx.close();
    if (browser) await browser.close();
  }
};

type SlideSnap = { width: number; start: number; end: number; visible: number; visibility: string } | null;
type HeroSnap = { boxWidth: number; s0: SlideSnap; s1: SlideSnap; s3: SlideSnap };

try {
  for (const engine of ["chromium", "firefox", "webkit"] as const) {
    await withContext(engine, async (ctx) => {
      const page = await ctx.newPage();
      await page.goto(server.url.href, { waitUntil: "load" });
      for (const variant of ["hero", "hero-center"] as const) {
        for (const dir of ["ltr", "rtl"] as const) {
          for (const mode of ["factory", "element"] as const) {
            const label = `${engine}/${variant}/${dir}/${mode}`;
            await page.evaluate((opts) => (window as unknown as { mountHero: (o: unknown) => void }).mountHero(opts),
              { variant, dir, mode });
            await frames(page, 6);
            const rest = await page.evaluate(() => (window as unknown as { readHero: () => HeroSnap }).readHero());
            assert(rest.s0 && rest.s1, `${label}: missing slides 0 or 1`);
            assert.ok(Math.abs(rest.s0.start - 16) <= 0.5, `${label}: slide 0 leading ${rest.s0.start.toFixed(2)}px, expected 16px`);
            assert.ok(Math.abs(rest.s0.width - rest.s1.width) <= 0.5,
              `${label}: slide 0 (${rest.s0.width.toFixed(2)}px) and slide 1 (${rest.s1.width.toFixed(2)}px) must be the same size under reduced motion`);
            assert.ok(rest.s1.visible >= 39.5 && rest.s1.visible < rest.s1.width - 1,
              `${label}: slide 1 must be partially shown (>= 40px, clipped at edge), got ${rest.s1.visible.toFixed(2)}px of ${rest.s1.width.toFixed(2)}px`);
            const gap = rest.s1.start - rest.s0.end;
            assert.ok(Math.abs(gap - 8) <= 0.5, `${label}: gap ${gap.toFixed(2)}px, expected 8px`);

            await page.evaluate(() => (window as unknown as { __carousel: { goTo: (i: number) => void } }).__carousel.goTo(3));
            await frames(page, 6);
            const atEnd = await page.evaluate(() => (window as unknown as { readHero: () => HeroSnap }).readHero());
            assert(atEnd.s3, `${label}: missing slide 3 at end`);
            const trail = atEnd.boxWidth - atEnd.s3.end;
            assert.ok(Math.abs(trail - 16) <= 0.5, `${label}: slide 3 trailing ${trail.toFixed(2)}px, expected 16px`);
          }
        }
      }
      console.log(`carousel reduced-motion hero check passed (${engine}).`);
    });
  }
} finally {
  server.stop();
}
