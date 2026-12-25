// browser-checks/carousel-click-drag.pw.ts
/**
 * A drag ends where it is released, and focus never drags it back.
 *
 * A pointer gesture moves focus to the slide under it — the press's default
 * action — and the carousel's focus-follow, meant for the keyboard, treated
 * that focus as a selection: after a click, a drag, and the focus the release
 * leaves behind, the strip glided back to the clicked slide with snapping
 * off (owner, 2026-11-25, multi-browse). The check drives the sequence with
 * real held drags (a press, moves over frames, a release) in Chromium and
 * WebKit and asserts, with snapping off, that the strip rests where it was
 * released after the release's focus lands; with snapping on, that it settles
 * on the snap point nearest the release. It also keeps the two behaviours the
 * guard must not swallow: a click selects its slide, and the arrows move the
 * strip from the focused slide.
 *
 *   bun run scripts/check-carousel-click-drag.ts
 *   MUTATE=focusmoves: the release's focus is taken as a choice, and the check must fail.
 *
 * The strip has no scroll position: a probe bundled beside the source reports
 * where it is and where each slide's stop is.
 */
/*
 * Converted from scripts/check-carousel-click-drag.ts: the bundle, the Sass
 * compile and the server run before the tests; `run` is unchanged. Chromium
 * ran snapping off and on, WebKit snapping off, as in the script. The script
 * launched each engine with `type.launch()` and `run` opens its own page, so
 * the test takes `launchBrowser` and keeps the script's close lines. The script
 * skipped WebKit silently when it was missing; that catch goes with the
 * launch, and the project fails instead.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { settle } from "../scripts/browser-settle";
import { plantFault } from "../scripts/carousel-faults";
import { engines, test, type Browser, type Page } from "./fixtures";

let js: string;
let css: string;
const image = "data:image/gif;base64,R0lGODlhAQABAIAAAP8AAAAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==";
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: [resolve("scripts/carousel-click-drag-entry.ts")], target: "browser", format: "esm", minify: true,
    plugins: plantFault({ focusmoves: [/carousel\/engine\/windowed\.ts$/, "    if (ignorePointerFocus) {\n      ignorePointerFocus = false;\n      return;\n    }\n", ""] }, { probe: true }),
  });
  assert(bundle.success, String(bundle.logs));
  js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
  css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/carousel.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
      return new Response(
        `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;padding:24px}#host{width:760px;height:240px}</style></head>
<body><div id="host"></div><script type="module">import "/carousel.js";</script></body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

/** The scroller's position and the slides' boxes, as the page sees them. */
const read = (page: Page) =>
  page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
    const box = scroller.getBoundingClientRect();
    const items = [...scroller.querySelectorAll<HTMLElement>(".mtrl-carousel__item")].map((item) => {
      const r = item.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    });
    const carousel = document.querySelector(".mtrl-carousel") as unknown as { __strip: () => { position: number; stop: (index: number) => number } };
    const strip = carousel.__strip();
    const snaps = Array.from({ length: 8 }, (_, i) => strip.stop(i));
    return { left: strip.position, box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom }, items, snaps };
  });

const mount = async (page: Page, snap: boolean) => {
  await page.evaluate(({ snap, image }) => {
    document.querySelector("#host")!.replaceChildren();
    // The owner's page: multi-browse with captions, gap 8 and padding 16,
    // every slide a tabindex=0 item, snapping off.
    const carousel = (window as unknown as { createCarousel: (c: unknown) => { element: HTMLElement } }).createCarousel({
      variant: "multi-browse", snap, gap: 8, padding: 16,
      slides: Array.from({ length: 8 }, (_, i) => ({
        title: `Highlands ${i}`, description: `Hills under a pale sky, ${i}`, image, width: 200, height: 160,
      })),
    });
    document.querySelector("#host")!.append(carousel.element);
  }, { snap, image });
  await settle(page);
};

/** Until the strip has not moved for eight frames: it moves by frames of its own, which no animation shows. */
const rest = async (page: Page) => {
  for (let last = Number.NaN, still = 0; still < 8;) {
    const now = (await read(page)).left;
    still = now === last ? still + 1 : 0;
    last = now;
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  }
  return read(page);
};
/** A held drag: press, move over frames without a final flick, release. */
const drag = async (page: Page, fromX: number, toX: number, y: number) => {
  await page.mouse.move(fromX, y);
  await page.mouse.down();
  await page.waitForTimeout(60); // stays: pointer pacing inside a drag
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(fromX + ((toX - fromX) * i) / steps, y);
    await page.waitForTimeout(16); // stays: pointer pacing inside a drag
  }
  // The last moves are slow and short, so the velocity the release reads is
  // under the fling threshold: the settle can only be the snap rule or
  // nothing, and the assertion can name the nearest snap exactly.
  for (let i = 1; i <= 3; i++) {
    await page.mouse.move(toX - 6 + (i * 2), y);
    await page.waitForTimeout(90); // stays: pointer pacing inside a drag
  }
  await page.mouse.up();
};

const run = async (browser: Browser, engine: string, snap: boolean) => {
  const page = await browser.newPage({ viewport: { width: 900, height: 400 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.port}`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  await mount(page, snap);
  const label = `${engine} snap=${snap}`;

  let state = await read(page);
  assert(state.snaps.length > 1, `${label}: the carousel has snap points`);
  const midY = (state.box.top + state.box.bottom) / 2;

  // 1. A click selects: the last slide that is showing goes to its snap.
  const lastVisible = state.items.filter((item) => item.right > state.box.left + 1 && item.left < state.box.right - 1).at(-1)!;
  const clickX = Math.min((lastVisible.left + lastVisible.right) / 2, state.box.right - 24);
  await page.mouse.move(Math.max(clickX, state.box.left + 12), (lastVisible.top + lastVisible.bottom) / 2);
  await page.mouse.down();
  await page.waitForTimeout(60); // stays: pointer pacing inside a drag
  await page.mouse.up();
  // The strip moves by `scrollTo({behavior: "smooth"})`, which Web Animations
  // cannot see: wait for the click's scroll to reach its end, then for rest.
  const afterClick = (await settle(page, { until: async () => (await read(page)).left > 100, read: () => read(page) }))!;
  assert(afterClick.left > 100, `${label}: a click on a showing slide selects it and scrolls to it (${state.left} → ${afterClick.left})`);

  // 2. A held drag from the slide at the leading edge towards the middle.
  state = afterClick;
  const leading = state.items.find((item) => item.right > state.box.left + 1 && item.left < state.box.left + 200) ?? state.items[0]!;
  const grabX = Math.max(leading.left + 60, state.box.left + 12);
  const travel = (state.box.right - state.box.left) * 0.45;
  await drag(page, grabX, Math.min(grabX + travel, state.box.right - 12), midY);
  // Where the release leaves it at rest: with snapping off a release with any
  // speed glides on, and with it on, it settles. The focus comes after.
  const released = await rest(page);
  assert(released.left < state.left - 100, `${label}: the drag moved the strip (${state.left} → ${released.left})`);

  // 3. The focus the release leaves behind: the browser moves focus to a
  // slide, and with snapping off the strip must not move for it.
  const focusIndex = await page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
    const box = scroller.getBoundingClientRect();
    const items = [...scroller.querySelectorAll<HTMLElement>(".mtrl-carousel__item")];
    const visible = items.findIndex((item) => {
      if (getComputedStyle(item).visibility === "hidden") return false;
      const r = item.getBoundingClientRect();
      return r.right > box.left + 1 && r.left < box.right - 1;
    });
    // Exactly what the sequence does: the slide the pointer is over takes the
    // press's focus, and the release's focus lands on the leading slide.
    (items[visible === -1 ? 0 : visible] as HTMLElement).focus({ preventScroll: true });
    return visible;
  });
  assert(focusIndex >= 0, `${label}: a slide was there to focus`);
  const focusTarget = snap
    ? released.snaps.reduce((best, position, i) => Math.abs(position - released.left) < Math.abs(released.snaps[best]! - released.left) ? i : best, 0)
    : -1;
  const afterFocus = snap
    ? (await settle(page, { until: async () => Math.abs((await read(page)).left - released.snaps[focusTarget]!) <= 1, read: () => read(page) }))!
    : await rest(page);
  if (snap) {
    assert(Math.abs(afterFocus.left - afterFocus.snaps[focusTarget]!) <= 1, `${label}: the settle lands on the snap nearest the release (${released.left.toFixed(0)} → ${afterFocus.left.toFixed(0)}, nearest ${afterFocus.snaps[focusTarget]!.toFixed(0)})`);
  } else {
    assert(Math.abs(afterFocus.left - released.left) <= 1, `${label}: snapping off, the strip rests where it was released, though the release's focus moved (${released.left.toFixed(0)} → ${afterFocus.left.toFixed(0)})`);
  }

  // 4. The keyboard keeps its follow-focus: an arrow from a focused slide
  // moves the strip to its neighbour.
  const focused = await page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
    const items = [...scroller.querySelectorAll<HTMLElement>(".mtrl-carousel__item")];
    const box = scroller.getBoundingClientRect();
    const index = items.findIndex((item) => {
      if (getComputedStyle(item).visibility === "hidden") return false;
      const r = item.getBoundingClientRect();
      return r.right > box.left + 1 && r.left < box.right - 1;
    });
    const slide = items[index === -1 ? 0 : index] as HTMLElement;
    slide.focus({ preventScroll: true });
    // The slide's own index: only the slides near the position are in the page.
    return Number(slide.dataset.index);
  });
  const beforeArrow = await read(page);
  const nextSnap = beforeArrow.snaps[focused + 1];
  assert(nextSnap !== undefined, `${label}: the focused slide has a neighbour`);
  await page.keyboard.press("ArrowRight");
  const afterArrow = (await settle(page, { until: async () => Math.abs((await read(page)).left - nextSnap) <= 1, read: () => read(page) }))!;
  assert(Math.abs(afterArrow.left - nextSnap) <= 1, `${label}: the arrow from the focused slide (${focused}) moves the strip to its neighbour (${beforeArrow.left.toFixed(0)} → ${afterArrow.left.toFixed(0)}, snap ${nextSnap.toFixed(0)})`);

  // 5. A plain click (no drag) still selects its slide.
  state = await read(page);
  const target = state.items.filter((item) => item.right > state.box.left + 200 && item.left < state.box.right - 1).at(-1)!;
  await page.mouse.move(Math.min((target.left + target.right) / 2, state.box.right - 24), (target.top + target.bottom) / 2);
  await page.mouse.down();
  await page.waitForTimeout(60); // stays: pointer pacing inside a drag
  await page.mouse.up();
  const afterClickAgain = (await settle(page, { until: async () => Math.abs((await read(page)).left - state.left) > 1, read: () => read(page) }))!;
  assert(Math.abs(afterClickAgain.left - state.left) > 1, `${label}: a click without a drag still selects its slide (${state.left.toFixed(0)} → ${afterClickAgain.left.toFixed(0)})`);

  assert.deepEqual(errors, [], `${label}: no uncaught page errors`);
  await page.close();
  return { label, afterClick: afterClick.left, released: released.left, afterFocus: afterFocus.left };
};

engines("chromium", "webkit");

test("carousel click and drag", async ({ launchBrowser, browserName }) => {
  const results = [];
  if (browserName === "chromium") {
    const chromiumBrowser = await launchBrowser();
    try {
      for (const snap of [false, true]) results.push(await run(chromiumBrowser, "chromium", snap));
    } finally {
      await chromiumBrowser.close();
    }
  }
  if (browserName === "webkit") {
    const webkitBrowser: Browser = await launchBrowser();
    try {
      results.push(await run(webkitBrowser, "webkit", false));
    } finally {
      await webkitBrowser.close();
    }
  }
  for (const result of results) {
    console.log(`carousel click and drag ${result.label}: click ${result.afterClick.toFixed(0)}, released ${result.released.toFixed(0)}, after the release's focus ${result.afterFocus.toFixed(0)}`);
  }
});
