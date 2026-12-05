#!/usr/bin/env bun
/**
 * Fluid multi-browse SSR preview across the widths the layout actually uses.
 *
 * The opening preview samples container widths and emits one CSS segment per
 * span it considers linear. The live engine reads the scroller's integer
 * clientWidth, so a keyline or a visibility change can fall inside a segment.
 * Three widths (360, 640, 1024) stay inside tolerance while other widths do
 * not. This sweep is the check for that.
 *
 * Widths: 240–1440 px at step 8, plus each segment boundary ±1 px, plus
 * 383.5 and 383.75. The live engine rounds the container to an integer
 * clientWidth, so 383.5 and 383.75 must paint the 384 sample. Both motion
 * preferences, LTR and dir=rtl, on the engine named by --engine=
 * (chromium and webkit when the flag is omitted). Each visible slide's box
 * must stay within 0.5 px and its fade within 0.02. The fade is the custom
 * property the preview and the engine write; the slide content's opacity
 * reads it. The visible set must be the same set before and after upgrade.
 * `--part=fractional` runs only 383.5 and 383.75.
 *
 * Build first (`bun run build`). The preview CSS is in the server markup.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Browser, type BrowserContext, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const repoRoot = resolve(import.meta.dir, "..");
process.chdir(repoRoot);

const asked = process.argv.find(arg => arg.startsWith("--engine="))?.split("=")[1];
const engines = asked ? [asked] : ["chromium", "webkit"];
for (const engine of engines) assert(engine === "chromium" || engine === "webkit", `Unknown engine ${engine}`);

let renderElement: (tag: string, attrs: Record<string, string>, children: string) => string;
try {
  ({ renderElement } = await import("../dist/ssr/index.js"));
} catch {
  console.error("carousel-fluid-sweep: dist/ssr is missing. Run bun run build first.");
  process.exit(1);
}

const children = Array.from({ length: 6 }, (_, index) => `<m-carousel-item>Slide ${index + 1}</m-carousel-item>`).join("");
const markup = renderElement("m-carousel", { style: "height:200px" }, children);
const boundaries = [...markup.matchAll(/@container\s*\(([^)]*)\)/g)]
  .flatMap(match => [...match[1]!.matchAll(/([0-9.]+)\s*px/g)].map(size => Number(size[1])));
assert(boundaries.length > 0, "carousel-fluid-sweep: the server markup has no container-query boundaries");

const widths = new Set<number>();
for (let width = 240; width <= 1440; width += 8) widths.add(width);
for (const boundary of boundaries) {
  const low = Math.floor(boundary);
  const high = Math.ceil(boundary);
  for (const width of [low - 1, low, high, high + 1]) {
    if (width >= 240 && width <= 1440) widths.add(width);
  }
}
// 383.75 rounds to clientWidth 384. 383.5 is the tie, which also rounds up.
widths.add(383.5);
widths.add(383.75);
const part = process.argv.find(arg => arg.startsWith("--part="))?.split("=")[1] ?? "all";
assert(part === "all" || part === "fractional", `Unknown part ${part}`);
const points = (part === "fractional" ? [383.5, 383.75] : [...widths]).sort((a, b) => a - b);

const bundle = await Bun.build({
  entrypoints: [resolve(repoRoot, "scripts/fixtures/ssr-upgrade.ts")],
  target: "browser",
  format: "esm",
});
assert(bundle.success, String(bundle.logs));
assert(bundle.outputs.length === 1, "carousel-fluid-sweep: the upgrade bundle must be one file");
const fixture = await bundle.outputs[0]!.text();

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/fixture.js") return new Response(fixture, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file(resolve(repoRoot, "dist/styles.css")));
    const html = `<!doctype html><html dir="ltr" data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"><style>html,body{margin:0;overflow:hidden}body{width:240px}#stage{width:240px}</style></head><body><main id="stage">${markup}</main><script type="module" src="/fixture.js"></script></body></html>`;
    return new Response(html, { headers: { "Content-Type": "text/html" } });
  },
});

type Slide = { x: number; y: number; width: number; height: number; fade: number; opacity: number; text: string };
type Sample = { dir: string; width: number; client: number; slides: Slide[] };
type Miss = {
  engine: string;
  motion: string;
  dir: string;
  width: number;
  client: number;
  kind: "visible" | "slide";
  fade: number;
  opacity: number;
  box: number;
  detail: string;
};

const BOX = 0.5;
const FADE = 0.02;
const dirs = ["ltr", "rtl"] as const;
const motions = ["no-preference", "reduce"] as const;

// One round trip. The inert page resolves container queries during layout.
// The live page waits one frame so the engine's resize observer has applied
// the integer clientWidth, then finishes any motion so the sample is settled.
const read = async ({ widths, dirs, live }: { widths: number[]; dirs: string[]; live: boolean }) => {
  const measure = () => {
    const host = document.querySelector("#stage > :first-child");
    const empty = { client: 0, slides: [] as { x: number; y: number; width: number; height: number; fade: number; opacity: number; text: string }[] };
    if (!(host instanceof HTMLElement)) return empty;
    const shadowItems = host.shadowRoot ? Array.from(host.shadowRoot.querySelectorAll('[class$="__item"]')) : [];
    const lightItems = Array.from(host.children).filter(node => node.localName.endsWith("carousel-item"));
    const seen = shadowItems.length > 0 ? shadowItems : lightItems;
    const scroller = host.shadowRoot?.querySelector('[part="scroller"]');
    const slides = seen.flatMap(node => {
      if (!(node instanceof HTMLElement)) return [];
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || rect.width <= 0 || rect.height <= 0) return [];
      const content = node.querySelector('[class$="__content"]');
      const painted = getComputedStyle(content ?? node);
      return [{
        x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        fade: Number.parseFloat(style.getPropertyValue("--mtrl-carousel-fade") || "1"),
        opacity: Number.parseFloat(painted.opacity),
        text: (node.textContent ?? "").replace(/\s+/g, " ").trim(),
      }];
    });
    return { client: scroller instanceof HTMLElement ? scroller.clientWidth : host.clientWidth, slides };
  };
  const stage = document.getElementById("stage");
  if (!stage) return [];
  const rows = [];
  for (const dir of dirs) {
    for (const width of widths) {
      document.documentElement.dir = dir;
      document.body.style.width = `${width}px`;
      stage.style.width = `${width}px`;
      // The engine's resize observer schedules its own frame. Two frames let
      // that write land, then the sample is the settled box.
      if (live) {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        for (const animation of document.getAnimations()) animation.finish();
      }
      const sample = measure();
      rows.push({ dir, width, client: sample.client, slides: sample.slides });
    }
  }
  return rows;
};

const sweep = async (page: Page, live: boolean): Promise<Sample[]> => {
  page.setDefaultTimeout(300_000);
  return page.evaluate(read, { widths: points, dirs: [...dirs], live });
};

const compare = (engine: string, motion: string, before: Sample[], after: Sample[], misses: Miss[]): void => {
  const key = (sample: Sample) => `${sample.dir}:${sample.width}`;
  const next = new Map(after.map(sample => [key(sample), sample]));
  for (const sample of before) {
    const other = next.get(key(sample));
    assert(other, `${engine} ${motion} ${sample.dir} ${sample.width}: missing upgraded sample`);
    const labels = sample.slides.map(slide => slide.text).join("\n");
    const otherLabels = other.slides.map(slide => slide.text).join("\n");
    if (labels !== otherLabels) {
      misses.push({
        engine, motion, dir: sample.dir, width: sample.width, client: other.client,
        kind: "visible", fade: 0, opacity: 0, box: 0,
        detail: `[${sample.slides.map(slide => slide.text).join(", ")}] -> [${other.slides.map(slide => slide.text).join(", ")}]`,
      });
      continue;
    }
    sample.slides.forEach((slide, index) => {
      const upgraded = other.slides[index]!;
      const box = Math.max(
        Math.abs(slide.x - upgraded.x),
        Math.abs(slide.y - upgraded.y),
        Math.abs(slide.width - upgraded.width),
        Math.abs(slide.height - upgraded.height),
      );
      const fade = Math.abs(slide.fade - upgraded.fade);
      const opacity = Math.abs(slide.opacity - upgraded.opacity);
      if (box > BOX || fade > FADE || opacity > FADE) {
        misses.push({
          engine, motion, dir: sample.dir, width: sample.width, client: other.client,
          kind: "slide", fade, opacity, box,
          detail: `slide ${index} (${slide.text}) fade ${slide.fade.toFixed(3)} -> ${upgraded.fade.toFixed(3)} opacity ${slide.opacity.toFixed(3)} -> ${upgraded.opacity.toFixed(3)} box ${slide.width.toFixed(2)}x${slide.height.toFixed(2)} at ${slide.x.toFixed(2)},${slide.y.toFixed(2)} -> ${upgraded.width.toFixed(2)}x${upgraded.height.toFixed(2)} at ${upgraded.x.toFixed(2)},${upgraded.y.toFixed(2)}`,
        });
      }
    });
  }
};

const open = async (context: BrowserContext, live: boolean): Promise<Page> => {
  const page = await context.newPage();
  if (!live) await page.context().setDefaultNavigationTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto(server.url.href, { waitUntil: "load" });
  if (live) {
    await page.waitForFunction(() => customElements.get("m-carousel") !== undefined);
    await page.evaluate(() => { for (const animation of document.getAnimations()) animation.finish(); });
  }
  assert.equal(errors.length, 0, errors.join("\n"));
  return page;
};

const misses: Miss[] = [];
console.log(`SWEEP|start|widths|${points.length}|boundaries|${boundaries.length}`);

// The inert document needs JavaScript disabled, which is fixed at context
// creation. Each motion preference is also fixed there. Four contexts per
// engine: inert and live, for each preference.
const runMotion = async (engine: string, motion: typeof motions[number], live: boolean): Promise<Sample[]> => {
  const options = { reducedMotion: motion, viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, javaScriptEnabled: live };
  let browser: Browser | undefined;
  const context = engine === "chromium"
    ? await launchChromium(options)
    : await (browser = await webkit.launch()).newContext(options);
  try {
    const page = await open(context, live);
    const samples = await sweep(page, live);
    await page.close();
    return samples;
  } finally {
    await context.close();
    if (browser) await browser.close();
  }
};

try {
  for (const engine of engines) {
    for (const motion of motions) {
      const before = await runMotion(engine, motion, false);
      const after = await runMotion(engine, motion, true);
      const painted = (samples: Sample[]) => samples.some(sample => sample.dir === "ltr" && sample.slides.length > 1);
      assert(painted(before), `${engine} ${motion}: no slides before upgrade`);
      assert(painted(after), `${engine} ${motion}: no slides after upgrade`);
      compare(engine, motion, before, after, misses);
      console.log(`SWEEP|done|${engine}|${motion}|misses|${misses.length}`);
    }
  }
} finally {
  server.stop(true);
}

const worstFade = misses.reduce((best, miss) => miss.fade > best.fade ? miss : best, misses[0]);
const worstBox = misses.reduce((best, miss) => miss.box > best.box ? miss : best, misses[0]);
const visible = misses.filter(miss => miss.kind === "visible").length;
if (misses.length) {
  const shown = [...misses].sort((a, b) => Math.max(b.fade, b.box) - Math.max(a.fade, a.box)).slice(0, 40);
  for (const miss of shown) {
    console.log(`MISS ${miss.engine} ${miss.motion} ${miss.dir} ${miss.width}px client ${miss.client} ${miss.kind} fade ${miss.fade.toFixed(3)} opacity ${miss.opacity.toFixed(3)} box ${miss.box.toFixed(2)} ${miss.detail}`);
  }
  const fade = worstFade ? `${worstFade.fade.toFixed(3)}|at|${worstFade.width}|${worstFade.motion}|${worstFade.dir}` : "0";
  const box = worstBox ? `${worstBox.box.toFixed(2)}|at|${worstBox.width}|${worstBox.motion}|${worstBox.dir}` : "0";
  console.log(`SWEEP|fail|rows|${misses.length}|fade|${fade}|box|${box}|visible|${visible}|widths|${points.length}`);
  process.exit(1);
}
console.log(`SWEEP|pass|widths|${points.length}|engines|${engines.join(",")}`);
