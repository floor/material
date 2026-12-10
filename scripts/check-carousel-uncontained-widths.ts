#!/usr/bin/env bun
/**
 * Uncontained multi-aspect carousel: each item keeps the width it is given.
 *
 * Specs read 2026-12-10: https://m3.material.io/components/carousel/specs
 * Uncontained multi-aspect ratio — leading padding 16dp, 8dp between items,
 * 8dp above and below, items of various widths. The mixed widths are
 * 240, 120, 360 and 180. A 1000px host shows every item. A 480px host is
 * where snap, loop and the keyboard move between those widths.
 *
 * The factory, the element and server rendering all take the width. Snap,
 * loop and the keyboard use those widths. The server case takes direction
 * from CSS (`direction: rtl` on the host) and sets no dir attribute.
 *
 * The whole check runs in Chromium, Firefox and WebKit; a failure names the
 * engine it came from.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileString } from "sass";
import { firefox, webkit, type Browser, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";
import { renderElement } from "../src/ssr/render-element";
import { carouselItemDeclaration } from "../src/elements/carousel";
import { registerStyles } from "../src/elements/styles";

const root = resolve(import.meta.dir, "..");
const widths = [240, 120, 360, 180];
const wideHost = 1000;
const narrowHost = 480;
const lead = 16;
const gap = 8;
const block = 8;

const compile = (source: string): string => compileString(source, {
  loadPaths: [resolve(root, "src/styles")], style: "compressed",
}).css;
const theme = compile('@use "themes/baseline"; @use "base/reset";');
const sheets = {
  carousel: compile('@use "components/carousel";'),
  ripple: compile('@use "utilities/ripple";'),
};
registerStyles(sheets);
const entry = "carousel-uncontained-widths-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry], target: "browser", format: "iife",
  plugins: [{
    name: "carousel-uncontained-widths",
    setup(plugin) {
      plugin.onResolve({ filter: /^carousel-uncontained-widths-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      plugin.onLoad({ filter: /carousel-uncontained-widths-entry\.ts$/ }, () => ({
        contents: `
          import { createCarousel } from "./src/components/carousel";
          import { defineCarousel } from "./src/elements/carousel";
          import { registerStyles } from "./src/elements/styles";
          registerStyles(${JSON.stringify(sheets)});
          Object.assign(window, { createCarousel, defineCarousel });
        `,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const children = widths.map((width, index) =>
  `<m-carousel-item label="Slide ${index + 1}" item-width="${width}"></m-carousel-item>`).join("");

type Reading = { index: number; start: number; width: number; top: number };

const check = async (engine: string, browser: Browser | BrowserContext): Promise<void> => {
  const page = await browser.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
  const read = () => page.evaluate(async () => {
    const host = document.querySelector<HTMLElement>("#host")!;
    const carousel = host.querySelector("m-carousel") ?? host.querySelector(".mtrl-carousel");
    const rootNode = carousel?.shadowRoot ?? host;
    const scroller = rootNode.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
    const shell = rootNode.querySelector<HTMLElement>(".mtrl-carousel") ?? host;
    const bounds = scroller.getBoundingClientRect();
    const shellBox = shell.getBoundingClientRect();
    const rtl = getComputedStyle(scroller).direction === "rtl";
    const rows = Array.from(scroller.querySelectorAll<HTMLElement>(".mtrl-carousel__item"), (element) => {
      const box = element.getBoundingClientRect();
      const start = rtl ? bounds.right - box.right : box.left - bounds.left;
      return { index: Number(element.dataset.index), start, width: box.width, top: box.top - shellBox.top };
    });
    const selected = (host.querySelector("m-carousel") as { index?: number } | null)?.index
      ?? (window as unknown as { carousel?: { getCurrentSlide: () => number } }).carousel?.getCurrentSlide();
    return {
      rows,
      rtl,
      selected,
      dir: [document.documentElement.getAttribute("dir"), document.body.getAttribute("dir"), host.getAttribute("dir")],
    };
  });

  const settle = async (index: number): Promise<Reading[]> => {
    let previous = "";
    let equal = 0;
    const started = Date.now();
    let rows: Reading[] = [];
    while (Date.now() - started < 4000) {
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      const sample = await read();
      rows = sample.rows;
      const item = rows.find((row) => row.index === index);
      const text = JSON.stringify(sample);
      equal = text === previous && item ? equal + 1 : 0;
      previous = text;
      if (equal >= 4) return rows;
    }
    throw new Error(`carousel did not settle on item ${index}: ${previous}`);
  };

  const near = (actual: number, expected: number, label: string) => {
    assert.ok(Math.abs(actual - expected) <= 1, `${label}: ${actual}px, expected ${expected}px`);
  };

  const expectWidths = (rows: Reading[], label: string) => {
    for (let index = 0; index < widths.length; index++) {
      const row = rows.find((item) => item.index === index);
      assert.ok(row, `${label}: item ${index} is not mounted (${JSON.stringify(rows)})`);
      near(row.width, widths[index]!, `${label}: item ${index} width`);
    }
    const first = rows.find((item) => item.index === 0)!;
    const second = rows.find((item) => item.index === 1)!;
    near(first.start, lead, `${label}: leading padding`);
    near(second.start - (first.start + first.width), gap, `${label}: gap`);
    near(first.top, block, `${label}: block padding`);
  };

  const mountFactory = async (hostWidth: number, snap: boolean, loop: boolean) => {
    await page.setContent(`<!doctype html><body style="margin:0"><div id="host" style="width:${hostWidth}px;height:240px"></div></body>`);
    await page.addStyleTag({ content: theme + sheets.ripple + sheets.carousel });
    await page.addScriptTag({ content: js });
    await page.evaluate(({ widths: itemWidths, hostWidth: width, snap: snaps, loop: loops }) => {
      const win = window as unknown as {
        createCarousel: (config: unknown) => { element: HTMLElement; getCurrentSlide: () => number; next: () => void; goTo: (index: number) => void };
        carousel: { element: HTMLElement; getCurrentSlide: () => number; next: () => void; goTo: (index: number) => void };
      };
      win.carousel = win.createCarousel({
        variant: "uncontained",
        snap: snaps,
        loop: loops,
        slides: itemWidths.map((itemWidth, index) => ({ title: `Slide ${index + 1}`, itemWidth })),
      });
      const host = document.querySelector<HTMLElement>("#host")!;
      host.style.width = `${width}px`;
      host.append(win.carousel.element);
    }, { widths, hostWidth, snap, loop });
  };

  // Factory at 1000px: every requested width, the 16/8/8 spacing.
  await mountFactory(wideHost, false, false);
  expectWidths(await settle(0), "factory");

  // Snap, loop and the keyboard on a host those widths can move inside.
  await mountFactory(narrowHost, true, true);
  const resting = await settle(0);
  const first = resting.find((row) => row.index === 0);
  assert.ok(first, "factory snap: item 0 is not mounted");
  near(first.width, widths[0]!, "factory snap: item 0 width");
  near(first.start, lead, "factory snap: leading padding");
  await page.locator('.mtrl-carousel__item[data-index="0"]').focus();
  await page.keyboard.press("ArrowRight");
  const afterKey = await settle(1);
  const keyed = afterKey.find((row) => row.index === 1);
  assert.ok(keyed, "factory keyboard: item 1 is not mounted");
  near(keyed.width, widths[1]!, "factory keyboard: item 1 width");
  near(keyed.start, lead, "factory keyboard: second item leading");
  await page.evaluate(() => {
    const carousel = (window as unknown as { carousel: { goTo: (index: number) => void; next: () => void } }).carousel;
    carousel.goTo(3);
    carousel.next();
  });
  const looped = await read();
  assert.equal(looped.selected, 0, `factory loop: next from the last item landed on ${looped.selected}`);

  // Element.
  await page.setContent(`<!doctype html><body style="margin:0"><div id="host" style="width:${wideHost}px;height:240px"><m-carousel variant="uncontained" snap aria-label="Slides" style="width:${wideHost}px;height:240px">${children}</m-carousel></div></body>`);
  await page.addStyleTag({ content: theme + sheets.ripple + sheets.carousel });
  await page.addScriptTag({ content: js });
  await page.evaluate(() => {
    const win = window as unknown as { defineCarousel: () => void };
    win.defineCarousel();
  });
  expectWidths(await settle(0), "element");

  // Server rendering. Direction comes from CSS. Nothing sets dir.
  const markup = renderElement("m-carousel", {
    variant: "uncontained", snap: true, "aria-label": "Slides", style: `width:${wideHost}px;height:240px`,
  }, children);
  assert.equal(markup.includes(" dir="), false, "server markup sets a dir attribute");
  await page.setContent(`<!doctype html><body style="margin:0"><div id="host" style="width:${wideHost}px;height:240px;direction:rtl">${markup}</div></body>`);
  await page.addStyleTag({ content: theme + sheets.ripple + sheets.carousel });
  await page.addScriptTag({ content: js });
  await page.evaluate(() => {
    const win = window as unknown as { defineCarousel: () => void };
    if (document.documentElement.hasAttribute("dir") || document.body.hasAttribute("dir")) {
      throw new Error("the document carries a dir attribute");
    }
    win.defineCarousel();
  });
  const server = await read();
  assert.equal(server.rtl, true, "computed direction is not rtl");
  assert.deepEqual(server.dir, [null, null, null], `dir attributes: ${server.dir.join(",")}`);
  expectWidths(await settle(0), "ssr rtl");

  for (const file of ["src/react/carousel-item.ts", "src/vue/carousel-item.ts", "src/solid/carousel-item.ts"]) {
    assert.ok(readFileSync(resolve(root, file), "utf8").includes("carouselItemDeclaration"), `${file} does not use the item declaration`);
  }
  assert.equal(carouselItemDeclaration.attributes["item-width"]?.type, "number");
  } finally {
    await browser.close();
  }
};

const engines = [
  { name: "chromium", open: () => launchChromium({ headless: true }) },
  { name: "firefox", open: () => firefox.launch({ headless: true }) },
  { name: "webkit", open: () => webkit.launch({ headless: true }) },
] as const;
for (const engine of engines) {
  const browser = await engine.open();
  try {
    await check(engine.name, browser);
  } catch (error) {
    throw new Error(`${engine.name}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  console.log(`Uncontained carousel widths check passed (${engine.name}).`);
}
