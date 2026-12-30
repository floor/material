import assert from "node:assert/strict";
import type createDialog from "../src/components/dialog";
import { engines, expect, test, type Page } from "./fixtures";
import { settle } from "../scripts/browser-settle";

engines("chromium", "firefox", "webkit");

type DialogWindow = Window & {
  createDialog: typeof createDialog;
  dividerDialog?: ReturnType<typeof createDialog>;
};

const selectors = [".mtrl-dialog__header-divider", ".mtrl-dialog__footer-divider"];

async function mount(page: Page, bundle: string, size: "medium" | "fullscreen") {
  await page.setContent(`<!doctype html><meta charset="utf-8">
<style>
:root {
  --mtrl-sys-color-outline: rgb(191, 0, 50);
  --mtrl-sys-color-surface-variant: rgb(0, 100, 120);
}
html, body { margin: 0; background: white; }
</style>`);
  await page.addStyleTag({ path: "dist/styles.css" });
  await page.addScriptTag({ content: bundle, type: "module" });
  await page.waitForFunction(() => typeof (window as unknown as DialogWindow).createDialog === "function");
  await page.evaluate(size => {
    const state = window as unknown as DialogWindow;
    state.dividerDialog?.destroy();
    const dialog = state.createDialog({
      title: "Divider test", content: "<div>Dialog content</div>", size, divider: true, animationDuration: 0,
      buttons: [{ text: "Done" }],
    });
    state.dividerDialog = dialog;
    dialog.open();
  }, size);
  // dialog.open() applies the visible classes in a 10 ms show timer; wait for
  // them before settle() inspects animations so the opacity fade cannot start
  // after step 1 has already seen an empty animation list.
  await settle(page, {
    until: () => page.evaluate(() =>
      Boolean(document.querySelector(".mtrl-dialog--visible"))
      && Boolean(document.querySelector(".mtrl-dialog__overlay--visible")),
    ),
  });
}

async function thickness(page: Page, rgb: readonly number[]) {
  const shot = (await page.screenshot({ scale: "device" })).toString("base64");
  return page.evaluate(async ({ shot, rgb, selectors }) => {
    const img = new Image();
    img.src = "data:image/png;base64," + shot;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(img, 0, 0);
    return selectors.map(selector => {
      const rect = document.querySelector(selector)!.getBoundingClientRect();
      const scale = window.devicePixelRatio;
      const x = Math.floor((rect.left + rect.width * 0.75) * scale);
      const start = Math.floor(rect.top * scale) - 2;
      const length = Math.ceil(rect.height * scale) + 4;
      const pixels = context.getImageData(x, start, 1, length).data;
      return Array.from({ length }, (_, row) => row)
        .filter(row => rgb.every((channel, i) => Math.abs(pixels[row * 4 + i]! - channel) <= 3))
        .length;
    });
  }, { shot, rgb, selectors });
}

function heights(page: Page) {
  return page.evaluate(selectors => selectors.map(selector =>
    document.querySelector(selector)!.getBoundingClientRect().height), selectors);
}

test("dialog dividers paint equal device-pixel thickness at fractional zoom", async ({ browserName, launchBrowser }) => {
  const bundle = await Bun.build({
    entrypoints: ["src/components/dialog/index.ts"], target: "browser",
  });
  assert(bundle.success, String(bundle.logs));
  const module = "import createDialog from " +
    JSON.stringify("data:text/javascript;base64," + Buffer.from(await bundle.outputs[0]!.text()).toString("base64")) +
    "; window.createDialog = createDialog;";
  const chromium = browserName === "chromium";
  const browser = await launchBrowser(chromium
    ? { args: ["--force-device-scale-factor=2", "--window-size=760,600"] }
    : {});
  const context = await browser.newContext({
    reducedMotion: "reduce",
    ...(chromium ? { viewport: null } : { viewport: { width: 760, height: 600 }, deviceScaleFactor: 2 }),
  });
  const page = await context.newPage();
  assert.equal(await page.evaluate(() => devicePixelRatio), 2);

  const readings = [];
  for (const [size, rgb] of [["medium", [191, 0, 50]], ["fullscreen", [0, 100, 120]]] as const) {
    await mount(page, module, size);
    assert.deepEqual(await heights(page), [1, 1], `${size}: 100% zoom at 2× keeps the 1 px box`);
    for (const zoom of [1, 0.7, 0.9, 1.1]) {
      for (const offset of [0, 0.25, 0.5, 0.75]) {
        await page.evaluate(({ zoom, offset }) => {
          document.documentElement.style.zoom = String(zoom);
          (window as unknown as DialogWindow).dividerDialog!.element.style.top = `${offset}px`;
        }, { zoom, offset });
        readings.push({ size, zoom, offset, pixels: await thickness(page, rgb) });
      }
    }
  }
  console.log("Dialog divider thickness:", JSON.stringify(readings));
  for (const { size, zoom, offset, pixels } of readings) {
    assert(pixels[0]! > 0, `${size} at ${zoom} / ${offset}: header line was not painted`);
    assert.equal(pixels[0], pixels[1], `${size} at ${zoom} / ${offset}: different thickness`);
  }

  const normalBrowser = chromium
    ? await launchBrowser({ args: ["--force-device-scale-factor=1", "--window-size=760,600"] })
    : browser;
  const normalOptions = chromium ? { viewport: null } : { viewport: { width: 760, height: 600 }, deviceScaleFactor: 1 };
  const normalContext = await normalBrowser.newContext({ ...normalOptions, reducedMotion: "reduce" });
  const normalPage = await normalContext.newPage();
  assert.equal(await normalPage.evaluate(() => devicePixelRatio), 1);
  const customColor = [0, 130, 30] as const;
  const customSelector = selectors.map(selector => `.mtrl-dialog ${selector}`).join(",");
  for (const size of ["medium", "fullscreen"] as const) {
    await mount(normalPage, module, size);
    assert.deepEqual(await heights(normalPage), [1, 1], `${size}: 100% zoom at 1× keeps the 1 px box`);

    await normalPage.addStyleTag({ content: `${customSelector} { background-color: rgb(${customColor.join(",")}); }` });
    assert.deepEqual(await thickness(normalPage, customColor), [1, 1], `${size}: a user can recolor both lines`);
    await normalPage.addStyleTag({ content: `${customSelector} { height: 2px; }` });
    assert.deepEqual(await heights(normalPage), [2, 2], `${size}: a custom height includes the border`);
    assert.deepEqual(await thickness(normalPage, customColor), [2, 2], `${size}: the custom background fills the taller box`);
  }

  const forcedContext = await normalBrowser.newContext({ ...normalOptions, reducedMotion: "reduce", forcedColors: "active" });
  const forcedPage = await forcedContext.newPage();
  assert(await forcedPage.evaluate(() => matchMedia("(forced-colors: active)").matches));
  for (const size of ["medium", "fullscreen"] as const) {
    await mount(forcedPage, module, size);
    await expect.poll(async () => {
      const color = await forcedPage.locator(selectors[0]!).evaluate(line => getComputedStyle(line).color);
      const ink = color.match(/\d+/g)?.slice(0, 3).map(Number);
      assert(ink?.length === 3, `${size}: expected an RGB system ink, got ${color}`);
      return thickness(forcedPage, ink);
    }, { message: `${size}: both forced-color strokes paint with system ink` }).toEqual([1, 1]);
  }
});
