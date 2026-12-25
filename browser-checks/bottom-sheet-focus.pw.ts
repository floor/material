/**
 * The bottom sheet's keyboard focus ring sits outside the edge.
 *
 * M3's bottom sheet token table gives the focus indicator a 3 dp thickness and
 * a 2 dp outer offset (md.comp.sheet.bottom.focus.indicator.{thickness,
 * outline.offset}); the site reads 2026-12-07,
 * https://m3.material.io/components/bottom-sheets/specs. Before the fix the
 * sheet drew the ring 3 px inside its edge (outline-offset: -3px), so this
 * check fails there: the focused handle's outline-offset must be 2px.
 *
 *   bun run scripts/check-bottom-sheet-focus.ts
 *
 * Converted from that script: one test per engine. Its
 * `--skip-missing-webkit` flag is on no package.json line, so the spec runs
 * the bare command, where a WebKit that does not start fails the run.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as sass from "sass";

import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";

let css: string;
let scratch: string;
let factorySource: string;

test.beforeAll(async () => {
  css = sass.compileString(
    directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
    sassOptions(),
  ).css;

  scratch = mkdtempSync(join(tmpdir(), "bottom-sheet-focus-"));
  const bundle = await Bun.build({
    entrypoints: ["src/components/bottom-sheet/index.ts"],
    target: "browser",
    outdir: join(scratch, "factory"),
  });
  assert(bundle.success, String(bundle.logs));
  const factory = bundle.outputs[0];
  assert(factory, "the sheet bundle was not emitted");
  factorySource = `data:text/javascript;base64,${Buffer.from(await factory.text()).toString("base64")}`;
});

test.afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

type Ring = { width: string; style: string; colour: string; offset: string; visible: boolean };

async function run(page: Page, engine: string): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent("<!doctype html><html data-theme=\"baseline\"><body></body></html>");
  await page.addStyleTag({ content: css });
  await page.evaluate(async (source) => {
    const module = await import(source) as { createBottomSheet: (config?: Record<string, unknown>) => { open: () => void } };
    const sheet = module.createBottomSheet({ variant: "modal", title: "Options", content: "<p>Notes</p>" });
    sheet.open();
  }, factorySource);
  await page.waitForSelector(".mtrl-bottom-sheet__handle", { state: "attached" });
  // The ring is :focus-visible, so reach the handle with the keyboard.
  let focused = false;
  for (let attempt = 0; attempt < 12 && !focused; attempt += 1) {
    await page.keyboard.press(attempt % 2 === 0 ? "Tab" : "Shift+Tab");
    focused = await page.evaluate(() => {
      const handle = document.querySelector(".mtrl-bottom-sheet__handle");
      return !!handle && document.activeElement === handle && handle.matches(":focus-visible");
    });
  }
  assert(focused, `${engine}: the handle did not take keyboard focus`);
  const ring = await page.evaluate((): Ring => {
    const handle = document.querySelector(".mtrl-bottom-sheet__handle")!;
    const style = getComputedStyle(handle);
    return {
      width: style.outlineWidth,
      style: style.outlineStyle,
      colour: style.outlineColor,
      offset: style.outlineOffset,
      visible: handle.matches(":focus-visible"),
    };
  });
  assert.equal(ring.visible, true, `${engine}: the handle is not focus-visible`);
  assert.equal(ring.width, "3px", `${engine}: the ring width is ${ring.width}, not 3px`);
  assert.equal(ring.style, "solid", `${engine}: the ring style is ${ring.style}, not solid`);
  assert.equal(ring.colour, "rgb(98, 91, 113)", `${engine}: the ring colour is ${ring.colour}, not the baseline Secondary`);
  assert.equal(ring.offset, "2px", `${engine}: the ring offset is ${ring.offset}, not the 2px outer offset`);
  assert.deepEqual(errors, [], `${engine}: the page reported ${errors.join("; ")}`);
  console.log(`${engine}: handle ring ${ring.width} ${ring.style} ${ring.colour} at ${ring.offset}`);
}

// The script ran Chromium, then WebKit, each with this viewport and scale.
engines("chromium", "webkit");

test("bottom sheet focus ring", async ({ launch, browserName }) => {
  if (browserName === "chromium") {
    const chromium = await launch({
      viewport: { width: 800, height: 640 }, deviceScaleFactor: 1,
    }) as BrowserContext;
    const chromiumBrowser = chromium.browser();
    assert(chromiumBrowser, "Chromium did not start");
    const chromiumPage = await chromium.newPage();
    try {
      await run(chromiumPage, "chromium");
    } finally {
      await chromiumPage.close();
    }
  }
  if (browserName === "webkit") {
    const browser = await launch() as Browser;
    const page = await browser.newPage({ viewport: { width: 800, height: 640 }, deviceScaleFactor: 1 });
    try {
      await run(page, "webkit");
    } finally {
      await page.close();
    }
  }

  console.log("Bottom sheet focus ring check passed.");
});
