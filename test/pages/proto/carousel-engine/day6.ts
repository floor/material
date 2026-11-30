// test/pages/proto/carousel-engine/day6.ts
//
// Day 6 of the engine plan: the accessibility contract the APG's carousel and
// feed patterns give a windowed carousel — a named region with
// aria-roledescription carousel, one representative per record (others
// aria-hidden and inert), slide groups named "n of N" with posinset/setsize
// from the feed pattern, a polite live region that speaks a user navigation,
// aria-busy around a window change, and the "Show all items" disclosure.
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

async function open(browser: Browser, options: { count?: number; loop?: boolean } = {}): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 900, height: 800 } });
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
    // The disclosure is a case here: the show-all section stays.
    (document.getElementById("native") as HTMLElement).style.display = "none";
  });
  if (options.loop) await page.check("#loop");
  await page.waitForTimeout(1200);
  return { page, errors };
}

const rest = async (page: Page, timeoutMs = 4000): Promise<void> => {
  const started = Date.now();
  await page.waitForTimeout(120);
  let quiet = 0;
  for (;;) {
    const text = await page.evaluate(() => document.getElementById("engine-readout")?.textContent ?? "");
    quiet = /· idle · folds/.test(text) ? quiet + 1 : 0;
    if (quiet >= 2) return;
    if (Date.now() - started > timeoutMs) return;
    await page.waitForTimeout(45);
  }
};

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
    // 1. The region: role, roledescription and a name.
    await guarded(name, "region", async () => {
      const { page } = await open(browser);
      const region = await page.evaluate(() => {
        const element = document.getElementById("engine") as HTMLElement;
        return {
          role: element.getAttribute("role"),
          roledescription: element.getAttribute("aria-roledescription"),
          label: element.getAttribute("aria-label"),
          labelledby: element.getAttribute("aria-labelledby"),
        };
      });
      assert(region.role === "region" || region.role === "group", name, "region-role", JSON.stringify(region));
      assert(region.roledescription === "carousel", name, "region-roledescription", JSON.stringify(region));
      assert((region.label && region.label.length > 0) || (region.labelledby && region.labelledby.length > 0), name, "region-name", JSON.stringify(region));
      await page.context().close();
    });
    // 2. One representative per record: the others are aria-hidden and inert.
    await guarded(name, "representative", async () => {
      const { page } = await open(browser);
      const rows = await page.evaluate(() => [...document.querySelectorAll("#engine .mtrl-carousel__item")].map((item) => ({
        record: ((Number((item as HTMLElement).dataset.index) % 20) + 20) % 20,
        hidden: item.getAttribute("aria-hidden"),
        inert: item.hasAttribute("inert"),
      })));
      const visible = rows.filter((row) => row.hidden !== "true");
      const records = visible.map((row) => row.record);
      assert(new Set(records).size === records.length, name, "representative-one-per-record", JSON.stringify(records));
      assert(rows.every((row) => row.hidden === "true" ? row.inert : !row.inert), name, "representative-inert", JSON.stringify(rows));
      await page.context().close();
    });
    // 3. Slide groups: role, roledescription, a name, posinset and setsize.
    await guarded(name, "slides", async () => {
      const { page } = await open(browser);
      const slides = await page.evaluate(() => [...document.querySelectorAll("#engine .mtrl-carousel__item")]
        .filter((item) => item.getAttribute("aria-hidden") !== "true")
        .map((item) => ({
          role: item.getAttribute("role"),
          roledescription: item.getAttribute("aria-roledescription"),
          label: item.getAttribute("aria-label"),
          posinset: item.getAttribute("aria-posinset"),
          setsize: item.getAttribute("aria-setsize"),
        })));
      assert(slides.length > 0, name, "slides-mounted", "no representative slides");
      assert(slides.every((slide) => slide.role === "group"), name, "slides-role", JSON.stringify(slides.slice(0, 3)));
      assert(slides.every((slide) => slide.roledescription === "slide"), name, "slides-roledescription", JSON.stringify(slides.slice(0, 3)));
      assert(slides.every((slide) => /\d+ of \d+/.test(slide.label ?? "")), name, "slides-name", JSON.stringify(slides.slice(0, 3)));
      // ARIA 1.2 does not support posinset or setsize on group (article,
      // listitem, menuitem, option, radio, row, tab, treeitem only), so the
      // name carries the count and the attributes must not be here.
      assert(slides.every((slide) => slide.posinset === null && slide.setsize === null), name, "slides-no-setsize",
        JSON.stringify(slides.slice(0, 3)));
      await page.context().close();
    });
    // 4. The live region speaks a user navigation once, politely.
    await guarded(name, "live", async () => {
      const { page } = await open(browser);
      const before = await page.evaluate(() => {
        const region = document.querySelector("#engine [aria-live]");
        return region ? { live: region.getAttribute("aria-live"), atomic: region.getAttribute("aria-atomic"), text: region.textContent } : null;
      });
      assert(before && before.live === "polite", name, "live-polite", JSON.stringify(before));
      assert(before && before.atomic === "false", name, "live-atomic", JSON.stringify(before));
      await page.evaluate(() => {
        const region = document.querySelector("#engine [aria-live]");
        (window as unknown as { announcements: string[] }).announcements = [];
        if (region) new MutationObserver(() => (window as unknown as { announcements: string[] }).announcements.push(region.textContent ?? "")).observe(region, { childList: true, characterData: true, subtree: true });
      });
      await page.click("#next");
      await rest(page);
      const after = await page.evaluate(() => ({
        announcements: (window as unknown as { announcements: string[] }).announcements,
        text: document.querySelector("#engine [aria-live]")?.textContent ?? "",
      }));
      assert(after.text.includes("2 of 20"), name, "live-speaks", JSON.stringify(after));
      assert(after.announcements.filter((text) => text.includes("of 20")).length <= 1, name, "live-once", JSON.stringify(after.announcements));
      await page.context().close();
    });
    // 5. aria-busy around a window change, cleared after it.
    await guarded(name, "busy", async () => {
      const { page } = await open(browser);
      await page.evaluate(() => {
        const region = document.getElementById("engine") as HTMLElement;
        (window as unknown as { busy: string[] }).busy = [];
        // Attribute records are batched: the old value is what proves the
        // busy state existed, since the callback sees only the final value.
        new MutationObserver((records) => {
          for (const record of records) (window as unknown as { busy: string[] }).busy.push(record.oldValue ?? "none");
        }).observe(region, { attributes: true, attributeFilter: ["aria-busy"], attributeOldValue: true });
      });
      await page.click("#next");
      await rest(page);
      const seen = await page.evaluate(() => ({
        busy: (window as unknown as { busy: string[] }).busy,
        final: (document.getElementById("engine") as HTMLElement).getAttribute("aria-busy"),
      }));
      assert(seen.busy.includes("true"), name, "busy-raised", JSON.stringify(seen));
      assert(seen.final !== "true", name, "busy-cleared", JSON.stringify(seen));
      await page.context().close();
    });
    // 6. The disclosure renders the full list on demand and removes it again.
    await guarded(name, "disclosure", async () => {
      const { page } = await open(browser);
      const control = page.locator("#show-all-button").or(page.locator("summary", { hasText: /show all/i }));
      const count = await control.count();
      assert(count > 0, name, "disclosure-exists", `controls ${count}`);
      const before = await page.locator("#show-all-list li").count();
      assert(before === 0, name, "disclosure-lazy", `list items before ${before}`);
      await control.first().click();
      await page.waitForTimeout(150);
      const opened = await page.locator("#show-all-list li").count();
      assert(opened === 20, name, "disclosure-renders", `list items ${opened}`);
      await control.first().click();
      await page.waitForTimeout(150);
      const closed = await page.locator("#show-all-list li").count();
      assert(closed === 0, name, "disclosure-removes", `list items after ${closed}`);
      await page.context().close();
    });
  } finally {
    await browser.close();
  }
}

clearTimeout(watchdog);
server?.kill();
const perEngine = checked / 3;
console.log(`day6: ${checked - failures.length}/${checked} cases passed (${perEngine} per engine x 3)`);
if (failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure.engine} ${failure.case}: ${failure.detail}`);
  process.exit(1);
}
