#!/usr/bin/env bun
// A second click while scrolling to an item must pick the next item under
// the pointer without settling on an intervening stop.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit } from "playwright";
import { compileString } from "sass";
import { launchChromium } from "./browser-profile";

const css = compileString('@use "themes/baseline"; @use "base/reset"; @use "components/carousel";', {
  loadPaths: [resolve("src/styles")], style: "compressed",
}).css;
const bundle = await Bun.build({
  entrypoints: ["repeat.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "carousel-repeat",
    setup(plugin) {
      plugin.onResolve({ filter: /^repeat\.ts$/ }, () => ({ path: resolve("repeat.ts") }));
      plugin.onLoad({ filter: /\/repeat\.ts$/ }, () => ({
        contents: `
          import { createCarousel } from "./src/components/carousel";
          const carousel = createCarousel({
            variant: "multi-browse", snap: true,
            slides: Array.from({ length: 30 }, (_, i) => ({ label: "Slide " + i })),
          });
          document.body.appendChild(carousel.element);
          window.carousel = carousel;
          window.hits = [];
          document.addEventListener("pointerdown", e => {
            window.hits.push(Number(e.target.closest(".mtrl-carousel__item")?.dataset.index));
          }, true);
        `, loader: "ts",
      }));
      plugin.onLoad({ filter: /carousel\/engine\/windowed\.ts$/ }, async ({ path }) => ({
        contents: (await Bun.file(path).text()).replace("const changed = slides.draw(",
          "(window.framesSeen ??= []).push(core.position()); const changed = slides.draw("),
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();
let failed = false;
for (const name of ["chromium", "webkit"]) {
  const browser = name === "webkit" ? await webkit.launch() : undefined;
  const context = browser ? await browser.newContext() : await launchChromium();
  try {
    const page = await context.newPage();
    await page.setContent(`<!doctype html><style>${css}body{width:1050px;height:250px;margin:0}</style><body></body>`);
    await page.addScriptTag({ content: js });
    await page.waitForSelector(".mtrl-carousel__item", { timeout: 3500 });
    for (let i = 0; i < 3; i++) {
      if (i) await page.waitForTimeout(120);
      const { x, y } = await page.evaluate(() => {
        const box = document.querySelector(".mtrl-carousel__scroller")!.getBoundingClientRect();
        const y = box.top + box.height / 2;
        for (let x = box.right - 20; x > box.left; x -= 4) {
          if (document.elementFromPoint(x, y)?.closest(".mtrl-carousel__item")) return { x, y };
        }
        throw new Error("no visible slide");
      });
      await page.mouse.click(x, y);
    }
    await page.waitForTimeout(1200);
    const result = await page.evaluate(() => {
      const fixture = window as unknown as { carousel: { getValue(): number }; framesSeen: number[]; hits: number[] };
      return { hits: fixture.hits, value: fixture.carousel.getValue(), focus: document.activeElement?.closest<HTMLElement>(".mtrl-carousel__item")?.dataset.index,
        positions: fixture.framesSeen.map(p => Math.round(p * 100) / 100) };
    });
    const { hits } = result;
    console.log(name, JSON.stringify(result));
    const advances = hits.length === 3 && hits.every((index, i) => index > (hits[i - 1] ?? 0));
    const forward = result.positions.length > 3 && result.positions.every((px, i, all) => px >= (all[i - 1] ?? 0));
    if (!advances || !forward || result.value !== hits[2] || Number(result.focus) !== hits[2]) failed = true;
  } finally {
    await context.close();
    await browser?.close();
  }
}
assert(!failed, "the last clicked slide should be selected and focused");
