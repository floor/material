// test/pages/proto/carousel-engine/probes.ts
//
// The lead's repairs, measured: slide height against the native carousel,
// per-frame step and release speeds, a real vertical wheel (page scrolls) and
// the horizontal one the engine claims by design, painted frames under stalls
// from a CDP screencast like the time picker's paint.mjs, the cross-lap seam,
// RTL and reduced motion. Chromium reads pixels; the other engines repeat the
// geometry and wheel readings.
import { writeFile } from "node:fs/promises";
import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from "playwright";

// A machine without a running prototype server gets one started for the run,
// so the probe is a single command anywhere.
// A port of its own: a serve left behind on a fixed port once answered a
// run with another build's code.
const port = Number(process.env.PROTO_PORT ?? 4700 + (process.pid % 300));
const url = process.env.PROTO_URL ?? `http://127.0.0.1:${port}/`;
let server: ReturnType<typeof Bun.spawn> | null = null;
if (!process.env.PROTO_URL) {
  server = Bun.spawn([process.execPath, "test/pages/proto/carousel-engine/serve.ts", `--port=${port}`], { stdout: "pipe", stderr: "pipe" });
  const deadline = Date.now() + 30000;
  for (;;) {
    try {
      const response = await fetch(url);
      await response.text();
      break;
    } catch {
      if (Date.now() > deadline) throw new Error("the prototype server did not start");
      await Bun.sleep(250);
    }
  }
}
const results: Record<string, unknown>[] = [];

const readout = (page: Page) => page.evaluate(() => document.getElementById("engine-readout")?.textContent ?? "");
const number = async (page: Page, pattern: RegExp): Promise<number> =>
  Number(pattern.exec(await readout(page))?.[1] ?? Number.NaN);

async function open(browser: Browser, options: { reduced?: boolean; rtl?: boolean; loop?: boolean; count?: number; hideNative?: boolean; landing?: "A" | "B" } = {}): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 900, height: 800 }, reducedMotion: options.reduced ? "reduce" : "no-preference" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.selectOption("#count", String(options.count ?? 20));
  if (options.hideNative !== false) {
    await page.evaluate(() => {
      document.getElementById("show-all")?.remove();
      const native = document.getElementById("native");
      if (native) (native as HTMLElement).style.display = "none";
    });
  }
  if (options.loop) await page.check("#loop");
  if (options.rtl) await page.check("#rtl");
  if (options.landing) await page.selectOption("#landing", options.landing);
  await page.waitForTimeout(1200);
  (page as Page & { errors?: string[] }).errors = errors;
  return page;
}

const box = async (page: Page) => page.evaluate(() => {
  const rect = document.getElementById("engine")!.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
});

async function drag(page: Page, distance: number, stepMs: number, moves = 13): Promise<void> {
  const rect = await box(page);
  const x = rect.x + rect.width * 0.6;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= moves; step += 1) {
    await page.mouse.move(x + (distance * step) / moves, y);
    if (stepMs) await page.waitForTimeout(stepMs);
  }
  await page.mouse.up();
}

// A long gesture across the panel: 60 moves, 900 px, so the engine is already
// gliding when the stall lands.
async function longGesture(page: Page, stallMs: number): Promise<void> {
  const rect = await box(page);
  const x = rect.x + rect.width * 0.8;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 60; step += 1) {
    await page.mouse.move(x - (900 * step) / 60, y);
    if (stallMs && step % 15 === 0) {
      await page.evaluate((ms) => { const end = performance.now() + ms; while (performance.now() < end) { /* stall */ } }, stallMs);
    }
    await page.waitForTimeout(4);
  }
  await page.mouse.up();
}

// CDP screencast over the engine panel, dark pixels counted on an eye page,
// as in the time picker's paint.mjs.
async function screencast(browser: Browser, cpu: number, stallMs: number): Promise<Record<string, unknown>> {
  const context = await browser.newContext({ viewport: { width: 900, height: 800 } });
  const page = await context.newPage();
  const eye = await context.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.selectOption("#count", "20");
  await page.evaluate(() => {
    document.getElementById("show-all")?.remove();
    (document.getElementById("native") as HTMLElement).style.display = "none";
  });
  await page.waitForTimeout(800);
  const rect = await box(page);
  const cdp = await context.newCDPSession(page);
  await page.bringToFront();
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  await page.evaluate((ms) => {
    if (ms) {
      (window as unknown as { stall?: number }).stall = window.setInterval(() => {
        const t = performance.now();
        while (performance.now() - t < ms) { /* stall */ }
      }, ms + 20);
    }
  }, stallMs);
  const frames: string[] = [];
  const on = (frame: { data: string; sessionId: number }) => {
    frames.push(frame.data);
    cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
  };
  cdp.on("Page.screencastFrame", on);
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  await longGesture(page, stallMs);
  await page.waitForTimeout(1200);
  await cdp.send("Page.stopScreencast");
  cdp.off("Page.screencastFrame", on);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await page.evaluate(() => { clearInterval((window as unknown as { stall?: number }).stall); });
  const dark = await eye.evaluate(async ({ frames, rect }) => {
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
      const k = image.width / (window as unknown as { innerWidth: number }).innerWidth;
      const px = context.getImageData(rect.x * k + 4, rect.y * k + 4, (rect.width - 8) * k, (rect.height - 8) * k).data;
      let count = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i]! < 170) count += 1;
      out.push(count);
    }
    return out;
  }, { frames, rect });
  const rest = await readout(page);
  await context.close();
  const fewest = dark.length ? Math.min(...dark) : 0;
  return { cpu, stallMs, paintedFrames: dark.length, blankFrames: dark.filter((n) => n < 150).length, fewestDarkPixels: fewest, readout: rest };
}

for (const engine of [chromium, firefox, webkit] as BrowserType[]) {
  let browser: Browser;
  try {
    browser = await engine.launch();
  } catch {
    results.push({ engine: engine.name(), skipped: "not installed" });
    continue;
  }
  try {
    // Slide height against the native carousel, same records, same page.
    {
      const page = await open(browser, { hideNative: false });
      const heights = await page.evaluate(() => {
        const native = document.querySelector("#native .mtrl-carousel__item");
        const shell = document.querySelector("#engine .mtrl-carousel__item");
        const size = (element: Element | null) => {
          if (!element) return { width: -1, height: -1, top: -1 };
          const rect = element.getBoundingClientRect();
          return { width: Math.round(rect.width), height: Math.round(rect.height), top: Math.round(rect.top) };
        };
        return { native: size(native), engine: size(shell) };
      });
      results.push({ engine: engine.name(), probe: "slideHeight", ...heights, errors: (page as Page & { errors?: string[] }).errors });
      await page.context().close();
    }
    // Release speeds: the picker's rule, both landings, 500-4,000 px/s. No
    // frame after the release may be faster than the release plus 5 %.
    {
      // Each drag is paced so its last 100 ms reads near 500, 1,000, 1,800 and
      // 4,000 px/s; the page measures the hand, so `release` is the achieved
      // speed, not the nominal one.
      const drags = [[-24, 28], [-24, 16], [-30, 0], [-66, 0]] as const;
      const rows: Record<string, unknown>[] = [];
      for (const landing of ["A", "B"] as const) {
        const page = await open(browser, { landing });
        for (const [delta, stepMs] of drags) {
          // A fresh first slide for every throw, so none runs out of room.
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.selectOption("#count", "20");
          await page.evaluate(() => {
            document.getElementById("show-all")?.remove();
            (document.getElementById("native") as HTMLElement).style.display = "none";
          });
          await page.selectOption("#landing", landing);
          await page.waitForTimeout(700);
          await drag(page, delta * 13, stepMs);
          await page.waitForTimeout(2600);
          const release = await number(page, /release (\d+)/);
          const peak = await number(page, /peak (\d+)/);
          rows.push({
            landing,
            drag: `${String(delta)} px, ${String(stepMs)} ms apart`,
            release,
            peak,
            firstFrame: await number(page, /first frame (\d+)/),
            largestStep: await number(page, /largest step ([\d.]+) px/),
            slide: await number(page, /slide (\d+)/),
            // A release under 100 px/s is a finger that rested and a snap to
            // the nearest slot, not a throw; the throw rule judges the rest.
            thrown: release >= 100,
            within5: release >= 100 && peak > 0 && peak <= release * 1.05,
            text: await readout(page),
          });
          await page.evaluate(() => window.scrollTo(0, 0));
        }
        await page.context().close();
      }
      results.push({ engine: engine.name(), probe: "release", rows });
    }
    // Wheel: a real vertical wheel scrolls the page and leaves the slide, as
    // native does; the horizontal train is the one the engine claims.
    {
      const page = await open(browser, { hideNative: false });
      const rect = await box(page);
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      await page.mouse.move(x, y);
      const beforeV = await page.evaluate(() => window.scrollY);
      for (let i = 0; i < 10; i += 1) { await page.mouse.wheel(0, 120); await page.waitForTimeout(60); }
      await page.waitForTimeout(400);
      const vertical = { slide: await number(page, /slide (\d+)/), pageScrolled: (await page.evaluate(() => window.scrollY)) - beforeV };
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.mouse.move(x, y);
      const beforeH = await page.evaluate(() => window.scrollY);
      for (let i = 0; i < 10; i += 1) { await page.mouse.wheel(120, 0); await page.waitForTimeout(120); }
      await page.waitForTimeout(900);
      const horizontal = { slide: await number(page, /slide (\d+)/), pageScrolled: (await page.evaluate(() => window.scrollY)) - beforeH };
      results.push({ engine: engine.name(), probe: "wheel", vertical, horizontal, errors: (page as Page & { errors?: string[] }).errors });
      await page.context().close();
    }
    // Builder-5's recorded trackpad streams, replayed at the engine: the same
    // trusted deltas at the same times (traces/firefox-native-control.jsonl,
    // rows 0 and 20). On the native page under mandatory snap Firefox lands
    // 8→25 for the horizontal stream and 8→20 for the vertical one; proximity
    // gives 8→9 in hero and 8→8 on full-screen. The engine's wheel path is
    // read here with the same stream in hero (landing A) and full-screen
    // (landing B), the one-event 363 px control, and the vertical stream.
    {
      const hero = { times: [74, 102, 136, 165, 198, 239, 274, 297, 330, 363, 397, 429, 463, 496, 529, 562, 596], deltas: [8, 17, 28, 40, 47, 51, 48, 38, 28, 20, 13, 9, 6, 4, 3, 2, 1] };
      const fullScreen = { times: [67, 100, 133, 167, 199, 233, 266, 299, 332, 367, 400, 433], deltas: [2, 3, 5, 7, 9, 10, 9, 7, 5, 3, 2, 1] };
      const rows: Record<string, unknown>[] = [];
      const settled = async (page: Page): Promise<void> => {
        await page.waitForTimeout(150);
        let quiet = 0;
        for (let tries = 0; tries < 90 && quiet < 2; tries += 1) {
          quiet = /· idle ·/.test(await readout(page)) ? quiet + 1 : 0;
          await page.waitForTimeout(50);
        }
      };
      const send = async (page: Page, deltas: number[], times: number[], axis: "x" | "y"): Promise<boolean[]> => {
        await page.evaluate(() => {
          const seen = window as unknown as { wheelTrust: boolean[]; wheelTrustHandler: EventListener };
          seen.wheelTrust = [];
          seen.wheelTrustHandler = (event) => seen.wheelTrust.push((event as WheelEvent).isTrusted);
          document.getElementById("engine")!.addEventListener("wheel", seen.wheelTrustHandler, { capture: true, passive: true });
        });
        let last = 0;
        for (const [index, delta] of deltas.entries()) {
          await page.waitForTimeout(times[index]! - last);
          last = times[index]!;
          await page.mouse.wheel(axis === "x" ? delta : 0, axis === "y" ? delta : 0);
        }
        return page.evaluate(() => {
          const seen = window as unknown as { wheelTrust: boolean[]; wheelTrustHandler: EventListener };
          document.getElementById("engine")!.removeEventListener("wheel", seen.wheelTrustHandler, { capture: true });
          return seen.wheelTrust;
        });
      };
      const at8 = async (page: Page): Promise<number> => {
        await page.evaluate(() => (window as unknown as { protoEngine: { goTo: (index: number) => void } }).protoEngine.goTo(8));
        await settled(page);
        const rect = await box(page);
        await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return number(page, /slide (\d+)/);
      };
      const streamErrors: string[] = [];
      for (const [caseName, layout, axis, stream] of [
        ["hero · 17 deltas, 363 px", "A", "x", hero],
        ["full-screen · 17 deltas, 363 px", "B", "x", hero],
        ["hero · one event, 363 px", "A", "x", null],
        ["full-screen · 12 vertical deltas, 63 px", "B", "y", fullScreen],
      ] as const) {
        const page = await open(browser, { hideNative: false, landing: layout });
        const start = await at8(page);
        await page.evaluate(() => window.scrollTo(0, 0));
        const pageBefore = await page.evaluate(() => window.scrollY);
        let trust: boolean[] = [];
        if (stream) {
          trust = await send(page, stream.deltas, stream.times, axis);
        } else {
          await page.mouse.wheel(363, 0);
        }
        await page.waitForTimeout(1600);
        await settled(page);
        const text = await readout(page);
        rows.push({
          case: caseName,
          start,
          end: Number(/slide (\d+)/.exec(text)?.[1] ?? Number.NaN),
          trusted: stream ? `${String(trust.filter(Boolean).length)}/${String(trust.length)}` : "single",
          release: await page.evaluate(() => document.getElementById("engine")?.dataset.release ?? ""),
          pageScrolled: (await page.evaluate(() => window.scrollY)) - pageBefore,
          idle: /· idle ·/.test(text),
        });
        streamErrors.push(...((page as Page & { errors?: string[] }).errors ?? []));
        await page.context().close();
      }
      results.push({ engine: engine.name(), probe: "wheel-stream", rows, errors: streamErrors });
    }
    // The cross-lap seam: loop on, Next past the lap, every slide lands once,
    // and slide 0 after the fold paints the same pixels as before it.
    {
      const page = await open(browser, { loop: true });
      const clip = await box(page);
      const rect = { x: Math.round(clip.x), y: Math.round(clip.y), width: Math.round(clip.width), height: Math.round(clip.height) };
      const start = await page.screenshot({ clip: rect });
      const seen: number[] = [];
      let seam: Buffer | null = null;
      for (let i = 0; i < 22; i += 1) {
        await page.click("#next");
        await page.waitForTimeout(650);
        const slideNow = await number(page, /slide (\d+)/);
        seen.push(slideNow);
        if (slideNow === 0 && seam === null) {
          await page.waitForTimeout(400);
          seam = await page.screenshot({ clip: rect });
        }
      }
      const folds = await number(page, /folds (\d+)/);
      const inRange = seen.every((slide) => slide >= 0 && slide < 20);
      const distinct = new Set(seen).size;
      const seamSame = seam !== null && seam.equals(start);
      const shotDir = process.env.PROTO_SHOT_DIR;
      if (shotDir && engine.name() === "chromium") await writeFile(`${shotDir}/carousel-engine-seam.png`, (seam ?? start) as Buffer);
      results.push({ engine: engine.name(), probe: "seam", seen, folds, inRange, distinct, seamSame });
      await page.context().close();
    }
    // RTL and reduced motion.
    {
      const rtl = await open(browser, { rtl: true });
      const start = await number(rtl, /slide (\d+)/);
      await drag(rtl, -260, 7);
      await rtl.waitForTimeout(900);
      const after = await number(rtl, /slide (\d+)/);
      await rtl.context().close();
      const reduced = await open(browser, { reduced: true });
      await drag(reduced, -260, 7);
      const reducedRest = await reduced.evaluate(() => {
        const text = document.getElementById("engine-readout")?.textContent ?? "";
        return text;
      });
      await reduced.waitForTimeout(700);
      results.push({ engine: engine.name(), probe: "rtl+reduced", rtlStart: start, rtlAfter: after, reducedDuring: /rest (\d+)/.exec(reducedRest)?.[1] ?? "?", reducedAfter: await number(reduced, /rest (\d+)/) });
      await reduced.context().close();
    }
  } finally {
    await browser.close();
  }
}

// Painted frames from the CDP screencast, Chromium only: CPU throttling and
// 80 ms stalls, as the time picker's paint probe.
{
  const browser = await chromium.launch();
  for (const [cpu, stallMs] of [[1, 0], [1, 80], [4, 80]] as const) {
    results.push({ engine: "chromium", probe: "paint+screencast", ...(await screencast(browser, cpu, stallMs)) });
  }
  await browser.close();
}

const releaseRows = results
  .filter((row) => row.probe === "release")
  .flatMap((row) => (row.rows as Record<string, unknown>[]).map((entry) => ({ engine: row.engine as string, ...entry })));
const thrownRows = releaseRows.filter((entry) => entry.thrown === true);
const over = thrownRows.filter((entry) => !entry.within5);
const speeds = thrownRows.map((entry) => Number(entry.release)).filter((value) => Number.isFinite(value));
const releaseSummary = {
  probe: "release-assert",
  measured: releaseRows.length,
  thrown: thrownRows.length,
  over: over.length,
  slowest: speeds.length ? Math.min(...speeds) : 0,
  fastest: speeds.length ? Math.max(...speeds) : 0,
  values: releaseRows.map((entry) => `${String(entry.engine)} ${String(entry.landing)} release ${String(entry.release)} peak ${String(entry.peak)}${entry.within5 ? "" : " OVER"}`),
};
results.push(releaseSummary);
console.log(JSON.stringify(results, null, 1));
server?.kill();
if (over.length) process.exit(1);
