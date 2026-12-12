#!/usr/bin/env bun
/**
 * Build first. The styles the carousel's layout owns on a slide (the
 * off-screen mark, the Tab stop, clip-path, and the inset and fade custom
 * properties), after a page has written over them: `getElements()` hands the
 * slides out, so a page can.
 *
 * The layout compares what a slide was told as numbers and writes a style
 * only when its value changed, so it would not notice. A slide that comes
 * back into the page is told everything again; this checks that in Chromium
 * and WebKit by writing over the same slide's styles, taking it out of the
 * page and back, and comparing what it is told before and after.
 *
 * MUTATE=remembers: a slide that comes back keeps what it was told before, and
 * the check must fail.
 *
 * `--skip-missing-webkit` is the explicit local escape for a machine without
 * WebKit; CI must run both.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { plantFault } from "./carousel-faults";

const bundle = await Bun.build({
  entrypoints: [resolve("src/components/carousel/index.ts")], target: "browser", format: "esm",
  plugins: plantFault({ remembers: [
    [/carousel\/engine\/slides\.ts$/, "    record.told = null;\n    record.origin = 0;\n    label(record);", "    record.origin = 0;\n    label(record);"],
    [/carousel\/engine\/slides\.ts$/, "        record.told = null;\n        if (clearOrigin) record.origin = 0;", "        if (clearOrigin) record.origin = 0;"],
  ] }),
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/carousel.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
    return new Response(
      `<!doctype html><html><head><link rel="stylesheet" href="/styles.css"></head><body>
<script type="module">
import { createCarousel } from "/carousel.js";
const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const mount = async () => {
  const host = document.createElement("div");
  host.style.width = "800px";
  document.body.append(host);
  const carousel = createCarousel({ variant: "multi-browse", slides: Array.from({ length: 40 }, (_, i) => ({ title: "Slide " + i })) });
  host.append(carousel.element);
  await frames();
  await wait(100);
  // Away by a dozen slides: out of the page, and among the last ones out, whose elements are kept.
  return { host, carousel, last: 39, away: 27 };
};
const item = (made, index) => made.carousel.element.querySelector('.mtrl-carousel__item[data-index="' + index + '"]');
/** Goes to a slide and waits until nothing has moved for ten frames. */
const goTo = async (made, index) => {
  made.carousel.goTo(index);
  for (let last = "", still = 0; still < 10;) {
    await frames();
    const now = made.carousel.slides.getElements().map((el) => el.dataset.index + el.style.transform).join();
    still = now === last ? still + 1 : 0;
    last = now;
  }
};
const owned = (item) => [item.hasAttribute("data-offscreen") ? "off-screen" : "drawn", item.getAttribute("tabindex"), item.style.clipPath, item.style.getPropertyValue("--mtrl-carousel-inset"), item.style.getPropertyValue("--mtrl-carousel-fade")].join(" | ");
const spoil = (item) => {
  item.setAttribute("data-offscreen", "");
  item.setAttribute("tabindex", "-1");
  item.style.clipPath = "inset(50%)";
  item.style.setProperty("--mtrl-carousel-inset", "0 99px");
  item.style.setProperty("--mtrl-carousel-fade", "0.123");
};
const drop = (made) => { made.carousel.destroy(); made.host.remove(); };

// A slide written over while in the page, then out of it and back; and the
// same slide written over again at rest, with the layout told to run once more
// at the same stop — the one restore only the cache reset can give.
window.returns = async () => {
  const made = await mount();
  await goTo(made, made.last);
  const last = item(made, made.last);
  const before = owned(last);
  spoil(last);
  await goTo(made, made.away);
  const hiddenAway = !last.isConnected || last.hasAttribute("data-offscreen") || /inset\\(50%/.test(last.style.clipPath);
  last.style.clipPath = "inset(50%)";
  await goTo(made, made.last);
  const after = owned(item(made, made.last));
  spoil(item(made, made.last));
  await goTo(made, made.last);
  const settled = owned(item(made, made.last));
  drop(made);
  return { before, after, hiddenAway, settled };
};

window.ready = true;
</script></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

type Returns = { before: string; after: string; hiddenAway: boolean; settled: string };
type Probe = { returns: () => Promise<Returns> };

const run = async (page: Page, engine: string): Promise<void> => {
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

  const returns = await page.evaluate(() => (window as unknown as Probe).returns());
  console.log(`MEASURE ${engine} a slide back in view: before "${returns.before}", after "${returns.after}"`);
  assert.equal(returns.hiddenAway, true, `${engine}: the slide did not leave the page`);
  assert.equal(returns.after, returns.before, `${engine}: a slide written over was not put right when it came back into the page`);
  assert.equal(returns.settled, returns.before, `${engine}: a slide written over at rest was not told everything when the layout ran again`);
};

const viewport = { width: 1000, height: 600 };
try {
  const chromium = await launchChromium({ headless: true });
  try { await run(await chromium.browser()!.newPage({ viewport }), "chromium"); } finally { await chromium.close(); }

  let safari: Awaited<ReturnType<typeof webkit.launch>> | null = null;
  try {
    safari = await webkit.launch({ headless: true });
  } catch (error) {
    if (!process.argv.includes("--skip-missing-webkit")) throw error;
    console.log("carousel owned styles: WebKit not installed here, skipped by --skip-missing-webkit");
  }
  if (safari) {
    try { await run(await safari.newPage({ viewport }), "webkit"); } finally { await safari.close(); }
  }
  console.log("Carousel owned styles check passed.");
} finally {
  server.stop(true);
}
