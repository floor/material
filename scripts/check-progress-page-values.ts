/** Check the public progress page's percentages against its ARIA and canvas output. */
import assert from "node:assert/strict";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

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

const server = Bun.serve({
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
try {
  const failures: string[] = [];
  const chromium = await launchChromium(options);
  try {
    failures.push(...await checkPage(await chromium.newPage(), "chromium"));
  } finally {
    await chromium.close();
  }
  const browser = await webkit.launch();
  try {
    failures.push(...await checkPage(await browser.newPage(options), "webkit"));
  } finally {
    await browser.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
} finally {
  server.stop(true);
}
