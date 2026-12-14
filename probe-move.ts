// Probe: does goTo(1) move the hero strip? Polls item 0's inline start until
// two consecutive readings agree (up to 3 s), for element and factory mounts.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type BrowserContext, type Page } from "playwright";
import { launchChromium } from "./scripts/browser-profile";

const distRoot = process.env.DIST_ROOT;
const materialDir = process.argv[2];
assert(distRoot || materialDir, "usage: bun probe-move.ts <dir with node_modules/material@x> (or DIST_ROOT)");
const root = distRoot ? resolve(distRoot) : resolve(materialDir!, "node_modules", "material", "dist");
const version = await Bun.file(resolve(distRoot ? resolve(distRoot, "../../") : resolve(materialDir!, "node_modules", "material"), "package.json")).json().then((p: { version?: string }) => p.version ?? "?").catch(() => "?");

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="800" height="450" fill="#88a"/></svg>';

const pageHtml = (mode: "element" | "factory", width: number) => `<!doctype html><html lang="en" dir="ltr" data-theme="baseline"><head><meta charset="utf-8">
<link rel="stylesheet" href="/styles.css">
<style>body{margin:0}</style>
</head><body><main id="main" style="width:${width}px;display:flex;flex-direction:column"></main>
<script type="module">
import { defineCarousel } from "/elements/carousel.js";
import "/elements/css/carousel.js";
defineCarousel();
const mode = ${JSON.stringify(mode)};
const main = document.getElementById("main");
let goTo;
if (mode === "element") {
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
  goTo = (index) => carousel.goTo(index);
  window.host = carousel;
} else {
  const { createCarousel } = await import("/components/carousel/index.js");
  const box = document.createElement("div");
  box.style.cssText = "flex:none;height:288px";
  main.append(box);
  const slides = Array.from({ length: 5 }, (_, i) => ({ title: "Place " + (i + 1), image: "/slide.svg", alt: "" }));
  const carousel = createCarousel({ variant: "hero", slides, parent: box });
  goTo = (index) => carousel.goTo(index);
  window.host = carousel.element;
}
window.goTo = goTo;
window.ready = true;
</script></body></html>`;

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(pageHtml((url.searchParams.get("mode") ?? "element") as "element" | "factory", Number(url.searchParams.get("width") ?? 800)), { headers: { "content-type": "text/html" } });
    }
    if (url.pathname === "/slide.svg") return new Response(svg, { headers: { "content-type": "image/svg+xml" } });
    const file = Bun.file(resolve(root, "." + url.pathname));
    if (await file.exists()) return new Response(file);
    return new Response("not found", { status: 404 });
  },
});

interface Report {
  rest: number;
  afterOne: number;
  afterLoop: number;
  width: number;
  moved: number;
}

const measure = (page: Page) => page.evaluate(async (): Promise<Report> => {
  const host = (window as unknown as { host: HTMLElement }).host;
  const goTo = (window as unknown as { goTo: (i: number) => unknown }).goTo;
  const root = (): Document | ShadowRoot => host.shadowRoot ?? document;
  const scroller = (): HTMLElement => root().querySelector(".mtrl-carousel__scroller") as HTMLElement;
  const items = (): HTMLElement[] => [...root().querySelectorAll(".mtrl-carousel__item")] as HTMLElement[];
  const inlineStart = (): number => {
    const s = scroller().getBoundingClientRect();
    const r = items()[0]!.getBoundingClientRect();
    return document.documentElement.dir === "rtl" ? s.right - r.right : r.left - s.left;
  };
  for (let i = 0; i < 600; i += 1) {
    if (scroller()?.querySelector(".mtrl-carousel__item") && items()[0]!.getBoundingClientRect().width > 0) break;
    await new Promise(requestAnimationFrame);
    if (i === 599) throw new Error("carousel never laid out");
  }
  // Two consecutive equal readings (one frame apart), up to 3 s.
  const poll = async (): Promise<number> => {
    const started = performance.now();
    let previous = Number.NaN;
    for (;;) {
      await new Promise(requestAnimationFrame);
      const current = inlineStart();
      if (current === previous) return current;
      previous = current;
      if (performance.now() - started > 3000) return current;
    }
  };
  const rest = await poll();
  const width = items()[0]!.getBoundingClientRect().width;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  goTo(1);
  const trajectory: number[] = [];
  for (let i = 0; i < 25; i += 1) {
    await new Promise(requestAnimationFrame);
    trajectory.push(Math.round(inlineStart() * 100) / 100);
  }
  const afterOne = await poll();
  const stops: number[] = [];
  for (let index = 2; index <= 4; index += 1) {
    goTo(index);
    stops.push(await poll());
  }
  goTo(0);
  const afterLoop = await poll();
  return { rest, afterOne, afterLoop, width, moved: rest - afterOne, trajectory, reduced, stops } as unknown as Report;
});

const engines: ReadonlyArray<readonly [string, () => Promise<BrowserContext>]> = [
  ["chromium", () => launchChromium({ viewport: { width: 1400, height: 800 } })],
  ["webkit", async () => {
    const browser = await webkit.launch();
    return browser.newContext({ viewport: { width: 1400, height: 800 } });
  }],
];
const quick = process.env.PROBE_QUICK === "1";

try {
  for (const [engine, make] of quick ? engines.slice(0, 1) : engines) {
    const context = await make();
    try {
      for (const mode of quick ? (["factory"] as const) : (["element", "factory"] as const)) {
        for (const width of quick ? [800] : [800, 1050]) {
          const page = await context.browser()!.newPage({ viewport: { width: 1400, height: 800 } });
          const errors: string[] = [];
          page.on("pageerror", (error) => errors.push(error.message));
          try {
            await page.goto(`http://127.0.0.1:${server.port}/?mode=${mode}&width=${width}`);
            await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
            const report = await measure(page);
            console.log(JSON.stringify({ version, engine, mode, container: width, ...report, errors }));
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
