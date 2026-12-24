// browser-checks/progress-updates.pw.ts
// Converted from scripts/check-progress-updates.ts.
import assert from "node:assert/strict";
import { test } from "./fixtures";

const fixture = `<!doctype html><meta charset="utf-8"><title>Linear progress updates</title>
<style>
  :root { --mtrl-sys-color-primary:#284567; --mtrl-sys-color-secondary-container:#ddeeff; }
  section { width:480px; }
  .css-rtl { direction:rtl; }
</style>
<section dir="ltr"></section>
<script type="module">
import { createProgress } from "/dist/components/progress/index.js";
import { defineProgress } from "/dist/elements/progress.js";

const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
const paintedSides = canvas => {
  const {width, height} = canvas;
  if (!width || !height) return null;
  const pixels = canvas.getContext("2d").getImageData(0, Math.floor(height / 2), width, 1).data;
  const runs = [];
  let start = -1;
  for (let x = 0; x <= width; x++) {
    const active = pixels[4*x] === 40 && pixels[4*x+1] === 69 && pixels[4*x+2] === 103 && pixels[4*x+3] === 255;
    if (active && start < 0) start = x;
    if (!active && start >= 0) {
      runs.push({ mid: (start + x - 1) / 2, length: x - start });
      start = -1;
    }
  }
  // The bar and stop dot share a colour. The longer run is the bar.
  const [bar, stop] = runs.sort((a, b) => b.length - a.length);
  if (!bar || !stop) return null;
  return { bar: bar.mid < width / 2 ? "left" : "right", stop: stop.mid < width / 2 ? "left" : "right" };
};

window.checkProgress = async api => {
  const source = document.querySelector("section");
  let element, root, canvas, setValue, destroy;
  if (api === "element") {
    defineProgress();
    element = document.createElement("m-progress");
    element.setAttribute("value", "40");
    source.append(element);
    canvas = element.shadowRoot.querySelector("canvas");
    root = canvas.parentElement;
    setValue = value => { element.value = value; };
    destroy = () => element.remove();
  } else {
    const progress = createProgress({ value: 40 });
    element = root = progress.element;
    source.append(element);
    canvas = progress.canvas;
    setValue = value => progress.setValue(value, false);
    destroy = () => progress.destroy();
  }

  try {
    const deadline = performance.now() + 2000;
    while (!paintedSides(canvas) && performance.now() < deadline) await nextFrame();
    const directions = [paintedSides(canvas)];
    const ctx = canvas.getContext("2d");
    const clear = ctx.clearRect;
    const style = window.getComputedStyle;
    let draws = 0, reads = 0;
    ctx.clearRect = function (...args) { draws++; return clear.apply(this, args); };
    window.getComputedStyle = function (...args) {
      if (args[0] === root) reads++;
      return style.apply(this, args);
    };
    try { setValue(47); }
    finally { ctx.clearRect = clear; window.getComputedStyle = style; }

    const record = value => {
      setValue(value);
      directions.push(paintedSides(canvas));
    };
    source.dir = "rtl";
    record(41);
    source.dir = "ltr";
    record(42);
    source.classList.add("css-rtl");
    record(43);
    source.classList.remove("css-rtl");
    record(44);
    const destination = document.createElement("section");
    destination.dir = "rtl";
    document.body.append(destination);
    destination.append(element);
    // The element may rebuild its canvas on reconnect.
    if (api === "element") canvas = element.shadowRoot.querySelector("canvas");
    const movedDeadline = performance.now() + 2000;
    while (!paintedSides(canvas) && performance.now() < movedDeadline) await nextFrame();
    record(45);
    return { draws, reads, directions };
  } finally { destroy(); }
};

window.checkStopIndicator = async () => {
  const section = document.querySelector("section");
  section.innerHTML = '<m-progress value="40" hide-stop-indicator="false"></m-progress>';
  defineProgress();
  const element = section.firstElementChild;
  const canvas = element.shadowRoot.querySelector("canvas");
  const progress = createProgress({ value: 40, showStopIndicator: false });
  section.append(progress.element);
  const control = createProgress({ value: 40 });
  section.append(control.element);
  const detached = document.createElement("m-progress");
  detached.setAttribute("value", "40");
  detached.showStopIndicator = false;
  section.append(detached);
  const dot = canvas => paintedSides(canvas)?.stop ?? null;
  const canvases = [canvas, progress.canvas, control.canvas, detached.shadowRoot.querySelector("canvas")];
  const painted = canvas => {
    const { width, height } = canvas;
    if (!width || !height) return false;
    return canvas.getContext("2d").getImageData(0, Math.floor(height / 2), width, 1)
      .data.some((value, i) => i % 4 === 3 && value === 255);
  };
  const deadline = performance.now() + 2000;
  while (!canvases.every(painted) && performance.now() < deadline) await nextFrame();
  if (!canvases.every(painted)) throw new Error("The stop-indicator canvases did not paint");
  const initial = canvases.map(dot);
  const ctx = progress.canvas.getContext("2d");
  const clear = ctx.clearRect;
  let draws = 0;
  ctx.clearRect = function (...args) { draws++; return clear.apply(this, args); };
  const supported = typeof progress.setStopIndicator === "function";
  const factory = [true, true, false].map(show => {
    const before = draws;
    const chain = supported && progress.setStopIndicator(show) === progress;
    return { dot: dot(progress.canvas), draws: draws - before, chain };
  });
  const visibility = () => ({
    dot: dot(canvas),
    shown: element.showStopIndicator ?? null,
    sameCanvas: element.shadowRoot.querySelector("canvas") === canvas,
  });
  element.removeAttribute("hide-stop-indicator");
  const removed = visibility();
  element.setAttribute("hide-stop-indicator", "");
  const added = visibility();
  element.showStopIndicator = true;
  const shown = visibility();
  element.showStopIndicator = false;
  const hidden = visibility();
  return { initial, factory, removed, added, shown, hidden };
};
</script>`;

type Side = "left" | "right";
type Placement = { bar: Side; stop: Side };
type Result = { draws: number; reads: number; directions: (Placement | null)[] };
declare global {
  interface Window {
    checkProgress: (api: "factory" | "element") => Promise<Result>;
    checkStopIndicator: () => Promise<Record<string, unknown>>;
  }
}

const cases = [
  ["initial LTR", false], ["inherited dir RTL", true], ["inherited dir LTR", false],
  ["CSS direction RTL", true], ["CSS direction LTR", false], ["reparent into dir RTL", true],
] as const;

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(() => {
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/") return new Response(fixture, { headers: { "content-type": "text/html" } });
    if (path.startsWith("/dist/")) {
      const file = Bun.file(new URL(`..${path}`, import.meta.url));
      if (await file.exists()) return new Response(file);
    }
    return new Response("Not found", { status: 404 });
  }});
});

test.afterAll(() => {
  server?.stop(true);
});

test("progress updates", async ({ launchBrowser, browserName }) => {
  const failures: string[] = [];
  const check = (name: string, assertion: () => void) => {
    try { assertion(); console.log(`${name} passed`); }
    catch (error) { failures.push(`${name}: ${error}`); }
  };

  const browser = await launchBrowser();
  try {
    for (const api of ["factory", "element"] as const) {
      const page = await browser.newPage({ reducedMotion: "reduce", deviceScaleFactor: 1 });
      try {
        await page.goto(server.url.href);
        await page.waitForFunction(() => !!window.checkProgress);
        const { draws, reads, directions } = await page.evaluate(api => window.checkProgress(api), api);
        const label = `${browserName} ${api}`;
        check(`${label} draws and reads direction once per update`, () => {
          assert.deepEqual({ draws, reads }, { draws: 1, reads: 1 });
        });
        cases.forEach(([name, rtl], index) => {
          check(`${label} ${name}`, () => assert.deepEqual(directions[index], {
            bar: rtl ? "right" : "left",
            stop: rtl ? "left" : "right",
          }));
        });
      } finally { await page.close(); }
    }
    const page = await browser.newPage({ reducedMotion: "reduce", deviceScaleFactor: 1 });
    try {
      await page.goto(server.url.href);
      const result = await page.evaluate(() => window.checkStopIndicator());
      check(`${browserName} initial stop-indicator pixels (attribute, factory, default, pre-connect property)`, () => {
        assert.deepEqual(result.initial, [null, null, "right", null]);
      });
      check(`${browserName} stop-indicator attribute and property repaint the same element canvas`, () => {
        const visible = { dot: "right", shown: true, sameCanvas: true };
        const hidden = { dot: null, shown: false, sameCanvas: true };
        assert.deepEqual([result.removed, result.added, result.shown, result.hidden], [visible, hidden, visible, hidden]);
      });
      check(`${browserName} runtime factory setting draws once per change and chains`, () => {
        assert.deepEqual(result.factory, [
          { dot: "right", draws: 1, chain: true },
          { dot: "right", draws: 0, chain: true },
          { dot: null, draws: 1, chain: true },
        ]);
      });
    } finally { await page.close(); }
  } finally { await browser.close(); }

  assert.deepEqual(failures, [], failures.join("\n"));
});
