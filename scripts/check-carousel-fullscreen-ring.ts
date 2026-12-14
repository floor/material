#!/usr/bin/env bun
/**
 * Carousel full-screen ring, horizontal custom slides and custom content.
 *
 * In Chromium and WebKit, LTR and RTL, at rest and mid-scroll:
 * 1. a focused full-screen slide keeps its outward `:focus-visible` ring: the
 *    3px secondary ring with its 2px offset paints in the gap between the
 *    visible slides mid-scroll (#1613), whatever paints it;
 * 2. in a 720x320 multi-browse strip of custom slides, the visible item is
 *    40px and its absolutely positioned edge button is hit-testable, with the
 *    custom node a direct child of `.mtrl-carousel__item` (#1697 round 1);
 * 3. a full-screen slide whose direct custom content is a 600px image keeps
 *    that 600px size at rest and mid-scroll (#1697 round 2).
 *
 *   bun run scripts/check-carousel-fullscreen-focus-ring.ts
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
const js = await bundle.outputs[0]!.text();
// The element path loads the built package, as the demos do.
if (!(await Bun.file(resolve(root, "dist/elements/carousel.js")).exists())) {
  console.error("Build the package first: bun run build && bun run scripts/check-carousel-fullscreen-ring.ts");
  process.exit(1);
}


const solidSvg = (color: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="${color}"/></svg>`)}`;

const slidesJson = JSON.stringify([
  { id: "s0", title: "Slide 1", image: solidSvg("#c81e1e") },
  { id: "s1", title: "Slide 2", image: solidSvg("#1e5ac8") },
  { id: "s2", title: "Slide 3", image: solidSvg("#1ec85a") },
  { id: "s3", title: "Slide 4", image: solidSvg("#c8781e") },
]);

// High-contrast ring colour (#625b71 = rgb(98, 91, 113)) against #f0f0f0 bg.
const pageHtml = `<!doctype html><html><head><style>
:root {
  --mtrl-sys-color-surface: #fef7ff;
  --mtrl-sys-color-secondary: #625b71;
  --mtrl-sys-shape-corner-extra-large: 28px;
}
${css}
body { margin: 0; background: #f0f0f0; padding: 16px; }
#host { width: 420px; height: 600px; background: #f0f0f0; }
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
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/carousel.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (url.pathname === "/element") {
      return new Response(`<!doctype html><html><head><style>body{margin:0}</style></head><body>
<div id="host"></div>
<script type="module">
import { defineCarousel } from "/dist/elements/carousel.js";
import "/dist/elements/css/carousel.js";
defineCarousel();
window.__elementReady = true;
</script></body></html>`, { headers: { "Content-Type": "text/html" } });
    }
    if (url.pathname.startsWith("/dist/")) {
      const file = Bun.file(resolve(root, "." + url.pathname));
      if (await file.exists()) return new Response(file);
      return new Response("missing", { status: 404 });
    }
    return new Response(pageHtml, { headers: { "Content-Type": "text/html" } });
  },
});

const isRing = (rgb: [number, number, number]): boolean =>
  Math.abs(rgb[0] - 98) <= 25 && Math.abs(rgb[1] - 91) <= 25 && Math.abs(rgb[2] - 113) <= 25;

const isRed = (rgb: [number, number, number]): boolean =>
  rgb[0] > 160 && rgb[1] < 80 && rgb[2] < 80;

const isBlue = (rgb: [number, number, number]): boolean =>
  rgb[2] > 160 && rgb[0] < 80 && rgb[1] < 130;

const scanCenterColumn = async (
  page: Page,
  png: Buffer,
  x: number,
  yStart: number,
  yEnd: number,
): Promise<{ redEnd: number; blueStart: number; ringPixelsInGap: number }> => {
  const b64 = png.toString("base64");
  return page.evaluate(async ({ b64, x, yStart, yEnd }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const rx = Math.round(x);
    let redEnd = -1;
    let blueStart = -1;
    const col: Array<[number, number, number]> = [];
    for (let y = Math.round(yStart); y <= Math.round(yEnd); y++) {
      const d = ctx.getImageData(rx, y, 1, 1).data;
      const rgb: [number, number, number] = [d[0]!, d[1]!, d[2]!];
      col.push(rgb);
      if (rgb[0] > 160 && rgb[1] < 80 && rgb[2] < 80) redEnd = y;
      if (blueStart < 0 && rgb[2] > 160 && rgb[0] < 80 && rgb[1] < 130) blueStart = y;
    }
    let ringPixelsInGap = 0;
    if (redEnd >= 0 && blueStart > redEnd) {
      for (let y = redEnd + 1; y < blueStart; y++) {
        const rgb = col[y - Math.round(yStart)]!;
        if (Math.abs(rgb[0] - 98) <= 25 && Math.abs(rgb[1] - 91) <= 25 && Math.abs(rgb[2] - 113) <= 25) {
          ringPixelsInGap++;
        }
      }
    }
    return { redEnd, blueStart, ringPixelsInGap };
  }, { b64, x, yStart, yEnd });
};

const failures: string[] = [];

const checkEngine = async (engine: "chromium" | "webkit"): Promise<void> => {
  let browser: Browser | undefined;
  const ctx: BrowserContext = engine === "chromium"
    ? await launchChromium({ headless: true, viewport: { width: 800, height: 700 }, deviceScaleFactor: 1 })
    : await (browser = await webkit.launch({ headless: true })).newContext({
      viewport: { width: 800, height: 700 },
      deviceScaleFactor: 1,
    });

  try {
    const page = await ctx.newPage();
    try {
      for (const dir of ["ltr", "rtl"] as const) {
        const tag = `${engine} full-screen(default) ${dir}`;
        await page.goto(server.url.href);
        await page.bringToFront();
        await page.waitForFunction(() => Reflect.get(window, "__ready") === true);
        await page.evaluate((d) => {
          document.documentElement.dir = d;
          const host = document.getElementById("host")!;
          const createCarousel = Reflect.get(window, "__createCarousel") as (cfg: Record<string, unknown>) => { element: HTMLElement };
          const slides = Reflect.get(window, "__slides") as unknown[];
          // Default full-screen config, no overrides.
          const c = createCarousel({ variant: "full-screen", slides });
          host.append(c.element);
        }, dir);
        await page.waitForTimeout(120);

        // Focus slide 0 via Tab (retry once if WebKit's first Alt+Tab lands on #before).
        await page.locator("#before").focus();
        await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
        await page.waitForTimeout(80);
        const focusedBeforeScroll = await page.evaluate(() =>
          document.activeElement === document.querySelector('.mtrl-carousel__item[data-index="0"]'),
        );
        if (!focusedBeforeScroll) {
          await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
          await page.waitForTimeout(80);
        }

        // At rest the focused item carries the ring style unclipped (a full-screen
        // item fills the scroller, so its outward ring meets the scroller edge).
        const rest = await page.evaluate(() => {
          const s0 = document.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="0"]')!;
          const cs = getComputedStyle(s0);
          return {
            focused: document.activeElement === s0,
            focusVisible: s0.matches(":focus-visible"),
            outlineStyle: cs.outlineStyle,
            outlineWidth: cs.outlineWidth,
            outlineOffset: cs.outlineOffset,
          };
        });
        if (!rest.focused || !rest.focusVisible || rest.outlineStyle !== "solid" || rest.outlineWidth !== "3px" || rest.outlineOffset !== "2px") {
          failures.push(`${tag}: focus ring style missing at rest (${JSON.stringify(rest)})`);
        }

        // Drive vertical scroll mid-way with mouse wheel (keeps :focus-visible).
        const scrollerBox = (await page.locator(".mtrl-carousel__scroller").boundingBox())!;
        await page.mouse.move(scrollerBox.x + scrollerBox.width / 2, scrollerBox.y + scrollerBox.height / 2);
        await page.mouse.wheel(0, 220);
        await page.waitForTimeout(60);

        const mid = await page.evaluate(() => {
          const s0 = document.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="0"]')!;
          const r0 = s0.getBoundingClientRect();
          const cs = getComputedStyle(s0);
          return {
            clipPath: cs.clipPath,
            focused: document.activeElement === s0,
            focusVisible: s0.matches(":focus-visible"),
            outlineStyle: cs.outlineStyle,
            outlineWidth: cs.outlineWidth,
            outlineOffset: cs.outlineOffset,
            boxW: r0.width,
            boxH: r0.height,
            centerX: (r0.left + r0.right) / 2,
          };
        });

        const png = await page.screenshot();
        const scan = await scanCenterColumn(
          page,
          png,
          mid.centerX,
          scrollerBox.y + 4,
          scrollerBox.y + scrollerBox.height - 4,
        );

        console.log(
          `${tag}: box=${mid.boxW.toFixed(1)}x${mid.boxH.toFixed(1)} clipPath=${mid.clipPath} ` +
          `outline=${mid.outlineWidth} ${mid.outlineStyle} offset=${mid.outlineOffset} ` +
          `gap=${scan.redEnd}..${scan.blueStart} ringPixels=${scan.ringPixelsInGap}`,
        );

        if (!mid.focused || !mid.focusVisible || mid.outlineStyle !== "solid" || mid.outlineWidth !== "3px") {
          failures.push(`${tag}: focus ring style missing mid-scroll (${JSON.stringify(mid)})`);
        }
        if (scan.redEnd < 0 || scan.blueStart <= scan.redEnd) {
          failures.push(`${tag}: expected both slide 0 and slide 1 visible mid-scroll (scan=${JSON.stringify(scan)})`);
        } else if (scan.ringPixelsInGap < 2) {
          failures.push(`${tag}: outward focus ring not painted in gap between slides (ringPixels=${scan.ringPixelsInGap}, gap=${scan.redEnd}..${scan.blueStart})`);
        }
      }

      // Regression guard (#1613 / #1697): custom slides stay direct children of
      // .mtrl-carousel__item in both orientations, and horizontal multi-browse
      // keeps its visible-item card sizing so edge buttons remain hit-testable
      // in LTR and inherited RTL.
      for (const dir of ["ltr", "rtl"] as const) {
        const tag = `${engine} multi-browse(custom-hit) ${dir}`;
        await page.goto(server.url.href);
        await page.waitForFunction(() => Reflect.get(window, "__ready") === true);
        await page.evaluate((direction) => {
          document.documentElement.dir = direction;
          const host = document.getElementById("host")!;
          host.style.cssText = "width:720px;height:320px;margin:24px";
          host.replaceChildren();
          const createCarousel = Reflect.get(window, "__createCarousel") as (cfg: Record<string, unknown>) => { element: HTMLElement };
          const slides = Array.from({ length: 9 }, (_, i) => {
            const card = document.createElement("div");
            card.className = "card";
            card.style.cssText = "position:relative;width:100%;height:100%";
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = `${i}`;
            btn.style.cssText = "position:absolute;inset-inline-start:6px;top:45%;width:30px;height:24px;padding:0;border:0";
            card.append(btn);
            return { content: card };
          });
          const c = createCarousel({ variant: "multi-browse", slides });
          host.append(c.element);
        }, dir);
        await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
        const res = await page.evaluate(() => {
          const item = document.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="3"]')!;
          const card = item.querySelector<HTMLElement>(".card")!;
          const btn = card.querySelector<HTMLButtonElement>("button")!;
          const ir = item.getBoundingClientRect();
          const cr = card.getBoundingClientRect();
          const br = btn.getBoundingClientRect();
          const hit = document.elementFromPoint((br.left + br.right) / 2, (br.top + br.bottom) / 2);
          return {
            itemW: ir.width,
            cardW: cr.width,
            btnRelLeft: br.left - ir.left,
            directChild: item.querySelector(":scope > .card") === card,
            closestDirect: btn.closest(".mtrl-carousel__item > .card") === card,
            hitButton: hit === btn,
          };
        });
        console.log(
          `${tag}: itemW=${res.itemW.toFixed(1)} cardW=${res.cardW.toFixed(1)} ` +
          `btnRelLeft=${res.btnRelLeft.toFixed(1)} direct=${res.directChild} hit=${res.hitButton}`,
        );
        if (!res.directChild || !res.closestDirect) {
          failures.push(`${tag}: custom .card is not a direct child of .mtrl-carousel__item (${JSON.stringify(res)})`);
        }
        if (Math.abs(res.cardW - res.itemW) > 0.5) {
          failures.push(`${tag}: horizontal custom .card width ${res.cardW.toFixed(2)}px != item width ${res.itemW.toFixed(2)}px`);
        }
        if (!res.hitButton) {
          failures.push(`${tag}: edge button center missed elementFromPoint (${JSON.stringify(res)})`);
        }
      }

      // Full-screen also preserves direct-child custom DOM.
      await page.goto(server.url.href);
      await page.waitForFunction(() => Reflect.get(window, "__ready") === true);
      await page.evaluate(() => {
        document.documentElement.dir = "ltr";
        const host = document.getElementById("host")!;
        host.style.cssText = "width:420px;height:600px;margin:24px";
        host.replaceChildren();
        const createCarousel = Reflect.get(window, "__createCarousel") as (cfg: Record<string, unknown>) => { element: HTMLElement };
        const slides = Array.from({ length: 4 }, () => {
          const card = document.createElement("div");
          card.className = "card";
          card.style.cssText = "width:100%;height:100%";
          return { content: card };
        });
        const c = createCarousel({ variant: "full-screen", slides });
        host.append(c.element);
      });
      await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
      const fsDirect = await page.evaluate(() => {
        const item = document.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="0"]')!;
        const card = item.querySelector<HTMLElement>(".card")!;
        return item.querySelector(":scope > .card") === card;
      });
      if (!fsDirect) {
        failures.push(`${engine} full-screen(custom-dom): custom .card is not a direct child of .mtrl-carousel__item`);
      }

      // Full-screen custom content keeps its size: a direct 600 px image stays
      // 600 px at rest and mid-scroll (#1697 round 2 regressed this).
      for (const dir of ["ltr", "rtl"] as const) {
        const tag = `${engine} full-screen(custom-size) ${dir}`;
        await page.goto(server.url.href);
        await page.waitForFunction(() => Reflect.get(window, "__ready") === true);
        await page.evaluate((direction) => {
          document.documentElement.dir = direction;
          const host = document.getElementById("host")!;
          host.style.cssText = "width:420px;height:600px;margin:24px";
          host.replaceChildren();
          const createCarousel = Reflect.get(window, "__createCarousel") as (cfg: Record<string, unknown>) => { element: HTMLElement };
          const slides = Array.from({ length: 4 }, (_, i) => {
            if (i === 0) {
              const img = document.createElement("img");
              img.src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#c81e1e"/></svg>')}`;
              img.width = 600;
              img.height = 600;
              img.alt = "";
              return { content: img };
            }
            return { content: document.createElement("div") };
          });
          const c = createCarousel({ variant: "full-screen", slides });
          host.append(c.element);
        }, dir);
        await page.waitForTimeout(120);
        const sizeOf = () => page.evaluate(() => {
          const item = document.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="0"]')!;
          const img = item.querySelector<HTMLImageElement>("img");
          if (!img) return { w: 0, h: 0, direct: false, present: false };
          const r = img.getBoundingClientRect();
          return { w: r.width, h: r.height, direct: item.querySelector(":scope > img") === img, present: true };
        });
        const before = await sizeOf();
        const sb = (await page.locator(".mtrl-carousel__scroller").boundingBox())!;
        await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
        await page.mouse.wheel(0, 220);
        await page.waitForTimeout(80);
        const midSize = await sizeOf();
        console.log(`${tag}: rest=${before.w.toFixed(2)}x${before.h.toFixed(2)} mid=${midSize.w.toFixed(2)}x${midSize.h.toFixed(2)} direct=${before.direct}`);
        if (!before.present) failures.push(`${tag}: the 600 px image is missing from the slide`);
        if (!before.direct) failures.push(`${tag}: the 600 px image is not a direct child of the item`);
        if (Math.abs(before.w - 600) > 2 || Math.abs(before.h - 600) > 2) {
          failures.push(`${tag}: custom image is ${before.w.toFixed(2)}x${before.h.toFixed(2)} at rest, expected 600x600`);
        }
        if (Math.abs(midSize.w - 600) > 2 || Math.abs(midSize.h - 600) > 2) {
          failures.push(`${tag}: custom image is ${midSize.w.toFixed(2)}x${midSize.h.toFixed(2)} mid-scroll, expected 600x600`);
        }
      }

      // The same custom content through the element path, the way the launch
      // demos mount it.
      for (const dir of ["ltr", "rtl"] as const) {
        const tag = `${engine} full-screen(custom-size-element) ${dir}`;
        await page.goto(`${server.url.origin}/element`);
        await page.waitForFunction(() => Reflect.get(window, "__elementReady") === true);
        await page.evaluate((direction) => {
          document.documentElement.dir = direction;
          const host = document.getElementById("host")!;
          host.style.cssText = "width:420px;height:600px;margin:24px";
          host.replaceChildren();
          const el = document.createElement("m-carousel");
          el.setAttribute("variant", "full-screen");
          const svg = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#c81e1e"/></svg>')}`;
          for (let i = 0; i < 4; i += 1) {
            const item = document.createElement("m-carousel-item");
            if (i === 0) {
              const img = document.createElement("img");
              img.src = svg;
              img.width = 600;
              img.height = 600;
              img.alt = "";
              item.append(img);
            } else item.append(document.createElement("div"));
            el.append(item);
          }
          host.append(el);
        }, dir);
        await page.waitForTimeout(150);
        const elementSize = () => page.evaluate(() => {
          const el = document.querySelector("m-carousel")!;
          const item = el.shadowRoot?.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="0"]');
          const img = item?.querySelector<HTMLImageElement>("img");
          if (!img) return { w: 0, h: 0, direct: false, present: false };
          const r = img.getBoundingClientRect();
          return { w: r.width, h: r.height, direct: item!.querySelector(":scope > img") === img, present: true };
        });
        const eBefore = await elementSize();
        const eb = (await page.locator("m-carousel").boundingBox())!;
        await page.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2);
        await page.mouse.wheel(0, 220);
        await page.waitForTimeout(80);
        const eMid = await elementSize();
        console.log(`${tag}: rest=${eBefore.w.toFixed(2)}x${eBefore.h.toFixed(2)} mid=${eMid.w.toFixed(2)}x${eMid.h.toFixed(2)} direct=${eBefore.direct}`);
        if (!eBefore.present) failures.push(`${tag}: the 600 px image is missing from the element's slide`);
        if (!eBefore.direct) failures.push(`${tag}: the 600 px image is not a direct child of the element's item`);
        if (Math.abs(eBefore.w - 600) > 2 || Math.abs(eBefore.h - 600) > 2) {
          failures.push(`${tag}: custom image is ${eBefore.w.toFixed(2)}x${eBefore.h.toFixed(2)} at rest, expected 600x600`);
        }
        if (Math.abs(eMid.w - 600) > 2 || Math.abs(eMid.h - 600) > 2) {
          failures.push(`${tag}: custom image is ${eMid.w.toFixed(2)}x${eMid.h.toFixed(2)} mid-scroll, expected 600x600`);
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
  server.stop(true);
}

if (failures.length > 0) {
  for (const f of failures) console.error("FAIL:", f);
  process.exit(1);
}
console.log("Carousel full-screen mid-scroll focus ring check passed in chromium and webkit.");
