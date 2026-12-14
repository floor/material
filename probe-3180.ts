// Probe: the md3.io launch demo's hero carousel on material 3.18.0 (npm).
// Measures the first item's inline start at rest vs after goTo(1)+goTo(0).
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type BrowserContext, type Page } from "playwright";
import { launchChromium } from "./scripts/browser-profile";

const distRoot = process.env.DIST_ROOT;
const materialDir = process.argv[2];
assert(distRoot || materialDir, "usage: bun probe-3180.ts <scratch dir with node_modules/material@3.18.0> (or set DIST_ROOT)");

const root = distRoot ? resolve(distRoot) : resolve(materialDir!, "node_modules", "material", "dist");
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="800" height="450" fill="#88a"/></svg>';

const pageFor = (width: number, dir: "ltr" | "rtl") => `<!doctype html><html lang="en" dir="${dir}" data-theme="baseline"><head><meta charset="utf-8">
<link rel="stylesheet" href="/styles.css">
<style>body{margin:0}</style>
</head><body><main id="main" style="width:${width}px;display:flex;flex-direction:column"></main>
<script type="module">
import { defineCarousel } from "/elements/carousel.js";
import "/elements/css/carousel.js";
defineCarousel();
const main = document.getElementById("main");
const carousel = document.createElement("m-carousel");
carousel.id = "hero";
carousel.setAttribute("variant", "hero");
carousel.setAttribute("aria-label", "Destinations");
carousel.style.cssText = "flex:none;height:288px";
main.append(carousel);
for (let i = 0; i < 5; i += 1) {
  const item = document.createElement("m-carousel-item");
  item.setAttribute("value", String(i));
  item.setAttribute("src", "/slide.svg");
  item.setAttribute("alt", "");
  item.setAttribute("title", "Place " + (i + 1));
  item.setAttribute("description", "");
  carousel.append(item);
}
window.carousel = carousel;
window.ready = true;
</script></body></html>`;

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const width = Number(url.searchParams.get("width") ?? 800);
      const dir = (url.searchParams.get("dir") ?? "ltr") as "ltr" | "rtl";
      return new Response(pageFor(width, dir), { headers: { "content-type": "text/html" } });
    }
    if (url.pathname === "/slide.svg") return new Response(svg, { headers: { "content-type": "image/svg+xml" } });
    const file = Bun.file(resolve(root, "." + url.pathname));
    if (await file.exists()) return new Response(file);
    return new Response("not found", { status: 404 });
  },
});

interface Report { rest: number; afterLoop: number; width: number; scrollRest: number; scrollAfter: number }

const measure = (page: Page) => page.evaluate(async (): Promise<Report> => {
  const el = (window as unknown as { carousel: HTMLElement & { goTo: (i: number) => unknown } }).carousel;
  const root = (): ShadowRoot => el.shadowRoot!;
  const scroller = (): HTMLElement => root().querySelector(".mtrl-carousel__scroller") as HTMLElement;
  const items = (): HTMLElement[] => [...root().querySelectorAll(".mtrl-carousel__item")] as HTMLElement[];
  const waitFor = async (test: () => boolean, label: string): Promise<void> => {
    for (let i = 0; i < 600; i += 1) {
      if (test()) return;
      await new Promise(requestAnimationFrame);
    }
    throw new Error(`timeout waiting for ${label}`);
  };
  await waitFor(() => el.shadowRoot !== null && scroller() !== null && items().length === 5, "the element's slides");
  await waitFor(() => items()[0]!.getBoundingClientRect().width > 0, "a laid out first item");
  const settle = async (): Promise<void> => {
    let still = 0;
    let previous = Number.NaN;
    for (let i = 0; i < 240 && still < 3; i += 1) {
      await new Promise(requestAnimationFrame);
      const s = scroller().getBoundingClientRect();
      const r = items()[0]!.getBoundingClientRect();
      const start = document.documentElement.dir === "rtl" ? s.right - r.right : r.left - s.left;
      const current = start + scroller().scrollLeft;
      still = current === previous ? still + 1 : 0;
      previous = current;
    }
  };
  const inlineStart = (): number => {
    const s = scroller().getBoundingClientRect();
    const r = items()[0]!.getBoundingClientRect();
    return document.documentElement.dir === "rtl" ? s.right - r.right : r.left - s.left;
  };
  await settle();
  const rest = inlineStart();
  const width = items()[0]!.getBoundingClientRect().width;
  const scrollRest = scroller().scrollLeft;
  el.goTo(1);
  await new Promise(r => setTimeout(r, 1300));
  await settle();
  const afterOneStart = inlineStart();
  const scrollOne = scroller().scrollLeft;
  const transformOne = getComputedStyle(scroller()).transform;
  el.goTo(0);
  await new Promise(r => setTimeout(r, 1300));
  await settle();
  const afterLoop = inlineStart();
  return { rest, afterLoop, width, scrollRest, scrollAfter: scroller().scrollLeft, afterOneStart, scrollOne, transformOne } as unknown as Report;
});

const engines: ReadonlyArray<readonly [string, () => Promise<BrowserContext>]> = [
  ["chromium", () => launchChromium({ viewport: { width: 1400, height: 800 } })],
  ["webkit", async () => {
    const browser = await webkit.launch();
    return browser.newContext({ viewport: { width: 1400, height: 800 } });
  }],
];

try {
  for (const [engine, make] of engines) {
    const context = await make();
    try {
      for (const dir of ["ltr", "rtl"] as const) {
        for (const width of [800, 1050]) {
          const page = await context.browser()!.newPage({ viewport: { width: 1400, height: 800 } });
          const errors: string[] = [];
          page.on("pageerror", (error) => errors.push(error.message));
          try {
            await page.goto(`http://127.0.0.1:${server.port}/?width=${width}&dir=${dir}`);
            await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
            const report = await measure(page);
            console.log(JSON.stringify({ engine, dir, container: width, ...report, errors }));
          } finally {
            await page.close();
          }
        }
      }
    } finally {
      await context.browser()?.close();
    }
  }
} finally {
  server.stop(true);
}
