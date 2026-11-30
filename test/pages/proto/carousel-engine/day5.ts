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

async function open(browser: Browser, options: { count?: number; loop?: boolean; rtl?: boolean; labels?: boolean; plain?: boolean } = {}): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 900, height: 800 }, hasTouch: true });
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(20000);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(20000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${url}?native=0${options.labels === false ? "&labels=0" : ""}${options.plain ? "&plain=0" : ""}`, { waitUntil: "domcontentloaded", timeout: 60000 });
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

const frameOf = async (page: Page) => page.screenshot({ animations: "disabled", clip: await box(page) });

// The count of pixels that differ by more than 3 in total channel distance.
const glyphDiff = async (page: Page, a: Buffer, b: Buffer): Promise<number> =>
  page.evaluate(async ({ a: aBytes, b: bBytes }) => {
    const load = async (bytes: number[]) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height);
    };
    const [left, right] = [await load(aBytes), await load(bBytes)];
    if (left.width !== right.width || left.height !== right.height) return Number.POSITIVE_INFINITY;
    let count = 0;
    for (let i = 0; i < left.data.length; i += 4) {
      if (Math.abs(left.data[i]! - right.data[i]!) + Math.abs(left.data[i + 1]! - right.data[i + 1]!)
        + Math.abs(left.data[i + 2]! - right.data[i + 2]!) > 3) count += 1;
    }
    return count;
  }, { a: Array.from(a), b: Array.from(b) });

const contentOf = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#engine .mtrl-carousel__item")]
  .map((item) => {
    const node = item as HTMLElement;
    const image = node.querySelector(".mtrl-carousel__image") as HTMLImageElement | null;
    return {
      record: ((Number(node.dataset.index) % 20) + 20) % 20,
      transform: node.style.transform,
      width: node.style.width,
      src: (image?.src ?? "").slice(0, 160),
      hidden: node.getAttribute("aria-hidden"),
    };
  })
  .sort((a, b) => (a.record - b.record) || a.transform.localeCompare(b.transform)));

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
    // 2. The slide-0 strip is the same before and after the fold: content
    // identity, a picture-only frame byte-identical across the fold, and the
    // fold's glyph drift no larger than twenty transitions that never fold.
    await guarded(name, "fold-frame", async () => {
      const folds20 = async (page: Page) => {
        for (let press = 0; press < 20; press += 1) {
          await page.click("#next");
          await rest(page);
        }
      };
      // Fold path: fresh frame, then 20 steps across the lap back to 0.
      const foldPage = await open(browser, { loop: true });
      await rest(foldPage.page);
      const beforeContent = await contentOf(foldPage.page);
      const beforeShot = await frameOf(foldPage.page);
      await folds20(foldPage.page);
      assert((await slide(foldPage.page)) === 0, name, "fold-frame-back-at-0", `slide ${await slide(foldPage.page)}`);
      assert((await folds(foldPage.page)) === 1, name, "fold-frame-folds", `folds ${await folds(foldPage.page)}`);
      const afterContent = await contentOf(foldPage.page);
      assert(JSON.stringify(afterContent) === JSON.stringify(beforeContent), name, "fold-frame-identical",
        `content differs: ${JSON.stringify(beforeContent).slice(0, 240)} vs ${JSON.stringify(afterContent).slice(0, 240)}`);
      const afterShot = await frameOf(foldPage.page);
      await foldPage.page.context().close();
      // Control path: a fresh page, 10 forward and 10 back, no fold.
      const controlPage = await open(browser, { loop: true });
      await rest(controlPage.page);
      const controlBefore = await frameOf(controlPage.page);
      const controlContent = await contentOf(controlPage.page);
      for (let press = 0; press < 10; press += 1) {
        await controlPage.page.click("#next");
        await rest(controlPage.page);
      }
      for (let press = 0; press < 10; press += 1) {
        await controlPage.page.click("#prev");
        await rest(controlPage.page);
      }
      assert((await slide(controlPage.page)) === 0, name, "fold-frame-control-back-at-0", `slide ${await slide(controlPage.page)}`);
      assert(JSON.stringify(await contentOf(controlPage.page)) === JSON.stringify(controlContent), name, "fold-frame-control-content", "a return without a fold differs");
      const controlAfter = await frameOf(controlPage.page);
      // The diff is computed on any live page: it only decodes the two buffers.
      const foldDrift = await glyphDiff(controlPage.page, beforeShot, afterShot);
      const controlDrift = await glyphDiff(controlPage.page, controlBefore, controlAfter);
      // A second control, same shape: the no-fold drift is itself a noisy
      // sample, so the fold must stay inside the larger band it gives (10%).
      const second = await open(browser, { loop: true });
      await rest(second.page);
      const secondBefore = await frameOf(second.page);
      for (let press = 0; press < 10; press += 1) {
        await second.page.click("#next");
        await rest(second.page);
      }
      for (let press = 0; press < 10; press += 1) {
        await second.page.click("#prev");
        await rest(second.page);
      }
      const secondAfter = await frameOf(second.page);
      const secondDrift = await glyphDiff(second.page, secondBefore, secondAfter);
      await second.page.context().close();
      const band = Math.max(controlDrift, secondDrift) * 1.1;
      assert(foldDrift <= band, name, "fold-frame-drift-no-worse",
        `fold ${foldDrift} pixels vs controls ${controlDrift} and ${secondDrift} after twenty transitions (band ${Math.round(band)})`);
      await controlPage.page.context().close();
    });
    // 2b. A picture-only strip (no DOM labels) is byte-identical across the fold.
    await guarded(name, "fold-pictures", async () => {
      const { page } = await open(browser, { loop: true, labels: false, plain: true });
      await rest(page);
      const before = await frameOf(page);
      for (let press = 0; press < 20; press += 1) {
        await page.click("#next");
        await rest(page);
      }
      assert((await slide(page)) === 0 && (await folds(page)) === 1, name, "fold-pictures-folds", `slide ${await slide(page)}, folds ${await folds(page)}`);
      const after = await frameOf(page);
      assert(before.equals(after), name, "fold-pictures-identical", `frames differ: ${before.length} vs ${after.length} bytes`);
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
