#!/usr/bin/env bun
/** Measure where trusted arrow keys move focus in horizontal and vertical carousels. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit, type BrowserContext, type Page } from "playwright";
import { compileString } from "sass";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
}).css;
const theme = compile("themes/baseline");
const sheets = {
  carousel: compile("components/carousel"),
  ripple: compile("utilities/ripple"),
};
const entry = "carousel-arrow-exit-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "carousel-arrow-exit-fixture",
    setup(build) {
      build.onResolve({ filter: /^carousel-arrow-exit-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      build.onLoad({ filter: /carousel-arrow-exit-entry\.ts$/ }, () => ({
        contents: `
          import { defineCarousel } from "./src/elements/carousel";
          import { registerStyles } from "./src/elements/styles";
          registerStyles(${JSON.stringify(sheets)});
          defineCarousel();
        `,
        loader: "ts",
      }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
const client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

const horizontal = ["multi-browse", "uncontained", "hero", "hero-center"] as const;
const slide = (index: number) => `.mtrl-carousel__item[data-index="${index}"]`;
const failures: string[] = [];

const mount = async (page: Page, variant: string, dir: "ltr" | "rtl") => {
  await page.setContent(`<!doctype html><html lang="en" dir="${dir}" data-theme="baseline">
    <meta charset="utf-8">
    <button id="before">Before</button>
    <button disabled>Unavailable before</button>
    <m-carousel aria-label="Places to explore" variant="${variant}" style="width: 760px; height: 240px">
      <m-carousel-item label="First place"></m-carousel-item>
      <m-carousel-item label="Second place"></m-carousel-item>
      <m-carousel-item label="Third place"></m-carousel-item>
    </m-carousel>
    <button disabled>Unavailable after</button>
    <button id="after">Show all</button>
  </html>`);
  await page.addStyleTag({ content: theme });
  await page.addScriptTag({ content: client });
  await page.locator(slide(0)).waitFor();
};

const focused = (page: Page) => page.evaluate(() => {
  const active = document.activeElement;
  const item = active?.shadowRoot?.activeElement as HTMLElement | null | undefined;
  return item?.dataset.index !== undefined
    ? `item ${item.dataset.index}`
    : active?.id || active?.localName || "none";
});

const checkKey = async (page: Page, label: string, key: string, expected: string) => {
  await page.keyboard.press(key);
  const actual = await focused(page);
  if (actual !== expected) failures.push(`${label} ${key}: expected ${expected}, focused ${actual}`);
};

const check = async (context: BrowserContext, engine: string) => {
  for (const variant of [...horizontal, "full-screen"] as const) {
    for (const dir of ["ltr", "rtl"] as const) {
      const label = `${engine} ${variant} ${dir}`;
      const page = await context.newPage();
      const pageErrors: Error[] = [];
      page.on("pageerror", error => pageErrors.push(error));
      try {
        page.setDefaultTimeout(5000);
        await mount(page, variant, dir);
        await page.locator(slide(0)).focus();
        assert.equal(await focused(page), "item 0", `${label} starts on the first item`);
        if (variant === "full-screen") {
          await checkKey(page, label, "ArrowDown", "item 1");
          await checkKey(page, label, "ArrowUp", "item 0");
        } else {
          await checkKey(page, label, "ArrowUp", "before");
          await page.locator(slide(0)).focus();
          await checkKey(page, label, "ArrowDown", "after");
        }
        assert.deepEqual(pageErrors, [], label);
      } finally { await page.close(); }
    }
  }
};

const options = { viewport: { width: 900, height: 600 }, reducedMotion: "reduce" } as const;
const chromium = await launchChromium({ ...options, headless: true });
try { await check(chromium, "chromium"); }
finally { await chromium.close(); }
for (const [engine, launcher] of Object.entries({ firefox, webkit })) {
  const browser = await launcher.launch({ headless: true });
  try { await check(await browser.newContext(options), engine); }
  finally { await browser.close(); }
}

assert.equal(failures.length, 0, `Carousel arrow focus failures:\n${failures.join("\n")}`);
console.log("Carousel arrow focus check passed in Chromium, Firefox, and WebKit.");
