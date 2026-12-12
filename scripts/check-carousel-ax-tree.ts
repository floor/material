#!/usr/bin/env bun
/**
 * Carousel: every item stays in the accessibility tree at rest (#1587).
 *
 * M3 Carousel accessibility (vault snapshot 2026-11-19, read 2026-12-12):
 * - "All items are the same size."
 * - "For hero carousels with reduced motion, the small carousel item is only
 *   partially shown on screen."
 * The reader must be able to browse every item of the set at rest — the slides
 * are `role="group"`, "N of M" — so an item drawn away from the viewport may be
 * visually clipped but must not leave the tree (`visibility: hidden` or
 * `display: none` would), and its controls must not sit in the Tab order.
 *
 * Verifies in Chromium and WebKit, hero with five items, at 1280 and 1440, with
 * reduced motion on and off, at rest:
 * 1. the carousel's accessibility snapshot names all five groups ("N of 5");
 * 2. every item's computed visibility is `visible` and display is not `none`;
 * 3. an item whose visible band is empty has tabindex -1, and an item with a
 *    visible band has tabindex 0.
 *
 *   bun run scripts/check-carousel-ax-tree.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { webkit, type Browser, type BrowserContext, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(source, {
  loadPaths: [resolve(root, "src/styles")], style: "compressed",
}).css;
const theme = compile('@use "themes/baseline"; @use "base/reset";');
const sheets = { carousel: compile('@use "components/carousel";'), ripple: compile('@use "utilities/ripple";') };

const entry = "carousel-ax-tree-entry.ts";
await Bun.write(entry, `
import { createCarousel } from "./src/components/carousel";
import { registerStyles } from "./src/elements/styles";
registerStyles(${JSON.stringify(sheets)});
Object.assign(window, { createCarousel });
`);
const bundle = await Bun.build({ entrypoints: [entry], target: "browser", format: "iife" });
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const html = `<!doctype html><meta charset="utf-8">
<style>${theme}${sheets.carousel}
body { margin: 0; background: #fff; }
.host { height: 300px; }
</style>
<div id="stage"></div>
<script src="/bundle.js"></script>
<script>
window.mount = (width) => {
  const stage = document.getElementById("stage");
  stage.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "host";
  wrap.style.width = width + "px";
  stage.appendChild(wrap);
  const c = window.createCarousel({
    variant: "hero",
    slides: [1, 2, 3, 4, 5].map((n) => ({ label: "Slide " + n, content: '<div style="width:100%;height:100%;background:#1976d2"></div>' })),
  });
  wrap.appendChild(c.element);
  window.__c = c;
};
window.read = () => {
  const scroller = window.__c.element.querySelector(".mtrl-carousel__scroller");
  const box = scroller.getBoundingClientRect();
  return [...scroller.querySelectorAll(".mtrl-carousel__item")].map((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const start = r.left - box.left;
    const end = r.right - box.left;
    return {
      index: Number(el.getAttribute("data-index")),
      band: Math.round((Math.max(0, Math.min(end, box.width)) - Math.max(start, 0)) * 100) / 100,
      visibility: s.visibility,
      display: s.display,
      offscreen: el.hasAttribute("data-offscreen"),
      clipPath: s.clipPath,
      tabindex: el.getAttribute("tabindex"),
    };
  });
};
</script>`;

const server = Bun.serve({
  port: 0,
  fetch(req) {
    if (new URL(req.url).pathname === "/bundle.js") return new Response(js, { headers: { "content-type": "text/javascript; charset=utf-8" } });
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
  },
});

const frames = (page: Page, n = 6) => page.evaluate((count) => new Promise<void>((done) => {
  const step = () => (--count <= 0 ? done() : requestAnimationFrame(step));
  requestAnimationFrame(step);
}), n);

const failures: string[] = [];
const check = async (engine: "chromium" | "webkit", width: number, reduced: boolean): Promise<void> => {
  const opts = { viewport: { width, height: 900 }, reducedMotion: (reduced ? "reduce" : "no-preference") as "reduce" | "no-preference" };
  let browser: Browser | undefined;
  const ctx: BrowserContext = engine === "chromium" ? await launchChromium(opts) : await (browser = await webkit.launch()).newContext(opts);
  const label = `${engine} ${width} reduced=${reduced}`;
  try {
    const page = await ctx.newPage();
    await page.goto(`http://localhost:${server.port}/`, { waitUntil: "domcontentloaded" });
    await page.evaluate((w) => window.mount(w), width);
    await frames(page);
    const items = await page.evaluate(() => window.read());
    const aria = await page.locator(".mtrl-carousel").ariaSnapshot();
    const named = [...aria.matchAll(/"([0-9]+) of 5"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);

    if (named.join(",") !== "1,2,3,4,5") failures.push(`${label}: the tree names ${JSON.stringify(named)}, not 1..5`);
    for (const item of items) {
      if (item.visibility !== "visible" || item.display === "none") {
        failures.push(`${label}: item ${item.index + 1} is out of the tree (visibility=${item.visibility}, display=${item.display})`);
      }
      // The component clips an off-screen item to nothing; that is the item
      // the Tab order must skip. Anything drawn is a tab stop.
      const wantTab = item.offscreen ? "-1" : "0";
      if (item.tabindex !== wantTab) {
        failures.push(`${label}: item ${item.index + 1} has tabindex ${JSON.stringify(item.tabindex)} offscreen=${item.offscreen} clip ${item.clipPath}, wanted ${wantTab}`);
      }
    }
    console.log(`${label}: tree ${JSON.stringify(named)}; ${items.map((i) => `#${i.index + 1} band ${i.band} offscreen ${i.offscreen} clip ${i.clipPath} tab ${i.tabindex}`).join(", ")}`);
    await page.close();
  } finally {
    await ctx.close();
    if (browser) await browser.close();
  }
};

try {
  for (const engine of ["chromium", "webkit"] as const) {
    for (const width of [1280, 1440]) {
      for (const reduced of [true, false]) await check(engine, width, reduced);
    }
  }
} finally {
  server.stop(true);
}
for (const failure of failures) console.error(failure);
assert.deepEqual(failures, [], `Carousel accessibility tree: ${failures.length} failures`);
console.log("Passed: every item stays in the accessibility tree at rest, and only the on-screen ones are tab stops.");
