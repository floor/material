// test/pages/proto/carousel-engine/gestures.ts
//
// The owner page's gesture cases: the picker's scroll field inside a bottom
// sheet and a dialog (the column keeps its gesture, the sheet moves from
// everywhere else), a pointer that never ends followed by a second press, and
// the large-image decode during a fling at 4x CPU with the native carousel
// beside it.
import { chromium, firefox, webkit, type BrowserType, type Page } from "playwright";

// Each run owns a port derived from its pid: a serve left behind on the
// default port must never answer for this run's page.
const port = Number(process.env.PROTO_PORT ?? 4700 + (process.pid % 300));
const watchdog = setTimeout(() => {
  console.error(`${import.meta.file} exceeded its 20-minute wall clock`);
  server?.kill();
  process.exit(3);
}, 20 * 60_000);
const url = process.env.PROTO_URL ?? `http://127.0.0.1:${port}/`;
let server: ReturnType<typeof Bun.spawn> | null = null;
if (!process.env.PROTO_URL) {
  server = Bun.spawn([process.execPath, "test/pages/proto/carousel-engine/serve.ts", `--port=${port}`], { stdout: "pipe", stderr: "pipe" });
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
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(20000);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(20000);
  const errors: string[] = [];
  page.on("pageerror", (error) => { errors.push(error.message); failures.push({ engine: "page", case: "error", detail: error.message }); });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  try {
    await page.waitForFunction(() => (window as unknown as { gestures?: unknown }).gestures !== undefined, undefined, { timeout: 20000 });
  } catch {
    throw new Error(`the page did not mount (errors: ${errors.join("; ") || "none"})`);
  }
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
      // No focus first: here() is isConnected, not focus. The sheet is
      // scrolled so the column is in sight, as a wheel needs a visible target.
      await page.evaluate(() => {
        document.getElementById("sheet")!.scrollIntoView({ block: "center" });
        (document.getElementById("sheet") as HTMLElement).scrollTop = 200;
      });
      await page.waitForTimeout(200);
      const fieldBox = await at(page, "#sheet-field .mtrl-time-picker__scroll-item");
      const sheetBefore = await page.evaluate(() => (window as unknown as { gestures: { sheetScroll: () => number } }).gestures.sheetScroll());
      await page.mouse.move(fieldBox.x, fieldBox.y);
      for (let i = 0; i < 4; i += 1) { await page.mouse.wheel(0, 120); await page.waitForTimeout(120); }
      await page.waitForTimeout(800);
      const sheetAfter = await page.evaluate(() => (window as unknown as { gestures: { sheetScroll: () => number } }).gestures.sheetScroll());
      const selections = await page.evaluate(() => (window as unknown as { gestures: { selections: Array<{ where: string; value: number }> } }).gestures.selections.filter((entry) => entry.where === "sheet"));
      assert(selections.length > 0, name, "column-takes-wheel", `no selection; sheet ${sheetBefore}->${sheetAfter}`);
      assert(Math.abs(sheetAfter - sheetBefore) <= 1, name, "sheet-still-over-column", `sheet ${sheetBefore}->${sheetAfter}, selections ${JSON.stringify(selections)}`);
      // Back to the top so the header is where the pointer goes (focusing the
      // field scrolled the sheet down).
      await page.evaluate(() => { (document.getElementById("sheet") as HTMLElement).scrollTop = 0; });
      await page.waitForTimeout(100);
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
      await page.evaluate(() => {
        const field = (window as unknown as { gestures: { sheetField: HTMLElement; selections: Array<{ where: string; value: number; final: boolean }> } }).gestures.sheetField;
        const list = field.querySelector(".mtrl-time-picker__scroll-list") ?? field;
        const rect = list.getBoundingClientRect();
        const x = rect.x + rect.width / 2;
        const y0 = rect.y + rect.height / 2;
        const fire = (type: string, id: number, y: number) => list.dispatchEvent(new PointerEvent(type, {
          pointerId: id, pointerType: "mouse", isPrimary: true, button: 0, clientX: x, clientY: y,
          buttons: type === "pointerup" ? 0 : 1, bubbles: true, cancelable: true,
        }));
        const state = (window as unknown as { gestures: { selections: Array<{ where: string; value: number; final: boolean }> } }).gestures;
        state.selections.length = 0;
        (window as unknown as { dead: number }).dead = 0;
        fire("pointerdown", 1, y0);
        fire("pointermove", 1, y0 - 40);
        fire("pointermove", 1, y0 - 80);
        // The first press is never lifted; the second primary of the same kind
        // means the system took it.
        fire("pointerdown", 2, y0);
        fire("pointermove", 2, y0 - 40);
        fire("pointerup", 2, y0 - 40);
        (window as unknown as { firstPress: { list: Element; fire: (type: string, id: number, y: number) => void; y0: number } }).firstPress = { list, fire, y0 };
      });
      await page.waitForTimeout(900);
      const result = await page.evaluate(() => {
        const state = (window as unknown as { gestures: { selections: Array<{ where: string; value: number; final: boolean }> } }).gestures;
        const afterSecond = state.selections.slice();
        const first = (window as unknown as { firstPress: { fire: (type: string, id: number, y: number) => void; y0: number } }).firstPress;
        const before = state.selections.length;
        first.fire("pointermove", 1, first.y0 - 200);
        first.fire("pointermove", 1, first.y0 - 260);
        first.fire("pointerup", 1, first.y0 - 260);
        return { afterSecond, dead: state.selections.length === before };
      });
      assert(result.afterSecond.length > 0, name, "second-press-takes", JSON.stringify(result.afterSecond));
      assert(result.dead, name, "first-pointer-dead", JSON.stringify(result));
      await page.context().close();
    }
    // 2c. At 0.55 zoom a pointer drag moves the strip by the pointer's delta
    // over the zoom (the carousel's own rule); the wheel is left as it was.
    {
      const page = await open(browser);
      await page.evaluate(() => { (document.getElementById("engine") as HTMLElement).style.zoom = "0.55"; });
      await page.waitForTimeout(400);
      const before = await page.evaluate(() => Number((document.getElementById("engine") as HTMLElement).dataset.position ?? "NaN"));
      const rect = await at(page, "#engine");
      await page.mouse.move(rect.x, rect.y);
      await page.mouse.down();
      for (let step = 1; step <= 6; step += 1) { await page.mouse.move(rect.x - step * 10, rect.y); await page.waitForTimeout(20); }
      // The drag's own travel, before the release adds its landing.
      const mid = await page.evaluate(() => Number((document.getElementById("engine") as HTMLElement).dataset.position ?? "NaN"));
      await page.mouse.up();
      await page.waitForTimeout(300);
      const moved = Math.abs(mid - before);
      const expected = 60 / 0.55;
      assert(Math.abs(moved - expected) <= 6, name, "zoom-drag-divides", `60 pointer px at 0.55 moved ${moved} strip px, expected ${Math.round(expected)}`);
      await page.context().close();
    }
    // 2b. Real touch (CDP, Chromium): the finger on the column moves the column
    // and the sheet stays; a finger outside it moves the sheet. The phone's own
    // rubber-band and URL bar stay open.
    if (name === "chromium") {
      const page = await open(browser);
      const context = page.context();
      const cdp = await context.newCDPSession(page);
      await (await page.$("#sheet-field .mtrl-time-picker__hours"))?.focus();
      const fieldBox = await at(page, "#sheet-field .mtrl-time-picker__scroll-item");
      const sheetBefore = await page.evaluate(() => (window as unknown as { gestures: { sheetScroll: () => number; selections: unknown[] } }).gestures.sheetScroll());
      await page.evaluate(() => (window as unknown as { gestures: { selections: unknown[] } }).gestures.selections.length = 0);
      const touch = async (type: string, y: number, id = 0) => cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x: fieldBox.x, y, id, radiusX: 4, radiusY: 4, force: 1 }],
      });
      await touch("touchStart", fieldBox.y);
      for (let step = 1; step <= 8; step += 1) { await touch("touchMove", fieldBox.y - step * 12); await page.waitForTimeout(16); }
      await touch("touchEnd", fieldBox.y - 96);
      await page.waitForTimeout(900);
      const afterTouch = await page.evaluate(() => (window as unknown as { gestures: { sheetScroll: () => number; selections: Array<{ where: string }> } }).gestures);
      const sheetAfter = await page.evaluate(() => (window as unknown as { gestures: { sheetScroll: () => number } }).gestures.sheetScroll());
      const columnSelections = await page.evaluate(() => (window as unknown as { gestures: { selections: Array<{ where: string }> } }).gestures.selections.filter((entry) => entry.where === "sheet").length);
      assert(columnSelections > 0, name, "touch-column", `no selection after ${JSON.stringify(afterTouch)}`);
      assert(Math.abs(sheetAfter - sheetBefore) <= 1, name, "touch-sheet-still", `sheet ${sheetBefore}->${sheetAfter}`);
      // A finger outside the column: the sheet scrolls, from its top.
      await page.evaluate(() => { (document.getElementById("sheet") as HTMLElement).scrollTop = 0; });
      await page.waitForTimeout(100);
      const headerBox = await at(page, "#sheet-header");
      const sheetBeforeOutside = await page.evaluate(() => (window as unknown as { gestures: { sheetScroll: () => number } }).gestures.sheetScroll());
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: headerBox.x, y: headerBox.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
      for (let step = 1; step <= 8; step += 1) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: headerBox.x, y: headerBox.y - step * 12, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
        await page.waitForTimeout(16);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(600);
      const sheetOutside = await page.evaluate(() => (window as unknown as { gestures: { sheetScroll: () => number } }).gestures.sheetScroll());
      assert(sheetOutside > sheetBeforeOutside + 1, name, "touch-sheet-outside", `sheet ${sheetBeforeOutside}->${sheetOutside}`);
      await page.context().close();
    }
    // 2d. Second pass over the same photographs: the kept pictures mean the
    // return fling shows no blank while the bytes come again.
    if (name === "chromium") {
      const page = await open(browser);
      await page.selectOption("#count", "20");
      await page.selectOption("#photos", "1600");
      await page.waitForTimeout(4000);
      const context = page.context();
      const eye = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false, latency: 40, downloadThroughput: 1.5 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8,
      });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      const rect = await at(page, "#engine");
      const panel = await page.evaluate(() => {
        const box = document.getElementById("engine")!.getBoundingClientRect();
        return { x: box.x, y: box.y, width: box.width, height: box.height };
      });
      const pass = async (direction: number): Promise<{ frames: number; blank: number; kept: number }> => {
        const frames: string[] = [];
        const on = (frame: { data: string; sessionId: number }) => {
          frames.push(frame.data);
          cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
        };
        cdp.on("Page.screencastFrame", on);
        await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
        await page.mouse.move(rect.x, rect.y);
        await page.mouse.down();
        for (let step = 1; step <= 40; step += 1) await page.mouse.move(rect.x + direction * step * 18, rect.y, { steps: 1 });
        await page.mouse.up();
        await page.waitForTimeout(900);
        await cdp.send("Page.stopScreencast");
        cdp.off("Page.screencastFrame", on);
        const dark = await eye.evaluate(async ({ frames, panel }) => {
          const out: number[] = [];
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
            const px = context.getImageData(panel.x * k + 4, panel.y * k + 4, (panel.width - 8) * k, (panel.height - 8) * k).data;
            let count = 0;
            for (let i = 0; i < px.length; i += 4) if (px[i]! < 170) count += 1;
            out.push(count);
          }
          return out;
        }, { frames, panel });
        const rest = Math.max(...dark.slice(-6), 1);
        return { frames: frames.length, blank: dark.filter((count) => count < rest * 0.5).length, kept: await page.evaluate(() => Number((document.getElementById("engine") as HTMLElement).dataset.kept ?? "0")) };
      };
      const forward = await pass(-1);
      const back = await pass(1);
      console.log(`second pass: forward ${forward.frames} frames, ${forward.blank} blank/half, kept ${forward.kept}; back ${back.frames} frames, ${back.blank} blank/half, kept ${back.kept}`);
      assert(back.blank <= forward.blank, name, "second-pass-no-worse", JSON.stringify({ forward, back }));
      assert(back.kept >= 1, name, "second-pass-keeps-pictures", `kept ${back.kept}`);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await page.context().close();
    }
    // 3. Large image slides during a fling at 4x CPU, both carousels painted:
    // the screencast's fewest dark pixels per panel against a blank frame.
    // Chromium's screencast only; the other engines take the first two cases.
    if (name === "chromium") {
      const page = await open(browser);
      // Photographs: seeded noisy 1600x1067 JPEGs generated in the page and
      // loaded back over HTTP, cache cold under a 4G-like network at 4x CPU.
      await page.selectOption("#photos", "1600");
      await page.waitForTimeout(3000);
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
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false, latency: 40, downloadThroughput: 1.5 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8,
      });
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
      const decode = await page.evaluate(async () => {
        const started: number[] = [];
        const sizes: number[] = [];
        for (let index = 0; index < 4; index += 1) {
          const response = await fetch(`/img/photo/photo-1600-${String(index)}.jpg?fresh=${String(Date.now())}`, { cache: "no-store" });
          const blob = await response.blob();
          const image = new Image();
          image.src = URL.createObjectURL(blob);
          const begin = performance.now();
          await image.decode().catch(() => undefined);
          started.push(Math.round(performance.now() - begin));
          sizes.push(Math.round(blob.size / 1024));
        }
        const mounted = [...document.querySelectorAll("#engine .mtrl-carousel__image")] as HTMLImageElement[];
        return {
          count: started.length, min: Math.min(...started), max: Math.max(...started), kb: sizes,
          sources: mounted.slice(0, 2).map((image) => image.getAttribute("src")),
        };
      });
      console.log(`large images at 4x: ${frames.length} painted frames, fewest dark engine ${fewest(dark.engine)}, native ${fewest(dark.native)}; large-image resources ${decode.count}, decode ${decode.min}-${decode.max} ms, bytes ${JSON.stringify(decode.kb)} KB, sources ${JSON.stringify(decode.sources)}`);

      // The count can fail: paint the engine's slides white for 100 ms during a
      // fling and its dark count must collapse while the native panel's does not.
      const faultFrames: string[] = [];
      const faultOn = (frame: { data: string; sessionId: number }) => {
        faultFrames.push(frame.data);
        cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
      };
      cdp.on("Page.screencastFrame", faultOn);
      await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
      await page.evaluate(() => {
        const pictures = [...document.querySelectorAll("#engine .mtrl-carousel__image")] as HTMLImageElement[];
        setTimeout(() => { for (const image of pictures) image.style.filter = "brightness(0) invert(1)"; }, 60);
        setTimeout(() => { for (const image of pictures) image.style.filter = ""; }, 160);
      });
      await page.mouse.move(engineBox.x, engineBox.y);
      await page.mouse.down();
      for (let step = 1; step <= 40; step += 1) await page.mouse.move(engineBox.x - step * 18, engineBox.y, { steps: 1 });
      await page.mouse.up();
      await page.waitForTimeout(600);
      await cdp.send("Page.stopScreencast");
      cdp.off("Page.screencastFrame", faultOn);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      const faultDark = await eye.evaluate(async ({ frames, panels }) => {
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
      }, { frames: faultFrames, panels });
      const restEngine = Math.max(...dark.engine.slice(-10, -1), 1);
      const restNative = Math.max(...dark.native.slice(-10, -1), 1);
      const halfDrawnEngine = dark.engine.filter((count) => count < restEngine * 0.5).length;
      const halfDrawnNative = dark.native.filter((count) => count < restNative * 0.5).length;
      console.log(`half-drawn frames in the fling: engine ${halfDrawnEngine}, native ${halfDrawnNative} of ${dark.engine.length} (rest dark engine ${restEngine}, native ${restNative})`);
      const faultFewestEngine = faultDark.engine.length ? Math.min(...faultDark.engine) : 0;
      const faultFewestNative = faultDark.native.length ? Math.min(...faultDark.native) : 0;
      console.log(`white-out fault: ${faultFrames.length} frames, fewest dark engine ${faultFewestEngine}, native ${faultFewestNative}`);
      assert(faultFewestEngine * 2 < fewest(dark.engine), name, "count-can-fail", `engine white-out ${faultFewestEngine} against normal ${fewest(dark.engine)}`);
      assert(faultFewestNative > 150, name, "native-unaffected-by-the-fault", `native ${faultFewestNative}`);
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

clearTimeout(watchdog);
server?.kill();
console.log(`gestures: ${checked - failures.length}/${checked} cases passed`);
if (failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure.engine} ${failure.case}: ${failure.detail}`);
  process.exit(1);
}
