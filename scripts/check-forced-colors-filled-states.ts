#!/usr/bin/env bun
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import { settle } from "./browser-settle";

const dist = resolve(process.env.FORCED_COLORS_DIST ?? "dist");
assert(await Bun.file(resolve(dist, "styles.css")).exists(), "run bun run build first");

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") {
      return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
        <link rel="stylesheet" href="/dist/styles.css">
        <style>
          body { margin: 24px; background: Canvas; }
          main { display: flex; flex-direction: column; gap: 24px; align-items: flex-start; }
        </style>
        <button id="before">Before</button><main></main>`,
        { headers: { "Content-Type": "text/html" } });
    }
    const file = Bun.file(resolve(dist, pathname.slice("/dist/".length)));
    if (pathname.startsWith("/dist/") && file.name?.startsWith(dist + sep) && await file.exists()) {
      return new Response(file);
    }
    return new Response(null, { status: 404 });
  },
});

async function mountControls(page: Page) {
  await page.emulateMedia({ forcedColors: "active", colorScheme: "light", reducedMotion: "reduce" });
  await page.goto(server.url.href);
  await page.evaluate(async () => {
    const mtrl = await import("/dist/index.js") as typeof import("../src/index");
    const stage = document.querySelector("main")!;
    const btn = mtrl.createButton({ variant: "filled", text: "Save" });
    btn.element.id = "btn";
    const chip = mtrl.createFilterChip({ text: "Filter", selected: true });
    chip.element.id = "chip";
    const tf = mtrl.createTextField({ variant: "filled", label: "Name" });
    tf.element.id = "tf";
    stage.append(btn.element, chip.element, tf.element);
  });
  assert(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), "forced colours active");
  await settle(page);
}

async function sampleBox(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  assert(box, `missing ${selector}`);
  // Include 4px margin around box to capture outer focus rings and edges
  const clip = {
    x: Math.max(0, Math.floor(box.x - 4)),
    y: Math.max(0, Math.floor(box.y - 4)),
    width: Math.ceil(box.width + 8),
    height: Math.ceil(box.height + 8),
  };
  return (await page.screenshot({ clip, animations: "disabled" })).toString("base64");
}

const failures: string[] = [];
const check = (ok: boolean, msg: string) => { if (!ok) failures.push(msg); };

try {
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
      try {
        await mountControls(page);

        // 1. Filled button: rest, hover, focus-visible, pressed
        const btnRest = await sampleBox(page, "#btn");
        await page.locator("#btn").hover();
        await settle(page);
        const btnHover = await sampleBox(page, "#btn");
        check(btnHover !== btnRest, `${engine.name()}: filled button hover is indistinguishable from rest in forced-colors`);

        await page.mouse.move(0, 0);
        await page.locator("#before").focus();
        await page.keyboard.press(engine === webkit ? "Alt+Tab" : "Tab");
        await settle(page);
        const btnFocus = await sampleBox(page, "#btn");
        check(btnFocus !== btnRest, `${engine.name()}: filled button focus is indistinguishable from rest in forced-colors`);

        const btnBox = (await page.locator("#btn").boundingBox())!;
        await page.mouse.move(btnBox.x + btnBox.width / 2, btnBox.y + btnBox.height / 2);
        await page.mouse.down();
        await settle(page);
        const btnPressed = await sampleBox(page, "#btn");
        await page.mouse.up();
        check(btnPressed !== btnHover && btnPressed !== btnRest, `${engine.name()}: filled button pressed is indistinguishable from hover/rest in forced-colors`);

        // 2. Filled/selected chip: rest, hover, focus-visible, pressed
        await page.mouse.move(0, 0);
        await settle(page);
        const chipRest = await sampleBox(page, "#chip");
        await page.locator("#chip").hover();
        await settle(page);
        const chipHover = await sampleBox(page, "#chip");
        check(chipHover !== chipRest, `${engine.name()}: filled chip hover is indistinguishable from rest in forced-colors`);

        await page.mouse.move(0, 0);
        await page.locator("#btn").focus();
        await page.keyboard.press(engine === webkit ? "Alt+Tab" : "Tab");
        await settle(page);
        const chipFocus = await sampleBox(page, "#chip");
        check(chipFocus !== chipRest, `${engine.name()}: filled chip focus is indistinguishable from rest in forced-colors`);

        const chipBox = (await page.locator("#chip").boundingBox())!;
        await page.mouse.move(chipBox.x + chipBox.width / 2, chipBox.y + chipBox.height / 2);
        await page.mouse.down();
        await settle(page);
        const chipPressed = await sampleBox(page, "#chip");
        await page.mouse.up();
        check(chipPressed !== chipHover && chipPressed !== chipRest, `${engine.name()}: filled chip pressed is indistinguishable from hover/rest in forced-colors`);

        // 3. Filled text-field: rest, hover, focus-visible, pressed
        await page.mouse.move(0, 0);
        await settle(page);
        const tfRest = await sampleBox(page, "#tf");
        await page.locator("#tf .mtrl-text-field__field").hover();
        await settle(page);
        const tfHover = await sampleBox(page, "#tf");
        check(tfHover !== tfRest, `${engine.name()}: filled text-field hover is indistinguishable from rest in forced-colors`);

        await page.mouse.move(0, 0);
        await page.locator("#tf input").focus();
        await settle(page);
        const tfFocus = await sampleBox(page, "#tf");
        check(tfFocus !== tfRest, `${engine.name()}: filled text-field focus is indistinguishable from rest in forced-colors`);

        const tfBox = (await page.locator("#tf .mtrl-text-field__field").boundingBox())!;
        await page.mouse.move(tfBox.x + tfBox.width / 2, tfBox.y + tfBox.height / 2);
        await page.mouse.down();
        await settle(page);
        const tfPressed = await sampleBox(page, "#tf");
        await page.mouse.up();
        check(tfPressed !== tfHover && tfPressed !== tfRest, `${engine.name()}: filled text-field pressed is indistinguishable from hover/rest in forced-colors`);

        console.log(`${engine.name()}: checked button, chip, text-field`);
      } finally {
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}

if (failures.length) {
  for (const f of failures) console.error(f);
  process.exitCode = 1;
} else {
  console.log("Forced-colours filled states check passed.");
}
