#!/usr/bin/env bun
/**
 * Build first. The styles the carousel's layout owns on a slide (visibility,
 * clip-path, and the inset and fade custom properties), after a page has
 * written over them: `getElements()` hands the slides out, so a page can.
 *
 * The layout compares what a slide was told as numbers and writes a style
 * only when its value changed, so it would not notice. A slide that comes
 * back into view is told everything again; this checks that in Chromium and
 * WebKit by writing over the same slide's styles, taking it out of view and
 * back, and comparing what it is told before and after.
 *
 * `--skip-missing-webkit` is the explicit local escape for a machine without
 * WebKit; CI must run both.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const bundle = await Bun.build({ entrypoints: [resolve("src/components/carousel/index.ts")], target: "browser", format: "esm" });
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
  const carousel = createCarousel({ variant: "multi-browse", slides: Array.from({ length: 12 }, (_, i) => ({ title: "Slide " + i })) });
  host.append(carousel.element);
  await frames();
  await wait(100);
  const scroller = carousel.element.querySelector(".mtrl-carousel__scroller");
  scroller.style.scrollSnapType = "none";
  scroller.style.scrollBehavior = "auto";
  const items = [...carousel.element.querySelectorAll(".mtrl-carousel__item")];
  return { host, carousel, scroller, items, max: scroller.scrollWidth - scroller.clientWidth };
};
const scrollTo = async (made, position) => { made.scroller.scrollLeft = position; await frames(); };
const owned = (item) => [item.style.visibility, item.style.clipPath, item.style.getPropertyValue("--mtrl-carousel-inset"), item.style.getPropertyValue("--mtrl-carousel-fade")].join(" | ");
const spoil = (item) => {
  item.style.visibility = "hidden";
  item.style.clipPath = "inset(50%)";
  item.style.setProperty("--mtrl-carousel-inset", "0 99px");
  item.style.setProperty("--mtrl-carousel-fade", "0.123");
};
const drop = (made) => { made.carousel.destroy(); made.host.remove(); };

// A slide written over while in view, then out of view and back.
window.returns = async () => {
  const made = await mount();
  const last = made.items[made.items.length - 1];
  await scrollTo(made, made.max);
  const before = owned(last);
  spoil(last);
  await scrollTo(made, 0);
  const hiddenAway = last.style.visibility === "hidden";
  last.style.clipPath = "inset(50%)";
  await scrollTo(made, made.max);
  const after = owned(last);
  drop(made);
  return { before, after, hiddenAway };
};

window.ready = true;
</script></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

type Returns = { before: string; after: string; hiddenAway: boolean };
type Probe = { returns: () => Promise<Returns> };

const run = async (page: Page, engine: string): Promise<void> => {
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

  const returns = await page.evaluate(() => (window as unknown as Probe).returns());
  console.log(`MEASURE ${engine} a slide back in view: before "${returns.before}", after "${returns.after}"`);
  assert.equal(returns.hiddenAway, true, `${engine}: the slide did not leave the view`);
  assert.equal(returns.after, returns.before, `${engine}: a slide written over was not put right when it came back into view`);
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
