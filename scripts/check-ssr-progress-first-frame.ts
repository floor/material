#!/usr/bin/env bun
// scripts/check-ssr-progress-first-frame.ts
// Build first. Checks that <m-progress> and <m-loading-indicator> draw their
// first frame on the server: the server markup is screenshotted, then the
// element is upgraded with the clock frozen at t = 0 and one frame flushed,
// and the two screenshots are compared. Reports the share of pixels whose
// largest channel difference is over 48 (an antialiased edge stays under
// that), and for the wavy cases the largest centre-line difference on a grid
// across the wave. The worst case's before, after and diff PNGs are printed
// at the end as base64 for the caller to save.
import assert from "node:assert/strict";
import { launchChromium } from "./browser-profile";
import { chromium, firefox, webkit, type Page } from "playwright";
import { renderElement } from "../dist/ssr/index.js";

const engines = { chromium, firefox, webkit };
const requested = process.argv.find(arg => arg.startsWith("--engine="))?.split("=")[1];
assert(!requested || requested in engines, `Unknown engine: ${requested}`);

interface Case {
  name: string;
  tag: string;
  attributes: Record<string, string | number | boolean>;
  rtl?: boolean;
  wide?: boolean;
  /** Wraps the host in the baseline dark theme */
  dark?: boolean;
  /** Where the wavy indicator is, as a fraction of the width */
  waveRange?: [number, number];
}

const cases: Case[] = [
  { name: "progress linear 40", tag: "m-progress", attributes: { value: 40 }, wide: true },
  { name: "progress linear 0", tag: "m-progress", attributes: { value: 0 }, wide: true },
  { name: "progress linear 100", tag: "m-progress", attributes: { value: 100 }, wide: true },
  { name: "progress linear indeterminate", tag: "m-progress", attributes: { indeterminate: true }, wide: true },
  { name: "progress linear 40 rtl", tag: "m-progress", attributes: { value: 40 }, rtl: true, wide: true },
  { name: "progress linear wavy 40", tag: "m-progress", attributes: { value: 40, shape: "wavy" }, wide: true, waveRange: [0, 0.41] },
  { name: "progress linear wavy 40 rtl", tag: "m-progress", attributes: { value: 40, shape: "wavy" }, rtl: true, wide: true, waveRange: [0.59, 1] },
  { name: "progress linear wavy 99.6", tag: "m-progress", attributes: { value: 99.6, shape: "wavy" }, wide: true, waveRange: [0.1, 1] },
  { name: "progress linear wavy 40 dark", tag: "m-progress", attributes: { value: 40, shape: "wavy" }, wide: true, dark: true, waveRange: [0, 0.41] },
  { name: "progress circular 40", tag: "m-progress", attributes: { variant: "circular", value: 40 } },
  { name: "progress circular 0", tag: "m-progress", attributes: { variant: "circular", value: 0 } },
  { name: "progress circular 100", tag: "m-progress", attributes: { variant: "circular", value: 100 } },
  { name: "progress circular indeterminate", tag: "m-progress", attributes: { variant: "circular", indeterminate: true } },
  { name: "progress circular wavy 40", tag: "m-progress", attributes: { variant: "circular", value: 40, shape: "wavy" } },
  { name: "loading indicator", tag: "m-loading-indicator", attributes: {} },
  { name: "loading indicator 50", tag: "m-loading-indicator", attributes: { value: 0.5 } },
];

const bundle = await Bun.build({ entrypoints: ["scripts/fixtures/ssr-parity.ts"], target: "browser", format: "iife" });
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0].text();

let html = "";
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
  const path = new URL(request.url).pathname;
  if (path === "/fixture.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
  if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
  return new Response(`<!doctype html><html><head><link rel="stylesheet" href="/styles.css"></head><body>${html}</body></html>`, { headers: { "Content-Type": "text/html" } });
} });

/** The clock and the frames, frozen at t = 0 for the first painted frame */
const freeze = `
  window.__pending = [];
  window.performance.now = () => 0;
  window.requestAnimationFrame = (callback) => { window.__pending.push(callback); return window.__pending.length; };
  window.cancelAnimationFrame = () => {};
`;

const flushFirstFrame = `(() => {
  const pending = window.__pending.splice(0);
  window.requestAnimationFrame = () => 0;
  for (const callback of pending) callback(0);
})()`;

interface Comparison {
  differing: number;
  over48: number;
  waveMax: number | null;
  waveDeltas: string[];
  diffPng: string;
}

const compare = async (
  page: Page,
  before: string,
  after: string,
  width: number,
  height: number,
  waveRange?: [number, number]
): Promise<Comparison> =>
  page.evaluate(async ({ a, b, width, height, waveRange }) => {
    const pixels = (source: string) => new Promise<ImageData>((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        resolve(context.getImageData(0, 0, width, height));
      };
      image.onerror = () => reject(new Error("screenshot decode failed"));
      image.src = source;
    });
    const A = await pixels(a);
    const B = await pixels(b);
    const diffCanvas = document.createElement("canvas");
    diffCanvas.width = width;
    diffCanvas.height = height;
    const diffContext = diffCanvas.getContext("2d")!;
    const diffImage = diffContext.createImageData(width, height);
    let differing = 0;
    let over48 = 0;
    for (let i = 0; i < A.data.length; i += 4) {
      const delta = Math.max(
        Math.abs(A.data[i]! - B.data[i]!),
        Math.abs(A.data[i + 1]! - B.data[i + 1]!),
        Math.abs(A.data[i + 2]! - B.data[i + 2]!)
      );
      if (delta > 0) {
        differing++;
        diffImage.data[i] = 220;
        diffImage.data[i + 1] = 40;
        diffImage.data[i + 2] = 40;
        diffImage.data[i + 3] = 255;
      }
      if (delta > 48) over48++;
    }
    diffContext.putImageData(diffImage, 0, 0);

    // The wave's centre line: the mean row of the indicator's pixels in a column
    let waveMax: number | null = null;
    if (waveRange) {
      // The intensity-weighted centre of the stroke in a column: antialiased
      // edges weigh by their coverage, so the centre resolves below a pixel
      const centre = (image: ImageData, x: number): number | null => {
        let sum = 0;
        let weight = 0;
        for (let y = 0; y < height; y++) {
          const index = (y * width + x) * 4;
          const r = image.data[index]!;
          const g = image.data[index + 1]!;
          const b = image.data[index + 2]!;
          const ink = (255 - r) + (255 - g) + (255 - b);
          if (ink > 0) {
            sum += y * ink;
            weight += ink;
          }
        }
        return weight ? sum / weight : null;
      };
      const [from, to] = waveRange;
      waveMax = 0;
      const samples = 10;
      // Inside the bar, clear of the round cap and its antialiasing at either
      // end (the cap is a feature of its own; the wave's centre is the check)
      const start = Math.min(width - 9, Math.max(8, Math.round(width * from) + 8));
      const end = Math.min(width - 9, Math.max(start + 1, Math.round(width * to) - 8));
      const deltas: string[] = [];
      for (let i = 0; i <= samples; i++) {
        const x = Math.round(start + ((end - start) * i) / samples);
        const clamped = Math.min(width - 1, Math.max(0, x));
        const beforeY = centre(A, clamped);
        const afterY = centre(B, clamped);
        if (beforeY === null || afterY === null) continue;
        deltas.push((afterY - beforeY).toFixed(2));
        waveMax = Math.max(waveMax, Math.abs(beforeY - afterY));
      }
      (window as unknown as { __waveDeltas?: string[] }).__waveDeltas = deltas;
    }
    return {
      differing: differing / (width * height),
      over48: over48 / (width * height),
      waveMax,
      waveDeltas: waveRange ? ((window as unknown as { __waveDeltas?: string[] }).__waveDeltas ?? []) : [],
      diffPng: diffCanvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, ""),
    };
  }, { a: before, b: after, width, height, waveRange: waveRange ?? null });

let failures = 0;
const artifacts: Array<{ engine: string; name: string; before: string; after: string; diff: string; over48: number }> = [];
try {
  for (const [name, engine] of Object.entries(engines)) {
    if (requested && requested !== name) continue;
    const browser = engine === chromium ? (await launchChromium()).browser()! : await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.addInitScript(freeze);
      let worst: (typeof artifacts)[number] | null = null;
      let worstWave: (typeof artifacts)[number] | null = null;
      for (const fixture of cases) {
        html = `<div style="margin:16px;${fixture.wide ? "width:400px;" : ""}"${fixture.rtl ? ' dir="rtl"' : ""}` +
          `${fixture.dark ? ' data-theme="baseline" data-theme-mode="dark"' : ""}>` +
          renderElement(fixture.tag, fixture.attributes, "", { styles: "inline" }) + "</div>";
        await page.goto(server.url.href);
        await page.addScriptTag({ url: "/fixture.js" });
        const host = page.locator("body > div > *").first();
        const before = {
          shot: (await host.screenshot()).toString("base64"),
          box: await host.boundingBox(),
        };
        await page.evaluate(() => (window as unknown as { ssrParity: { upgrade: () => void } }).ssrParity.upgrade());
        await page.evaluate(flushFirstFrame);
        await page.waitForTimeout(50);
        const after = {
          shot: (await host.screenshot()).toString("base64"),
          box: await host.boundingBox(),
        };
        const width = Math.round(before.box!.width);
        const height = Math.round(before.box!.height);
        const moved = Math.abs(before.box!.height - after.box!.height) > 0.5 ||
          Math.abs(before.box!.width - after.box!.width) > 0.5 ||
          Math.abs(before.box!.x - after.box!.x) > 0.5 ||
          Math.abs(before.box!.y - after.box!.y) > 0.5;
        const blank = await browser.newPage();
        const diff = await compare(blank, `data:image/png;base64,${before.shot}`, `data:image/png;base64,${after.shot}`, width, height, fixture.waveRange);
        await blank.close();
        const waveOff = diff.waveMax !== null && diff.waveMax > 0.5;
        const verdict = moved ? "BOX MOVED" : diff.over48 > 0.03 ? "PAINT DIFFERS" : waveOff ? "WAVE OFF" : "ok";
        if (verdict !== "ok" || errors.length > 0) failures++;
        console.log(
          `${name} ${verdict} ${fixture.name} [${width}x${height}] over48 ${(diff.over48 * 100).toFixed(2)}% ` +
            `any ${(diff.differing * 100).toFixed(2)}%` +
            (diff.waveMax === null ? "" : ` wave max ${diff.waveMax.toFixed(2)}px [${diff.waveDeltas.join(" ")}]`) +
            (errors.length ? ` page errors: ${errors.join("; ")}` : "")
        );
        const artifact = { engine: name, name: fixture.name, before: before.shot, after: after.shot, diff: diff.diffPng, over48: diff.over48 };
        if (!worst || diff.over48 > worst.over48) worst = artifact;
        if (fixture.waveRange && (!worstWave || diff.over48 > worstWave.over48)) worstWave = artifact;
      }
      if (worst) artifacts.push(worst);
      if (worstWave) artifacts.push(worstWave);
      await page.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}
for (const artifact of artifacts) {
  const slug = `${artifact.engine}-${artifact.name}`.replace(/\W+/g, "-");
  console.log(`ARTIFACT ${slug} before ${artifact.before}`);
  console.log(`ARTIFACT ${slug} after ${artifact.after}`);
  console.log(`ARTIFACT ${slug} diff ${artifact.diff}`);
}
assert.equal(failures, 0, `${failures} first-frame case(s) failed`);
console.log("\nssr-progress-first-frame: every case matches within antialiasing");
