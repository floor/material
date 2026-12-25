import assert from "node:assert/strict";
import type createDialog from "../src/components/dialog";
import { engines, test, type Page } from "./fixtures";
import { settle } from "../scripts/browser-settle";

engines("chromium");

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
    const content = document.createElement("div");
    content.textContent = "Dialog content";
    const dialog = state.createDialog({
      title: "Divider test", content, size, divider: true, animationDuration: 0,
      buttons: [{ text: "Done" }],
    });
    state.dividerDialog = dialog;
    dialog.open();
  }, size);
  await settle(page);
}

async function thickness(page: Page, rgb: number[]) {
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

test("dialog dividers paint equal device-pixel thickness at fractional zoom", async ({ launchBrowser }) => {
  const bundle = await Bun.build({
    entrypoints: ["src/components/dialog/index.ts"], target: "browser",
  });
  assert(bundle.success, String(bundle.logs));
  const module = "import createDialog from " +
    JSON.stringify("data:text/javascript;base64," + Buffer.from(await bundle.outputs[0]!.text()).toString("base64")) +
    "; window.createDialog = createDialog;";
  const browser = await launchBrowser({ args: ["--force-device-scale-factor=2", "--window-size=760,600"] });
  const context = await browser.newContext({ viewport: null, reducedMotion: "reduce" });
  const page = await context.newPage();
  assert.equal(await page.evaluate(() => devicePixelRatio), 2);

  const readings = [];
  for (const [size, rgb] of [["medium", [191, 0, 50]], ["fullscreen", [0, 100, 120]]] as const) {
    await mount(page, module, size);
    for (const zoom of [1, 0.7, 0.9, 1.1]) {
      for (const offset of [0, 0.25, 0.5, 0.75]) {
        await page.evaluate(({ zoom, offset }) => {
          document.documentElement.style.zoom = String(zoom);
          (window as unknown as DialogWindow).dividerDialog!.element.style.top = `${offset}px`;
        }, { zoom, offset });
        readings.push({ size, zoom, offset, pixels: await thickness(page, [...rgb]) });
      }
    }
  }
  console.log("Dialog divider thickness:", JSON.stringify(readings));
  for (const { size, zoom, offset, pixels } of readings) {
    assert(pixels[0]! > 0, `${size} at ${zoom} / ${offset}: header line was not painted`);
    assert.equal(pixels[0], pixels[1], `${size} at ${zoom} / ${offset}: different thickness`);
  }

  await page.emulateMedia({ forcedColors: "active" });
  for (const size of ["medium", "fullscreen"] as const) {
    await mount(page, module, size);
    const forced = await page.evaluate(selectors => selectors.map(selector => {
      const line = document.querySelector(selector)!;
      const style = getComputedStyle(line);
      return {
        height: line.getBoundingClientRect().height,
        color: style.color,
        border: style.borderTopColor,
        style: style.borderTopStyle,
      };
    }), selectors);
    for (const line of forced) {
      assert.equal(line.height, 1, `${size}: the divider keeps its 1 px box`);
      assert.equal(line.style, "solid", `${size}: forced colors keep a visible stroke`);
      assert.equal(line.border, line.color, `${size}: forced colors paint CurrentColor`);
    }
  }
});
