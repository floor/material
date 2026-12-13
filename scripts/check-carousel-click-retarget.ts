#!/usr/bin/env bun
/**
 * Browser check for rapid clicks on a moving multi-browse carousel
 * (Chromium + WebKit, against the built `./dist` bundle):
 * 1. Click the next item 3x 120 ms apart: each click retargets the running
 *    motion to the clicked item without cancelling/reversing, advancing to
 *    slide 3 with that item active and focused.
 * 2. Press and hold (without releasing) while moving still catches and stops
 *    the strip cleanly.
 *
 *   bun run build && bun run scripts/check-carousel-click-retarget.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");

const html = `<!doctype html><html data-theme="baseline"><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css">
<body style="margin:0;padding:20px"><div id="host"></div>
<script type="module">
import { createCarousel } from "/dist/components/carousel/index.js";
import { defineCarousel } from "/dist/elements/carousel.js";
import { registerStyles } from "/dist/elements/styles.js";
registerStyles({ carousel: await fetch("/dist/styles.css").then((r) => r.text()) });
defineCarousel();

let current = null;
let currentHost = null;
window.mount = async (mode = "factory") => {
  current?.destroy?.();
  current = null;
  currentHost = null;
  const host = document.getElementById("host");
  host.replaceChildren();
  const box = document.createElement("div");
  box.style.cssText = "width:1050px;height:240px";
  host.append(box);
  const slides = Array.from({ length: 10 }, (_, i) => ({
    title: "Item " + (i + 1),
    image: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#88a"/></svg>'),
    alt: "",
  }));
  if (mode === "element") {
    const el = document.createElement("m-carousel");
    el.setAttribute("variant", "multi-browse");
    el.setAttribute("snap", "");
    el.style.cssText = "display:block;width:1050px;height:240px";
    for (const s of slides) {
      const item = document.createElement("m-carousel-item");
      item.setAttribute("src", s.image);
      item.setAttribute("label", s.title);
      el.append(item);
    }
    box.append(el);
    currentHost = el;
  } else {
    current = createCarousel({
      variant: "multi-browse",
      snap: true,
      initialSlide: 0,
      slides,
      parent: box,
    });
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.carousel = current;
};

const queryItem = (idx) => {
  const root = currentHost?.shadowRoot ?? document;
  return root.querySelector('.mtrl-carousel__item[data-index="' + idx + '"]');
};

window.itemRect = (idx) => {
  const el = queryItem(idx);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, height: r.height, width: r.width };
};

window.itemCenter = (idx) => {
  const el = queryItem(idx);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width };
};

window.readState = () => {
  const el0 = queryItem(0);
  const m = el0?.style.transform.match(/translate3d\\(([-\\d.]+)px/);
  const x0 = m ? Number(m[1]) : null;
  const activeRoot = currentHost?.shadowRoot ?? document;
  const activeEl = activeRoot.activeElement;
  const active = activeEl instanceof HTMLElement ? activeEl.dataset.index ?? activeEl.tagName : null;
  const value = currentHost ? currentHost.index : window.carousel?.getValue?.() ?? null;
  return { value, x0, active };
};

window.startTrace = () => {
  window._trace = [];
  window._clicks = [];
  window._tracing = true;
  const root = currentHost?.shadowRoot ?? document;
  const scroller = root.querySelector(".mtrl-carousel__scroller");
  const onClick = (e) => {
    const item = e.target?.closest?.(".mtrl-carousel__item");
    if (item) window._clicks.push(item.dataset.index);
  };
  scroller?.addEventListener("click", onClick);
  window._stopClick = () => scroller?.removeEventListener("click", onClick);
  const start = performance.now();
  const tick = () => {
    const s = window.readState();
    window._trace.push({ t: Math.round(performance.now() - start), value: s.value, x0: s.x0 });
    if (window._tracing) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

window.stopTrace = () => {
  window._tracing = false;
  window._stopClick?.();
  return { trace: window._trace, clicks: window._clicks };
};

window.ready = true;
</script>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const p = new URL(req.url).pathname;
    if (p === "/") return new Response(html, { headers: { "content-type": "text/html" } });
    if (p.startsWith("/dist/")) {
      for (const name of [p, `${p}.js`, `${p}/index.js`]) {
        const filename = resolve(dist, name.slice(6));
        if (!filename.startsWith(dist + "/")) continue;
        const file = Bun.file(filename);
        if (await file.exists()) return new Response(file);
      }
    }
    return new Response("", { status: 404 });
  },
});

const runEngine = async (name: string, page: Page): Promise<void> => {
  for (const mode of ["factory", "element"] as const) {
    await page.evaluate((m) => (window as unknown as { mount: (mode?: string) => Promise<void> }).mount(m), mode);
    await page.evaluate(() => (window as unknown as { startTrace: () => void }).startTrace());

    // Click items 1, 2, 3 at 120 ms intervals (reproducing rapid clicks on the next item).
    for (const idx of [1, 2, 3]) {
      const pt = await page.evaluate(
        (i) => (window as unknown as { itemCenter: (idx: number) => { x: number; y: number; width: number } | null }).itemCenter(i),
        idx,
      );
      assert.ok(pt && pt.width > 10, `${name}/${mode}: item ${idx} visible to click (${JSON.stringify(pt)})`);
      await page.mouse.click(pt.x, pt.y);
      if (idx < 3) await page.waitForTimeout(120);
    }
    await page.waitForTimeout(900);
    const { trace, clicks } = await page.evaluate(() => (window as unknown as { stopTrace: () => { trace: Array<{ t: number; value: number; x0: number | null }>; clicks: string[] } }).stopTrace());
    const finalState = await page.evaluate(() => (window as unknown as { readState: () => { value: number; x0: number | null; active: string | null } }).readState());

    // Check monotonic left movement of slide 0 (x0 decreases as we advance 0 -> 1 -> 2 -> 3).
    const xs = trace.map((f) => f.x0).filter((x): x is number => x !== null);
    let maxReversal = 0;
    for (let i = 1; i < xs.length; i++) {
      const rev = xs[i]! - xs[i - 1]!;
      if (rev > maxReversal) maxReversal = rev;
    }
    console.log(`${name}/${mode} 3x click (120ms): finalValue=${finalState.value}, activeElement=${finalState.active}, clicks=${JSON.stringify(clicks)}, frames=${trace.length}, maxReversal=${maxReversal.toFixed(2)}px`);

    assert.equal(finalState.value, 3, `${name}/${mode}: expected active slide 3 after 3 clicks, got ${finalState.value}`);
    assert.equal(finalState.active, "3", `${name}/${mode}: expected activeElement data-index="3", got ${finalState.active}`);
    assert.deepEqual(clicks, ["1", "2", "3"], `${name}/${mode}: browser click events should reach retargeted slides, got ${JSON.stringify(clicks)}`);
    assert.ok(maxReversal < 1, `${name}/${mode}: rapid clicks should retarget without reversing (maxReversal=${maxReversal.toFixed(2)}px)`);
  }

  // Case 2: a press held >= 150 ms while moving catches and holds the strip still,
  // and releasing after the hold settles from rest without resuming at the old speed.
  await page.evaluate(() => (window as unknown as { mount: (mode?: string) => Promise<void> }).mount("factory"));
  const pt3 = await page.evaluate(() => (window as unknown as { itemCenter: (i: number) => { x: number; y: number } | null }).itemCenter(3));
  assert.ok(pt3);
  await page.mouse.click(pt3.x, pt3.y);
  await page.waitForTimeout(80);
  const pt1 = await page.evaluate(() => (window as unknown as { itemCenter: (i: number) => { x: number; y: number } | null }).itemCenter(1));
  assert.ok(pt1);
  await page.mouse.move(pt1.x, pt1.y);
  await page.mouse.down();
  const heldAt = await page.evaluate(() => (window as unknown as { readState: () => { x0: number | null } }).readState().x0);
  await page.waitForTimeout(160);
  const stillAt = await page.evaluate(() => (window as unknown as { readState: () => { x0: number | null } }).readState().x0);
  assert.ok(heldAt !== null && stillAt !== null && Math.abs(stillAt - heldAt) < 1,
    `${name}: press without release should catch and hold still (heldAt=${heldAt}, stillAt=${stillAt})`);
  await page.mouse.up();
  await page.evaluate(() => (window as unknown as { startTrace: () => void }).startTrace());
  await page.waitForTimeout(500);
  const { trace: holdTrace, clicks: holdClicks } = await page.evaluate(() => (window as unknown as { stopTrace: () => { trace: Array<{ t: number; value: number; x0: number | null }>; clicks: string[] } }).stopTrace());
  const holdXs = holdTrace.map((f) => f.x0).filter((x): x is number => x !== null);
  let maxAfterReleaseStep = 0;
  for (let i = 1; i < holdXs.length; i++) {
    const step = Math.abs(holdXs[i]! - holdXs[i - 1]!);
    if (step > maxAfterReleaseStep) maxAfterReleaseStep = step;
  }
  assert.ok(maxAfterReleaseStep < 25, `${name}: release after 160ms hold should not jump at stale speed (maxAfterReleaseStep=${maxAfterReleaseStep.toFixed(2)}px)`);
  assert.deepEqual(holdClicks, [], `${name}: release after 160ms hold is a catch, not a retarget click (clicks=${JSON.stringify(holdClicks)})`);

  // Case 3: clicking the same destination while its click-initiated spring is
  // still near the start resumes to that destination instead of snapping back.
  await page.evaluate(() => (window as unknown as { mount: (mode?: string) => Promise<void> }).mount("factory"));
  const firstPt = await page.evaluate(() => (window as unknown as { itemCenter: (i: number) => { x: number; y: number } | null }).itemCenter(1));
  assert.ok(firstPt);
  await page.mouse.click(firstPt.x, firstPt.y);
  await page.waitForTimeout(60);
  const samePt = await page.evaluate(() => (window as unknown as { itemCenter: (i: number) => { x: number; y: number } | null }).itemCenter(1));
  assert.ok(samePt);
  await page.mouse.click(samePt.x, samePt.y);
  await page.waitForTimeout(700);
  const sameFinal = await page.evaluate(() => (window as unknown as { readState: () => { value: number; active: string | null } }).readState());
  assert.equal(sameFinal.value, 1, `${name}: re-clicking same destination should finish at 1, got ${sameFinal.value}`);
  assert.equal(sameFinal.active, "1", `${name}: re-clicking same destination should focus 1, got ${sameFinal.active}`);

  // Case 4: a short tap on blank space inside the scroller (gap between items)
  // during a click-initiated spring resumes to the original target without reversing.
  await page.evaluate(() => (window as unknown as { mount: (mode?: string) => Promise<void> }).mount("factory"));
  // Keep the native click on the sampled gap even if a browser round trip
  // takes longer than one frame. Advance the spring only between inputs.
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  const target3 = await page.evaluate(() => (window as unknown as { itemCenter: (i: number) => { x: number; y: number } | null }).itemCenter(3));
  assert.ok(target3);
  await page.evaluate(() => (window as unknown as { startTrace: () => void }).startTrace());
  await page.mouse.click(target3.x, target3.y);
  await page.clock.runFor(60);
  const gapPt = await page.evaluate(() => {
    const r0 = (window as unknown as { itemRect: (i: number) => { left: number; right: number; top: number; height: number } | null }).itemRect(0);
    const r1 = (window as unknown as { itemRect: (i: number) => { left: number; right: number; top: number; height: number } | null }).itemRect(1);
    if (!r0 || !r1 || r1.left <= r0.right) return null;
    window.addEventListener("pointerdown", (event) => {
      const path = event.composedPath();
      const inScroller = path.some(node => node instanceof Element && node.matches(".mtrl-carousel__scroller"));
      const onItem = path.some(node => node instanceof Element && node.matches(".mtrl-carousel__item"));
      document.body.dataset.gapHit = String(inScroller && !onItem);
    }, { capture: true, once: true });
    return { x: (r0.right + r1.left) / 2, y: r0.top + r0.height / 2 };
  });
  assert.ok(gapPt, `${name}: expected a visible gap between items 0 and 1`);
  await page.mouse.click(gapPt.x, gapPt.y);
  assert.equal(await page.evaluate(() => document.body.dataset.gapHit), "true", `${name}: pointerdown must hit the scroller gap`);
  await page.clock.runFor(700);
  const { trace: gapTrace } = await page.evaluate(() => (window as unknown as { stopTrace: () => { trace: Array<{ t: number; value: number; x0: number | null }> } }).stopTrace());
  const gapFinal = await page.evaluate(() => (window as unknown as { readState: () => { value: number; active: string | null } }).readState());
  const gapXs = gapTrace.map((f) => f.x0).filter((x): x is number => x !== null);
  let gapReversal = 0;
  for (let i = 1; i < gapXs.length; i++) {
    const rev = gapXs[i]! - gapXs[i - 1]!;
    if (rev > gapReversal) gapReversal = rev;
  }
  assert.equal(gapFinal.value, 3, `${name}: blank-space gap tap should keep target 3, got ${gapFinal.value}`);
  assert.ok(gapReversal < 1, `${name}: blank-space gap tap should resume without reversing (gapReversal=${gapReversal.toFixed(2)}px)`);
};

const failures: string[] = [];
try {
  for (const name of ["chromium", "webkit"] as const) {
    const context = name === "chromium"
      ? await launchChromium({ viewport: { width: 1120, height: 400 } })
      : await webkit.launch();
    try {
      const page = "newPage" in context
        ? await context.newPage(name === "webkit" ? { viewport: { width: 1120, height: 400 } } : undefined)
        : undefined;
      assert.ok(page);
      page.on("pageerror", (err) => failures.push(`${name}: pageerror: ${err.message}`));
      await page.goto(`http://127.0.0.1:${server.port}/`);
      await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
      await runEngine(name, page);
    } catch (error) {
      failures.push(`${name}: ${(error as Error).message}`);
    } finally {
      await context.close();
    }
  }
} finally {
  server.stop(true);
}

if (failures.length) {
  for (const f of failures) console.error(f);
  process.exit(1);
}
console.log("carousel-click-retarget: Chromium and WebKit passed.");
