// browser-checks/progress-wave-ramp.pw.ts
/**
 * The wavy progress indicator's amplitude follows the value, not the clock.
 *
 * The wave was flat below 10% and above 95% of the range and popped in over
 * a 500 ms time fade when the value crossed 10% (the owner's report): a
 * determinate wave at 5% drew a straight line and one that crossed 10%
 * appeared only after the fade. The amplitude fraction now follows the value
 * — 0 at 0%, a smoothstep to full at the ramp-start fraction (default 10%),
 * full until the ramp-end fraction (default 90%), a smoothstep back to 0 at
 * 100% — so a value inside a ramp draws a proportionally shorter wave at
 * once, with no time-based pop; the value's own tween still eases a large
 * jump. Indeterminate keeps its full wave.
 *
 * The check mounts a linear wavy indicator at values across the range,
 * samples the canvas's painted vertical extent (the wave's crest height
 * above the flat line), and asserts the ramp; it also jumps the value
 * across the ramp without a tween and asserts the wave is already there.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import * as sass from "sass";

import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { settle } from "../scripts/browser-settle";
import { engines, test, type Page } from "./fixtures";

/** The painted vertical extent of the indicator's canvas, in canvas pixels. */
const extentAt = (page: Page, value: number, animate = false) =>
  page.evaluate(async ({ value, animate }) => {
    const w = window as unknown as {
      progress: { setValue: (v: number, animate?: boolean) => void; element: HTMLElement };
    };
    w.progress.setValue(value, animate);
    await new Promise((resolve) => setTimeout(resolve, animate ? 700 : 120));
    const canvas = w.progress.element.querySelector("canvas")!;
    const { width, height } = canvas;
    const data = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
    // The stop dot sits at the trailing edge; the wave lives in the active
    // run from the start, so sample the leading 40% of the width.
    let min = height;
    let max = -1;
    const limit = Math.floor(width * 0.4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < limit; x++) {
        if (data[(y * width + x) * 4 + 3]! > 0) {
          if (y < min) min = y;
          if (y > max) max = y;
          break;
        }
      }
    }
    return max < 0 ? 0 : max - min + 1;
  }, { value, animate });

engines("chromium");

test.use({ contextOptions: { viewport: { width: 900, height: 300 } } });

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const entry = resolve("scripts/progress-wave-ramp-entry.ts");
  const bundle = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", minify: true });
  assert(bundle.success, String(bundle.logs));
  const js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
  const css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/components.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
      return new Response(
        `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;padding:16px;font-family:sans-serif}#host canvas{display:block}</style></head>
<body><div id="host"></div><script type="module">import "/components.js";</script></body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

test("progress wave ramp", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.port}`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  await page.evaluate(() => {
    const w = window as unknown as { mtrl: { createProgress: (c: unknown) => { element: HTMLElement; setValue: (v: number, animate?: boolean) => void } }; progress?: unknown };
    const progress = w.mtrl.createProgress({
      shape: "wavy", variant: "linear", thickness: "thick", value: 0,
    });
    document.querySelector("#host")!.append(progress.element);
    w.progress = progress;
  });
  await settle(page);

  const extents: Record<string, number> = {};
  for (const value of [0, 5, 10, 50, 90, 92, 95, 100]) {
    extents[String(value)] = await extentAt(page, value);
  }
  const flat = extents["0"]!;
  const full = extents["50"]!;
  const rows = Object.entries(extents).map(([v, e]) => `${v}%:${e}`).join(" ");
  console.log(`chromium extents (canvas px): ${rows} (flat ${flat}, full ${full})`);

  // The ramp: inside a ramp the wave is proportionally shorter, never flat and
  // never as tall as the middle of the range, and full at both ramp tops.
  assert.ok(full - flat >= 4, `chromium: the wave is taller than the flat line (${full} against ${flat})`);
  assert.ok(extents["5"]! > flat + 1, `chromium 5%: the wave is already rising (${extents["5"]!} against flat ${flat})`);
  assert.ok(extents["5"]! < full - 1, `chromium 5%: the wave is shorter than full (${extents["5"]!} against ${full})`);
  assert.ok(Math.abs(extents["10"]! - full) <= 1, `chromium 10%: the wave is full at the ramp top (${extents["10"]!} against ${full})`);
  assert.ok(extents["92"]! > flat + 1, `chromium 92%: the wave is still falling (${extents["92"]!} against flat ${flat})`);
  assert.ok(extents["92"]! <= full, `chromium 92%: the wave is never taller than full (${extents["92"]!} against ${full})`);
  assert.ok(Math.abs(extents["90"]! - full) <= 1, `chromium 90%: the wave is full at the ramp end (${extents["90"]!} against ${full})`);
  assert.ok(extents["95"]! > flat + 1 && extents["95"]! < full - 1, `chromium 95%: the wave is proportionally shorter (${extents["95"]!})`);
  assert.ok(Math.abs(extents["100"]! - flat) <= 1, `chromium 100%: the wave is flat at the end (${extents["100"]!} against ${flat})`);

  // No time-based pop: a jump from flat 0% across the ramp without a tween
  // has its wave at once, not after a fade. (Today's code held the amplitude
  // at 0 below 10% and faded it in over 500 ms once the value crossed.)
  const atFlat = await extentAt(page, 0);
  const justAfter = await page.evaluate(async () => {
    const w = window as unknown as { progress: { setValue: (v: number, animate?: boolean) => void; element: HTMLElement } };
    w.progress.setValue(20, false);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const canvas = w.progress.element.querySelector("canvas")!;
    const { width, height } = canvas;
    const data = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
    let min = height;
    let max = -1;
    const limit = Math.floor(width * 0.4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < limit; x++) {
        if (data[(y * width + x) * 4 + 3]! > 0) {
          if (y < min) min = y;
          if (y > max) max = y;
          break;
        }
      }
    }
    return max < 0 ? 0 : max - min + 1;
  });
  console.log(`chromium pop: flat 0% ${atFlat}, 60 ms after a jump to 20% ${justAfter} (full ${full})`);
  assert.ok(Math.abs(atFlat - flat) <= 1, `chromium 0%: the wave is flat at zero (${atFlat} against ${flat})`);
  assert.ok(
    Math.abs(justAfter - full) <= 1,
    `chromium pop: the wave is full 60 ms after the jump, not faded in (${justAfter} against ${full})`,
  );

  assert.deepEqual(errors, [], "chromium: no uncaught page errors");
});
