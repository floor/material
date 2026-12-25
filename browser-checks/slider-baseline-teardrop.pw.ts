// scripts/check-slider-baseline-teardrop.ts
/**
 * Baseline slider value label renders as one smooth teardrop (not a pill + separate notch).
 *
 * Verifies in Chromium and WebKit, in both light and dark themes, at value 80:
 *   - 28 px height, min-width 28 px, 4 px inline padding, full radius,
 *     primary fill, inverse-on-surface text, label-medium typography (12/16).
 *   - Enter scale 0 -> 1 from centre bottom (50% 100%).
 *   - One connected painted outline from top to tip apex (no gap, no concave notch/step
 *     where width increases again below the equator).
 *   - Tip apex centred within 0.5 px of the handle centre.
 *   - Standard (non-baseline) slider remains unchanged (44 px height, 48 px min-width).
 *
 *   bun run scripts/check-slider-baseline-teardrop.ts
 */
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { resolve } from "node:path";

import * as sass from "sass";

import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { settle } from "../scripts/browser-settle";

import { engines, test } from "./fixtures";

engines("chromium", "webkit");

const DPR = 2;

const decodePNG = (buf: Buffer): { width: number; height: number; channels: number; data: Uint8Array } => {
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  const parts: Buffer[] = [];
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") { width = data.readUInt32BE(0); height = data.readUInt32BE(4); colorType = data[9]!; }
    else if (type === "IDAT") parts.push(data);
    else if (type === "IEND") break;
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const stride = width * channels;
  const out = new Uint8Array(width * height * channels);
  let p = 0;
  let previous = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[p++]!;
    const line = raw.subarray(p, p + stride);
    p += stride;
    const current = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? current[x - channels]! : 0;
      const b = previous[x]!;
      const c = x >= channels ? previous[x - channels]! : 0;
      let value = line[x]!;
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      current[x] = value & 255;
    }
    out.set(current, y * stride);
    previous = current;
  }
  return { width, height, channels, data: out };
};

let js: string;
let sheet: string;
let server: ReturnType<typeof Bun.serve>;
test.beforeAll(async () => {
const bundle = await Bun.build({ entrypoints: [resolve("src/components/slider/index.ts")], target: "browser", format: "esm", minify: true });
assert(bundle.success, String(bundle.logs));
js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
sheet = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;

server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/slider.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(sheet, { headers: { "Content-Type": "text/css" } });
    return new Response(
      `<!doctype html><html data-theme="baseline" data-theme-mode="light"><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;padding:48px 24px 24px;background:#ff00ff}#host{width:420px}.no-trans,.no-trans *{transition:none!important}.no-trans .mtrl-slider__handle::before{display:none!important}</style></head>
<body><div id="host"></div><script type="module">import createSlider from "/slider.js";window.createSlider=createSlider;window.ready=true;</script></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});
});
test.afterAll(() => { server.stop(true); });

const MODES = [
  { mode: "light" as const, bg: [103, 80, 164] as const, fg: [245, 239, 247] as const },
  { mode: "dark" as const, bg: [208, 188, 255] as const, fg: [50, 47, 53] as const },
];

test("slider baseline teardrop", async ({ launchBrowser, browserName: engineName }) => {
const failures: string[] = [];
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 }, deviceScaleFactor: DPR });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.port}`);
      await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);

      for (const { mode, bg, fg } of MODES) {
        await page.evaluate((m) => {
          document.documentElement.setAttribute("data-theme-mode", m);
          const host = document.getElementById("host")!;
          host.className = "";
          host.innerHTML = "";
          const createSlider = (window as unknown as { createSlider: (c: Record<string, unknown>) => { element: HTMLElement } }).createSlider;
          const slider = createSlider({ variant: "baseline", value: 80, min: 0, max: 100, step: 10, showValueIndicator: true });
          host.append(slider.element);
          const handle = slider.element.querySelector<HTMLElement>(".mtrl-slider__handle")!;
          handle.focus();
        }, mode);
        await settle(page);

        // Verify enter scale 0 -> 1 from centre bottom before disabling transitions
        const animMetrics = await page.evaluate(() => {
          const val = document.querySelector<HTMLElement>(".mtrl-slider--baseline .mtrl-slider__value")!;
          const visibleStyle = getComputedStyle(val);
          const visibleTransform = visibleStyle.transform;
          const visibleOrigin = visibleStyle.transformOrigin;
          val.classList.remove("mtrl-slider__value--visible");
          // Force style recalc with transition disabled to read resting scale(0)
          val.style.transition = "none";
          const hiddenTransform = getComputedStyle(val).transform;
          val.style.transition = "";
          val.classList.add("mtrl-slider__value--visible");
          return { visibleTransform, hiddenTransform, visibleOrigin };
        });

        await page.evaluate(() => {
          document.getElementById("host")!.classList.add("no-trans");
        });
        await settle(page);

        const metrics = await page.evaluate(() => {
          const val = document.querySelector<HTMLElement>(".mtrl-slider--baseline .mtrl-slider__value")!;
          const handle = document.querySelector<HTMLElement>(".mtrl-slider--baseline .mtrl-slider__handle")!;
          const cs = getComputedStyle(val);
          const before = getComputedStyle(val, "::before");
          const after = getComputedStyle(val, "::after");
          const vr = val.getBoundingClientRect();
          const hr = handle.getBoundingClientRect();
          return {
            height: parseFloat(cs.height),
            minWidth: parseFloat(cs.minWidth),
            paddingLeft: parseFloat(cs.paddingLeft),
            paddingRight: parseFloat(cs.paddingRight),
            borderRadius: parseFloat(cs.borderTopLeftRadius),
            backgroundColor: cs.backgroundColor,
            color: cs.color,
            fontSize: parseFloat(cs.fontSize),
            lineHeight: parseFloat(cs.lineHeight),
            beforeContent: before.content,
            afterContent: after.content,
            valRect: { left: vr.left, top: vr.top, right: vr.right, bottom: vr.bottom, width: vr.width, height: vr.height },
            handleRect: { left: hr.left, top: hr.top, right: hr.right, bottom: hr.bottom, width: hr.width, height: hr.height },
          };
        });

        const tag = `${engineName}/${mode}`;
        const expectedBg = `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`;
        const expectedFg = `rgb(${fg[0]}, ${fg[1]}, ${fg[2]})`;

        const check = (cond: boolean, msg: string) => {
          if (!cond) failures.push(`${tag}: ${msg}`);
        };

        check(metrics.height === 28, `height=${metrics.height} expected 28`);
        check(metrics.minWidth === 28, `minWidth=${metrics.minWidth} expected 28`);
        check(metrics.paddingLeft === 4 && metrics.paddingRight === 4, `padding=${metrics.paddingLeft}/${metrics.paddingRight} expected 4/4`);
        check(metrics.borderRadius >= 9999, `borderRadius=${metrics.borderRadius} expected >=9999`);
        check(metrics.backgroundColor === expectedBg, `bg=${metrics.backgroundColor} expected ${expectedBg}`);
        check(metrics.color === expectedFg, `color=${metrics.color} expected ${expectedFg}`);
        check(metrics.fontSize === 12 && metrics.lineHeight === 16, `typography=${metrics.fontSize}/${metrics.lineHeight} expected 12/16`);
        check(metrics.beforeContent !== "none" && metrics.afterContent !== "none", `pseudo before=${metrics.beforeContent} after=${metrics.afterContent}`);
        check(animMetrics.hiddenTransform.startsWith("matrix(0, 0, 0, 0,"), `hidden transform=${animMetrics.hiddenTransform}`);
        check(animMetrics.visibleTransform === "none" || animMetrics.visibleTransform === "matrix(1, 0, 0, 1, 0, 0)", `visible transform=${animMetrics.visibleTransform}`);
        check(animMetrics.visibleOrigin.endsWith(" 28px"), `transformOrigin=${animMetrics.visibleOrigin}`);

        // Screenshot region containing the label and tip, stopping just above the handle
        const clipX = Math.max(0, Math.floor(metrics.valRect.left - 8));
        const clipY = Math.max(0, Math.floor(metrics.valRect.top - 4));
        const clipW = Math.ceil(metrics.valRect.width + 16);
        const clipMaxBottom = Math.floor(metrics.handleRect.top - 1);
        const clipH = Math.max(1, clipMaxBottom - clipY);

        const png = await page.screenshot({ clip: { x: clipX, y: clipY, width: clipW, height: clipH } });
        const img = decodePNG(png);

        const isLabelPixel = (x: number, y: number): boolean => {
          const i = (y * img.width + x) * img.channels;
          const r = img.data[i]!;
          const g = img.data[i + 1]!;
          const b = img.data[i + 2]!;
          // Anything clearly not the #ff00ff (255, 0, 255) page background
          return !(Math.abs(r - 255) < 25 && g < 25 && Math.abs(b - 255) < 25);
        };

        type RowSpan = { y: number; left: number; right: number; width: number; runs: number };
        const rows: RowSpan[] = [];
        for (let y = 0; y < img.height; y++) {
          let runs = 0;
          let inRun = false;
          let left = -1;
          let right = -1;
          for (let x = 0; x < img.width; x++) {
            const painted = isLabelPixel(x, y);
            if (painted && !inRun) {
              runs++;
              inRun = true;
              if (left === -1) left = x;
            } else if (!painted && inRun) {
              inRun = false;
            }
            if (painted) right = x;
          }
          if (runs > 0) rows.push({ y, left, right, width: right - left + 1, runs });
        }

        check(rows.length > 0, "no painted label pixels found");
        if (rows.length > 0) {
          const multiRunRows = rows.filter((r) => r.runs > 1);
          check(multiRunRows.length === 0, `expected 1 contiguous run per row, got ${multiRunRows.length} split rows`);

          // Check vertical continuity (no skipped rows between top and tip apex)
          const firstY = rows[0]!.y;
          const lastY = rows[rows.length - 1]!.y;
          check(rows.length === lastY - firstY + 1, `vertical gap: ${rows.length} painted rows over span ${lastY - firstY + 1}`);

          // Below equator, width must be monotonically non-increasing (<= +2 dev px antialias tolerance)
          const maxWidthRow = rows.reduce((best, r) => (r.width > best.width ? r : best), rows[0]!);
          let maxIncrease = 0;
          let worstY = -1;
          for (let idx = 1; idx < rows.length; idx++) {
            const prev = rows[idx - 1]!;
            const curr = rows[idx]!;
            if (curr.y <= maxWidthRow.y) continue;
            const inc = curr.width - prev.width;
            if (inc > maxIncrease) {
              maxIncrease = inc;
              worstY = curr.y;
            }
          }
          check(maxIncrease <= 2, `concave notch/step below equator: width increased by ${maxIncrease} dev px at y=${worstY}`);

          // Tip apex centred within 0.5 CSS px of handle centre
          const tipRow = rows[rows.length - 1]!;
          const tipCenterCss = clipX + (tipRow.left + tipRow.right + 1) / (2 * DPR);
          const handleCenterCss = metrics.handleRect.left + metrics.handleRect.width / 2;
          const dx = Math.abs(tipCenterCss - handleCenterCss);
          check(dx <= 0.5, `tip apex offset=${dx.toFixed(3)}px (tip=${tipCenterCss.toFixed(2)}, handle=${handleCenterCss.toFixed(2)})`);

          console.log(
            `[${tag}] height=${metrics.height} pad=${metrics.paddingLeft}/${metrics.paddingRight} ` +
              `rows=${rows.length} maxIncrease=${maxIncrease}devpx dx=${dx.toFixed(3)}px`,
          );
        }
      }

      // Verify standard (non-baseline) slider is unchanged
      const stdMetrics = await page.evaluate(() => {
        const host = document.getElementById("host")!;
        host.innerHTML = "";
        const createSlider = (window as unknown as { createSlider: (c: Record<string, unknown>) => { element: HTMLElement } }).createSlider;
        const slider = createSlider({ value: 80, min: 0, max: 100, step: 10, showValueIndicator: true });
        host.append(slider.element);
        const val = slider.element.querySelector<HTMLElement>(".mtrl-slider__value")!;
        const cs = getComputedStyle(val);
        return { height: parseFloat(cs.height), minWidth: parseFloat(cs.minWidth), paddingLeft: parseFloat(cs.paddingLeft) };
      });
      if (stdMetrics.height !== 44 || stdMetrics.minWidth !== 48 || stdMetrics.paddingLeft !== 16) {
        failures.push(`${engineName}/standard: ${JSON.stringify(stdMetrics)} expected 44/48/16`);
      }

      assert.equal(errors.length, 0, `${engineName} page errors: ${errors.join("; ")}`);
    } finally {
      await browser.close();
    }

if (failures.length > 0) {
  console.error("FAILURES:\n" + failures.map((f) => `  - ${f}`).join("\n"));
  throw new Error("FAILURES:\n" + failures.map((f) => `  - ${f}`).join("\n"));
}

console.log("check-slider-baseline-teardrop: PASS (chromium + webkit, light + dark)");
});
