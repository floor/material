// scripts/check-timepicker-scroll-bounds.ts
/**
 * Scroll time picker ARIA bounds (`aria-valuemin`, `aria-valuemax`,
 * `aria-valuenow`, `aria-valuetext`) with `minTime` / `maxTime` limits across
 * Chromium, Firefox, and WebKit, against the built `./dist` package.
 *
 * - M3 time picker accessibility (https://m3.material.io/components/time-pickers/accessibility):
 *   scroll time picker hour and minute fields act as rotors (exposed on the web as spinbuttons).
 * - W3C ARIA Authoring Practices Guide — Spinbutton Pattern
 *   (https://www.w3.org/WAI/ARIA/apg/patterns/spinbutton/):
 *   `aria-valuemin` and `aria-valuemax` declare the selectable minimum and maximum
 *   values; when time limits restrict which values can be reached, they must reflect
 *   the reachable values for each field and update as other fields or AM/PM change.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

const repoRoot = resolve(import.meta.dir, "..");
const dist = resolve(repoRoot, "dist");

const html = `<!doctype html><html lang="en" data-theme="baseline"><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css">
<body style="margin:24px;min-height:1400px"><div id="host" style="width:280px"></div>
<script type="module">
import { createTimePicker } from "/dist/components/timepicker/index.js";
window.mount = async (options) => {
  const host = document.getElementById("host");
  if (window.picker) window.picker.destroy();
  host.replaceChildren();
  const openAfterMount = options.inline === false && options.open === true;
  window.picker = createTimePicker({ type: "scroll", inline: true, ...options, ...(openAfterMount ? { open: false } : {}) });
  host.append(window.picker.element);
  if (openAfterMount) window.picker.open();
  for (let attempt = 0; attempt < 500 && !document.querySelector('[role="spinbutton"]'); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};
window.readFields = () => {
  const out = {};
  for (const el of document.querySelectorAll('[role="spinbutton"]')) {
    const unit = el.getAttribute("data-type");
    out[unit] = {
      min: el.getAttribute("aria-valuemin"),
      max: el.getAttribute("aria-valuemax"),
      now: el.getAttribute("aria-valuenow"),
      text: el.getAttribute("aria-valuetext"),
    };
  }
  return out;
};
window.ready = true;
</script>`;

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const p = new URL(req.url).pathname;
      if (p === "/") return new Response(html, { headers: { "content-type": "text/html" } });
      if (p.startsWith("/dist/")) {
        const filename = resolve(dist, p.slice(6));
        if (!filename.startsWith(dist + "/")) return new Response("", { status: 404 });
        const file = Bun.file(filename);
        if (await file.exists()) return new Response(file);
      }
      return new Response("", { status: 404 });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});


type FieldAria = { min: string | null; max: string | null; now: string | null; text: string | null };
type Fields = Record<string, FieldAria>;

const failures: string[] = [];
let checks = 0;

const runEngine = async (name: string, page: Page): Promise<void> => {
  const check = async (label: string, fn: () => Promise<void>) => {
    checks++;
    try { await fn(); } catch (error) {
      failures.push(`${name}: ${label}: ${(error as Error).message.split("\n")[0]}`);
    }
  };
  const mount = (options: Record<string, unknown>) =>
    page.evaluate(opts => (window as unknown as { mount: (o: Record<string, unknown>) => Promise<void> }).mount(opts), options);
  const read = (): Promise<Fields> =>
    page.evaluate(() => (window as unknown as { readFields: () => Fields }).readFields());

  await page.emulateMedia({ reducedMotion: "reduce" });

  await check("12h 07:00-09:30 announces reachable hour 7..9 and updates minute max to 30 at hour 9", async () => {
    await mount({ format: "12h", minTime: "07:00", maxTime: "09:30", value: "07:20" });
    const at7 = await read();
    console.log(`${name} 12h 07:00-09:30 @07:20:`, JSON.stringify(at7));
    assert.equal(at7.hour.min, "7", `hour min at 07:20 was ${at7.hour.min}`);
    assert.equal(at7.hour.max, "9", `hour max at 07:20 was ${at7.hour.max}`);
    assert.equal(at7.hour.now, "7");
    assert.ok(at7.hour.text?.includes("7"), `hour valuetext was ${at7.hour.text}`);
    assert.equal(at7.minute.min, "0");
    assert.equal(at7.minute.max, "59");
    assert.equal(at7.minute.now, "20");

    await page.locator('[data-type="hour"]').focus();
    await page.keyboard.press("End");
    const at9 = await read();
    console.log(`${name} 12h 07:00-09:30 @09:20:`, JSON.stringify(at9));
    assert.equal(at9.hour.now, "9");
    assert.equal(at9.minute.min, "0");
    assert.equal(at9.minute.max, "30", `minute max at 09:20 was ${at9.minute.max}`);
  });

  await check("24h 07:15-09:30 updates minute min/max across hours 7, 8, 9", async () => {
    await mount({ format: "24h", minTime: "07:15", maxTime: "09:30", value: "07:20" });
    const at7 = await read();
    console.log(`${name} 24h 07:15-09:30 @07:20:`, JSON.stringify(at7));
    assert.equal(at7.hour.min, "7");
    assert.equal(at7.hour.max, "9");
    assert.equal(at7.minute.min, "15", `minute min at 07:20 was ${at7.minute.min}`);
    assert.equal(at7.minute.max, "59");

    await page.locator('[data-type="hour"]').focus();
    await page.keyboard.press("ArrowDown");
    const at8 = await read();
    assert.equal(at8.hour.now, "8");
    assert.equal(at8.minute.min, "0", `minute min at 08:20 was ${at8.minute.min}`);
    assert.equal(at8.minute.max, "59");

    await page.keyboard.press("ArrowDown");
    const at9 = await read();
    assert.equal(at9.hour.now, "9");
    assert.equal(at9.minute.min, "0");
    assert.equal(at9.minute.max, "30", `minute max at 09:20 was ${at9.minute.max}`);
  });

  await check("seconds 07:15:20-07:15:45 announces 7..7, 15..15, 20..45", async () => {
    await mount({ format: "24h", showSeconds: true, minTime: "07:15:20", maxTime: "07:15:45", value: "07:15:30" });
    const f = await read();
    console.log(`${name} seconds 07:15:20-07:15:45:`, JSON.stringify(f));
    assert.equal(f.hour.min, "7");
    assert.equal(f.hour.max, "7");
    assert.equal(f.minute.min, "15");
    assert.equal(f.minute.max, "15");
    assert.equal(f.second.min, "20");
    assert.equal(f.second.max, "45");
    assert.equal(f.second.now, "30");
  });

  await check("12h crossing AM/PM 10:00-14:30 updates hour bounds when period switches", async () => {
    await mount({ format: "12h", minTime: "10:00", maxTime: "14:30", value: "11:00" });
    const am = await read();
    console.log(`${name} 12h 10:00-14:30 AM:`, JSON.stringify(am));
    assert.equal(am.hour.min, "10");
    assert.equal(am.hour.max, "11");

    await page.locator(".mtrl-time-picker__period-pm").click();
    const pm = await read();
    console.log(`${name} 12h 10:00-14:30 PM:`, JSON.stringify(pm));
    assert.equal(pm.hour.min, "1");
    assert.equal(pm.hour.max, "12");
  });

  await check("without limits keeps full ranges", async () => {
    await mount({ format: "12h", value: "07:20" });
    const f12 = await read();
    assert.equal(f12.hour.min, "1");
    assert.equal(f12.hour.max, "12");
    assert.equal(f12.minute.min, "0");
    assert.equal(f12.minute.max, "59");
    await mount({ format: "24h", value: "07:20" });
    const f24 = await read();
    assert.equal(f24.hour.min, "0");
    assert.equal(f24.hour.max, "23");
  });

  await check("Space moves Hour to Minute to OK like Enter without scrolling the page", async () => {
    await mount({ format: "12h", value: "07:20", inline: true });
    const hourInline = page.locator('[role="spinbutton"][data-type="hour"]');
    await hourInline.focus();
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-type") === "hour");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-type")), "hour", "inline Hour must have focus before Space");
    await page.keyboard.press("Space");
    const afterInlineSpace = await page.evaluate(() => ({
      activeType: document.activeElement?.getAttribute("data-type"),
      scrollY: window.scrollY,
    }));
    assert.equal(afterInlineSpace.activeType, "minute", "inline Space should move Hour -> Minute");
    assert.equal(afterInlineSpace.scrollY, 0, "Space on a scroll spinbutton must not scroll the page");

    await mount({ format: "12h", value: "07:20", inline: false, open: true });
    await page.locator("dialog[open]").waitFor();
    const hourDialog = page.locator('dialog[open] [role="spinbutton"][data-type="hour"]');
    await hourDialog.focus();
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-type") === "hour");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-type")), "hour", "dialog Hour must have focus before Space");
    await page.keyboard.press("Space");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-type")), "minute", "dialog Space should move Hour -> Minute");
    await page.keyboard.press("Space");
    const afterLastSpace = await page.evaluate(() => ({
      isConfirm: document.activeElement?.classList.contains("mtrl-time-picker__confirm") ?? false,
      dialogOpen: (window as unknown as { picker: { isOpen: () => boolean } }).picker.isOpen(),
    }));
    assert.equal(afterLastSpace.isConfirm, true, "dialog Space on last field should focus OK");
    assert.equal(afterLastSpace.dialogOpen, true, "dialog Space moving focus to OK must not prematurely close the dialog");
  });
};

// The script ran Chromium, Firefox and WebKit.
engines("chromium", "firefox", "webkit");
// The script launched Chromium with chromium.launch().
test.use({ plainChromium: true });

test.use({ contextOptions: { viewport: { width: 400, height: 500 } } });

test("timepicker-scroll-bounds", async ({ page, browserName: name }) => {
  page.on("pageerror", error => failures.push(`${name}: ${error.message}`));
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  await runEngine(name, page);

  if (failures.length) {
    console.error(failures.join("\n"));
    console.error(`${failures.length} of ${checks} checks failed`);
    throw new Error(`${failures.length} of ${checks} checks failed`);
  }
  console.log(`timepicker-scroll-bounds: ${checks} checks pass`);
});
