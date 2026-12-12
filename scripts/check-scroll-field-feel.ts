#!/usr/bin/env bun
// Scroll field smoothness and precision invariants in Chromium and WebKit.
// Holds the v3.18.1 time-picker baseline feel on the shared core/scroll engine:
// - detached creation -> mounted CSS pitch rebases with zero teleport
// - 5-row pool wrap never causes a pitch spike
// - slow drag & drag-stop-release move exact rows with no step larger than input
// - 10 mouse wheel notches move exactly 10 rows smoothly on core/scroll's spring
// - continuous trackpad pixel wheel follows smoothly (no 16px chunking)
// - fast flick travels within v3.18.1's +/-1 row band in both engines
// - every gesture settles with 0px landing error
//
//   bun run scripts/check-scroll-field-feel.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type BrowserContext, type Page } from "playwright";
import { compileString, Logger } from "sass";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;
const css = [compile("themes/baseline"), compile("base/reset"), compile("components/scroll-field")].join("\n");

const entry = "scroll-field-feel-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "scroll-field-feel-fixture",
    setup(build) {
      build.onResolve({ filter: /^scroll-field-feel-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      build.onLoad({ filter: /scroll-field-feel-entry\.ts$/ }, () => ({
        contents: `
          import { createScrollField } from "./src/components/scroll-field";
          window.createScrollField = createScrollField;
        `,
        loader: "ts",
      }));
    },
  }],
});
assert.ok(bundle.success, bundle.logs.map((l) => l.message).join("\n"));
const js = await bundle.outputs[0]!.text();

const html = `<!doctype html><html><head>
  <style>${css}</style>
  <style>body{margin:40px;font-family:sans-serif;}</style>
</head><body>
  <div id="host"></div>
  <script>${js}</script>
  <script>
    let sf = null;
    window.__reset = () => {
      const host = document.getElementById("host");
      if (sf) sf.destroy();
      host.innerHTML = "";
      const values = Array.from({ length: 60 }, (_, i) => i);
      sf = window.createScrollField({ values, value: 30, loop: true, format: (v) => String(v).padStart(2, "0") });
      host.append(sf.element);
      window.__sf = sf;
      window.__field = sf.fieldElement;
    };
    window.__reset();
  </script>
</body></html>`;

interface TraceResult {
  startVal: number;
  endVal: number;
  totalRows: number;
  flips: number;
  firstMoveStepPx: number;
  maxStepPx: number;
  maxFsJump: number;
  landingErrPx: number;
}

const runEngine = async (engine: "Chromium" | "WebKit", page: Page): Promise<void> => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(html, { waitUntil: "load" });

  const runGesture = async (
    name: string,
    fn: (box: { x: number; y: number; width: number; height: number }, pitch: number) => Promise<void>,
  ): Promise<TraceResult> => {
    await page.evaluate(() => (window as unknown as { __reset: () => void }).__reset());
    await page.waitForTimeout(80);
    const info = await page.evaluate(() => {
      const f = (window as unknown as { __field: HTMLElement }).__field;
      const r = f.getBoundingClientRect();
      const cs = getComputedStyle(f);
      const p = Number.parseFloat(cs.getPropertyValue("--mtrl-scroll-field-pitch")) || 82;
      return { box: { x: r.x, y: r.y, width: r.width, height: r.height }, pitch: p };
    });

    await page.evaluate(() => {
      const w = window as unknown as {
        __field: HTMLElement;
        __frames: Array<{ t: number; val: number; offset: number; fs: number }>;
        __recording: boolean;
      };
      w.__frames = [];
      w.__recording = true;
      const sample = (t: number) => {
        if (!w.__recording) return;
        const sel = w.__field.querySelector<HTMLElement>("[data-selected]");
        const val = Number(w.__field.getAttribute("aria-valuenow"));
        const offset = sel ? Number.parseFloat(sel.style.getPropertyValue("--mtrl-scroll-field-offset")) || 0 : 0;
        const fs = sel ? Number.parseFloat(getComputedStyle(sel.querySelector("span") || sel).fontSize) : 0;
        w.__frames.push({ t, val, offset, fs });
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });

    await fn(info.box, info.pitch);
    await page.waitForFunction(() => !(window as unknown as { __sf: { moving: () => boolean } }).__sf.moving(), { timeout: 3000 });
    await page.waitForTimeout(50);

    const res = await page.evaluate((pitch) => {
      const w = window as unknown as {
        __frames: Array<{ t: number; val: number; offset: number; fs: number }>;
        __recording: boolean;
      };
      w.__recording = false;
      const frames = w.__frames;
      const unwrap = (v: number, prev: number) => {
        let d = v - prev;
        if (d > 30) d -= 60;
        if (d < -30) d += 60;
        return d;
      };
      let cumRows = 0;
      const posPx: number[] = [];
      for (let i = 0; i < frames.length; i++) {
        if (i > 0) cumRows += unwrap(frames[i]!.val, frames[i - 1]!.val);
        posPx.push((cumRows - frames[i]!.offset) * pitch);
      }
      let firstMoveStepPx = 0;
      let maxStepPx = 0;
      let maxFsJump = 0;
      let flips = 0;
      for (let i = 1; i < frames.length; i++) {
        const step = Math.abs(posPx[i]! - posPx[i - 1]!);
        if (firstMoveStepPx === 0 && step > 0.2) firstMoveStepPx = step;
        if (step > maxStepPx) maxStepPx = step;
        const fsd = Math.abs(frames[i]!.fs - frames[i - 1]!.fs);
        if (fsd > maxFsJump) maxFsJump = fsd;
        if (frames[i]!.val !== frames[i - 1]!.val) flips++;
      }
      const startVal = frames[0]?.val ?? 30;
      const endVal = frames[frames.length - 1]?.val ?? 30;
      const totalRows = (posPx[posPx.length - 1]! - posPx[0]!) / pitch;
      const landingErrPx = Math.abs(frames[frames.length - 1]!.offset) * pitch;
      return { startVal, endVal, totalRows, flips, firstMoveStepPx, maxStepPx, maxFsJump, landingErrPx };
    }, info.pitch);

    console.log(`${engine} ${name}:`, JSON.stringify(res));
    return res;
  };

  // 1. Slow drag 3 rows.
  const slow = await runGesture("slow-drag-3", async (box, pitch) => {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    const dist = 3 * pitch;
    for (let i = 1; i <= 40; i++) {
      await page.mouse.move(cx, cy - (dist * i) / 40);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
  });
  assert.ok(Math.abs(slow.totalRows - 3) < 0.05, `${engine} slow-drag-3 rows: ${slow.totalRows}`);
  assert.equal(slow.flips, 3, `${engine} slow-drag-3 flips: ${slow.flips}`);
  assert.ok(slow.firstMoveStepPx <= 6.5, `${engine} slow-drag-3 first step: ${slow.firstMoveStepPx}`);
  assert.ok(slow.maxStepPx <= 14, `${engine} slow-drag-3 max step: ${slow.maxStepPx}`);
  assert.ok(slow.maxFsJump <= 1.5, `${engine} slow-drag-3 font jump: ${slow.maxFsJump}`);
  assert.equal(slow.landingErrPx, 0, `${engine} slow-drag-3 landing: ${slow.landingErrPx}`);

  // 2. Fast flick (v3.18.1 baseline: 6 rows Chromium, 7 rows WebKit, tolerance +/-1).
  const flick = await runGesture("fast-flick", async (box, pitch) => {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 5; i++) {
      await page.mouse.move(cx, cy - i * (pitch * 0.45));
      await page.waitForTimeout(12);
    }
    await page.mouse.up();
  });
  const expectedFlick = engine === "Chromium" ? 6 : 7;
  assert.ok(
    flick.totalRows >= expectedFlick - 1 && flick.totalRows <= expectedFlick + 1,
    `${engine} fast-flick rows: ${flick.totalRows} (expected ${expectedFlick} +/- 1)`,
  );
  assert.equal(flick.landingErrPx, 0, `${engine} fast-flick landing: ${flick.landingErrPx}`);

  // 3. Drag 1 row, pause 180ms, release (must settle on +1 without flinging).
  const stopRel = await runGesture("drag-stop-release", async (box, pitch) => {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(cx, cy - (pitch * i) / 15);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(180);
    await page.mouse.up();
  });
  assert.ok(Math.abs(stopRel.totalRows - 1) < 0.05, `${engine} drag-stop-release rows: ${stopRel.totalRows}`);
  assert.equal(stopRel.flips, 1, `${engine} drag-stop-release flips: ${stopRel.flips}`);
  assert.ok(stopRel.firstMoveStepPx <= 5, `${engine} drag-stop-release first step: ${stopRel.firstMoveStepPx}`);
  assert.ok(stopRel.maxFsJump <= 1.5, `${engine} drag-stop-release font jump: ${stopRel.maxFsJump}`);
  assert.equal(stopRel.landingErrPx, 0, `${engine} drag-stop-release landing: ${stopRel.landingErrPx}`);

  // 4. 10 discrete mouse wheel notches -> exactly 10 rows, smooth spring start.
  const notches = await runGesture("10-wheel-notches", async (box) => {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 10; i++) {
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(40);
    }
  });
  assert.ok(Math.abs(notches.totalRows - 10) < 0.05, `${engine} 10-wheel-notches rows: ${notches.totalRows}`);
  assert.equal(notches.flips, 10, `${engine} 10-wheel-notches flips: ${notches.flips}`);
  assert.ok(notches.firstMoveStepPx <= 12, `${engine} 10-wheel-notches first step: ${notches.firstMoveStepPx}`);
  assert.equal(notches.landingErrPx, 0, `${engine} 10-wheel-notches landing: ${notches.landingErrPx}`);

  // 5. Continuous trackpad pixel wheel (15 x 16px = 240px -> 3 rows, smooth spring follow).
  const trackpad = await runGesture("trackpad-wheel", async (box) => {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 15; i++) {
      await page.mouse.wheel(0, 16);
      await page.waitForTimeout(16);
    }
  });
  assert.ok(Math.abs(trackpad.totalRows - 3) < 0.05, `${engine} trackpad-wheel rows: ${trackpad.totalRows}`);
  assert.equal(trackpad.flips, 3, `${engine} trackpad-wheel flips: ${trackpad.flips}`);
  assert.ok(trackpad.firstMoveStepPx <= 3.5, `${engine} trackpad-wheel first step: ${trackpad.firstMoveStepPx}`);
  assert.ok(trackpad.maxStepPx <= 12, `${engine} trackpad-wheel max step: ${trackpad.maxStepPx}`);
  assert.equal(trackpad.landingErrPx, 0, `${engine} trackpad-wheel landing: ${trackpad.landingErrPx}`);

  assert.deepEqual(errors, [], `${engine} page errors: ${errors.join("; ")}`);
};

// Chromium
{
  const browser = await launchChromium();
  const context: BrowserContext = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const page = await context.newPage();
  try {
    await runEngine("Chromium", page);
  } finally {
    await browser.close();
  }
}

// WebKit
{
  const browser = await webkit.launch();
  const context: BrowserContext = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const page = await context.newPage();
  try {
    await runEngine("WebKit", page);
  } finally {
    await browser.close();
  }
}

console.log("scroll-field feel: PASS (Chromium + WebKit)");
