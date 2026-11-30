// test/pages/proto/carousel-engine/gestures.ts
//
// The owner page's gesture cases: the picker's scroll field inside a bottom
// sheet and a dialog (the column keeps its gesture, the sheet moves from
// everywhere else), a pointer that never ends followed by a second press, and
// the large-image decode during a fling at 4x CPU with the native carousel
// beside it.
import { chromium, firefox, webkit, type BrowserType, type Page } from "playwright";

const url = process.env.PROTO_URL ?? "http://127.0.0.1:4799/";
let server: ReturnType<typeof Bun.spawn> | null = null;
if (!process.env.PROTO_URL) {
  server = Bun.spawn([process.execPath, "test/pages/proto/carousel-engine/serve.ts", "--port=4799"], { stdout: "pipe", stderr: "pipe" });
  const deadline = Date.now() + 30000;
  for (;;) {
    try { await (await fetch(url)).text(); break; } catch {
      if (Date.now() > deadline) throw new Error("the prototype server did not start");
      await Bun.sleep(250);
    }
  }
}

type Fail = { engine: string; case: string; detail: string };
const failures: Fail[] = [];
let checked = 0;
const assert = (ok: unknown, engine: string, name: string, detail: string): void => {
  checked += 1;
  if (!ok) failures.push({ engine, case: name, detail });
};
const readout = (page: Page) => page.evaluate(() => document.getElementById("engine-readout")?.textContent ?? "");

const open = async (browser: Awaited<ReturnType<BrowserType["launch"]>>): Promise<Page> => {
  const context = await browser.newContext({ viewport: { width: 900, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => failures.push({ engine: "page", case: "error", detail: error.message }));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.selectOption("#count", "20");
  await page.waitForTimeout(1500);
  return page;
};

const at = async (page: Page, selector: string) => {
  const rect = await page.evaluate((query: string) => {
    const element = document.querySelector(query)!;
    const box = element.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }, selector);
  return rect;
};

for (const engine of [chromium, firefox, webkit] as BrowserType[]) {
  let browser;
  try { browser = await engine.launch(); } catch { continue; }
  const name = engine.name();
  try {
    // 1. A wheel over the column moves the column, not the sheet; a wheel on
    // the sheet's header moves the sheet.
    {
      const page = await open(browser);
      await page.evaluate(() => (window as unknown as { gestures: { selections: unknown[] } }).gestures.selections.length = 0);
      const fieldBox = await at(page, "#sheet-field .mtrl-time-picker__scroll-item");
      const sheetBefore = await page.evaluate(() => (window as unknown as { gestures: { sheetScroll: () => number } }).gestures.sheetScroll());
      await page.mouse.move(fieldBox.x, fieldBox.y);
      for (let i = 0; i < 4; i += 1) { await page.mouse.wheel(0, 120); await page.waitForTimeout(120); }
      await page.waitForTimeout(800);
      const sheetAfter = await page.evaluate(() => (window as unknown as { gestures: { sheetScroll: () => number } }).gestures.sheetScroll());
      const selections = await page.evaluate(() => (window as unknown as { gestures: { selections: Array<{ where: string; value: number }> } }).gestures.selections.filter((entry) => entry.where === "sheet"));
      assert(selections.length > 0, name, "column-takes-wheel", `no selection; sheet ${sheetBefore}->${sheetAfter}`);
      assert(Math.abs(sheetAfter - sheetBefore) <= 1, name, "sheet-still-over-column", `sheet ${sheetBefore}->${sheetAfter}, selections ${JSON.stringify(selections)}`);
      const headerBox = await at(page, "#sheet-header");
      await page.mouse.move(headerBox.x, headerBox.y);
      for (let i = 0; i < 4; i += 1) { await page.mouse.wheel(0, 120); await page.waitForTimeout(80); }
      await page.waitForTimeout(300);
      const sheetMoved = await page.evaluate(() => (window as unknown as { gestures: { sheetScroll: () => number } }).gestures.sheetScroll());
      assert(sheetMoved > sheetAfter + 1, name, "sheet-moves-off-the-column", `sheet ${sheetAfter}->${sheetMoved}`);
      await page.context().close();
    }
    // 2. A pointer that never ends, then a second press: the column takes the
    // new one and the old one is dead.
    {
      const page = await open(browser);
      const result = await page.evaluate(() => {
        const field = (window as unknown as { gestures: { sheetField: HTMLElement; selections: Array<{ where: string; value: number }> } }).gestures.sheetField;
        const list = field.querySelector("ul, .mtrl-time-picker__list") ?? field;
        const rect = list.getBoundingClientRect();
        const x = rect.x + rect.width / 2;
        const y0 = rect.y + rect.height / 2;
        const fire = (type: string, id: number, y: number) => list.dispatchEvent(new PointerEvent(type, {
          pointerId: id, pointerType: "mouse", clientX: x, clientY: y, buttons: 1, bubbles: true, cancelable: true,
        }));
        const state = (window as unknown as { gestures: { selections: Array<{ where: string; value: number }> } }).gestures;
        state.selections.length = 0;
        fire("pointerdown", 1, y0);
        fire("pointermove", 1, y0 - 40);
        fire("pointermove", 1, y0 - 80);
        fire("pointerdown", 2, y0);
        fire("pointermove", 2, y0 - 40);
        fire("pointerup", 2, y0 - 40);
        const afterSecond = state.selections.slice();
        // The first pointer moves again: it must be dead.
        const before = state.selections.length;
        fire("pointermove", 1, y0 - 200);
        fire("pointermove", 1, y0 - 260);
        fire("pointerup", 1, y0 - 260);
        return { afterSecond, dead: state.selections.length === before };
      });
      assert(result.afterSecond.length > 0, name, "second-press-takes", JSON.stringify(result.afterSecond));
      assert(result.dead, name, "first-pointer-dead", JSON.stringify(result));
      await page.context().close();
    }
    // 3. Large image slides during a fling at 4x CPU, both carousels painted:
    // the screencast's fewest dark pixels per panel against a blank frame.
    // Chromium's screencast only; the other engines take the first two cases.
    if (name === "chromium") {
      const page = await open(browser);
      await page.check("#large");
      await page.waitForTimeout(1500);
      const panels = await page.evaluate(() => {
        const rect = (id: string) => {
          const box = document.getElementById(id)!.getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height };
        };
        return { engine: rect("engine"), native: rect("native") };
      });
      const context = page.context();
      const eye = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      const frames: string[] = [];
      const on = (frame: { data: string; sessionId: number }) => {
        frames.push(frame.data);
        cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
      };
      cdp.on("Page.screencastFrame", on);
      await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
      const engineBox = await at(page, "#engine");
      await page.mouse.move(engineBox.x, engineBox.y);
      await page.mouse.down();
      for (let step = 1; step <= 40; step += 1) await page.mouse.move(engineBox.x - step * 18, engineBox.y, { steps: 1 });
      await page.mouse.up();
      await page.waitForTimeout(900);
      await cdp.send("Page.stopScreencast");
      cdp.off("Page.screencastFrame", on);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      const dark = await eye.evaluate(async ({ frames, panels }) => {
        const out: Record<string, number[]> = { engine: [], native: [] };
        for (const data of frames) {
          const image = new Image();
          image.src = "data:image/png;base64," + data;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          const k = image.width / window.innerWidth;
          for (const key of ["engine", "native"] as const) {
            const rect = panels[key];
            const px = context.getImageData(rect.x * k + 4, rect.y * k + 4, (rect.width - 8) * k, (rect.height - 8) * k).data;
            let count = 0;
            for (let i = 0; i < px.length; i += 4) if (px[i]! < 170) count += 1;
            out[key].push(count);
          }
        }
        return out;
      }, { frames, panels });
      const fewest = (list: number[]) => (list.length ? Math.min(...list) : 0);
      assert(frames.length > 10, name, "large-frames", `only ${frames.length} painted frames`);
      assert(fewest(dark.engine) > 150, name, "large-engine-not-blank", `fewest dark engine ${fewest(dark.engine)} of ${frames.length} frames`);
      assert(fewest(dark.native) > 150, name, "large-native-not-blank", `fewest dark native ${fewest(dark.native)} of ${frames.length} frames`);
      void readout;
      await page.context().close();
    }
  } finally {
    await browser.close();
  }
}

server?.kill();
console.log(`gestures: ${checked - failures.length}/${checked} cases passed`);
if (failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure.engine} ${failure.case}: ${failure.detail}`);
  process.exit(1);
}
