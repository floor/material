/**
 * The navigation drawer's keyboard focus ring sits inside the item.
 *
 * M3's navigation drawer token table gives the focus indicator a 3 dp
 * thickness and a -3 dp inner offset
 * (md.comp.navigation-drawer.focus.indicator.{thickness, outline.offset});
 * the site reads 2026-12-07,
 * https://m3.material.io/components/navigation-drawer/specs. Before the fix
 * the item drew the ring 2 px outside its edge, so this check fails there:
 * the focused item's outline-offset must be -3px.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as sass from "sass";

import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";

type Ring = { width: string; style: string; colour: string; offset: string; visible: boolean };

let css: string;
let factorySource: string;

async function run(page: Page, engine: string): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent("<!doctype html><html data-theme=\"baseline\"><body></body></html>");
  await page.addStyleTag({ content: css });
  await page.evaluate(async (source) => {
    const module = await import(source) as {
      createDrawer: (config?: Record<string, unknown>) => { element: HTMLElement };
    };
    const icon = "<svg viewBox=\"0 0 24 24\"><path d=\"M4 4h16v16H4z\"/></svg>";
    const drawer = module.createDrawer({
      variant: "modal", open: true, headline: "Navigation",
      items: [{ id: "home", label: "Home", icon, active: true }, { id: "trips", label: "Trips", icon }],
    });
    document.body.append(drawer.element);
  }, factorySource);
  const item = ".mtrl-drawer__item[data-id=\"home\"]";
  await page.waitForSelector(item, { state: "attached" });
  let focused = false;
  for (let attempt = 0; attempt < 12 && !focused; attempt += 1) {
    await page.keyboard.press(attempt % 2 === 0 ? "Tab" : "Shift+Tab");
    focused = await page.evaluate((selector) => {
      const row = document.querySelector(selector);
      return !!row && document.activeElement === row && row.matches(":focus-visible");
    }, item);
  }
  assert(focused, `${engine}: the item did not take keyboard focus`);
  const ring = await page.evaluate((selector): Ring => {
    const row = document.querySelector(selector)!;
    const style = getComputedStyle(row);
    return {
      width: style.outlineWidth,
      style: style.outlineStyle,
      colour: style.outlineColor,
      offset: style.outlineOffset,
      visible: row.matches(":focus-visible"),
    };
  }, item);
  assert.equal(ring.visible, true, `${engine}: the item is not focus-visible`);
  assert.equal(ring.width, "3px", `${engine}: the ring width is ${ring.width}, not 3px`);
  assert.equal(ring.style, "solid", `${engine}: the ring style is ${ring.style}, not solid`);
  assert.equal(ring.colour, "rgb(98, 91, 113)", `${engine}: the ring colour is ${ring.colour}, not the baseline Secondary`);
  assert.equal(ring.offset, "-3px", `${engine}: the ring offset is ${ring.offset}, not the 3px inner offset`);
  assert.deepEqual(errors, [], `${engine}: the page reported ${errors.join("; ")}`);
  console.log(`${engine}: item ring ${ring.width} ${ring.style} ${ring.colour} at ${ring.offset}`);
}

engines("chromium", "webkit");

test.beforeAll(async () => {
  css = sass.compileString(
    directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
    sassOptions(),
  ).css;

  const scratch = mkdtempSync(join(tmpdir(), "drawer-focus-"));
  try {
    const bundle = await Bun.build({
      entrypoints: ["src/components/drawer/index.ts"],
      target: "browser",
      outdir: join(scratch, "factory"),
    });
    assert(bundle.success, String(bundle.logs));
    const factory = bundle.outputs[0];
    assert(factory, "the drawer bundle was not emitted");
    factorySource = `data:text/javascript;base64,${Buffer.from(await factory.text()).toString("base64")}`;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("drawer focus offset", async ({ launch, browserName }) => {
  if (browserName === "chromium") {
    const chromium = await launch({
      viewport: { width: 800, height: 640 }, deviceScaleFactor: 1,
    }) as BrowserContext;
    try {
      const chromiumBrowser = chromium.browser();
      assert(chromiumBrowser, "Chromium did not start");
      const chromiumPage = await chromium.newPage();
      try {
        await run(chromiumPage, "chromium");
      } finally {
        await chromiumPage.close();
      }
    } finally {
      await chromium.close();
    }
  } else {
    const browser = await launch() as Browser;
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 640 }, deviceScaleFactor: 1 });
      try {
        await run(page, "webkit");
      } finally {
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
  console.log("Navigation drawer focus ring check passed.");
});
