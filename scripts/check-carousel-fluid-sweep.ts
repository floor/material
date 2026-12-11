#!/usr/bin/env bun
/**
 * Carousel fluid-preview drift sweep: no row may be worse than v3.17.1.
 *
 * A server-rendered carousel paints a preview stylesheet before the element
 * upgrades. The live engine reads the scroller's integer clientWidth, so the
 * preview and the engine can disagree at some widths. This sweep measures
 * that disagreement: for every row it compares each visible slide's box, the
 * `--mtrl-carousel-fade` custom property and the content opacity before
 * upgrade with the settled values after upgrade, and it compares the visible
 * set.
 *
 * The gate is the shipped release's own behaviour. For every row, the result
 * may not exceed v3.17.1's result at the same width: a row v3.17.1 held
 * within the absolute tolerance (0.5 px box, 0.02 fade and opacity, no
 * visible-set change) must stay there, and a row v3.17.1 already exceeded is
 * pinned at v3.17.1's measured value. Those pins live in
 * scripts/fixtures/carousel-fluid-drift-baseline.json: one series per
 * engine|fixture|motion|dir (plus the zoom level for zoom rows), with box,
 * fade and opacity arrays over that fixture's width grid and a visible-set
 * bitstring. A row with no pin uses the absolute tolerance, so a missing pin
 * for a bad row fails rather than passes. The pins were measured from v3.17.1
 * itself.
 *
 * Coverage, so a fluid preview cannot regress what the release held:
 * - widths 240–2560 px at step 8, plus 383.5 and 383.75 (the integer
 *   clientWidth tie), plus each @container segment boundary ±1 px when the
 *   markup emits boundaries;
 * - LTR, dir=rtl, and CSS-inherited `direction: rtl` with no dir attribute
 *   (#979);
 * - both motion preferences, inert (preview only) and live;
 * - three fixtures: multi-browse, loop and hero, six slides each;
 * - chromium, firefox and webkit on the --engine= named or all three.
 *
 * `--part=motion` runs only the plain rows, `--part=fractional` only 383.5 and
 * 383.75, and `--part=zoom` only the device-pixel-ratio 2 rows at CSS zoom
 * 0.9, 1 and 1.1 with the same pinned gate, recording the container unit
 * against a percentage at 301 px for the WebKit double-zoom issue (#983).
 * `--fixture=` selects one fixture's row set. `SWEEP_DRIFT_REPORT=1` prints
 * every row and skips comparisons; `SWEEP_ZOOM_REPORT=1` does the same for the
 * zoom rows. Both are how the v3.17.1 baseline is measured: run against
 * v3.17.1, then keep every row that exceeds the absolute tolerance.
 *
 * Build first (`bun run build`).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { firefox, webkit, type Browser, type BrowserContext, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { isNoWorseThanPin as better } from "./carousel-fluid-comparator";

const repoRoot = resolve(import.meta.dir, "..");
process.chdir(repoRoot);

const asked = process.argv.find(arg => arg.startsWith("--engine="))?.split("=")[1];
const engines = asked ? [asked] : ["chromium", "firefox", "webkit"];
for (const engine of engines) assert(engine === "chromium" || engine === "firefox" || engine === "webkit", `Unknown engine ${engine}`);

let renderElement: (tag: string, attrs: Record<string, string>, children: string) => string;
try {
  ({ renderElement } = await import("../dist/ssr/index.js"));
} catch {
  console.error("carousel-fluid-sweep: dist/ssr is missing. Run bun run build first.");
  process.exit(1);
}

const children = Array.from({ length: 6 }, (_, index) => `<m-carousel-item>Slide ${index + 1}</m-carousel-item>`).join("");
// One row set for each way the fluid path turns on horizontally.
const fixtureAttrs: Record<string, Record<string, string>> = {
  "multi-browse": { style: "height:200px" },
  loop: { style: "height:200px", loop: "" },
  hero: { style: "height:200px", variant: "hero" },
};
const boundariesOf = (markup: string) => [...markup.matchAll(/@container\s*\(([^)]*)\)/g)]
  .flatMap(match => [...match[1]!.matchAll(/([0-9.]+)\s*px/g)].map(size => Number(size[1])));
const fixtures = Object.entries(fixtureAttrs).map(([name, attrs]) => {
  const markup = renderElement("m-carousel", attrs, children);
  return { name, markup, boundaries: boundariesOf(markup) };
});

const part = process.argv.find(arg => arg.startsWith("--part="))?.split("=")[1] ?? "all";
assert(part === "all" || part === "motion" || part === "fractional" || part === "zoom", `Unknown part ${part}`);
const askedFixture = process.argv.find(arg => arg.startsWith("--fixture="))?.split("=")[1] ?? "all";
assert(askedFixture === "all" || fixtures.some(fixture => fixture.name === askedFixture), `Unknown fixture ${askedFixture}`);
const measuredFixtures = askedFixture === "all" ? fixtures : fixtures.filter(fixture => fixture.name === askedFixture);
const driftReport = process.env.SWEEP_DRIFT_REPORT === "1";
const zoomReport = process.env.SWEEP_ZOOM_REPORT === "1";

const pointsFor = (boundaries: number[]): number[] => {
  if (part === "fractional") return [383.5, 383.75];
  const widths = new Set<number>();
  for (let width = 240; width <= 2560; width += 8) widths.add(width);
  for (const boundary of boundaries) {
    const low = Math.floor(boundary);
    const high = Math.ceil(boundary);
    for (const width of [low - 1, low, high, high + 1]) {
      if (width >= 240 && width <= 2560) widths.add(width);
    }
  }
  // 383.75 rounds to clientWidth 384. 383.5 is the tie, which also rounds up.
  widths.add(383.5);
  widths.add(383.75);
  return [...widths].sort((a, b) => a - b);
};
const pointsByFixture = new Map(fixtures.map(({ name, boundaries }) => [name, pointsFor(boundaries)]));

const bundle = await Bun.build({
  entrypoints: [resolve(repoRoot, "scripts/fixtures/ssr-upgrade.ts")],
  target: "browser",
  format: "esm",
});
assert(bundle.success, String(bundle.logs));
assert(bundle.outputs.length === 1, "carousel-fluid-sweep: the upgrade bundle must be one file");
const fixtureScript = await bundle.outputs[0]!.text();

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/fixture.js") return new Response(fixtureScript, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file(resolve(repoRoot, "dist/styles.css")));
    const stages = fixtures.map(({ name, markup }) => `<main class="stage" data-fixture="${name}">${markup}</main>`).join("");
    const html = `<!doctype html><html dir="ltr" data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"><style>html,body{margin:0;overflow:hidden}body{width:240px}.stage{width:240px}</style></head><body>${stages}<script type="module" src="/fixture.js"></script></body></html>`;
    return new Response(html, { headers: { "Content-Type": "text/html" } });
  },
});

type Slide = { x: number; y: number; width: number; height: number; fade: number; opacity: number; text: string };
type Sample = { dir: string; width: number; client: number; slides: Slide[]; cqi?: number; pct?: number };
type Row = { box: number; fade: number; opacity: number; visible: number };
type Pin = Row;
type Miss = { engine: string; fixture: string; motion: string; dir: string; zoom: number; width: number; row: Row; pin: Pin; detail: string };

const BOX = 0.5;
const FADE = 0.02;
const ABSOLUTE: Pin = { box: BOX, fade: FADE, opacity: FADE, visible: 0 };
const dirs = ["ltr", "rtl", "css-rtl"] as const;
const motions = ["no-preference", "reduce"] as const;

// The inert page runs with page scripts disabled. Playwright's Firefox never
// settles an async evaluate on such a page, so the inert path is synchronous
// and returns its rows directly; only the live page gets a promise.
const read = ({ widths, dirs, live, zoom, fixture }: { widths: number[]; dirs: string[]; live: boolean; zoom: number; fixture: string }) => {
  const measure = () => {
    const stage = document.querySelector(`.stage[data-fixture="${fixture}"]`);
    const host = stage?.querySelector(":scope > *") ?? null;
    const empty = { client: 0, slides: [] as Slide[] };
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
  const stage = document.querySelector(`.stage[data-fixture="${fixture}"]`);
  if (!(stage instanceof HTMLElement)) return [];
  stage.style.zoom = String(zoom);
  const rows: Sample[] = [];
  const applyDirection = (dir: string) => {
    const root = document.documentElement;
    if (dir === "css-rtl") {
      // #979: direction from CSS alone, no dir attribute anywhere.
      root.removeAttribute("dir");
      root.style.direction = "rtl";
    } else {
      root.style.direction = "";
      root.setAttribute("dir", dir);
    }
  };
  const applyWidth = (width: number) => {
    document.body.style.width = `${width}px`;
    stage.style.width = `${width}px`;
  };
  const record = (dir: string, width: number) => {
    const sample = measure();
    let cqi: number | undefined;
    let pct: number | undefined;
    // At CSS zoom the container unit and a percentage are different lengths.
    // Record both at 301 so the WebKit double-zoom issue has a number (#983).
    if (dir === "ltr" && width === 301 && zoom !== 1) {
      const host = stage.querySelector(":scope > *");
      const scroller = host instanceof HTMLElement
        ? host.shadowRoot?.querySelector('[part="scroller"]') ?? host.querySelector('[part="scroller"]')
        : null;
      if (scroller instanceof HTMLElement) {
        const probe = document.createElement("div");
        probe.style.cssText = "position:absolute;left:0;top:0;height:1px;width:100cqi";
        scroller.appendChild(probe);
        cqi = probe.getBoundingClientRect().width;
        probe.style.width = "100%";
        pct = probe.getBoundingClientRect().width;
        probe.remove();
      }
    }
    rows.push({ dir, width, client: sample.client, slides: sample.slides, cqi, pct });
  };
  if (!live) {
    for (const dir of dirs) {
      applyDirection(dir);
      for (const width of widths) {
        applyWidth(width);
        record(dir, width);
      }
    }
    return rows;
  }
  // The engine's resize observer schedules its own frame. Two frames let that
  // write land, then the sample is the settled box.
  return (async () => {
    for (const dir of dirs) {
      applyDirection(dir);
      for (const width of widths) {
        applyWidth(width);
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        for (const animation of document.getAnimations()) animation.finish();
        record(dir, width);
      }
    }
    return rows;
  })();
};

const sweep = async (page: Page, live: boolean, fixture: string): Promise<Sample[]> => {
  page.setDefaultTimeout(300_000);
  return page.evaluate(read, { widths: pointsByFixture.get(fixture)!, dirs: [...dirs], live, zoom: 1, fixture });
};

// One row: the worst slide box, fade and opacity difference before upgrade
// against the settled engine, and whether the visible set changed. Slides are
// paired by index after the visible set is proven equal; a changed set is its
// own result and has no honest slide pairing.
const driftOf = (before: Sample, after: Sample): Row => {
  const names = (slides: Slide[]) => slides.map(slide => slide.text).join("\n");
  if (names(before.slides) !== names(after.slides)) return { box: 0, fade: 0, opacity: 0, visible: 1 };
  let box = 0, fade = 0, opacity = 0;
  before.slides.forEach((slide, index) => {
    const settled = after.slides[index]!;
    box = Math.max(box,
      Math.abs(slide.x - settled.x), Math.abs(slide.y - settled.y),
      Math.abs(slide.width - settled.width), Math.abs(slide.height - settled.height));
    fade = Math.max(fade, Math.abs(slide.fade - settled.fade));
    opacity = Math.max(opacity, Math.abs(slide.opacity - settled.opacity));
  });
  return { box, fade, opacity, visible: 0 };
};

// Comparator lives in scripts/carousel-fluid-comparator.ts (unit-tested in test/build).

type Series = { b: (number | null)[]; f: (number | null)[]; o: (number | null)[]; v: string };
type Baseline = { grid: Record<string, number[]>; motion: Record<string, Series>; zoom: Record<string, Series> };

let baseline: Baseline | undefined;
const loadBaseline = (): void => {
  try {
    baseline = JSON.parse(readFileSync(resolve(repoRoot, "scripts/fixtures/carousel-fluid-drift-baseline.json"), "utf8")) as Baseline;
  } catch {
    console.error("carousel-fluid-sweep: scripts/fixtures/carousel-fluid-drift-baseline.json is missing; measure it from v3.17.1 with SWEEP_DRIFT_REPORT=1 and SWEEP_ZOOM_REPORT=1.");
    process.exit(1);
  }
};

// The pin for one row is the release's own measured result; a row the release
// already held inside the absolute tolerance is pinned there, so the gate
// never loosens. A row the baseline does not cover gets the absolute gate.
const pinAt = (kind: "motion" | "zoom", engine: string, fixture: string, motion: string, dir: string, zoom: number, width: number): { pin: Pin; pinned: boolean } => {
  const table = baseline;
  if (!table) return { pin: ABSOLUTE, pinned: false };
  const widths = table.grid[kind === "zoom" ? "zoom" : fixture];
  const index = widths?.indexOf(width) ?? -1;
  if (index < 0) return { pin: ABSOLUTE, pinned: false };
  const key = kind === "zoom" ? `${engine}|${fixture}|${motion}|${dir}|${zoom}` : `${engine}|${fixture}|${motion}|${dir}`;
  const series = (kind === "zoom" ? table.zoom : table.motion)[key];
  if (!series) return { pin: ABSOLUTE, pinned: false };
  return {
    pin: {
      box: series.b[index] ?? ABSOLUTE.box,
      fade: series.f[index] ?? ABSOLUTE.fade,
      opacity: series.o[index] ?? ABSOLUTE.opacity,
      visible: series.v[index] === "1" ? 1 : 0,
    },
    pinned: true,
  };
};

const format = (row: Row) =>
  `box|${row.box.toFixed(2)}|fade|${row.fade.toFixed(3)}|opacity|${row.opacity.toFixed(3)}|visible|${row.visible}`;

const open = async (context: BrowserContext, live: boolean): Promise<Page> => {
  const page = await context.newPage();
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
let rowsChecked = 0;
let rowsPinned = 0;
const report = driftReport || zoomReport;
const checked = (kind: "motion" | "zoom", engine: string, fixture: string, motion: string, dir: string, zoom: number, width: number, row: Row): void => {
  // The zoom rows run at device scale factor 2 and keep their own key even at
  // zoom 1, so they never share a pin with a motion row at the same width.
  const key = kind === "motion"
    ? `${engine}|${fixture}|${motion}|${dir}|${width}`
    : `${engine}|${fixture}|${motion}|${dir}|zoom|${zoom}|${width}`;
  rowsChecked += 1;
  // The report prints every row, which is how the v3.17.1 baseline is measured.
  if (report) {
    console.log(`DRIFT|${key}|${format(row)}`);
    return;
  }
  const pin = pinAt(kind, engine, fixture, motion, dir, zoom, width);
  if (pin.pinned) rowsPinned += 1;
  if (!better(row, pin.pin)) {
    misses.push({ engine, fixture, motion, dir, zoom, width, row, pin: pin.pin, detail: pin.pinned ? "pinned" : "absolute" });
  }
};

const runMotion = async (engine: string, fixture: string, motion: typeof motions[number], live: boolean): Promise<Sample[]> => {
  const options = { reducedMotion: motion, viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, javaScriptEnabled: live };
  let browser: Browser | undefined;
  const context = engine === "chromium"
    ? await launchChromium(options)
    : await (browser = await (engine === "firefox" ? firefox : webkit).launch()).newContext(options);
  try {
    const page = await open(context, live);
    const samples = await sweep(page, live, fixture);
    await page.close();
    return samples;
  } finally {
    await context.close();
    if (browser) await browser.close();
  }
};

const zoomWidths = [283, 301, 360, 383.75, 481, 517, 999, 1025, 1313, 1333];
const zoomLevels = [0.9, 1, 1.1];

const runZoom = async (engine: string, fixture: string, motion: typeof motions[number], live: boolean, zoom: number): Promise<Sample[]> => {
  const options = { reducedMotion: motion, viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2, javaScriptEnabled: live };
  let browser: Browser | undefined;
  const context = engine === "chromium"
    ? await launchChromium(options)
    : await (browser = await (engine === "firefox" ? firefox : webkit).launch()).newContext(options);
  try {
    const page = await open(context, live);
    const samples = await page.evaluate(read, { widths: zoomWidths, dirs: [...dirs], live, zoom, fixture });
    await page.close();
    return samples;
  } finally {
    await context.close();
    if (browser) await browser.close();
  }
};

try {
  if (!driftReport && !zoomReport) loadBaseline();
  if (part !== "zoom") {
    for (const engine of engines) {
      for (const { name: fixture } of measuredFixtures) {
        for (const motion of motions) {
          const before = await runMotion(engine, fixture, motion, false);
          const after = await runMotion(engine, fixture, motion, true);
          // Reduced-motion hero fills 100% of the content box with a single slide
          // and hides off-screen 10px anchors in the 16dp padding.
          const minSlides = fixture === "hero" && motion === "reduce" ? 1 : 2;
          const painted = (samples: Sample[]) => samples.some(sample => sample.dir === "ltr" && sample.slides.length >= minSlides);
          assert(painted(before), `${engine} ${fixture} ${motion}: no slides before upgrade`);
          assert(painted(after), `${engine} ${fixture} ${motion}: no slides after upgrade`);
          const settled = new Map(after.map(sample => [`${sample.dir}:${sample.width}`, sample]));
          let shown = 0;
          for (const sample of before) {
            const other = settled.get(`${sample.dir}:${sample.width}`);
            assert(other, `${engine} ${fixture} ${motion} ${sample.dir} ${sample.width}: missing upgraded sample`);
            checked("motion", engine, fixture, motion, sample.dir, 1, sample.width, driftOf(sample, other));
            shown += 1;
          }
          console.log(`SWEEP|done|${engine}|${fixture}|${motion}|rows|${shown}`);
        }
      }
    }
  }

  if (part !== "fractional" && part !== "motion") {
    for (const engine of engines) {
      for (const { name: fixture } of measuredFixtures) {
        for (const motion of motions) {
          for (const zoom of zoomLevels) {
            const before = await runZoom(engine, fixture, motion, false, zoom);
            const after = await runZoom(engine, fixture, motion, true, zoom);
            const minSlides = fixture === "hero" && motion === "reduce" ? 1 : 2;
            const painted = before.some(sample => sample.dir === "ltr" && sample.width === 301 && sample.slides.length >= minSlides);
            assert(painted, `${engine} ${fixture} ${motion} zoom ${zoom}: no slides at 301 before upgrade`);
            const settled = new Map(after.map(sample => [`${sample.dir}:${sample.width}`, sample]));
            for (const sample of before) {
              const other = settled.get(`${sample.dir}:${sample.width}`);
              assert(other, `${engine} ${fixture} ${motion} zoom ${zoom} ${sample.dir} ${sample.width}: missing upgraded sample`);
              if (sample.cqi !== undefined && sample.pct !== undefined) {
                console.log(`ZOOM|units|${engine}|${fixture}|${motion}|${sample.dir}|${zoom}|cqi|${sample.cqi.toFixed(2)}|pct|${sample.pct.toFixed(2)}|client|${other.client}`);
              }
              checked("zoom", engine, fixture, motion, sample.dir, zoom, sample.width, driftOf(sample, other));
            }
          }
        }
      }
    }
  }
} finally {
  server.stop(true);
}

if (misses.length) {
  const shown = [...misses].sort((a, b) => Math.max(b.row.box - b.pin.box, b.row.fade - b.pin.fade) - Math.max(a.row.box - a.pin.box, a.row.fade - a.pin.fade)).slice(0, 40);
  for (const miss of shown) {
    console.log(`MISS ${miss.engine} ${miss.fixture} ${miss.motion} ${miss.dir} ${miss.zoom === 1 ? "" : `zoom ${miss.zoom} `}${miss.width}px ${miss.detail} ${format(miss.row)} pin ${format(miss.pin)}`);
  }
  const worst = misses.reduce((best, miss) => (miss.row.box - miss.pin.box) > (best.row.box - best.pin.box) ? miss : best, misses[0]!);
  console.log(`SWEEP|fail|rows|${misses.length}|of|${rowsChecked}|pinned|${rowsPinned}|worst|${worst.engine}|${worst.fixture}|${worst.motion}|${worst.dir}|${worst.width}|box|${worst.row.box.toFixed(2)}|pin|${worst.pin.box.toFixed(2)}`);
  process.exit(1);
}
if (driftReport || zoomReport) {
  console.log(`SWEEP|report|${driftReport ? "drift" : "zoom"}|rows|${rowsChecked}|engines|${engines.join(",")}|fixtures|${measuredFixtures.map(fixture => fixture.name).join(",")}`);
} else {
  console.log(`SWEEP|pass|rows|${rowsChecked}|pinned|${rowsPinned}|engines|${engines.join(",")}|fixtures|${measuredFixtures.map(fixture => fixture.name).join(",")}|part|${part}`);
}
