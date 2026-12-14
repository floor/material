#!/usr/bin/env bun
/**
 * Carousel clipped-edge rounded corners check (#1620).
 *
 * Mid-scroll in a full-screen (vertical) carousel with rounded corners, the
 * keyline `clip-path` must keep `round <corner>` so adjacent photos meet with
 * rounded corners on each side of the gap instead of square corners. At rest
 * (`inset === 0`), `clip-path` stays empty so the `:focus-visible` ring is
 * unclipped. Also verifies horizontal `hero` and `multi-browse` (LTR and RTL)
 * keep rounded corners mid-scroll.
 *
 *   bun run scripts/check-carousel-clipped-corners.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { webkit, type Browser, type BrowserContext, type Page } from "playwright";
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
const js = await bundle.outputs[0].text();

const solidSvg = (color: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="${color}"/></svg>`)}`;

const slidesJson = JSON.stringify([
  { id: "s0", title: "", image: solidSvg("#c81e1e") },
  { id: "s1", title: "", image: solidSvg("#1e5ac8") },
  { id: "s2", title: "", image: solidSvg("#1ec85a") },
  { id: "s3", title: "", image: solidSvg("#c8781e") },
]);

const pageHtml = `<!doctype html><html><head><style>
:root {
  --mtrl-sys-color-surface: #fef7ff;
  --mtrl-sys-color-secondary: #625b71;
  --mtrl-sys-shape-corner-extra-large: 28px;
}
${css}
body { margin: 0; background: #f0f0f0; padding: 16px; }
#host { background: #f0f0f0; }
.mtrl-carousel__content { display: none; }
</style></head><body>
<button id="before" type="button" style="position:fixed;top:0;left:0;width:1px;height:1px;opacity:0">b</button>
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
    const path = new URL(req.url).pathname;
    if (path === "/carousel.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    return new Response(pageHtml, { headers: { "Content-Type": "text/html" } });
  },
});

const isBg = (rgb: [number, number, number]): boolean =>
  rgb[0] >= 225 && rgb[1] >= 225 && rgb[2] >= 225;

const samplePixels = async (
  page: Page,
  png: Buffer,
  points: Array<{ x: number; y: number }>,
): Promise<Array<[number, number, number]>> => {
  const b64 = png.toString("base64");
  return page.evaluate(async ({ b64, points }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return points.map(({ x, y }) => {
      const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
      return [d[0]!, d[1]!, d[2]!] as [number, number, number];
    });
  }, { b64, points });
};

const failures: string[] = [];

const checkEngine = async (engine: "chromium" | "webkit"): Promise<void> => {
  let browser: Browser | undefined;
  const ctx: BrowserContext = engine === "chromium"
    ? await launchChromium({ headless: true, viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 })
    : await (browser = await webkit.launch({ headless: true })).newContext({
      viewport: { width: 800, height: 600 },
      deviceScaleFactor: 1,
    });

  try {
    const page = await ctx.newPage();
    try {
      // 1. Full-screen vertical: default config (no cornerRadius, as authored by consumers)
      //    plus explicit cornerRadius: 28, LTR & RTL
      for (const mode of ["default", "explicit-28"] as const) {
        for (const dir of ["ltr", "rtl"] as const) {
          const tag = `${engine} full-screen(${mode}) ${dir}`;
          await page.goto(server.url.href);
          await page.waitForFunction(() => Reflect.get(window, "__ready") === true);
          await page.evaluate(({ d, m }) => {
            document.documentElement.dir = d;
            const host = document.getElementById("host")!;
            host.style.width = "360px";
            host.style.height = "480px";
            const createCarousel = Reflect.get(window, "__createCarousel") as (cfg: Record<string, unknown>) => { element: HTMLElement };
            const slides = Reflect.get(window, "__slides") as unknown[];
            const cfg = m === "default"
              ? { variant: "full-screen", slides }
              : { variant: "full-screen", cornerRadius: 28, slides };
            const c = createCarousel(cfg);
            host.append(c.element);
          }, { d: dir, m: mode });
          await page.waitForTimeout(120);

          // Resting focus ring must be unclipped (clip-path: none)
          await page.locator("#before").focus();
          await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
          await page.waitForTimeout(80);
          const rest = await page.evaluate(() => {
            const s0 = document.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="0"]')!;
            const cs = getComputedStyle(s0);
            return {
              clipPath: cs.clipPath,
              focused: document.activeElement === s0,
              focusVisible: s0.matches(":focus-visible"),
              outlineStyle: cs.outlineStyle,
              outlineWidth: cs.outlineWidth,
            };
          });
          if (rest.clipPath !== "none") {
            failures.push(`${tag} rest: expected clip-path none, got ${rest.clipPath}`);
          }
          if (!rest.focused || !rest.focusVisible || rest.outlineStyle !== "solid" || rest.outlineWidth !== "3px") {
            failures.push(`${tag} rest: focus ring missing (${JSON.stringify(rest)})`);
          }

          // Drag halfway vertically and hold so both slides are clipped mid-scroll
          const box = (await page.locator(".mtrl-carousel__scroller").boundingBox())!;
          const x = box.x + box.width / 2;
          const startY = box.y + box.height * 0.75;
          await page.mouse.move(x, startY);
          await page.mouse.down();
          for (let s = 1; s <= 10; s++) {
            await page.mouse.move(x, startY - s * 20);
            await page.waitForTimeout(16);
          }
          await page.waitForTimeout(80);

          const mid = await page.evaluate(() => {
            return Array.from(document.querySelectorAll<HTMLElement>(".mtrl-carousel__item"))
              .slice(0, 2)
              .map((el) => {
                const r = el.getBoundingClientRect();
                const cs = getComputedStyle(el);
                const m = /inset\(([0-9.]+)px/.exec(cs.clipPath);
                const topInset = m ? parseFloat(m[1]!) : 0;
                return {
                  idx: Number(el.dataset.index),
                  clipPath: cs.clipPath,
                  borderRadius: cs.borderRadius,
                  left: r.left,
                  right: r.right,
                  visTop: r.top + topInset,
                  visBottom: r.bottom - topInset,
                };
              });
          });

          const png = await page.screenshot();
          for (const it of mid) {
            if (it.clipPath !== "none") {
              failures.push(`${tag} mid-scroll slide ${it.idx}: expected clipPath none so focus ring stays unclipped, got ${it.clipPath}`);
            }
            if (it.borderRadius !== "28px") {
              failures.push(`${tag} mid-scroll slide ${it.idx}: expected borderRadius 28px, got ${it.borderRadius}`);
            }
            const py = it.idx === 0 ? it.visBottom - 3 : it.visTop + 3;
            const [pL, pR, pC] = await samplePixels(page, png, [
              { x: it.left + 3, y: py },
              { x: it.right - 3, y: py },
              { x: (it.left + it.right) / 2, y: py },
            ]);
            if (!isBg(pL!) || !isBg(pR!)) {
              failures.push(`${tag} mid-scroll slide ${it.idx}: clipped corner painted image instead of bg (L=${JSON.stringify(pL)} R=${JSON.stringify(pR)} C=${JSON.stringify(pC)})`);
            }
            if (isBg(pC!)) {
              failures.push(`${tag} mid-scroll slide ${it.idx}: center pixel unexpectedly bg (${JSON.stringify(pC)})`);
            }
          }
          // Drag past halfway (320px > 240px) so releasing snaps cleanly to slide 1
          for (let s = 1; s <= 6; s++) {
            await page.mouse.move(x, startY - 200 - s * 20);
            await page.waitForTimeout(16);
          }
          await page.mouse.up();
          // Wait for full-screen snap & settle at rest (slide 1) and verify NO sliver at top/bottom edges
          await page.evaluate(async () => {
            const sig = () => Array.from(document.querySelectorAll<HTMLElement>(".mtrl-carousel__item"))
              .map(el => `${el.style.transform}|${el.style.clipPath}|${el.hasAttribute("data-offscreen")}`)
              .join(";");
            let prev = sig();
            let same = 0;
            const deadline = Date.now() + 4000;
            while (Date.now() < deadline) {
              await new Promise(r => setTimeout(r, 80));
              const cur = sig();
              if (cur === prev) {
                same++;
                if (same >= 5) return;
              } else {
                same = 0;
                prev = cur;
              }
            }
          });

          const settled = await page.evaluate(() => {
            const scroller = document.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
            const sr = scroller.getBoundingClientRect();
            const cx = sr.left + sr.width / 2;
            const topHit = document.elementFromPoint(cx, sr.top + 2)?.closest<HTMLElement>(".mtrl-carousel__item");
            const botHit = document.elementFromPoint(cx, sr.bottom - 2)?.closest<HTMLElement>(".mtrl-carousel__item");
            const items = Array.from(document.querySelectorAll<HTMLElement>(".mtrl-carousel__item")).map((el) => {
              const r = el.getBoundingClientRect();
              const cs = getComputedStyle(el);
              const m = /inset\(([0-9.]+)px/.exec(cs.clipPath);
              const topInset = m ? parseFloat(m[1]!) : 0;
              return {
                idx: Number(el.dataset.index),
                clipPath: cs.clipPath,
                visTop: r.top + topInset,
                visBottom: r.bottom - topInset,
                srTop: sr.top,
                srBottom: sr.bottom,
              };
            });
            return {
              sr,
              topHitIdx: topHit ? Number(topHit.dataset.index) : -1,
              botHitIdx: botHit ? Number(botHit.dataset.index) : -1,
              items,
            };
          });
          if (settled.topHitIdx !== 1 || settled.botHitIdx !== 1) {
            failures.push(`${tag} settled@s1: edge hit expected slide 1, got top=${settled.topHitIdx} bot=${settled.botHitIdx}`);
          }
          for (const it of settled.items) {
            if (it.idx !== 1) {
              const overlapsViewport = it.visBottom > it.srTop + 0.5 && it.visTop < it.srBottom - 0.5;
              if (overlapsViewport && !it.clipPath.replace(/\s+/g, "").startsWith("inset(50%")) {
                failures.push(`${tag} settled@s1: off-screen slide ${it.idx} overlaps viewport unclipped (${it.clipPath})`);
              }
            }
          }
          const restPng = await page.screenshot();
          const [rTL, rTR, rBL, rBR] = await samplePixels(page, restPng, [
            { x: settled.sr.left + 3, y: settled.sr.top + 3 },
            { x: settled.sr.right - 3, y: settled.sr.top + 3 },
            { x: settled.sr.left + 3, y: settled.sr.bottom - 3 },
            { x: settled.sr.right - 3, y: settled.sr.bottom - 3 },
          ]);
          if (!isBg(rTL!) || !isBg(rTR!) || !isBg(rBL!) || !isBg(rBR!)) {
            failures.push(`${tag} settled@s1: resting corner painted slide instead of bg (TL=${JSON.stringify(rTL)} TR=${JSON.stringify(rTR)} BL=${JSON.stringify(rBL)} BR=${JSON.stringify(rBR)})`);
          }
          console.log(`${tag}: rest clip=${rest.clipPath} ring=${rest.outlineWidth} ${rest.outlineStyle}; mid-scroll clips=${mid.map(m => m.clipPath).join(" | ")}; settled@s1 top/bot=${settled.topHitIdx}/${settled.botHitIdx}`);
        }
      }

      // 2. Horizontal hero and multi-browse mid-scroll corners (LTR & RTL)
      for (const variant of ["hero", "multi-browse"] as const) {
        for (const dir of ["ltr", "rtl"] as const) {
          const tag = `${engine} ${variant} ${dir}`;
          await page.goto(server.url.href);
          await page.waitForFunction(() => Reflect.get(window, "__ready") === true);
          await page.evaluate(({ v, d }) => {
            document.documentElement.dir = d;
            const host = document.getElementById("host")!;
            host.style.width = v === "hero" ? "682px" : "390px";
            host.style.height = "260px";
            const createCarousel = Reflect.get(window, "__createCarousel") as (cfg: Record<string, unknown>) => { element: HTMLElement };
            const slides = Reflect.get(window, "__slides") as unknown[];
            const c = createCarousel({ variant: v, slides });
            host.append(c.element);
          }, { v: variant, d: dir });
          await page.waitForTimeout(120);

          const box = (await page.locator(".mtrl-carousel__scroller").boundingBox())!;
          const sx = box.x + box.width * 0.5;
          const sy = box.y + box.height * 0.5;
          const dx = dir === "rtl" ? 120 : -120;
          await page.mouse.move(sx, sy);
          await page.mouse.down();
          for (let s = 1; s <= 8; s++) {
            await page.mouse.move(sx + (dx * s) / 8, sy);
            await page.waitForTimeout(16);
          }
          await page.waitForTimeout(80);

          const visible = await page.evaluate(() => {
            return Array.from(document.querySelectorAll<HTMLElement>(".mtrl-carousel__item"))
              .map((el) => {
                const r = el.getBoundingClientRect();
                const cs = getComputedStyle(el);
                return { idx: Number(el.dataset.index), r, clip: cs.clipPath };
              })
              .filter(({ r, clip }) => r.width >= 60 && !clip.replace(/\s+/g, "").startsWith("inset(50%"));
          });

          const png = await page.screenshot();
          for (const it of visible.slice(0, 2)) {
            const [tl, tr, bl, br, center] = await samplePixels(page, png, [
              { x: it.r.left + 3, y: it.r.top + 3 },
              { x: it.r.right - 3, y: it.r.top + 3 },
              { x: it.r.left + 3, y: it.r.bottom - 3 },
              { x: it.r.right - 3, y: it.r.bottom - 3 },
              { x: (it.r.left + it.r.right) / 2, y: (it.r.top + it.r.bottom) / 2 },
            ]);
            if (!isBg(tl!) || !isBg(tr!) || !isBg(bl!) || !isBg(br!)) {
              failures.push(`${tag} mid-scroll slide ${it.idx}: square corner detected (tl=${JSON.stringify(tl)} tr=${JSON.stringify(tr)} bl=${JSON.stringify(bl)} br=${JSON.stringify(br)})`);
            }
            if (isBg(center!)) {
              failures.push(`${tag} mid-scroll slide ${it.idx}: center pixel unexpectedly bg (${JSON.stringify(center)})`);
            }
          }
          await page.mouse.up();
          console.log(`${tag}: mid-scroll ${visible.length} visible items rounded`);
        }
      }
    } finally {
      await page.close();
    }
  } finally {
    await ctx.close();
    await browser?.close();
  }
};

try {
  await checkEngine("chromium");
  await checkEngine("webkit");
} finally {
  server.stop();
}

if (failures.length > 0) {
  for (const f of failures) console.error("FAIL:", f);
  process.exit(1);
}

console.log("Carousel clipped corners check passed in chromium and webkit.");
