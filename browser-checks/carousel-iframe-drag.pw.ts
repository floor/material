// browser-checks/carousel-iframe-drag.pw.ts
/**
 * A drag inside a same-origin iframe on the windowed carousel and the scroll
 * time picker: the press must capture on the element's own document, move the
 * surface and end on release, whether the surface was created inside the
 * iframe or by the parent factory mounted into it. A button-up move in the
 * parent after the release must leave the surface at rest. WebKit's lost
 * capture at (0, 0) must keep the last held sample.
 *
 * Converted from scripts/check-carousel-iframe-drag.ts: its loop over
 * Chromium, Firefox and WebKit is gone, and each project runs the body once.
 * Its server starts in `beforeAll` and stops in `afterAll`. The script failed
 * by setting `process.exitCode`; the test throws its list of failures.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");

const frameHtml = `<!doctype html><html data-theme="baseline"><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css">
<style>body{margin:0}#host{width:380px;height:180px}</style>
<body><div id="host"></div>
<script type="module">
import { createCarousel } from "/dist/components/carousel/index.js";
import { createTimePicker } from "/dist/components/timepicker/index.js";
const slides = Array.from({ length: 12 }, (_, i) => ({ label: "Slide " + (i + 1) }));
window.mountInside = (kind) => {
  const host = document.getElementById("host");
  if (kind === "carousel") window.surface = createCarousel({ parent: host, slides, initialSlide: 2 }).element;
  else window.surface = createTimePicker({ type: "scroll", inline: true, parent: host, value: "07:46" }).element;
  window.events = [];
  window.pointerId = null;
  window.surface.addEventListener("gotpointercapture", () => window.events.push("captured"), true);
  window.surface.addEventListener("pointerdown", (event) => { window.pointerId = event.pointerId; }, true);
};
</script>`;

const parentHtml = `<!doctype html><html data-theme="baseline"><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css">
<style>body{margin:20px}iframe{display:block;width:400px;height:300px;border:1px solid #888}</style>
<main id="mount"></main>
<script type="module">
import { createCarousel } from "/dist/components/carousel/index.js";
import { createTimePicker } from "/dist/components/timepicker/index.js";
const slides = Array.from({ length: 12 }, (_, i) => ({ label: "Slide " + (i + 1) }));
window.frame = undefined;
window.surface = undefined;
window.events = [];
window.pointerId = null;
const watch = () => {
  window.events = [];
  window.pointerId = null;
  window.surface.addEventListener("gotpointercapture", () => window.events.push("captured"), true);
  window.surface.addEventListener("pointerdown", (event) => { window.pointerId = event.pointerId; }, true);
};
window.mountOutside = async (kind) => {
  document.querySelector("iframe")?.remove();
  const frame = document.createElement("iframe");
  frame.src = "/frame.html";
  document.getElementById("mount").append(frame);
  await new Promise((done) => { frame.onload = done; });
  window.frame = frame;
  const host = frame.contentDocument.createElement("div");
  host.style.width = "380px"; host.style.height = "180px";
  frame.contentDocument.body.append(host);
  if (kind === "carousel") window.surface = createCarousel({ parent: host, slides, initialSlide: 2 }).element;
  else window.surface = createTimePicker({ type: "scroll", inline: true, parent: host, value: "07:46" }).element;
  window.ownerIsFrame = window.surface.ownerDocument === frame.contentDocument;
  watch();
};
</script>`;

const html = { "/": parentHtml, "/frame.html": frameHtml };
let server: ReturnType<typeof Bun.serve>;

engines("chromium", "firefox", "webkit");

test.use({ plainChromium: true });

test.beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (html[path as keyof typeof html]) return new Response(html[path as keyof typeof html], { headers: { "content-type": "text/html" } });
      if (path.startsWith("/dist/")) {
        for (const name of [path, `${path}.js`, `${path}/index.js`]) {
          const file = Bun.file(`${root}${name}`);
          if (await file.exists()) return new Response(file);
        }
      }
      return new Response("", { status: 404 });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

type Surface = "carousel" | "timepicker";
const stripOf = (surface: Surface) => surface === "carousel" ? ".mtrl-carousel__scroller" : ".mtrl-scroll-field__container";

/**
 * The surface laid out and observed at its real size: under load a freshly
 * mounted carousel can be laid out at zero width before its resize observer
 * rebuilds it, so a drag started then moves nothing. Wait for the strip and a
 * slide to have boxes, then for two frames of the surface's own window.
 */
const waitSurface = async (page: Page, surface: Surface) => {
  await page.waitForFunction(({ selector, surface }) => {
    const frame = (window as unknown as { frame?: HTMLIFrameElement }).frame;
    const element = (window as unknown as { surface?: HTMLElement }).surface;
    if (!frame || !element) return false;
    const root = element.shadowRoot ?? element;
    const strip = element.querySelector(selector) as HTMLElement | null;
    const slide = (surface === "carousel"
      ? root.querySelector(".mtrl-carousel__item")
      : root.querySelector("[data-selected]")) as HTMLElement | null;
    if (!strip || !slide) return false;
    const outer = frame.getBoundingClientRect();
    const stripBox = strip.getBoundingClientRect();
    const slideBox = slide.getBoundingClientRect();
    return outer.width > 0 && outer.height > 0
      && stripBox.width > 0 && stripBox.height > 0
      && slideBox.width > 0 && slideBox.height > 0;
  }, { selector: stripOf(surface), surface });
  await page.evaluate(() => new Promise<void>((done) => {
    const element = (window as unknown as { surface?: HTMLElement }).surface;
    const win = element?.ownerDocument.defaultView ?? window;
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => done()));
  }));
};

const boxOf = async (page: Page, surface: Surface) => {
  const value = await page.evaluate((selector) => {
    const frame = (window as unknown as { frame?: HTMLIFrameElement }).frame;
    const element = (window as unknown as { surface?: HTMLElement }).surface;
    const strip = element?.querySelector(selector) as HTMLElement | null;
    if (!frame || !strip) return null;
    const outer = frame.getBoundingClientRect();
    const inner = strip.getBoundingClientRect();
    return { x: outer.left + inner.left, y: outer.top + inner.top, width: inner.width, height: inner.height };
  }, stripOf(surface));
  return value as { x: number; y: number; width: number; height: number } | null;
};

/** The carousel's first item left, or the scroll field's selected row. */
const readSurface = async (page: Page, surface: Surface) => page.evaluate((kind) => {
  const element = (window as unknown as { surface?: HTMLElement }).surface;
  if (!element) return null;
  if (kind === "carousel") {
    const first = (element.shadowRoot ?? element).querySelector(".mtrl-carousel__item") as HTMLElement | null;
    return Math.round((first?.getBoundingClientRect().left ?? 0) * 10) / 10;
  }
  const selected = (element.shadowRoot ?? element).querySelector("[data-selected]") as HTMLElement | null;
  return selected?.textContent?.trim() ?? null;
}, surface);

/**
 * The surface once it has come to rest: 3 consecutive unchanged 100 ms
 * samples within a 5 s bound, so a single frame stall under CI load cannot
 * exit early (#1609). Each sample is read in an animation frame of the
 * surface's own window: the glide draws in those frames, so while a busy
 * machine holds them back an unmoved surface is not yet a surface at rest.
 */
const restOf = async (page: Page, surface: Surface) => {
  const deadline = Date.now() + 5000;
  let last = await readSurface(page, surface);
  let stable = 0;
  while (Date.now() < deadline) {
    await page.waitForTimeout(100);
    await page.evaluate(() => new Promise((done) => {
      const element = (window as unknown as { surface?: HTMLElement }).surface;
      (element?.ownerDocument.defaultView ?? window).requestAnimationFrame(done);
    }));
    const next = await readSurface(page, surface);
    if (next === last) {
      stable++;
      if (stable >= 3) return next;
    } else {
      stable = 0;
      last = next;
    }
  }
  return last;
};

/**
 * The surface's reading once it is no longer `from`, frame by frame, or
 * `from` after 2 s: a drag's last sample shows on a later frame than the move.
 */
const awayFrom = async (page: Page, surface: Surface, from: number | string | null) => {
  const deadline = Date.now() + 2000;
  let value = await readSurface(page, surface);
  while (value === from && Date.now() < deadline) {
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
    value = await readSurface(page, surface);
  }
  return value;
};

const drag = async (page: Page, box: { x: number; y: number; width: number; height: number }, surface: Surface) => {
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // The carousel follows a horizontal drag; the scroll field a vertical one,
  // inside the field's own height.
  const start = surface === "carousel" ? { x: x + 60, y } : { x, y: y - 30 };
  const end = surface === "carousel" ? { x: x - 60, y } : { x, y: y + 50 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let step = 1; step <= 6; step++) {
    await page.mouse.move(start.x + ((end.x - start.x) * step) / 6, start.y + ((end.y - start.y) * step) / 6);
    await page.waitForTimeout(8);
  }
  await page.mouse.up();
};

test.use({ contextOptions: { viewport: { width: 600, height: 500 } } });

test("carousel iframe drag", async ({ page, browserName }) => {
  const failures: string[] = [];
  let passed = 0;
  page.on("pageerror", (error) => failures.push(`${browserName}: page error ${error.message}`));
  await page.goto(server.url.href);
  await page.waitForFunction(() => typeof (window as unknown as { mountOutside?: unknown }).mountOutside === "function");

  for (const surface of ["carousel", "timepicker"] as Surface[]) for (const where of ["inside", "outside"] as const) {
    const label = `${browserName} ${surface} ${where}`;
    try {
      if (where === "inside") {
        await page.evaluate(async (kind) => {
          document.querySelector("iframe")?.remove();
          const created = document.createElement("iframe");
          created.src = "/frame.html";
          document.getElementById("mount")!.append(created);
          await new Promise((done) => { created.onload = done; });
          (window as unknown as { frame?: HTMLIFrameElement }).frame = created;
          (created.contentWindow as unknown as { mountInside: (kind: Surface) => void }).mountInside(kind);
          (window as unknown as { pointerId: number | null }).pointerId = null;
          (created.contentWindow as unknown as { pointerId: number | null }).pointerId = null;
        }, surface);
        // The inside mount records its own events in the frame; mirror them here.
        await page.evaluate(() => {
          const frame = (window as unknown as { frame?: HTMLIFrameElement }).frame!;
          const element = (frame.contentWindow as unknown as { surface?: HTMLElement }).surface!;
          (window as unknown as { surface?: HTMLElement }).surface = element;
          (window as unknown as { events: string[] }).events = [];
          element.addEventListener("gotpointercapture", () => (window as unknown as { events: string[] }).events.push("captured"), true);
          element.addEventListener("pointerdown", (event) => { (window as unknown as { pointerId: number | null }).pointerId = event.pointerId; }, true);
        });
      } else {
        await page.evaluate(async (kind) => (window as unknown as { mountOutside: (kind: Surface) => Promise<void> }).mountOutside(kind), surface);
      }
      await waitSurface(page, surface);
      const box = await boxOf(page, surface);
      assert.ok(box, "the surface is in the iframe");
      const before = await readSurface(page, surface);
      await drag(page, box, surface);
      await page.waitForTimeout(350);
      const after = await readSurface(page, surface);
      const events = await page.evaluate(() => (window as unknown as { events?: string[] }).events ?? []);
      console.log(`${label}: captured=${events.includes("captured")} before=${before} after=${after}`);
      assert.ok(events.includes("captured"), "the drag captured on the surface");
      assert.notEqual(after, before, "the drag moved the surface");

      // A button-up move in the parent, outside the iframe, must not move a
      // session the element's document already ended.
      // Wait for the release glide to come to rest before the parent move.
      const settled = await restOf(page, surface);
      await page.mouse.move(8, 8, { steps: 4 });
      await page.waitForTimeout(150);
      const afterMove = await readSurface(page, surface);
      assert.equal(afterMove, settled, "a parent move after the release leaves the surface at rest");
      passed++;
    } catch (error) {
      failures.push(`${label}: ${(error as Error).message.split("\n")[0]}`);
    }
  }

  // WebKit's lost capture at (0, 0) keeps the last held sample: the field
  // keeps gliding from it instead of jumping to the origin.
  try {
    const label = `${browserName} timepicker lost capture`;
    await page.evaluate(async () => {
      document.querySelector("iframe")?.remove();
      const created = document.createElement("iframe");
      created.src = "/frame.html";
      document.getElementById("mount")!.append(created);
      await new Promise((done) => { created.onload = done; });
      (window as unknown as { frame?: HTMLIFrameElement }).frame = created;
      (created.contentWindow as unknown as { mountInside: (kind: Surface) => void }).mountInside("timepicker");
      (window as unknown as { surface?: HTMLElement }).surface = (created.contentWindow as unknown as { surface?: HTMLElement }).surface;
    });
    await waitSurface(page, "timepicker");
    const box = await boxOf(page, "timepicker");
    assert.ok(box, "the picker is in the iframe");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const before = await readSurface(page, "timepicker");
    await page.mouse.move(x, y + 60);
    await page.mouse.down();
    for (let step = 1; step <= 6; step++) {
      await page.mouse.move(x, y + 60 - step * 24);
      await page.waitForTimeout(8);
    }
    const held = await awayFrom(page, "timepicker", before);
    const lost = await page.evaluate(() => {
      const element = (window as unknown as { surface?: HTMLElement }).surface!;
      const list = element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
      const id = (window as unknown as { pointerId: number | null }).pointerId;
      if (id === null || !list.hasPointerCapture?.(id)) return false;
      list.releasePointerCapture(id);
      return true;
    });
    assert.equal(lost, true, "the press held the capture before the loss");
    await page.waitForTimeout(250);
    const middle = await readSurface(page, "timepicker");
    const end = await restOf(page, "timepicker");
    const rest = await readSurface(page, "timepicker");
    console.log(`${label}: before=${before} held=${held} afterLoss=${middle} end=${end}`);
    assert.notEqual(held, before, "the drag moved the field before the loss");
    assert.notEqual(middle, null, "the field keeps a value after the loss");
    // WebKit reports (0, 0) on the lost capture; following it would drag the
    // field back to the origin. The release keeps the last held sample, so
    // the value stays at held or glides forward on the 12-hour wheel rather
    // than jumping back toward the origin.
    const forward = (Number(end) - Number(held) + 12) % 12;
    assert.ok(forward < 6, `the loss must not jump back to the origin (held ${held}, end ${end})`);
    assert.equal(rest, end, "the field settles");
    passed++;
  } catch (error) {
    failures.push(`${browserName} lost capture: ${(error as Error).message.split("\n")[0]}`);
  }

  console.log(`${passed}/${passed + failures.length} iframe drag cases passed`);
  for (const failure of failures) console.error(failure);
  if (failures.length) throw new Error(failures.join("\n"));
});
