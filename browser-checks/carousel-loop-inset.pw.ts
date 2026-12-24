/**
 * Looping uncontained carousel leading-band clip at rest (#1523).
 *
 * At rest on a stop, a looping uncontained carousel with snap enabled clips
 * the wrapped previous item out of the inline-start leading padding band.
 * While scrolling (drag or wheel spring), the item bleeds over
 * the leading padding per M3:
 * https://m3.material.io/components/carousel/specs ("Uncontained carousel items
 * bleed over the padding on each side when scrolling", read 2026-12-11).
 * A finite (non-looping) uncontained carousel is unchanged.
 *
 * Runs in Chromium, Firefox, and WebKit; failures name the engine and case.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import type { Browser, BrowserContext, Page } from "./fixtures";
import { engines, test } from "./fixtures";
import { registerStyles } from "../src/elements/styles";

const root = resolve(import.meta.dir, "..");
const lead = 16;

const compile = (source: string): string => compileString(source, {
  loadPaths: [resolve(root, "src/styles")], style: "compressed",
}).css;
const entry = "carousel-loop-inset-entry.ts";

engines("chromium", "firefox", "webkit");

let theme: string;
let sheets: { carousel: string; ripple: string };
let js: string;
let html: string;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  theme = compile('@use "themes/baseline"; @use "base/reset";');
  sheets = {
    carousel: compile('@use "components/carousel";'),
    ripple: compile('@use "utilities/ripple";'),
  };
  registerStyles(sheets);

  const bundle = await Bun.build({
    entrypoints: [entry], target: "browser", format: "iife",
    plugins: [{
      name: "carousel-loop-inset",
      setup(plugin) {
        plugin.onResolve({ filter: /^carousel-loop-inset-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        plugin.onLoad({ filter: /carousel-loop-inset-entry\.ts$/ }, () => ({
          contents: `
          import { createCarousel } from "./src/components/carousel";
          import { defineCarousel } from "./src/elements/carousel";
          import { registerStyles } from "./src/elements/styles";
          registerStyles(${JSON.stringify(sheets)});
          defineCarousel();
          Object.assign(window, { createCarousel });
        `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();

  html = `<!doctype html>
<meta charset="utf-8">
<style>${theme}${sheets.carousel}
body { margin: 0; padding: 16px; background: #fff; }
.host { width: 640px; height: 200px; }
</style>
<div id="stage"></div>
<script src="/bundle.js"></script>
<script>
window.leadingBleed = (scroller, padding, parkedIndex) => {
  const rtl = getComputedStyle(scroller).direction === "rtl";
  const box = scroller.getBoundingClientRect();
  let worst = 0;
  for (const item of scroller.querySelectorAll(".mtrl-carousel__item")) {
    if (Number(item.dataset.index) === parkedIndex) continue;
    const style = getComputedStyle(item);
    if (style.visibility === "hidden" || style.display === "none") continue;
    const r = item.getBoundingClientRect();
    let clipRight = 0, clipLeft = 0;
    const m = /^inset\\(([^)]+)\\)/.exec(style.clipPath);
    if (m) {
      const nums = m[1].replace(/\\s+round\\b.*$/, "").trim().split(/\\s+/).map(parseFloat);
      if (nums.length === 1) { clipRight = clipLeft = nums[0] || 0; }
      else if (nums.length === 2 || nums.length === 3) { clipRight = clipLeft = nums[1] || 0; }
      else if (nums.length >= 4) { clipRight = nums[1] || 0; clipLeft = nums[3] || 0; }
    }
    const visLeft = r.left + clipLeft;
    const visRight = r.right - clipRight;
    if (visRight <= visLeft) continue;
    const bandLeft = rtl ? box.right - padding : box.left;
    const bandRight = rtl ? box.right : box.left + padding;
    const overlap = Math.max(0, Math.min(visRight, bandRight) - Math.max(visLeft, bandLeft));
    if (overlap > worst) worst = overlap;
  }
  return worst;
};
window.mountFactory = (opts) => {
  const stage = document.getElementById("stage");
  stage.innerHTML = "";
  stage.removeAttribute("dir");
  stage.style.direction = opts.cssRtl ? "rtl" : "";
  if (opts.dir) stage.setAttribute("dir", opts.dir);
  const wrap = document.createElement("div");
  wrap.className = "host";
  if (opts.width) wrap.style.width = opts.width + "px";
  stage.appendChild(wrap);
  const slides = (opts.widths || [280, 280, 280, 280, 280]).map((w, i) => ({
    label: "Slide " + (i + 1),
    ...(opts.widths ? { width: w } : {}),
    content: '<div style="width:100%;height:100%;background:#1976d2"></div>',
  }));
  const c = window.createCarousel({
    variant: "uncontained",
    loop: Boolean(opts.loop),
    snap: opts.snap !== false,
    slides,
  });
  wrap.appendChild(c.element);
  window.__carousel = c;
  window.__scroller = c.element.querySelector(".mtrl-carousel__scroller");
};
window.mountElementCssRtl = () => {
  const stage = document.getElementById("stage");
  stage.innerHTML = "";
  stage.removeAttribute("dir");
  stage.style.direction = "rtl";
  const wrap = document.createElement("div");
  wrap.className = "host";
  wrap.innerHTML = \`<m-carousel variant="uncontained" loop snap style="width:100%;height:100%">
    <m-carousel-item label="Slide 1"></m-carousel-item>
    <m-carousel-item label="Slide 2"></m-carousel-item>
    <m-carousel-item label="Slide 3"></m-carousel-item>
    <m-carousel-item label="Slide 4"></m-carousel-item>
    <m-carousel-item label="Slide 5"></m-carousel-item>
  </m-carousel>\`;
  stage.appendChild(wrap);
  window.__wrap = wrap;
  window.__el = wrap.querySelector("m-carousel");
  window.__scroller = window.__el.shadowRoot.querySelector(".mtrl-carousel__scroller");
};
</script>`;

  server = Bun.serve({
    port: 0,
    fetch(req) {
      if (new URL(req.url).pathname === "/bundle.js") {
        return new Response(js, { headers: { "content-type": "text/javascript; charset=utf-8" } });
      }
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });
});

test.afterAll(() => {
  server.stop();
});

const frames = (page: Page, count = 4) =>
  page.evaluate((n) => new Promise<void>((done) => {
    const step = () => (--n <= 0 ? done() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  }), count);

const waitUntilSettled = async (page: Page, expectedIndex: number) => {
  await page.waitForFunction((idx) => {
    const c = (window as unknown as { __carousel?: { getCurrentSlide(): number } }).__carousel;
    return c ? c.getCurrentSlide() === idx : true;
  }, expectedIndex, { timeout: 5000 });
  await frames(page, 6);
};

const readBleed = (page: Page, parkedIndex: number) =>
  page.evaluate(({ p, idx }) => {
    const w = window as unknown as { __scroller: HTMLElement; leadingBleed: (s: HTMLElement, p: number, i: number) => number };
    return w.leadingBleed(w.__scroller, p, idx);
  }, { p: lead, idx: parkedIndex });

test("carousel loop leading inset", async ({ launch, browserName }) => {
  const withContext = async <T>(
    engine: "chromium" | "firefox" | "webkit",
    reducedMotion: "no-preference" | "reduce",
    fn: (ctx: BrowserContext) => Promise<T>,
  ): Promise<T> => {
    const opts = { viewport: { width: 900, height: 400 }, reducedMotion };
    let browser: Browser | undefined;
    const ctx = engine === "chromium"
      ? await launch(opts) as BrowserContext
      : await (browser = await launch() as Browser).newContext(opts);
    try {
      return await fn(ctx);
    } finally {
      await ctx.close();
      if (browser) await browser.close();
    }
  };

  const runEngine = async (engine: "chromium" | "firefox" | "webkit") => {
    await withContext(engine, "no-preference", async (ctx) => {
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.url.href, { waitUntil: "load" });

      // 1. At rest after snap, LTR and RTL (equal-width and mixed-width)
      for (const dir of ["ltr", "rtl"] as const) {
        for (const widths of [undefined, [240, 120, 360, 180, 220]]) {
          const label = `${engine} rest ${dir} ${widths ? "mixed" : "equal"}`;
          await page.evaluate((opts) => (window as unknown as { mountFactory: (o: unknown) => void }).mountFactory(opts),
            { dir, loop: true, snap: true, widths });
          await frames(page, 4);
          const bleed0 = await readBleed(page, 0);
          assert.ok(bleed0 <= 0.5, `${label} slide 0: expected 0px bleed at rest, got ${bleed0.toFixed(2)}px`);
          await page.evaluate(() => (window as unknown as { __carousel: { goTo: (i: number) => void } }).__carousel.goTo(1));
          await page.waitForTimeout(450);
          await waitUntilSettled(page, 1);
          const bleed1 = await readBleed(page, 1);
          assert.ok(bleed1 <= 0.5, `${label} slide 1: expected 0px bleed after snap, got ${bleed1.toFixed(2)}px`);
        }
      }

      // 2. direction: rtl on an ancestor, no dir attribute: at rest, after resize, and after slot change
      await page.evaluate(() => (window as unknown as { mountElementCssRtl: () => void }).mountElementCssRtl());
      await frames(page, 6);
      const cssRtlRest = await readBleed(page, 0);
      assert.ok(cssRtlRest <= 0.5, `${engine} css-rtl rest: expected 0px bleed, got ${cssRtlRest.toFixed(2)}px`);
      await page.evaluate(() => { (window as unknown as { __wrap: HTMLElement }).__wrap.style.width = "520px"; });
      await frames(page, 6);
      const cssRtlResize = await readBleed(page, 0);
      assert.ok(cssRtlResize <= 0.5, `${engine} css-rtl after resize: expected 0px bleed, got ${cssRtlResize.toFixed(2)}px`);
      await page.evaluate(() => {
        const el = (window as unknown as { __el: HTMLElement }).__el;
        const item = document.createElement("m-carousel-item");
        item.setAttribute("label", "Slide 6");
        el.appendChild(item);
      });
      await frames(page, 6);
      const cssRtlSlot = await readBleed(page, 0);
      assert.ok(cssRtlSlot <= 0.5, `${engine} css-rtl after slot change: expected 0px bleed, got ${cssRtlSlot.toFixed(2)}px`);

      // 3. The preceding item enters the leading band during the wheel
      // spring, then the clip is restored when the next stop is at rest.
      await page.evaluate((opts) => (window as unknown as { mountFactory: (o: unknown) => void }).mountFactory(opts),
        { dir: "ltr", loop: true, snap: true });
      await frames(page, 4);
      await page.evaluate(() => {
        const w = window as unknown as { __scroller: HTMLElement };
        w.__scroller.dispatchEvent(new WheelEvent("wheel", { deltaX: 288, bubbles: true, cancelable: true }));
      });
      await frames(page, 6);
      const wheelDuring = await readBleed(page, 1);
      assert.ok(wheelDuring > 0.5, `${engine} wheel spring: expected > 0px bleed, got ${wheelDuring.toFixed(2)}px`);
      await page.waitForTimeout(1200);
      await frames(page, 4);
      const wheelAfter = await readBleed(page, 1);
      assert.ok(wheelAfter <= 0.5, `${engine} wheel after settle: expected 0px bleed, got ${wheelAfter.toFixed(2)}px`);

      // 4. During a drag (normal motion and reduced motion): > 0px while dragging, then 0px once settled
      for (const reducedMotion of ["no-preference", "reduce"] as const) {
        await withContext(engine, reducedMotion, async (dragCtx) => {
          const dragPage = await dragCtx.newPage();
          await dragPage.goto(server.url.href, { waitUntil: "load" });
          await dragPage.evaluate((opts) => (window as unknown as { mountFactory: (o: unknown) => void }).mountFactory(opts),
            { dir: "ltr", loop: true, snap: true });
          await frames(dragPage, 4);
          const box = (await dragPage.locator(".mtrl-carousel__scroller").boundingBox())!;
          const y = box.y + box.height / 2;
          const startX = box.x + 360;
          await dragPage.mouse.move(startX, y);
          await dragPage.mouse.down();
          // Drag slightly right (+20px) so previous item clearly enters the leading band,
          // then back to the stop (+0px) while still tracking.
          await dragPage.mouse.move(startX + 20, y, { steps: 4 });
          await frames(dragPage, 2);
          const duringDrag = await readBleed(dragPage, 0);
          assert.ok(duringDrag > 0.5, `${engine} drag (${reducedMotion}): expected > 0px bleed while dragging, got ${duringDrag.toFixed(2)}px`);
          await dragPage.mouse.move(startX, y, { steps: 4 });
          await frames(dragPage, 2);
          const onStopWhileTracking = await readBleed(dragPage, 0);
          assert.ok(onStopWhileTracking > 0.5, `${engine} drag on stop (${reducedMotion}): expected > 0px bleed while still tracking, got ${onStopWhileTracking.toFixed(2)}px`);
          await dragPage.mouse.up();
          await dragPage.waitForTimeout(450);
          await frames(dragPage, 6);
          const afterDrag = await readBleed(dragPage, 0);
          assert.ok(afterDrag <= 0.5, `${engine} drag settled (${reducedMotion}): expected 0px bleed after release, got ${afterDrag.toFixed(2)}px`);
        });
      }

      // 5 & 6. Loop off: snapped to first item -> 0px; snapped to second item -> > 0px (unchanged sliver)
      await page.evaluate((opts) => (window as unknown as { mountFactory: (o: unknown) => void }).mountFactory(opts),
        { dir: "ltr", loop: false, snap: true });
      await frames(page, 4);
      const finiteFirst = await readBleed(page, 0);
      assert.ok(finiteFirst <= 0.5, `${engine} loop-off first item: expected 0px bleed, got ${finiteFirst.toFixed(2)}px`);
      await page.evaluate(() => (window as unknown as { __carousel: { goTo: (i: number) => void } }).__carousel.goTo(1));
      await page.waitForTimeout(450);
      await waitUntilSettled(page, 1);
      const finiteSecond = await readBleed(page, 1);
      assert.ok(finiteSecond > 0.5, `${engine} loop-off second item: expected unchanged sliver (> 0px), got ${finiteSecond.toFixed(2)}px`);

      assert.equal(errors.length, 0, `${engine} page errors: ${errors.join("\n")}`);
      console.log(`carousel loop leading-inset check passed (${engine}).`);
    });
  };

  await runEngine(browserName);
});
