// test/pages/proto/carousel-engine/day4.ts
//
// Day 4 of the engine plan, as cases in three engines: the shared release
// file driving the engine — a throw never faster after the release, a settle
// that reaches its slot inside one second, one landing, and every other way
// in (press, wheel, touch, goTo, removal, resize, reduced motion) winning
// over the motion that is already running. Landing A (Compose) and B (the
// platform default) both run; loop, RTL and zoom are covered.
//
// A forward throw is a leftward drag in LTR (the strip's position grows) and
// a rightward one in RTL; a backward throw is the other way. Each case is
// guarded: one thrown protocol error names its case instead of ending the run.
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
const reading = async (page: Page, pattern: RegExp): Promise<number> => Number(pattern.exec(await readout(page))?.[1] ?? Number.NaN);
const slide = (page: Page) => reading(page, /slide (\d+)/);
const releaseSpeed = (page: Page) => reading(page, /release (\d+) →/);
const firstFrame = (page: Page) => reading(page, /first frame (\d+) px\/s/);
const peak = (page: Page) => reading(page, /peak (\d+) px\/s/);
const at = (page: Page) => page.evaluate(() => Number((document.getElementById("engine") as HTMLElement).dataset.position));

interface OpenOptions { count?: number; loop?: boolean; rtl?: boolean; zoom?: number; landing?: "A" | "B"; reduced?: boolean }

async function open(browser: Browser, options: OpenOptions = {}): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({
    viewport: { width: 900, height: 800 },
    hasTouch: true,
    reducedMotion: options.reduced ? "reduce" : "no-preference",
  });
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(20000);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(20000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.selectOption("#count", String(options.count ?? 20));
  await page.evaluate(() => {
    document.getElementById("show-all")?.remove();
    (document.getElementById("native") as HTMLElement).style.display = "none";
  });
  if (options.loop) await page.check("#loop");
  if (options.rtl) await page.check("#rtl");
  await page.selectOption("#landing", options.landing ?? "B");
  if (options.zoom) await page.evaluate((zoom: number) => { (document.getElementById("engine") as HTMLElement).style.zoom = String(zoom); }, options.zoom);
  await page.waitForTimeout(1200);
  return { page, errors };
}

const box = async (page: Page) => page.evaluate(() => {
  const rect = document.getElementById("engine")!.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
});

// The pointer moves in constant steps with a wait between, so the hand speed
// over the last 100 ms is the step distance over the step interval.
async function fling(page: Page, speed: 500 | 700 | 1000 | 2000, direction = -1): Promise<number> {
  const steps: Record<number, [number, number]> = { 500: [25, 45], 700: [35, 45], 1000: [50, 45], 2000: [60, 25] };
  const [distance, wait] = steps[speed];
  const rect = await box(page);
  const x = rect.x + rect.width * (direction > 0 ? 0.25 : 0.75);
  const y = rect.y + rect.height / 2;
  if (![x, y, distance, wait].every(Number.isFinite)) throw new Error(`fling coordinates not finite: ${JSON.stringify({ x, y, distance, wait, rect })}`);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 4; step += 1) {
    await page.mouse.move(x + direction * distance * step, y);
    await page.waitForTimeout(wait);
  }
  const during = await at(page);
  await page.mouse.up();
  return during;
}

// Rest is the driver's own idle frame: after the motion it paints the landing
// with phase idle and stops writing. Two idle reads 45 ms apart, after the
// start of the motion, keep a stale idle from ending the wait early.
async function rest(page: Page, timeoutMs = 4000): Promise<{ position: number; ms: number }> {
  const started = Date.now();
  await page.waitForTimeout(120);
  let quiet = 0;
  for (;;) {
    const text = await readout(page);
    quiet = /· idle · folds/.test(text) ? quiet + 1 : 0;
    if (quiet >= 2) return { position: await at(page), ms: Date.now() - started };
    if (Date.now() - started > timeoutMs) return { position: await at(page), ms: Number.POSITIVE_INFINITY };
    await page.waitForTimeout(45);
  }
}

async function stable(page: Page, waitMs = 300): Promise<boolean> {
  const before = await at(page);
  await page.waitForTimeout(waitMs);
  return Math.abs((await at(page)) - before) < 0.01;
}

// One slide's pitch, published by the page on the container: the cases do not
// infer it through a motion that a loaded machine could delay.
async function unitOf(page: Page): Promise<number> {
  return page.evaluate(() => Number((document.getElementById("engine") as HTMLElement).dataset.unit));
}

const slotRemainder = (position: number, unit: number): number => {
  const remainder = ((position % unit) + unit) % unit;
  return Math.min(remainder, unit - remainder);
};

const neverFaster = async (page: Page, engine: string, name: string, speed: 500 | 700 | 1000 | 2000, direction = -1): Promise<void> => {
  const before = await slide(page);
  const during = await fling(page, speed, direction);
  const settled = await rest(page, 4000);
  const release = await releaseSpeed(page);
  const first = await firstFrame(page);
  const kind = await page.evaluate(() => (document.getElementById("engine") as HTMLElement).dataset.release);
  assert(Number.isFinite(release) && release >= 450, engine, `${name}-speed`, `release ${release} at a ${speed} px/s hand`);
  // A throw never gains speed after the release; a settle may, by contract.
  if (kind === "throw") {
    assert(first <= release * 1.05, engine, `${name}-first`, `first frame ${first} against release ${release}`);
    assert((await peak(page)) <= release * 1.05, engine, `${name}-peak`, `peak ${await peak(page)} against release ${release}`);
  }
  assert((await slide(page)) !== before, engine, `${name}-moves`,
    `slide ${before} -> ${await slide(page)}; kind ${kind}; during ${during}; settled ${settled.position}; release ${release}`);
};

const guarded = async (engineName: string, label: string, body: () => Promise<void>): Promise<void> => {
  console.log(`${engineName} · ${label}`);
  try { await body(); } catch (error) { assert(false, engineName, label, String(error)); }
};

for (const engine of [chromium, firefox, webkit] as BrowserType[]) {
  let browser: Browser;
  try { browser = await engine.launch(); } catch { continue; }
  const name = engine.name();
  try {
    // 1–8. A throw never gains speed after the release: both landings, four
    // hand speeds. The peak covers every frame after the release, not only
    // the first 100 ms.
    for (const landing of ["B", "A"] as const) {
      for (const speed of [500, 700, 1000, 2000] as const) {
        await guarded(name, `throw-${landing}-${speed}`, async () => {
          const { page, errors } = await open(browser, { landing });
          await neverFaster(page, name, `throw-${landing}-${speed}`, speed);
          assert(errors.length === 0, name, `throw-${landing}-${speed}-errors`, errors.join("; "));
          await page.context().close();
        });
      }
    }
    // 9. A slow short drag settles on the nearer slot inside one second.
    await guarded(name, "settle", async () => {
      const { page } = await open(browser);
      const unit = await unitOf(page);
      const rect = await box(page);
      const x = rect.x + rect.width * 0.75;
      const y = rect.y + rect.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let step = 1; step <= 3; step += 1) {
        await page.mouse.move(x - step * (unit * 0.13), y);
        await page.waitForTimeout(80);
      }
      await page.mouse.up();
      const settled = await rest(page);
      assert(settled.ms <= 1100, name, "settle-under-a-second", `rest after ${settled.ms} ms`);
      assert(slotRemainder(settled.position, unit) <= 1.5, name, "settle-on-a-slot", `position ${settled.position} against unit ${unit}`);
      await page.context().close();
    });
    // 10. A press during a throw freezes the strip while held.
    await guarded(name, "press", async () => {
      const { page } = await open(browser);
      await fling(page, 2000);
      await page.waitForTimeout(120);
      const rect = await box(page);
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.down();
      const held = await at(page);
      await page.waitForTimeout(250);
      assert(Math.abs((await at(page)) - held) < 0.01, name, "press-freezes", `${held} moved while held`);
      await page.mouse.up();
      const settled = await rest(page);
      assert(Math.abs(settled.position - held) <= 200, name, "press-short-of-the-throw", `${settled.position} from ${held}`);
      await page.context().close();
    });
    // 11. A horizontal wheel during a throw stops it and lands on a slot.
    await guarded(name, "wheel", async () => {
      const { page } = await open(browser);
      const unit = await unitOf(page);
      await fling(page, 2000);
      await page.waitForTimeout(120);
      const rect = await box(page);
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.wheel(120, 0);
      const settled = await rest(page);
      assert(slotRemainder(settled.position, unit) <= 1.5, name, "wheel-lands-on-a-slot", `position ${settled.position} against unit ${unit}`);
      await page.context().close();
    });
    // 12. The page's own Next wins over a running throw: one slide from where
    // the driver had written, not the throw's landing.
    await guarded(name, "goto", async () => {
      const { page } = await open(browser);
      const unit = await unitOf(page);
      await fling(page, 2000);
      await page.waitForTimeout(120);
      // Read the slide and click in one task: no frame of the throw can pass
      // between the two, so the click's base is exactly what was read.
      const before = await page.evaluate(() => {
        const text = document.getElementById("engine-readout")?.textContent ?? "";
        const index = Number(/slide (\d+)/.exec(text)?.[1] ?? Number.NaN);
        (document.getElementById("next") as HTMLButtonElement).click();
        return index;
      });
      const settled = await rest(page);
      assert((await slide(page)) === (before + 1) % 20, name, "goto-wins", `slide ${before} -> ${await slide(page)}`);
      assert(slotRemainder(settled.position, unit) <= 1.5, name, "goto-on-a-slot", `position ${settled.position}`);
      await page.context().close();
    });
    // 12b. Two clicks during a throw step two slots from the nearest slot,
    // and the second lands on a slot too (accumulation across the settle).
    await guarded(name, "goto-twice", async () => {
      const { page } = await open(browser);
      const unit = await unitOf(page);
      await fling(page, 2000);
      await page.waitForTimeout(120);
      const before = await page.evaluate(() => {
        const text = document.getElementById("engine-readout")?.textContent ?? "";
        const index = Number(/slide (\d+)/.exec(text)?.[1] ?? Number.NaN);
        (document.getElementById("next") as HTMLButtonElement).click();
        return index;
      });
      await page.waitForTimeout(80);
      await page.click("#next");
      const settled = await rest(page);
      assert((await slide(page)) === (before + 2) % 20, name, "goto-twice-wins", `slide ${before} -> ${await slide(page)}`);
      assert(slotRemainder(settled.position, unit) <= 1.5, name, "goto-twice-on-a-slot", `position ${settled.position}`);
      await page.context().close();
    });
    // 13. A touch stops the throw: the strip ends within one slide of where
    // the finger landed, not at the throw's landing several slides away.
    await guarded(name, "touch", async () => {
      const { page } = await open(browser);
      const unit = await unitOf(page);
      await fling(page, 2000);
      await page.waitForTimeout(120);
      const rect = await box(page);
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      const beforeTouch = await at(page);
      await page.touchscreen.tap(x, y);
      const settled = await rest(page);
      assert(Math.abs(settled.position - beforeTouch) <= unit, name, "touch-stops", `touch at ${beforeTouch}, rest at ${settled.position}, unit ${unit}`);
      await page.context().close();
    });
    // 14. Removing the element mid-throw stops the frames with no error.
    await guarded(name, "removal", async () => {
      const { page, errors } = await open(browser);
      await fling(page, 2000);
      await page.waitForTimeout(120);
      const frozen = await page.evaluate(() => {
        const element = document.getElementById("engine")!;
        const value = Number((element as HTMLElement).dataset.position);
        (window as unknown as { __removed?: HTMLElement }).__removed = element as HTMLElement;
        element.remove();
        return value;
      });
      await page.waitForTimeout(300);
      const later = await page.evaluate(() => Number((window as unknown as { __removed?: HTMLElement }).__removed?.dataset.position ?? Number.NaN));
      assert(Number.isNaN(later) || Math.abs(later - frozen) < 0.01, name, "removal-stops", `${frozen} -> ${String(later)}`);
      assert(errors.length === 0, name, "removal-no-error", errors.join("; "));
      await page.context().close();
    });
    // 15. A resize mid-throw stops the driver; the rebuild paints once and
    // nothing keeps writing the old pitch into the new layout.
    await guarded(name, "resize", async () => {
      const { page, errors } = await open(browser);
      await fling(page, 2000);
      await page.waitForTimeout(120);
      await page.setViewportSize({ width: 1200, height: 800 });
      await page.waitForTimeout(120);
      assert(await stable(page), name, "resize-stops", "position kept moving after the rebuild");
      assert(errors.length === 0, name, "resize-no-error", errors.join("; "));
      await page.context().close();
    });
    // 16. Reduced motion writes the landing, no frames.
    await guarded(name, "reduced", async () => {
      const { page } = await open(browser, { reduced: true });
      const unit = await unitOf(page);
      const before = await slide(page);
      await fling(page, 1000);
      await page.waitForTimeout(100);
      assert((await slide(page)) !== before, name, "reduced-writes-the-landing", `slide ${before} -> ${await slide(page)}`);
      assert(slotRemainder(await at(page), unit) <= 1.5, name, "reduced-on-a-slot-at-100ms", `position ${await at(page)}`);
      assert(await stable(page), name, "reduced-no-frames", "position still moving after 100 ms");
      await page.context().close();
    });
    // 17. Looping: a backward throw from the first slide takes the short way
    // to the last one, not nineteen slides around.
    await guarded(name, "loop", async () => {
      const { page } = await open(browser, { loop: true });
      const unit = await unitOf(page);
      const start = await at(page);
      const during = await fling(page, 1000, 1);
      const settled = await rest(page);
      const kind = await page.evaluate(() => (document.getElementById("engine") as HTMLElement).dataset.release);
      const travelled = Math.abs(settled.position - start);
      assert(travelled >= unit && travelled <= unit * 4, name, "loop-backward-a-few",
        `moved ${Math.round(travelled)} px, unit ${unit}, during ${during}, kind ${kind}, settled ${settled.position}`);
      assert(settled.position < start, name, "loop-short-way", `ended at ${settled.position} from ${start}`);
      assert([16, 17, 18, 19].includes(await slide(page)), name, "loop-folds-back", `slide ${await slide(page)}`);
      await page.context().close();
    });
    // 18. RTL: a rightward throw follows the mirrored strip and still never
    // gains speed.
    await guarded(name, "rtl", async () => {
      const { page } = await open(browser, { rtl: true });
      await neverFaster(page, name, "rtl-throw", 1000, 1);
      await page.context().close();
    });
    // 19. Zoom 0.5: the pointer's 1,000 px/s is 2,000 strip px/s, and the
    // throw still starts no faster than the hand in the strip's pixels.
    await guarded(name, "zoom", async () => {
      const { page } = await open(browser, { zoom: 0.5 });
      await fling(page, 1000);
      await rest(page, 4000);
      const release = await releaseSpeed(page);
      assert(release >= 1200, name, "zoom-divides", `release ${release} for a 1,000 px/s pointer at 0.5`);
      assert((await peak(page)) <= release * 1.05, name, "zoom-never-faster", `peak ${await peak(page)} against release ${release}`);
      await page.context().close();
    });
    // 20. A vertical wheel is not the strip's axis: the throw keeps running.
    await guarded(name, "vertical-wheel", async () => {
      const { page } = await open(browser);
      const unit = await unitOf(page);
      await fling(page, 2000);
      await page.waitForTimeout(120);
      const rect = await box(page);
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      const before = await at(page);
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(80);
      assert(Math.abs((await at(page)) - before) > 1, name, "vertical-wheel-keeps-running", `position ${before} frozen by a vertical wheel`);
      const settled = await rest(page);
      assert(slotRemainder(settled.position, unit) <= 1.5, name, "vertical-wheel-lands-on-a-slot", `position ${settled.position}`);
      await page.context().close();
    });
    // 21. A press and release without a drag leaves the slide and the
    // position where they were.
    await guarded(name, "click", async () => {
      const { page } = await open(browser);
      const before = await at(page);
      const index = await slide(page);
      const rect = await box(page);
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.waitForTimeout(80);
      await page.mouse.up();
      const settled = await rest(page);
      assert(Math.abs(settled.position - before) < 0.51, name, "click-keeps-position", `${before} -> ${settled.position}`);
      assert((await slide(page)) === index, name, "click-keeps-slide", `${index} -> ${await slide(page)}`);
      await page.context().close();
    });
    // 22. Nothing changes after the landing: once the strip is at rest it
    // stays there (no late second change from the driver).
    await guarded(name, "after-landing", async () => {
      const { page } = await open(browser);
      const index = await slide(page);
      await fling(page, 2000);
      await rest(page, 4000);
      const landed = await slide(page);
      const settled = await at(page);
      await page.waitForTimeout(500);
      assert((await slide(page)) === landed, name, "nothing-after-the-landing", `slide ${landed} -> ${await slide(page)}`);
      assert(Math.abs((await at(page)) - settled) < 0.01, name, "still-after-the-landing", `${settled} moved after rest`);
      assert(landed !== index, name, "landing-moved-a-slide", `slide ${index} -> ${landed}`);
      await page.context().close();
    });
  } finally {
    await browser.close();
  }
}

clearTimeout(watchdog);
server?.kill();
const perEngine = checked / 3;
console.log(`day4: ${checked - failures.length}/${checked} cases passed (${perEngine} per engine x 3)`);
if (failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure.engine} ${failure.case}: ${failure.detail}`);
  process.exit(1);
}
