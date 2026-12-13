#!/usr/bin/env bun
/**
 * Repeated clicks on non-selected scroll-field items (Chromium and WebKit).
 *
 * Verifies:
 *  1. Clicking the item below 3 times, 120 ms apart, smoothly retargets without
 *     stopping/restarting and lands 3 rows down (72 -> 75) with focus on the field.
 *  2. Clicking a 2-item field's non-selected option ("°C") twice while moving
 *     lands on "°C" (never snapping back to "°F") in scroll mode.
 *  3. A held press on a moving field (pointerdown held 150 ms before release)
 *     still catches and stops the motion on the held row.
 *
 *   bun run scripts/check-scroll-field-repeat.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { webkit, type Browser } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");

const css = compileString('@use "components/scroll-field";', {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
}).css;

const built = await Bun.build({
  entrypoints: [resolve(root, "src/components/scroll-field/index.ts")],
  format: "esm",
  target: "browser",
});
if (!built.success) {
  throw new Error("Bundle failed: " + built.logs.map((l) => l.message).join("\n"));
}
const jsText = await built.outputs[0]!.text();

const html = `<!doctype html><html data-theme="baseline"><head><meta charset="utf-8"><style>
body { margin: 24px; font-family: sans-serif; display: flex; gap: 32px; }
${css}
</style></head><body>
<div id="temp"></div>
<div id="unit"></div>
<div id="hold"></div>
<script type="module">
import { createScrollField } from "/bundle.js";
window.__temp = createScrollField({
  label: "Temp",
  values: Array.from({ length: 21 }, (_, i) => 60 + i),
  value: 72,
  size: "small",
});
document.getElementById("temp").append(window.__temp.element);

window.__unit = createScrollField({
  label: "Unit",
  values: ["°F", "°C"],
  value: "°F",
  size: "small",
});
document.getElementById("unit").append(window.__unit.element);

window.__hold = createScrollField({
  label: "Hold",
  values: Array.from({ length: 24 }, (_, i) => i),
  value: 7,
  loop: true,
  size: "small",
});
document.getElementById("hold").append(window.__hold.element);
window.__ready = true;
</script></body></html>`;

const server = Bun.serve({
  port: 0,
  fetch(req) {
    const p = new URL(req.url).pathname;
    if (p === "/") return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
    if (p === "/bundle.js") return new Response(jsText, { headers: { "content-type": "application/javascript; charset=utf-8" } });
    return new Response("Not found", { status: 404 });
  },
});

const failures: string[] = [];
const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
};

const runEngine = async (engine: "chromium" | "webkit"): Promise<void> => {
  let browser: Browser | undefined;
  const ctx = engine === "chromium"
    ? await launchChromium({ viewport: { width: 960, height: 640 } })
    : await (browser = await webkit.launch()).newContext({ viewport: { width: 960, height: 640 } });

  try {
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean((window as unknown as Record<string, unknown>).__ready));
    await page.waitForTimeout(100);

    const sampleFrames = (hostSel: string, durationMs: number) =>
      page.evaluate(({ hostSel, durationMs }) => new Promise<{ positions: number[]; stops: number }>((resolve) => {
        const host = document.querySelector(hostSel)!;
        const positions: number[] = [];
        const start = performance.now();
        const read = () => {
          const sel = host.querySelector<HTMLElement>("[data-selected]");
          if (!sel) return NaN;
          const idx = Number(sel.dataset.index);
          const m = sel.style.transform.match(/translate3d\(0(?:px)?,\s*([-\d.]+)px/);
          const dy = m ? Number(m[1]) : 0;
          const h = sel.getBoundingClientRect().height || 68;
          return Number((idx - dy / h).toFixed(3));
        };
        const tick = () => {
          positions.push(read());
          if (performance.now() - start < durationMs) requestAnimationFrame(tick);
          else {
            const firstMove = positions.findIndex((v, i) => i > 0 && Math.abs(v - positions[0]!) > 0.01);
            const last = positions[positions.length - 1]!;
            let lastMove = positions.length - 1;
            while (lastMove > 0 && Math.abs(positions[lastMove]! - last) < 0.005) lastMove--;
            let stops = 0;
            if (firstMove > 0 && lastMove > firstMove) {
              for (let i = firstMove + 1; i <= lastMove; i++) {
                if (Math.abs(positions[i]! - positions[i - 1]!) < 0.002) stops++;
              }
            }
            resolve({ positions, stops });
          }
        };
        requestAnimationFrame(tick);
      }), { hostSel, durationMs });

    // (b) Temp: click the next items below (73, 74, 75) 3 times, 120 ms apart
    const tempBox = (await page.locator("#temp .mtrl-scroll-field__container").boundingBox())!;
    const clickRow = async (hostSel: string, box: { x: number; y: number; width: number; height: number }, idx: number) => {
      const pt = await page.evaluate(({ hostSel, box, idx }) => {
        const el = document.querySelector<HTMLElement>(`${hostSel} .mtrl-scroll-field__item[data-index="${idx}"]`);
        if (!el) return { x: box.x + box.width / 2, y: box.y + box.height - 12 };
        const r = el.getBoundingClientRect();
        const top = Math.max(r.top + 4, box.y + 4);
        const bottom = Math.min(r.bottom - 4, box.y + box.height - 4);
        return { x: box.x + box.width / 2, y: (top + bottom) / 2 };
      }, { hostSel, box, idx });
      await page.mouse.click(pt.x, pt.y);
    };

    const framesPromiseB = sampleFrames("#temp", 950);
    await page.waitForTimeout(30);
    for (const targetIdx of [13, 14, 15]) {
      await clickRow("#temp", tempBox, targetIdx);
      if (targetIdx < 15) await page.waitForTimeout(120);
    }
    const framesB = await framesPromiseB;
    await page.waitForTimeout(450);
    const resB = await page.evaluate(() => {
      const sf = (window as unknown as { __temp: { getValue: () => unknown; getMode: () => string } }).__temp;
      return {
        value: sf.getValue(),
        mode: sf.getMode(),
        focused: document.activeElement === document.querySelector("#temp .mtrl-scroll-field__container"),
      };
    });
    check(resB.value === 75, `${engine} temp 3x: expected 75, got ${resB.value} (midStops=${framesB.stops})`);
    check(resB.mode === "scroll", `${engine} temp 3x: expected scroll mode, got ${resB.mode}`);
    check(resB.focused, `${engine} temp 3x: expected focus on temp container`);
    check(framesB.stops <= 1, `${engine} temp 3x: choppy mid-motion stops=${framesB.stops}`);

    // (c) Unit: click °C twice, 80 ms apart
    const unitBox = (await page.locator("#unit .mtrl-scroll-field__container").boundingBox())!;
    const unitBelowX = unitBox.x + unitBox.width / 2;
    const unitBelowY = unitBox.y + unitBox.height / 2 + 68;

    const framesPromiseC = sampleFrames("#unit", 750);
    await page.waitForTimeout(30);
    await page.mouse.click(unitBelowX, unitBelowY);
    await page.waitForTimeout(80);
    await page.mouse.click(unitBelowX, unitBelowY);
    const framesC = await framesPromiseC;
    await page.waitForTimeout(450);
    const resC = await page.evaluate(() => {
      const sf = (window as unknown as { __unit: { getValue: () => unknown; getMode: () => string } }).__unit;
      return {
        value: sf.getValue(),
        mode: sf.getMode(),
        focused: document.activeElement === document.querySelector("#unit .mtrl-scroll-field__container"),
      };
    });
    check(resC.value === "°C", `${engine} unit 2x: expected °C, got ${resC.value} (midStops=${framesC.stops})`);
    check(resC.mode === "scroll", `${engine} unit 2x: expected scroll mode, got ${resC.mode}`);
    check(resC.focused, `${engine} unit 2x: expected focus on unit container`);

    // (d) Held press (150 ms) on a moving field still stops it
    const holdBox = (await page.locator("#hold .mtrl-scroll-field__container").boundingBox())!;
    const holdX = holdBox.x + holdBox.width / 2;
    const holdY = holdBox.y + holdBox.height / 2 + 68;
    await page.evaluate(() => {
      const list = document.querySelector("#hold .mtrl-scroll-field__list")!;
      for (let i = 0; i < 6; i++) {
        const ev = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100 });
        Object.defineProperty(ev, "wheelDeltaY", { value: -120 });
        list.dispatchEvent(ev);
      }
    });
    await page.waitForTimeout(80);
    await page.mouse.move(holdX, holdY);
    await page.mouse.down();
    const heldAt = await page.evaluate(() => {
      const sel = document.querySelector<HTMLElement>("#hold [data-selected]")!;
      const idx = Number(sel.dataset.index);
      const m = sel.style.transform.match(/translate3d\(0(?:px)?,\s*([-\d.]+)px/);
      const dy = m ? Number(m[1]) : 0;
      const h = sel.getBoundingClientRect().height || 68;
      return idx - dy / h;
    });
    await page.waitForTimeout(160);
    const heldAfter = await page.evaluate(() => {
      const sel = document.querySelector<HTMLElement>("#hold [data-selected]")!;
      const idx = Number(sel.dataset.index);
      const m = sel.style.transform.match(/translate3d\(0(?:px)?,\s*([-\d.]+)px/);
      const dy = m ? Number(m[1]) : 0;
      const h = sel.getBoundingClientRect().height || 68;
      return idx - dy / h;
    });
    await page.mouse.up();
    await page.waitForTimeout(450);
    const settledVal = await page.evaluate(() => (window as unknown as { __hold: { getValue: () => number } }).__hold.getValue());
    check(Math.abs(heldAfter - heldAt) < 0.05, `${engine} hold: moved while held (${heldAt.toFixed(2)} -> ${heldAfter.toFixed(2)})`);
    check(settledVal === ((Math.round(heldAt) % 24) + 24) % 24, `${engine} hold: expected settle near ${Math.round(heldAt)}, got ${settledVal}`);

    console.log(`${engine}: temp=${resB.value} (stops=${framesB.stops}) unit=${resC.value} (stops=${framesC.stops}) hold=${settledVal}`);
  } finally {
    await ctx.close();
    if (browser) await browser.close();
  }
};

try {
  await runEngine("chromium");
  await runEngine("webkit");
} finally {
  server.stop();
}

for (const f of failures) console.error("FAIL:", f);
assert.deepEqual(failures, [], `Scroll-field repeat-click check: ${failures.length} failures`);
console.log("Scroll-field repeat-click check passed in Chromium and WebKit.");
