/** Check the public progress page's percentages against its ARIA and canvas output. */
// Converted from scripts/check-progress-page-values.ts: one test per engine.
import assert from "node:assert/strict";
import { engines, test, type Page } from "./fixtures";

const path = "/test/pages/components/progress/";
const scenarios: Record<string, number[]> = {
  "Determinate and indeterminate": [25, 50, 75],
  "Element stop indicator": [40],
  "Factory stop indicator": [40],
  "Wavy linear, determinate": [30, 60, 90, 30, 60, 90, 30, 60, 90, 30, 60, 90],
  "Wavy linear, indeterminate": [],
  "Wavy circular": [30, 60, 90, 30, 60, 90, 30, 60, 90, 30, 60, 90],
  "Wave custom properties: shape power": [60, 60, 60, 60, 60, 60, 60, 60],
  "Wave custom properties: wavelength, amplitude and speed": [60, 60],
  "Buffer candidates A–G": [40, 40, 40, 40, 40, 40, 40],
  "A progress indicator adopted into an iframe": [60],
  "Value scrubbing": [40],
  "Bitmap width follows the bar": [40, 40],
  "Light and dark": [40],
  "The wave appears and disappears with the value": [0, ...Array<number[]>(4).fill([0, 5, 10, 92, 97, 100]).flat()],
  "The end today (measured) beside the new ramp": [88, 90, 92, 94, 95, 96, 97, 100],
};

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const pathname = new URL(request.url).pathname;
      if (pathname === "/__commit") return new Response("page check");
      assert(pathname.startsWith("/test/pages/") || pathname.startsWith("/dist/"), pathname);
      const file = Bun.file("." + (pathname === path ? path + "index.html" : pathname));
      return await file.exists() ? new Response(file) : new Response("Not found", { status: 404 });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

async function checkPage(page: Page, engine: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Mark the active stroke's centreline on the bitmap after the original stroke.
  // Its green pixels measure the arc without counting round caps (which can
  // overlap near 100%) or, on a linear bar, the separately filled stop dot.
  await page.addInitScript(() => {
    const stroke = CanvasRenderingContext2D.prototype.stroke;
    CanvasRenderingContext2D.prototype.stroke = function (this: CanvasRenderingContext2D, ...args: [] | [Path2D]) {
      Reflect.apply(stroke, this, args);
      const primary = getComputedStyle(this.canvas).getPropertyValue("--mtrl-sys-color-primary").trim().toLowerCase();
      if (typeof this.strokeStyle !== "string" || this.strokeStyle.toLowerCase() !== primary) return;
      this.save();
      this.strokeStyle = "#00ff00";
      this.lineWidth = 0.75;
      Reflect.apply(stroke, this, args);
      this.restore();
    };
  });
  await page.goto(server.url.origin + path);
  const articles = page.locator(".tp-scenario");
  await articles.last().locator("h3").filter({ hasText: "The end today (measured) beside the new ramp" }).waitFor();
  const iframe = page.frameLocator("iframe");
  await iframe.locator('[role="progressbar"] canvas').waitFor();
  // Wait for this readout, which is set after the page's bitmap resize debounce.
  await page.locator(".tp-measure").filter({ hasText: "box 241.0 px · canvas.width 723 px" }).waitFor();

  const messages: string[] = [];
  let checked = 0;
  const measureBars = (bars: ReturnType<Page["locator"]>) =>
    bars.evaluateAll((elements) => elements.map((element) => {
      const current = element.getAttribute("aria-valuenow");
      const max = element.getAttribute("aria-valuemax");
      const canvas = (element.shadowRoot ?? element).querySelector("canvas")!;
      const { width, height } = canvas;
      const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
      const circular = element.classList.contains("mtrl-progress--circular");
      const rtl = getComputedStyle(element).direction === "rtl";
      let edge = 0;
      const angles: number[] = [];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          if (pixels[i + 1]! <= 150 || pixels[i]! >= 100 || pixels[i + 2]! >= 100) continue;
          if (circular) {
            angles.push((Math.atan2(y + 0.5 - height / 2, x + 0.5 - width / 2) / (2 * Math.PI) + 1) % 1);
          } else {
            edge = Math.max(edge, rtl ? width - x - 0.5 : x + 0.5);
          }
        }
      }
      let extent = edge / width * 100;
      if (angles.length) {
        angles.sort((a, b) => a - b);
        let emptySweep = 1 + angles[0]! - angles.at(-1)!;
        for (let i = 1; i < angles.length; i++) emptySweep = Math.max(emptySweep, angles[i]! - angles[i - 1]!);
        extent = (1 - emptySweep) * 100;
      }
      return { current, max, extent };
    }));
  const checkBars = async (bars: ReturnType<Page["locator"]>, expected: number[], title: string) => {
    const samples = await measureBars(bars);
    if (samples.length !== expected.length) messages.push(`${title}: expected ${expected.length} determinate bars, found ${samples.length}`);
    for (const [index, sample] of samples.entries()) {
      const value = expected[index]!;
      if (value !== undefined && (sample.current !== String(value) || sample.max !== "100" || Math.abs(sample.extent - value) > 2)) {
        messages.push(`${title} row ${index + 1}: expected ${value}%, ARIA ${sample.current}/${sample.max}, paint ${sample.extent.toFixed(2)}%`);
      }
      checked++;
    }
  };
  // The adopted iframe bar is detached when its creation microtask runs, so it
  // paints after observeCanvasResize's 100 ms debounce. Poll until the painted
  // fraction is non-zero and two consecutive readings agree; a bar that never
  // paints falls through to checkBars and fails with the same message.
  const waitForPainted = async (bars: ReturnType<Page["locator"]>, timeoutMs = 2000) => {
    const deadline = Date.now() + timeoutMs;
    let previous: number[] | null = null;
    while (Date.now() < deadline) {
      const current = (await measureBars(bars)).map((sample) => sample.extent);
      if (
        current.length > 0
        && current.every((extent) => extent > 0)
        && previous !== null
        && previous.length === current.length
        && current.every((extent, i) => Math.abs(extent - previous![i]!) <= 0.01)
      ) {
        return;
      }
      previous = current;
      await page.waitForTimeout(25);
    }
  };

  const titles = await articles.locator("h3").allTextContents();
  assert.deepEqual([...titles].sort(), Object.keys(scenarios).sort());
  const determinate = '[role="progressbar"][aria-valuenow]';
  for (const [index, title] of titles.entries()) {
    await checkBars(articles.nth(index).locator(determinate), scenarios[title]!, title);
  }
  const iframeBars = iframe.locator(determinate);
  await waitForPainted(iframeBars);
  await checkBars(iframeBars, [60], "Iframe");

  // #959: a detached progress bar adopted into an iframe in a later task must
  // paint within one animation frame of connecting (not wait for the 100 ms
  // resize debounce), while subsequent real resizes remain debounced.
  const adoptedProbe = await page.evaluate(async (moduleUrl: string) => {
    const { createProgress } = await import(moduleUrl) as {
      createProgress: (config: { variant?: "linear" | "circular"; value?: number }) => { element: HTMLElement; destroy: () => void };
    };
    const linear = createProgress({ value: 60 });
    const circular = createProgress({ variant: "circular", value: 60 });
    const narrow1 = createProgress({ value: 100 });
    const narrowHalf = createProgress({ value: 100 });
    narrow1.element.style.padding = "0";
    narrowHalf.element.style.padding = "0";
    // Let the creation microtask run while all bars are still detached.
    await new Promise((resolve) => setTimeout(resolve, 0));

    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;top:0;left:0;width:240px;height:140px;border:0";
    const loaded = new Promise<void>((resolve) => frame.addEventListener("load", () => resolve(), { once: true }));
    frame.srcdoc = `<!doctype html><html data-theme="blue"><meta charset="utf-8"><style>
      body { margin: 0; }
      html { --mtrl-sys-color-primary: #235d85; --mtrl-sys-color-secondary-container: #dde4ee; }
      canvas { display: block; }
    </style><body></body></html>`;
    document.body.append(frame);
    await loaded;

    const target = frame.contentDocument!;
    const view = target.defaultView!;
    const box = target.createElement("div");
    box.style.width = "200px";
    const box1 = target.createElement("div");
    box1.style.width = "1px";
    const boxHalf = target.createElement("div");
    boxHalf.style.width = "0.5px";
    target.body.append(box, box1, boxHalf);
    box.append(target.adoptNode(linear.element), target.adoptNode(circular.element));
    box1.append(target.adoptNode(narrow1.element));
    boxHalf.append(target.adoptNode(narrowHalf.element));

    // Wait for frame 1's ResizeObserver + paint (rAF runs before ResizeObserver
    // in the rendering pipeline, so setTimeout(0) after rAF lands right after
    // frame 1 paints). The reading needs no time limit to come before the
    // 100 ms resize debounce: this timer and the debounce are both this
    // window's, this one is set first (in frame 1's rAF, before its
    // ResizeObserver) and waits less, and a window's timers that wait no
    // longer run in the order they were set. However long frame 1 takes, a
    // bar that waited for the debounce is still unpainted here.
    const afterFrame = () => new Promise<void>((resolve) => view.requestAnimationFrame(() => setTimeout(resolve, 0)));
    const t0 = performance.now();
    await afterFrame();
    const elapsedMs = performance.now() - t0;

    const readExtent = (element: HTMLElement) => {
      const canvas = element.querySelector("canvas")!;
      const { width, height } = canvas;
      if (!width || !height) return { width, extent: 0 };
      const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
      const isCircular = element.classList.contains("mtrl-progress--circular");
      let edge = 0;
      const angles: number[] = [];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          if (pixels[i + 1]! <= 150 || pixels[i]! >= 100 || pixels[i + 2]! >= 100) continue;
          if (isCircular) {
            angles.push((Math.atan2(y + 0.5 - height / 2, x + 0.5 - width / 2) / (2 * Math.PI) + 1) % 1);
          } else {
            edge = Math.max(edge, x + 0.5);
          }
        }
      }
      let extent = edge / width * 100;
      if (angles.length) {
        angles.sort((a, b) => a - b);
        let emptySweep = 1 + angles[0]! - angles.at(-1)!;
        for (let i = 1; i < angles.length; i++) emptySweep = Math.max(emptySweep, angles[i]! - angles[i - 1]!);
        extent = (1 - emptySweep) * 100;
      }
      return { width, extent };
    };

    const linearFirstFrame = readExtent(linear.element);
    const circularFirstFrame = readExtent(circular.element);
    const readPainted = (element: HTMLElement) => {
      const canvas = element.querySelector("canvas")!;
      const { width, height } = canvas;
      const cssWidth = canvas.getBoundingClientRect().width;
      const expectedBitmapWidth = Math.round(cssWidth * view.devicePixelRatio);
      if (!width || !height) return { width, cssWidth, expectedBitmapWidth, painted: 0 };
      const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
      let painted = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3]! > 0) painted++;
      }
      return { width, cssWidth, expectedBitmapWidth, painted };
    };
    const narrow1FirstFrame = readPainted(narrow1.element);
    const narrowHalfFirstFrame = readPainted(narrowHalf.element);

    // Subsequent real resize must stay debounced (~100 ms).
    const t1 = performance.now();
    box.style.width = "240px";
    await afterFrame();
    const resizeElapsedMs = performance.now() - t1;
    const widthAfterOneFrame = linear.element.querySelector("canvas")!.width;
    await new Promise((resolve) => setTimeout(resolve, 160));
    const widthAfterDebounce = linear.element.querySelector("canvas")!.width;

    linear.destroy();
    circular.destroy();
    narrow1.destroy();
    narrowHalf.destroy();
    frame.remove();
    return {
      elapsedMs,
      resizeElapsedMs,
      linearFirstFrame,
      circularFirstFrame,
      narrow1FirstFrame,
      narrowHalfFirstFrame,
      widthAfterOneFrame,
      widthAfterDebounce,
    };
  }, "/dist/components/progress/index.js");
  if (Math.abs(adoptedProbe.linearFirstFrame.extent - 60) > 2) {
    messages.push(`Adopted iframe linear (1 frame, ${adoptedProbe.elapsedMs.toFixed(0)} ms): expected 60% after one frame, paint ${adoptedProbe.linearFirstFrame.extent.toFixed(2)}%`);
  }
  if (Math.abs(adoptedProbe.circularFirstFrame.extent - 60) > 2) {
    messages.push(`Adopted iframe circular (1 frame, ${adoptedProbe.elapsedMs.toFixed(0)} ms): expected 60% after one frame, paint ${adoptedProbe.circularFirstFrame.extent.toFixed(2)}%`);
  }
  for (const [cssWidth, paint] of [[1, adoptedProbe.narrow1FirstFrame], [0.5, adoptedProbe.narrowHalfFirstFrame]] as const) {
    if (paint.cssWidth !== cssWidth || paint.width !== paint.expectedBitmapWidth || paint.painted <= 0) {
      messages.push(`Adopted iframe ${cssWidth}px bar: expected measured painted canvas, got width=${paint.width} painted=${paint.painted} (CSS ${paint.cssWidth}px)`);
    }
  }
  if (adoptedProbe.widthAfterOneFrame !== adoptedProbe.linearFirstFrame.width) {
    messages.push(`Adopted iframe resize was not debounced (${adoptedProbe.resizeElapsedMs.toFixed(0)} ms): width changed immediately from ${adoptedProbe.linearFirstFrame.width} to ${adoptedProbe.widthAfterOneFrame}`);
  }
  if (adoptedProbe.widthAfterDebounce <= adoptedProbe.linearFirstFrame.width) {
    messages.push(`Adopted iframe resize did not settle after debounce: width stayed ${adoptedProbe.widthAfterDebounce} (was ${adoptedProbe.linearFirstFrame.width})`);
  }
  checked += 4;
  for (const title of ["Value scrubbing", "The wave appears and disappears with the value"]) {
    const article = articles.filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    const slider = article.locator('input[type="range"]');
    for (const value of [0, 50, 100]) {
      await slider.fill(String(value));
      await checkBars(article.locator(determinate).first(), [value], `${title} slider at ${value}`);
    }
  }
  assert.deepEqual(errors, [], `${engine} page errors`);
  console.log(`${engine}: ${checked - messages.length}/${checked} progress percentages pass`);
  return messages.map((message) => `${engine}: ${message}`);
}

const options = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 3, reducedMotion: "reduce" as const };
// The script ran Chromium, then WebKit, each with these options.
engines("chromium", "webkit");
test.use({ contextOptions: options });

test("progress page values", async ({ page, browserName }) => {
  const failures: string[] = [];
  failures.push(...await checkPage(page, browserName));
  assert.equal(failures.length, 0, failures.join("\n"));
});
