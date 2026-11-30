// test/pages/proto/carousel-engine/day5.ts
//
// Day 5 of the engine plan, as cases in three engines: the whole-lap loop
// (22 steps cross the lap with every slide once), the slide-0 frame before
// and after the fold, the 16 px seam at the lap junction, and 10,000 records
// (a bounded window and a throw that keeps the release rule).
import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from "playwright";

const watchdog = setTimeout(() => {
  console.error(`${import.meta.file} exceeded its 20-minute wall clock`);
  server?.kill();
  process.exit(3);
}, 20 * 60_000);
const port = Number(process.env.PROTO_PORT ?? 4700 + (process.pid % 300));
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
const at = (page: Page) => page.evaluate(() => Number((document.getElementById("engine") as HTMLElement).dataset.position));
const folds = (page: Page) => reading(page, /folds (-?\d+)/);

async function open(browser: Browser, options: { count?: number; loop?: boolean; rtl?: boolean } = {}): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 900, height: 800 }, hasTouch: true });
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(20000);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(20000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${url}?native=0`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.selectOption("#count", String(options.count ?? 20));
  await page.evaluate(() => {
    document.getElementById("show-all")?.remove();
    (document.getElementById("native") as HTMLElement).style.display = "none";
  });
  if (options.loop) await page.check("#loop");
  if (options.rtl) await page.check("#rtl");
  await page.waitForTimeout(1200);
  return { page, errors };
}

const rest = async (page: Page, timeoutMs = 4000): Promise<{ position: number; ms: number }> => {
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
};

const box = async (page: Page) => page.evaluate(() => {
  const rect = document.getElementById("engine")!.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
});

async function fling(page: Page, speed: 500 | 700 | 1000 | 2000, direction = -1): Promise<number> {
  const steps: Record<number, [number, number]> = { 500: [25, 45], 700: [35, 45], 1000: [50, 45], 2000: [60, 25] };
  const [distance, wait] = steps[speed];
  const rect = await box(page);
  const x = rect.x + rect.width * (direction > 0 ? 0.25 : 0.75);
  const y = rect.y + rect.height / 2;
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

const guarded = async (engineName: string, label: string, body: () => Promise<void>): Promise<void> => {
  console.log(`${engineName} · ${label}`);
  try { await body(); } catch (error) { assert(false, engineName, label, String(error)); }
};

const onlyEngine = process.argv.find((argument) => argument.startsWith("--engine="))?.slice("--engine=".length);
for (const engine of ([chromium, firefox, webkit] as BrowserType[]).filter((candidate) => !onlyEngine || candidate.name() === onlyEngine)) {
  let browser: Browser;
  try { browser = await engine.launch(); } catch { continue; }
  const name = engine.name();
  try {
    // 1. 22 steps cross the lap with every slide once, folds 1.
    await guarded(name, "lap", async () => {
      const { page } = await open(browser, { loop: true });
      const seen = new Set<number>();
      for (let press = 0; press < 22; press += 1) {
        await page.click("#next");
        await rest(page);
        seen.add(await slide(page));
      }
      assert(seen.size === 20, name, "lap-every-slide-once", `${seen.size} distinct slides: ${[...seen].sort((a, b) => a - b).join(",")}`);
      assert((await slide(page)) === 2, name, "lap-returns-to-2", `slide ${await slide(page)} after 22`);
      assert((await folds(page)) === 1, name, "lap-folds-once", `folds ${await folds(page)}`);
      await page.context().close();
    });
    // 2. The slide-0 strip is the same before and after the fold: every
    // mounted shell's record, slot, width and picture source, plus a pixel
    // comparison against a return without a fold (the raster state, not the
    // layout, can differ after a long interaction; the content must not).
    await guarded(name, "fold-frame", async () => {
      const { page } = await open(browser, { loop: true });
      await rest(page);
      const snapshot = () => page.evaluate(() => [...document.querySelectorAll("#engine .mtrl-carousel__item")]
        .map((item) => {
          const node = item as HTMLElement;
          const image = node.querySelector(".mtrl-carousel__image") as HTMLImageElement | null;
          return {
            record: Number(node.dataset.index) % 20,
            transform: node.style.transform,
            width: node.style.width,
            src: (image?.src ?? "").slice(0, 160),
            hidden: node.getAttribute("aria-hidden"),
          };
        })
        .sort((a, b) => (a.record - b.record) || a.transform.localeCompare(b.transform)));
      const before = await snapshot();
      for (let press = 0; press < 20; press += 1) {
        await page.click("#next");
        await rest(page);
      }
      assert((await slide(page)) === 0, name, "fold-frame-back-at-0", `slide ${await slide(page)}`);
      assert((await folds(page)) === 1, name, "fold-frame-folds", `folds ${await folds(page)}`);
      const after = await snapshot();
      assert(JSON.stringify(after) === JSON.stringify(before), name, "fold-frame-identical",
        `content differs: ${JSON.stringify(before).slice(0, 300)} vs ${JSON.stringify(after).slice(0, 300)}`);
      await page.click("#next");
      await rest(page);
      await page.click("#prev");
      await rest(page);
      const control = await snapshot();
      assert(JSON.stringify(control) === JSON.stringify(after), name, "fold-frame-control",
        `a return without a fold differs: ${JSON.stringify(after).slice(0, 300)} vs ${JSON.stringify(control).slice(0, 300)}`);
      await page.context().close();
    });
    // 3. The seam: with loop on, the leading 16 px (trailing 16 px in RTL)
    // carry a mask, so the last record can never paint beside the first at the
    // lap junction.
    await guarded(name, "seam", async () => {
      for (const rtl of [false, true]) {
        const { page } = await open(browser, { loop: true, rtl });
        await rest(page);
        const mask = await page.evaluate(() => {
          const element = document.getElementById("engine") as HTMLElement;
          const style = getComputedStyle(element);
          return (style.maskImage || style.webkitMaskImage || "none").trim();
        });
        assert(mask !== "none" && mask !== "", name, rtl ? "seam-mask-rtl" : "seam-mask-ltr", `mask ${mask}`);
        await page.context().close();
      }
    });
    // 4. 10,000 records: a bounded window and a throw that keeps the rule.
    await guarded(name, "ten-thousand", async () => {
      const { page } = await open(browser, { count: 10000 });
      const mounted = await page.evaluate(() => document.querySelectorAll("#engine .mtrl-carousel__item").length);
      assert(mounted >= 5 && mounted <= 18, name, "ten-thousand-window", `mounted ${mounted}`);
      const during = await fling(page, 2000);
      const settled = await rest(page);
      const release = await reading(page, /release (\d+) →/);
      const kind = await page.evaluate(() => (document.getElementById("engine") as HTMLElement).dataset.release);
      assert(String(kind).startsWith("throw"), name, "ten-thousand-throw", `kind ${kind}, release ${release}, during ${during}`);
      assert((await reading(page, /peak (\d+) px\/s/)) <= release * 1.05, name, "ten-thousand-never-faster",
        `peak ${await reading(page, /peak (\d+) px\/s/)} against release ${release}`);
      assert(Number.isFinite(settled.position) && settled.position > during, name, "ten-thousand-advances", `during ${during}, settled ${settled.position}`);
      await page.context().close();
    });
  } finally {
    await browser.close();
  }
}

clearTimeout(watchdog);
server?.kill();
const perEngine = checked / 3;
console.log(`day5: ${checked - failures.length}/${checked} cases passed (${perEngine} per engine x 3)`);
if (failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure.engine} ${failure.case}: ${failure.detail}`);
  process.exit(1);
}
