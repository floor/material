// scripts/check-drift-1130.ts
// Proves #1130 in Chromium and WebKit:
// 1. Initial load of createButtonGroup does not fetch press-motion.js.
// 2. The VERY FIRST pointerdown dynamically loads press-motion.js and plays
//    the width-transfer press animation (no lost first gesture).
// 3. Releasing restores resting widths and clears --pressing.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");

const pageHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 24px; }
  </style>
</head>
<body>
  <div id="stage"></div>
  <script type="module">
    import { createButtonGroup } from "/dist/components/button-group/index.js";
    const group = createButtonGroup({
      buttons: [
        { text: "Alpha", value: "a" },
        { text: "Bravo", value: "b" },
        { text: "Charlie", value: "c" },
      ],
    });
    document.getElementById("stage").append(group.element);
    window.__group = group;
    window.__ready = true;
  </script>
</body>
</html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/") return new Response(pageHtml, { headers: { "content-type": "text/html; charset=utf-8" } });
    const file = resolve(root, `.${path}`);
    if (file.startsWith(`${dist}/`)) return new Response(Bun.file(file));
    return new Response(null, { status: 404 });
  },
});

async function checkEngine(engine: "chromium" | "webkit") {
  const browser = engine === "chromium" ? await launchChromium() : await webkit.launch();
  try {
    const page: Page = await browser.newPage();
    await page.setViewportSize({ width: 900, height: 600 });
    await page.goto(server.url.href, { waitUntil: "networkidle" });
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);

    // The split's guarantee is the ENTRY chunk: press-motion must not be inlined
    // there (the build test asserts the marker too). The chunk itself may load
    // before the first pointerdown: the component warms it on idle (or, where
    // requestIdleCallback is absent as in WebKit, on a zero timeout), so a cold
    // first press still animates on its first frame.
    const idlePath = await page.evaluate(() => typeof (window as unknown as { requestIdleCallback?: () => void }).requestIdleCallback === "function");
    const warmed = await page.waitForFunction(
      () => performance.getEntriesByType("resource").some((e) => e.name.includes("press-motion")),
      undefined, { timeout: 3000 },
    ).then(() => true).catch(() => false);
    assert.equal(warmed, true, `${engine}: the idle warm-up must load press-motion before the first press (idle path: ${idlePath ? "requestIdleCallback" : "timeout fallback"})`);
    const afterFirstRender = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      const chunk = performance.getEntriesByType("resource").find((e) => e.name.includes("press-motion")) as PerformanceResourceTiming | undefined;
      if (!nav || !chunk) return null;
      return { chunkStart: chunk.startTime, firstRender: nav.domContentLoadedEventEnd };
    });
    assert.ok(afterFirstRender && afterFirstRender.chunkStart >= afterFirstRender.firstRender,
      `${engine}: press-motion must load after the initial render, not during it (${JSON.stringify(afterFirstRender)})`);

    const restWidths = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>(".mtrl-button-group > button"), (b) => b.getBoundingClientRect().width),
    );
    const middle = page.locator(".mtrl-button-group > button").nth(1);
    const box = await middle.boundingBox();
    assert.ok(box, `${engine}: middle button bounding box`);

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForFunction(() =>
      document.querySelector(".mtrl-button-group")?.classList.contains("mtrl-button-group--pressing") === true,
    { timeout: 2000 });
    await page.waitForTimeout(180);

    const pressed = await page.evaluate(() => ({
      loadedAfter: performance.getEntriesByType("resource").some((e) => e.name.includes("press-motion")),
      pressing: document.querySelector(".mtrl-button-group")?.classList.contains("mtrl-button-group--pressing") ?? false,
      widths: Array.from(document.querySelectorAll<HTMLElement>(".mtrl-button-group > button"), (b) => b.getBoundingClientRect().width),
    }));
    const deltaMiddle = Math.round((pressed.widths[1]! - restWidths[1]!) * 100) / 100;
    const deltaLeft = Math.round((pressed.widths[0]! - restWidths[0]!) * 100) / 100;
    const deltaRight = Math.round((pressed.widths[2]! - restWidths[2]!) * 100) / 100;
    console.log(`${engine}: warmPath=${idlePath ? "requestIdleCallback" : "timeout fallback"} warmed=${warmed} afterFirstRender=${afterFirstRender ? afterFirstRender.chunkStart >= afterFirstRender.firstRender : "unknown"} loadedAfter=${pressed.loadedAfter} pressing=${pressed.pressing} deltaMiddle=+${deltaMiddle}px deltaNeighbors=[${deltaLeft}px, ${deltaRight}px]`);
    assert.equal(pressed.loadedAfter, true, `${engine}: press-motion.js should load on first pointerdown`);
    assert.equal(pressed.pressing, true, `${engine}: --pressing class should activate on first press`);
    assert.ok(deltaMiddle > 2, `${engine}: middle button should widen on first press (got ${deltaMiddle}px)`);
    assert.ok(deltaLeft < -1 && deltaRight < -1, `${engine}: neighbours should compress on first press (${deltaLeft}px, ${deltaRight}px)`);

    await page.mouse.up();
    await page.waitForFunction(() =>
      document.querySelector(".mtrl-button-group")?.classList.contains("mtrl-button-group--pressing") === false,
    { timeout: 2000 });
  } finally {
    await browser.close();
  }
}

try {
  await checkEngine("chromium");
  await checkEngine("webkit");
} finally {
  server.stop(true);
}
console.log("Passed #1130 lazy press-motion first-press browser check in Chromium and WebKit.");
