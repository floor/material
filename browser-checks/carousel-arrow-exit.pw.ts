/** Measure where trusted arrow keys move focus in horizontal and vertical carousels. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { BrowserContext, Page } from "./fixtures";
import { compileString } from "sass";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
}).css;
let theme: string;
let sheets: { carousel: string; ripple: string };
const entry = "carousel-arrow-exit-entry.ts";
let client: string;
test.beforeAll(async () => {
theme = compile("themes/baseline");
sheets = {
  carousel: compile("components/carousel"),
  ripple: compile("utilities/ripple"),
};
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
client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

const horizontal = ["multi-browse", "uncontained", "hero", "hero-center"] as const;
const slide = (index: number) => `.mtrl-carousel__item[data-index="${index}"]`;
const failures: string[] = [];

const mount = async (page: Page, variant: string, dir: "ltr" | "rtl") => {
  await page.setContent(`<!doctype html><html lang="en" dir="${dir}" data-theme="baseline">
    <meta charset="utf-8">
    <button id="before">Before</button>
    <button class="spacer" style="visibility: hidden">Hidden before</button>
    <button class="spacer" style="display: none">Gone before</button>
    <button class="spacer" tabindex="-1">Untabbable before</button>
    <button class="spacer" inert>Inert before</button>
    <button disabled>Unavailable before</button>
    <m-carousel aria-label="Places to explore" variant="${variant}" style="width: 760px; height: 240px">
      <m-carousel-item label="First place"></m-carousel-item>
      <m-carousel-item label="Second place"></m-carousel-item>
      <m-carousel-item label="Third place"></m-carousel-item>
    </m-carousel>
    <button disabled>Unavailable after</button>
    <button class="spacer" inert>Inert after</button>
    <button class="spacer" tabindex="-1">Untabbable after</button>
    <button class="spacer" style="display: none">Gone after</button>
    <button class="spacer" style="visibility: hidden">Hidden after</button>
    <button id="after">Show all</button>
  </html>`);
  await page.addStyleTag({ content: theme });
  await page.addScriptTag({ content: client });
  await page.locator(slide(0)).waitFor();
};

const focused = (page: Page) => page.evaluate(() => {
  let active = document.activeElement as HTMLElement | null;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement as HTMLElement;
  return active?.dataset.index !== undefined
    ? `item ${active.dataset.index}`
    : active?.id || active?.localName || "none";
});

/** A control inside the first slide that uses Up and Down itself. */
const addControls = (page: Page) => page.evaluate(() => {
  const host = document.querySelector("m-carousel")!;
  const item = host.shadowRoot!.querySelector('.mtrl-carousel__item[data-index="0"]')!;
  const select = document.createElement("select");
  select.id = "genre";
  select.innerHTML = "<option>One</option><option>Two</option>";
  const range = document.createElement("input");
  range.id = "depth";
  range.type = "range";
  range.min = "0";
  range.max = "10";
  item.append(select, range);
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
          await addControls(page);
          await page.locator("#genre").focus();
          await checkKey(page, label, "ArrowUp", "genre");
          await checkKey(page, label, "ArrowDown", "genre");
          await page.locator("#depth").focus();
          await checkKey(page, label, "ArrowUp", "depth");
          await checkKey(page, label, "ArrowDown", "depth");
        }
        assert.deepEqual(pageErrors, [], label);
      } finally { await page.close(); }
    }
  }
};

const options = { viewport: { width: 900, height: 600 }, reducedMotion: "reduce" } as const;
test("carousel arrow exit", async ({ launch, browserName }) => {
const browser = await launch(browserName === "chromium" ? options : undefined);
if (browserName === "chromium") await check(browser as BrowserContext, browserName);
else await check(await (browser as import("./fixtures").Browser).newContext(options), browserName);

assert.equal(failures.length, 0, `Carousel arrow focus failures:\n${failures.join("\n")}`);
console.log("Carousel arrow focus check passed in Chromium, Firefox, and WebKit.");
});
