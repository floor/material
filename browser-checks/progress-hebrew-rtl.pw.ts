// browser-checks/progress-hebrew-rtl.pw.ts
//
// A linear progress indicator moves from the inline start: right-to-left in an
// RTL layout, except in Hebrew, where it stays left-to-right
// (m3.material.io/foundations/layout/bidirectionality-rtl). Circular progress
// is unchanged: it always sweeps clockwise.
//
// Chromium and WebKit, factory and element, plus the server first frame:
//   - dir=rtl lang=ar (Arabic): bar right, stop left
//   - dir=rtl lang=he and lang=he-IL: bar left, stop right
//   - dir=rtl with no language: bar right (unchanged)
//   - ltr: bar left; css direction: rtl on a Hebrew wrapper: bar left
//   - circular: pixel-identical in ltr, Arabic rtl and Hebrew rtl
//   - server first frame (flat and wavy): Hebrew keeps the LTR geometry and
//     the unmirrored wave tile; Arabic keeps the mirrored ones.
//
// Converted from scripts/check-progress-hebrew-rtl.ts.

import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { renderElement as renderServerElement } from "../src/ssr";
import { engines, test, type Page } from "./fixtures";

const fixture = `<!doctype html><meta charset="utf-8"><title>Progress direction</title>
<style>
  :root { --mtrl-sys-color-primary:#284567; --mtrl-sys-color-secondary-container:#ddeeff; }
  #root { width: 480px; }
</style>
<div id="root"></div>
<script type="module">
import { createProgress } from "/dist/components/progress/index.js";
import { defineProgress } from "/dist/elements/progress.js";

const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
const paintedSides = canvas => {
  const { width, height } = canvas;
  if (!width || !height) return null;
  const pixels = canvas.getContext("2d").getImageData(0, Math.floor(height / 2), width, 1).data;
  const runs = [];
  let start = -1;
  for (let x = 0; x <= width; x++) {
    const active = pixels[4*x] === 40 && pixels[4*x+1] === 69 && pixels[4*x+2] === 103 && pixels[4*x+3] === 255;
    if (active && start < 0) start = x;
    if (!active && start >= 0) {
      runs.push({ mid: (start + x - 1) / 2, length: x - start });
      start = -1;
    }
  }
  const [bar, stop] = runs.sort((a, b) => b.length - a.length);
  if (!bar || !stop) return null;
  return { bar: bar.mid < width / 2 ? "left" : "right", stop: stop.mid < width / 2 ? "left" : "right" };
};
const painted = canvas => {
  const { width, height } = canvas;
  if (!width || !height) return false;
  return canvas.getContext("2d").getImageData(0, Math.floor(height / 2), width, 1)
    .data.some((value, i) => i % 4 === 3 && value === 255);
};
const mount = (api, config) => {
  const root = document.getElementById("root");
  root.innerHTML = "";
  const box = document.createElement("div");
  if (config.dir) box.dir = config.dir;
  if (config.lang) box.lang = config.lang;
  if (config.cssDirection) box.style.direction = config.cssDirection;
  box.style.width = "480px";
  root.append(box);
  if (api === "element") {
    defineProgress();
    const element = document.createElement("m-progress");
    const attributes = { value: "40", ...(config.attributes ?? {}) };
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    box.append(element);
    return { element, canvas: element.shadowRoot.querySelector("canvas"), box, destroy: () => element.remove() };
  }
  const progress = createProgress(config.factory ?? { value: 40 });
  box.append(progress.element);
  return { element: progress.element, canvas: progress.canvas, box, destroy: () => progress.destroy() };
};

window.progressSides = async (api, config) => {
  const mounted = mount(api, config);
  try {
    const deadline = performance.now() + 2000;
    while (!paintedSides(mounted.canvas) && performance.now() < deadline) await nextFrame();
    return paintedSides(mounted.canvas);
  } finally {
    mounted.destroy();
  }
};

window.circularFrame = async (api, config) => {
  const mounted = mount(api, { ...config, ...(api === "element"
    ? { attributes: { variant: "circular", value: 40 } }
    : { factory: { variant: "circular", value: 40 } }) });
  try {
    const deadline = performance.now() + 2000;
    while (!painted(mounted.canvas) && performance.now() < deadline) await nextFrame();
    return painted(mounted.canvas) ? mounted.canvas.toDataURL() : null;
  } finally {
    mounted.destroy();
  }
};
</script>`;

type Side = "left" | "right";
type Placement = { bar: Side; stop: Side } | null;
type DirectionCase = {
  name: string;
  config: { dir?: string; lang?: string; cssDirection?: string };
  expected: { bar: Side; stop: Side };
};
type Api = "factory" | "element";

declare global {
  interface Window {
    progressSides: (api: Api, config: Record<string, string>) => Promise<Placement>;
    circularFrame: (api: Api, config: Record<string, string>) => Promise<string | null>;
  }
}

const directionCases: DirectionCase[] = [
  { name: "ltr", config: { dir: "ltr" }, expected: { bar: "left", stop: "right" } },
  { name: "rtl Arabic", config: { dir: "rtl", lang: "ar" }, expected: { bar: "right", stop: "left" } },
  { name: "rtl no language", config: { dir: "rtl" }, expected: { bar: "right", stop: "left" } },
  { name: "rtl Hebrew he", config: { dir: "rtl", lang: "he" }, expected: { bar: "left", stop: "right" } },
  { name: "rtl Hebrew he-IL", config: { dir: "rtl", lang: "he-IL" }, expected: { bar: "left", stop: "right" } },
  { name: "ltr Hebrew", config: { dir: "ltr", lang: "he" }, expected: { bar: "left", stop: "right" } },
  { name: "css rtl Hebrew", config: { cssDirection: "rtl", lang: "he" }, expected: { bar: "left", stop: "right" } },
  { name: "css rtl Arabic", config: { cssDirection: "rtl", lang: "ar" }, expected: { bar: "right", stop: "left" } },
];

let ssrMarkup = "";
let server: ReturnType<typeof Bun.serve>;
let renderElement: typeof renderServerElement;

const wrapper = (dir: string, lang: string) =>
  `<div style="margin:16px;width:400px" dir="${dir}" lang="${lang}">${renderElement("m-progress", { value: 40 }, "", { styles: "inline" })}</div>`;
const waveWrapper = (dir: string, lang: string) =>
  `<div style="margin:16px;width:400px" dir="${dir}" lang="${lang}">${renderElement("m-progress", { value: 40, shape: "wavy" }, "", { styles: "inline" })}</div>`;

const firstFrame = (page: Page, wave: boolean) =>
  page.evaluate((wavy: boolean) => {
    const host = document.querySelector("m-progress")!;
    const root = host.shadowRoot!.querySelector<HTMLElement>("[data-mtrl-first-frame]")!;
    const rr = root.getBoundingClientRect();
    if (wavy) {
      const bar = host.shadowRoot!.querySelector<HTMLElement>("[data-mtrl-first-frame-wave]")!;
      const r = bar.getBoundingClientRect();
      const style = getComputedStyle(bar);
      const mask = style.webkitMaskImage && style.webkitMaskImage !== "none" ? style.webkitMaskImage : style.maskImage;
      return { left: r.left - rr.left, right: rr.right - r.right, width: rr.width, mask, direction: getComputedStyle(root).direction };
    }
    const bar = [...host.shadowRoot!.querySelectorAll<HTMLElement>("[data-mtrl-first-frame] div")]
      .find(div => (div.getAttribute("style") ?? "").includes("sys-color-primary"))!;
    const r = bar!.getBoundingClientRect();
    return { left: r.left - rr.left, right: rr.right - r.right, width: rr.width, mask: "", direction: getComputedStyle(root).direction };
  }, wave);

engines("chromium", "webkit");

test.beforeAll(async () => {
  ({ renderElement } = await import(resolve("dist/ssr/index.js")) as { renderElement: typeof renderServerElement });
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/") return new Response(fixture, { headers: { "content-type": "text/html" } });
      if (path === "/ssr") {
        return new Response(
          `<!doctype html><meta charset="utf-8"><title>Progress first frame</title><body>${ssrMarkup}</body>`,
          { headers: { "content-type": "text/html" } },
        );
      }
      if (path.startsWith("/dist/")) {
        const file = Bun.file(new URL(`..${path}`, import.meta.url));
        if (await file.exists()) return new Response(file);
      }
      return new Response("Not found", { status: 404 });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

test("progress hebrew rtl", async ({ launchBrowser, browserName }) => {
  const failures: string[] = [];
  const check = (name: string, assertion: () => void) => {
    try {
      assertion();
      console.log(`${name} passed`);
    } catch (error) {
      failures.push(`${name}: ${error}`);
    }
  };

  const browser = await launchBrowser();
  try {
    for (const api of ["factory", "element"] as const) {
      const page = await browser.newPage({ reducedMotion: "reduce", deviceScaleFactor: 1 });
      try {
        await page.goto(server.url.href);
        await page.waitForFunction(() => typeof window.progressSides === "function");
        for (const { name, config, expected } of directionCases) {
          const sides = await page.evaluate(([a, c]) => window.progressSides(a as Api, c as Record<string, string>), [api, config] as const);
          check(`${browserName} ${api} linear ${name}`, () => assert.deepEqual(sides, expected, `${name}: got ${JSON.stringify(sides)}`));
        }
        const frames = await page.evaluate(async (a) => {
          const api = a as Api;
          return {
            ltr: await window.circularFrame(api, { dir: "ltr" }),
            arabic: await window.circularFrame(api, { dir: "rtl", lang: "ar" }),
            hebrew: await window.circularFrame(api, { dir: "rtl", lang: "he" }),
          };
        }, api);
        check(`${browserName} ${api} circular unchanged across directions`, () => {
          assert(frames.ltr !== null, "circular did not paint");
          assert.equal(frames.arabic, frames.ltr);
          assert.equal(frames.hebrew, frames.ltr);
        });
      } finally {
        await page.close();
      }
    }

    const page = await browser.newPage({ viewport: { width: 500, height: 400 } });
    try {
      // Server first frame: Hebrew keeps the LTR geometry and wave tile; Arabic keeps the mirrored ones.
      const read = async (markup: string, wave: boolean) => {
        ssrMarkup = markup;
        await page.goto(`${server.url.href}ssr`);
        return firstFrame(page, wave);
      };
      const flatLtr = await read(wrapper("ltr", "en"), false);
      const flatArabic = await read(wrapper("rtl", "ar"), false);
      const flatHebrew = await read(wrapper("rtl", "he"), false);
      const flatHebrewLocale = await read(wrapper("rtl", "he-IL"), false);
      const waveLtr = await read(waveWrapper("ltr", "en"), true);
      const waveArabic = await read(waveWrapper("rtl", "ar"), true);
      const waveHebrew = await read(waveWrapper("rtl", "he"), true);
      const tag = browserName;
      check(`${tag} first frame linear ltr starts left`, () => assert(flatLtr.left < 12, JSON.stringify(flatLtr)));
      check(`${tag} first frame linear Arabic rtl starts right`, () => assert(flatArabic.right < 12 && flatArabic.left > flatArabic.width / 2, JSON.stringify(flatArabic)));
      check(`${tag} first frame linear Hebrew he starts left`, () => assert(flatHebrew.left < 12 && flatHebrew.right > flatHebrew.width / 2, JSON.stringify(flatHebrew)));
      check(`${tag} first frame linear Hebrew he-IL starts left`, () => assert(flatHebrewLocale.left < 12 && flatHebrewLocale.right > flatHebrewLocale.width / 2, JSON.stringify(flatHebrewLocale)));
      check(`${tag} first frame wave ltr starts left`, () => assert(waveLtr.left < 12, JSON.stringify({ ...waveLtr, mask: waveLtr.mask.slice(0, 32) })));
      check(`${tag} first frame wave Arabic rtl starts right`, () => assert(waveArabic.right < 12 && waveArabic.left > waveArabic.width / 2, JSON.stringify({ ...waveArabic, mask: waveArabic.mask.slice(0, 32) })));
      check(`${tag} first frame wave Hebrew starts left`, () => assert(waveHebrew.left < 12 && waveHebrew.right > waveHebrew.width / 2, JSON.stringify({ ...waveHebrew, mask: waveHebrew.mask.slice(0, 32) })));
      check(`${tag} first frame wave Hebrew keeps the ltr wave tile`, () => {
        assert(waveHebrew.mask.includes("data:image/svg+xml"), "no mask image resolved");
        assert.equal(waveHebrew.mask, waveLtr.mask);
        assert.notEqual(waveArabic.mask, waveLtr.mask);
      });
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
  }

  if (failures.length > 0) {
    throw new Error(`progress-hebrew-rtl: ${failures.length} case(s) failed:\n${failures.map(f => `  - ${f}`).join("\n")}`);
  }
  console.log("progress-hebrew-rtl: linear progress keeps LTR in Hebrew and follows the direction otherwise; circular unchanged (chromium + webkit)");
});
