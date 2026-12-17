#!/usr/bin/env bun
/**
 * Deterministic repeated-click check for Scroll Field (Chromium and WebKit).
 *
 * Uses a virtual rAF clock so server CPU load or engine frame cadence cannot
 * cause timing drift, records actual pointerdown hit indices, and verifies:
 *  1. Temp (60..80, start 72): clicking rows 73, 74, 75 spaced 120 ms apart
 *     advances monotonically without stalling, lands on 75 in scroll mode,
 *     and keeps focus on the field container.
 *  2. Unit (["°F", "°C"], start "°F"): clicking "°C" twice (80 ms apart, while
 *     the first tap spring is mid-flight) hits "°C" both times, advances
 *     monotonically to "°C" (never snapping back to "°F") in scroll mode,
 *     and keeps focus on the field container.
 *  3. Held press (160 ms) on a wheel-moving field still stops motion while
 *     held and settles on the held row on release.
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
</style>
<script>
// Virtual rAF + performance.now clock for deterministic frame stepping.
(() => {
  let now = 1000;
  let nextId = 1;
  const queue = new Map();
  Object.defineProperty(performance, "now", { configurable: true, value: () => now });
  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    queue.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    queue.delete(id);
  };
  window.__step = (totalMs, stepMs = 16, onFrame) => {
    const frames = Math.max(1, Math.ceil(totalMs / stepMs));
    for (let i = 0; i < frames; i++) {
      now += Math.min(stepMs, totalMs - i * stepMs);
      const batch = [...queue.entries()];
      queue.clear();
      for (const [, cb] of batch) cb(now);
      if (onFrame) onFrame(now);
    }
  };
})();
</script>
</head><body>
<div id="temp"></div>
<div id="unit"></div>
<div id="hold"></div>
<script type="module">
import { createScrollField } from "/bundle.js";
// These motion cases click fixed points written against the former 200px
// default height.
window.__temp = createScrollField({
  label: "Temp",
  values: Array.from({ length: 21 }, (_, i) => 60 + i),
  value: 72,
  size: "small",
});
window.__temp.element.style.setProperty("--mtrl-scroll-field-height", "200px");
document.getElementById("temp").append(window.__temp.element);

window.__unit = createScrollField({
  label: "Unit",
  values: ["°F", "°C"],
  value: "°F",
  size: "small",
});
window.__unit.element.style.setProperty("--mtrl-scroll-field-height", "200px");
document.getElementById("unit").append(window.__unit.element);

window.__hold = createScrollField({
  label: "Hold",
  values: Array.from({ length: 24 }, (_, i) => i),
  value: 7,
  loop: true,
  size: "small",
});
window.__hold.element.style.setProperty("--mtrl-scroll-field-height", "200px");
document.getElementById("hold").append(window.__hold.element);

window.__hits = { temp: [], unit: [] };
document.querySelector("#temp").addEventListener("pointerdown", (e) => {
  const item = e.target instanceof Element ? e.target.closest(".mtrl-scroll-field__item") : null;
  window.__hits.temp.push(item ? Number(item.dataset.index) : -1);
}, true);
document.querySelector("#unit").addEventListener("pointerdown", (e) => {
  const item = e.target instanceof Element ? e.target.closest(".mtrl-scroll-field__item") : null;
  window.__hits.unit.push(item ? Number(item.dataset.index) : -1);
}, true);

window.__pos = (hostSel) => {
  const host = document.querySelector(hostSel);
  const sel = host.querySelector("[data-selected]");
  if (!sel) return NaN;
  const idx = Number(sel.dataset.index);
  const m = sel.style.transform.match(/translate3d\\(0(?:px)?,\\s*([-\\d.]+)px/);
  const dy = m ? Number(m[1]) : 0;
  const h = sel.getBoundingClientRect().height || 68;
  return Number((idx - dy / h).toFixed(4));
};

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

    const clickVisibleRow = async (hostSel: string, idx: number): Promise<void> => {
      const pt = await page.evaluate(({ hostSel, idx }) => {
        const container = document.querySelector<HTMLElement>(`${hostSel} .mtrl-scroll-field__container`)!;
        const box = container.getBoundingClientRect();
        const item = document.querySelector<HTMLElement>(`${hostSel} .mtrl-scroll-field__item[data-index="${idx}"]`);
        if (!item) throw new Error(`Row ${idx} not mounted in ${hostSel}`);
        const r = item.getBoundingClientRect();
        const top = Math.max(r.top + 4, box.top + 4);
        const bottom = Math.min(r.bottom - 4, box.bottom - 4);
        if (bottom <= top) throw new Error(`Row ${idx} not visible inside container in ${hostSel}`);
        const x = box.left + box.width / 2;
        const y = (top + bottom) / 2;
        const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>(".mtrl-scroll-field__item");
        if (hit?.dataset.index !== String(idx)) {
          throw new Error(`elementFromPoint at (${x},${y}) hit ${hit?.dataset.index ?? "none"}, expected ${idx}`);
        }
        return { x, y };
      }, { hostSel, idx });
      await page.mouse.click(pt.x, pt.y);
    };

    const stepAndRecord = (hostSel: string, totalMs: number): Promise<number[]> =>
      page.evaluate(({ hostSel, totalMs }) => {
        const w = window as unknown as {
          __step: (ms: number, step?: number, cb?: () => void) => void;
          __pos: (sel: string) => number;
        };
        const out: number[] = [];
        w.__step(totalMs, 16, () => out.push(w.__pos(hostSel)));
        return out;
      }, { hostSel, totalMs });

    // (b) Temp: click 73 (idx 13), step 120 ms, click 74 (idx 14), step 120 ms, click 75 (idx 15), step 800 ms
    const tempPositions: number[] = [];
    await clickVisibleRow("#temp", 13);
    tempPositions.push(...await stepAndRecord("#temp", 120));
    await clickVisibleRow("#temp", 14);
    tempPositions.push(...await stepAndRecord("#temp", 120));
    await clickVisibleRow("#temp", 15);
    tempPositions.push(...await stepAndRecord("#temp", 800));

    const resB = await page.evaluate(() => {
      const w = window as unknown as {
        __temp: { getValue: () => unknown; getMode: () => string };
        __hits: { temp: number[] };
      };
      return {
        value: w.__temp.getValue(),
        mode: w.__temp.getMode(),
        hits: w.__hits.temp,
        focused: document.activeElement === document.querySelector("#temp .mtrl-scroll-field__container"),
      };
    });
    const tempMonotonic = tempPositions.every((p, i) => i === 0 || p >= tempPositions[i - 1]! - 0.001);
    // Mid-motion check across the first 18 frames (288 ms): must keep advancing with 0 stalls
    const tempMidStalls = tempPositions.slice(1, 18).filter((p, i) => Math.abs(p - tempPositions[i]!) < 0.001).length;
    check(resB.hits.join(",") === "13,14,15", `${engine} temp 3x: expected hits [13,14,15], got [${resB.hits}]`);
    check(resB.value === 75, `${engine} temp 3x: expected 75, got ${resB.value}`);
    check(resB.mode === "scroll", `${engine} temp 3x: expected scroll mode, got ${resB.mode}`);
    check(resB.focused, `${engine} temp 3x: expected focus on temp container`);
    check(tempMonotonic, `${engine} temp 3x: reversed mid-motion`);
    check(tempMidStalls === 0, `${engine} temp 3x: mid-motion stalls=${tempMidStalls}`);

    // (c) Unit: click °C (idx 1), step 80 ms (mid-flight), click °C (idx 1) again, step 800 ms
    const unitPositions: number[] = [];
    await clickVisibleRow("#unit", 1);
    unitPositions.push(...await stepAndRecord("#unit", 80));
    const unitMidPos = unitPositions[unitPositions.length - 1]!;
    await clickVisibleRow("#unit", 1);
    unitPositions.push(...await stepAndRecord("#unit", 800));

    const resC = await page.evaluate(() => {
      const w = window as unknown as {
        __unit: { getValue: () => unknown; getMode: () => string };
        __hits: { unit: number[] };
      };
      return {
        value: w.__unit.getValue(),
        mode: w.__unit.getMode(),
        hits: w.__hits.unit,
        focused: document.activeElement === document.querySelector("#unit .mtrl-scroll-field__container"),
      };
    });
    const unitMonotonic = unitPositions.every((p, i) => i === 0 || p >= unitPositions[i - 1]! - 0.001);
    check(unitMidPos > 0.05 && unitMidPos < 0.95, `${engine} unit 2x: second click was not mid-flight (pos=${unitMidPos})`);
    check(resC.hits.join(",") === "1,1", `${engine} unit 2x: expected hits [1,1], got [${resC.hits}]`);
    check(resC.value === "°C", `${engine} unit 2x: expected °C, got ${resC.value}`);
    check(resC.mode === "scroll", `${engine} unit 2x: expected scroll mode, got ${resC.mode}`);
    check(resC.focused, `${engine} unit 2x: expected focus on unit container`);
    check(unitMonotonic, `${engine} unit 2x: reversed mid-motion`);

    // A fixed second click can land just below the departing last row.
    // Draw the first frame at t=0 so the 80 ms sample is in blank space.
    const unitBox = (await page.locator("#unit .mtrl-scroll-field__container").boundingBox())!;
    await page.evaluate(() => {
      const w = window as unknown as {
        __unit: { setIndex(index: number, opts: { force: boolean }): void };
        __hits: { unit: number[] };
      };
      w.__unit.setIndex(0, { force: true });
      w.__hits.unit.length = 0;
    });
    const fixedClick = () => page.mouse.click(unitBox.x + unitBox.width / 2, unitBox.y + 0.85 * unitBox.height);
    await fixedClick();
    await stepAndRecord("#unit", 0);
    const beforeBlank = await stepAndRecord("#unit", 80);
    await fixedClick();
    const afterBlank = await stepAndRecord("#unit", 800);
    const blank = await page.evaluate(() => {
      const w = window as unknown as { __unit: { getValue(): unknown }; __hits: { unit: number[] } };
      return { value: w.__unit.getValue(), hits: w.__hits.unit };
    });
    console.log(engine, "fixed 85% at 80 ms", blank, beforeBlank.at(-1), afterBlank[0]);
    check(blank.hits.join(",") === "1,-1", `${engine} expected °C then empty space, got ${blank.hits}`);
    check(blank.value === "°C", `${engine} blank second tap lost °C`);
    check(afterBlank[0]! > beforeBlank.at(-1)!, `${engine} blank second tap interrupted the spring`);

    // (d) Held press (160 ms) on a wheel-moving field still stops motion and settles on held row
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
    await stepAndRecord("#hold", 80);
    await page.mouse.move(holdX, holdY);
    await page.mouse.down();
    const heldAt = await page.evaluate(() => (window as unknown as { __pos: (s: string) => number }).__pos("#hold"));
    await stepAndRecord("#hold", 160);
    const heldAfter = await page.evaluate(() => (window as unknown as { __pos: (s: string) => number }).__pos("#hold"));
    await page.mouse.up();
    await stepAndRecord("#hold", 640);
    const settledVal = await page.evaluate(() => (window as unknown as { __hold: { getValue: () => number } }).__hold.getValue());
    check(Math.abs(heldAfter - heldAt) < 0.001, `${engine} hold: moved while held (${heldAt} -> ${heldAfter})`);
    check(settledVal === ((Math.round(heldAt) % 24) + 24) % 24, `${engine} hold: expected ${Math.round(heldAt)}, got ${settledVal}`);

    console.log(`${engine}: temp=${resB.value} hits=[${resB.hits}] stalls=${tempMidStalls} | unit=${resC.value} hits=[${resC.hits}] mid=${unitMidPos.toFixed(2)} | hold=${settledVal}`);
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
