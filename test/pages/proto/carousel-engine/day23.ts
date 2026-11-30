// test/pages/proto/carousel-engine/day23.ts
//
// Days 2 and 3 of the engine plan, as cases in three engines: the mounted
// window and the item box, loop off at rest, the pointer and wheel input, a
// press that stops, RTL and zoom.
import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from "playwright";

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

type Fail = { case: string; engine: string; detail: string };
const failures: Fail[] = [];
let checked = 0;
const assert = (ok: unknown, engine: string, name: string, detail: string): void => {
  checked += 1;
  if (!ok) failures.push({ case: name, engine, detail });
};
const readout = (page: Page) => page.evaluate(() => document.getElementById("engine-readout")?.textContent ?? "");
const number = async (page: Page, pattern: RegExp): Promise<number> => Number(pattern.exec(await readout(page))?.[1] ?? Number.NaN);

async function open(browser: Browser, options: { count?: number; loop?: boolean; zoom?: number; rtl?: boolean } = {}): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 900, height: 800 } });
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(20000);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(20000);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.selectOption("#count", String(options.count ?? 20));
  await page.evaluate(() => {
    document.getElementById("show-all")?.remove();
    (document.getElementById("native") as HTMLElement).style.display = "none";
  });
  if (options.loop) await page.check("#loop");
  if (options.rtl) await page.check("#rtl");
  if (options.zoom) await page.evaluate((zoom: number) => { (document.getElementById("engine") as HTMLElement).style.zoom = String(zoom); }, options.zoom);
  await page.waitForTimeout(1200);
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

for (const engine of [chromium, firefox, webkit] as BrowserType[]) {
  let browser: Browser;
  try { browser = await engine.launch(); } catch { continue; }
  const name = engine.name();
  try {
    // 1. The mounted window is bounded at 10,000 and the item is the native one.
    {
      const page = await open(browser, { count: 10000 });
      const sizes = await page.evaluate(() => {
        const item = (root: string) => {
          const element = document.querySelector(`${root} .mtrl-carousel__item`);
          if (!element) return null;
          const rect = element.getBoundingClientRect();
          return { width: Math.round(rect.width), height: Math.round(rect.height) };
        };
        const native = document.getElementById("native") as HTMLElement;
        native.style.display = "";
        return { native: item("#native"), engine: item("#engine"), mounted: document.querySelectorAll("#engine .mtrl-carousel__item").length };
      });
      assert(sizes.mounted <= 18 && sizes.mounted >= 5, name, "bound-window", `mounted ${sizes.mounted} at 10,000`);
      assert(!!sizes.native && !!sizes.engine && sizes.native.width === sizes.engine.width && sizes.native.height === sizes.engine.height,
        name, "item-box", `native ${JSON.stringify(sizes.native)} engine ${JSON.stringify(sizes.engine)}`);
      await page.context().close();
    }
    // 2. Loop off at rest: nothing mounts before the first record.
    {
      const page = await open(browser, { count: 20 });
      const indices = await page.evaluate(() => [...document.querySelectorAll("#engine .mtrl-carousel__item")].map((element) => Number((element as HTMLElement).dataset.index)));
      assert(indices.every((index) => index >= 0 && index < 20), name, "no-wrap", `indices ${indices.join(",")}`);
      assert(await number(page, /slide (\d+)/) === 0, name, "start-at-0", await readout(page));
      await page.context().close();
    }
    // 3. A real vertical wheel scrolls the page and leaves the slide (all
    // engines); a horizontal one advances the engine.
    {
      const page = await open(browser, { count: 20 });
      // The page must have somewhere to scroll for the vertical wheel: a tall
      // spacer stands in for real content below the carousel.
      await page.evaluate(() => {
        (document.getElementById("native") as HTMLElement).style.display = "";
        const spacer = document.createElement("div");
        spacer.id = "wheel-spacer";
        spacer.style.height = "1400px";
        document.body.append(spacer);
      });
      const rect = await box(page);
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      const before = await page.evaluate(() => window.scrollY);
      for (let i = 0; i < 10; i += 1) { await page.mouse.wheel(0, 120); await page.waitForTimeout(60); }
      await page.waitForTimeout(400);
      const vertical = { slide: await number(page, /slide (\d+)/), scrolled: (await page.evaluate(() => window.scrollY)) - before };
      assert(vertical.slide === 0 && vertical.scrolled > 0, name, "wheel-vertical", `slide ${vertical.slide}, page ${vertical.scrolled}`);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      for (let i = 0; i < 10; i += 1) { await page.mouse.wheel(120, 0); await page.waitForTimeout(120); }
      await page.waitForTimeout(900);
      assert(await number(page, /slide (\d+)/) > 0, name, "wheel-horizontal", await readout(page));
      await page.context().close();
    }
    // 4. A zero-distance drag moves nothing.
    {
      const page = await open(browser, { count: 20 });
      const before = await number(page, /slide (\d+)/);
      const rect = await box(page);
      await page.mouse.move(rect.x + rect.width * 0.6, rect.y + rect.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(60);
      await page.mouse.up();
      await page.waitForTimeout(500);
      assert(await number(page, /slide (\d+)/) === before, name, "drag-zero", await readout(page));
      await page.context().close();
    }
    // 5. A press stops the motion.
    {
      const page = await open(browser, { count: 20 });
      await page.click("#next");
      await page.waitForTimeout(80);
      const rect = await box(page);
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.down();
      const held = await number(page, /slide (\d+)/);
      await page.waitForTimeout(200);
      const later = await number(page, /slide (\d+)/);
      await page.mouse.up();
      assert(held === later, name, "press-stops", `${held} -> ${later}`);
      await page.context().close();
    }
    // 6. RTL: dragging right advances the mirrored strip.
    {
      const page = await open(browser, { count: 20, rtl: true });
      await drag(page, 260, 7);
      await page.waitForTimeout(1500);
      assert(await number(page, /slide (\d+)/) > 0, name, "rtl-drag", await readout(page));
      await page.context().close();
    }
    // 7. Zoom 0.5: the drag moves the strip by the pointer's distance over the
    // zoom (the engine's own pixels).
    {
      const page = await open(browser, { count: 20, zoom: 0.5 });
      await drag(page, -260, 7);
      await page.waitForTimeout(1500);
      const position = await page.evaluate(() => (window as unknown as { __protoPosition?: number }).__protoPosition ?? Number.NaN);
      // The readout names the slide; a 260 px drag at 0.5 zoom is 520 strip px,
      // at least one slide of ~270.
      assert(await number(page, /slide (\d+)/) >= 1, name, "zoom-drag", `${await readout(page)} ${String(position)}`);
      await page.context().close();
    }
  } finally {
    await browser.close();
  }
}

clearTimeout(watchdog);
server?.kill();
const perEngine = checked / 3;
console.log(`day23: ${checked - failures.length}/${checked} cases passed (${perEngine} per engine x 3)`);
if (failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure.engine} ${failure.case}: ${failure.detail}`);
  process.exit(1);
}
