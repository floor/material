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
const sheets = {
  carousel: css,
  ripple: compileString('@use "utilities/ripple";', { loadPaths: [resolve("src/styles")], style: "compressed" }).css,
};
const bundle = await Bun.build({
  entrypoints: ["repeat.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "carousel-repeat",
    setup(plugin) {
      plugin.onResolve({ filter: /^repeat\.ts$/ }, () => ({ path: resolve("repeat.ts") }));
      plugin.onLoad({ filter: /\/repeat\.ts$/ }, () => ({
        contents: `
          import { createCarousel } from "./src/components/carousel";
          import { defineCarousel } from "./src/elements/carousel";
          import { registerStyles } from "./src/elements/styles";
          registerStyles(${JSON.stringify(sheets)});
          defineCarousel();
          const el = document.querySelector("m-carousel");
          if (el) window.carousel = { getValue: () => el.index };
          else {
            const carousel = createCarousel({
              variant: "multi-browse", snap: true,
              slides: Array.from({ length: 30 }, (_, i) => ({ label: "Slide " + i })),
            });
            document.body.appendChild(carousel.element);
            window.carousel = carousel;
          }
          window.hits = [];
          document.addEventListener("pointerdown", e => {
            window.hits.push(Number(e.composedPath()[0].closest(".mtrl-carousel__item")?.dataset.index ?? -1));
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
    for (const element of [false, true]) {
      const page = await context.newPage();
      await page.clock.install();
      const markup = element ? '<m-carousel variant="multi-browse" snap style="display:block;width:100%;height:100%">' +
        '<m-carousel-item label="Slide"></m-carousel-item>'.repeat(30) + '</m-carousel>' : "";
      await page.setContent(`<!doctype html><style>${css}body{width:1050px;height:250px;margin:0}</style><body>${markup}</body>`);
      await page.addScriptTag({ content: js });
      await page.waitForSelector(".mtrl-carousel__item", { timeout: 3500 });
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
      for (let i = 0; i < 3; i++) {
        if (i) await page.clock.runFor(120);
        const { x, y } = await page.evaluate(() => {
          const root = document.querySelector("m-carousel")?.shadowRoot ?? document;
          const box = root.querySelector(".mtrl-carousel__scroller")!.getBoundingClientRect();
          const y = box.top + box.height / 2;
          for (let x = box.right - 20; x > box.left; x -= 4) {
            if (root.elementFromPoint(x, y)?.closest(".mtrl-carousel__item")) return { x, y };
          }
          throw new Error("no visible slide");
        });
        await page.mouse.click(x, y);
      }
      await page.clock.runFor(1200);
      const result = await page.evaluate(() => {
        const fixture = window as unknown as { carousel: { getValue(): number }; framesSeen: number[]; hits: number[] };
        const root = document.querySelector("m-carousel")?.shadowRoot ?? document;
        return { hits: fixture.hits, value: fixture.carousel.getValue(), focus: root.activeElement?.closest<HTMLElement>(".mtrl-carousel__item")?.dataset.index,
          positions: fixture.framesSeen.map(p => Math.round(p * 100) / 100) };
      });
      const { hits } = result;
      console.log(name, element ? "element" : "factory", JSON.stringify(result));
      const advances = hits.length === 3 && hits.every((index, i) => index > (hits[i - 1] ?? 0));
      const forward = result.positions.length > 3 && result.positions.every((px, i, all) => px >= (all[i - 1] ?? 0));
      if (!advances || !forward || result.value !== hits[2] || Number(result.focus) !== hits[2]) failed = true;
      // Between the last visible slide and the edge, a second press can
      // hit padding. The first click's target must remain selected.
      const strip = await page.locator(".mtrl-carousel__scroller").boundingBox();
      assert.ok(strip);
      const y = strip.y + strip.height / 2;
      await page.mouse.click(strip.x + strip.width - 30, y);
      await page.clock.runFor(80);
      await page.mouse.click(strip.x + strip.width - 4, y);
      await page.clock.runFor(1200);
      const edge = await page.evaluate(() => {
        const fixture = window as unknown as { carousel: { getValue(): number }; hits: number[] };
        return { hits: fixture.hits.slice(-2), value: fixture.carousel.getValue() };
      });
      console.log(name, "slide then padding", edge);
      if (edge.hits[0]! <= hits[2]! || edge.hits[1] !== -1 || edge.value !== edge.hits[0]) failed = true;
      await page.close();
    }
  } finally {
    await context.close();
    await browser?.close();
  }
}
assert(!failed, "the last clicked slide should be selected and focused");
