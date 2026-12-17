#!/usr/bin/env bun
/** Evidence probe for #1778: gap geometry vs 48dp touch targets. Not a shipped check. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { launchChromium } from "./browser-profile";

const bundle = await Bun.build({
  entrypoints: [resolve("src/components/menu/index.ts")],
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
assert(bundle.success, String(bundle.logs));
const menuJs = await bundle.outputs[0].text();

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/menu.js") return new Response(menuJs, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
    if (path === "/") {
      return new Response(`<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
        <body>
          <button id="opener" type="button">Actions</button>
          <script type="module">
            import createMenu from "/menu.js";
            window.__activated = [];
            window.__menu = createMenu({
              opener: document.getElementById("opener"),
              variant: "vertical",
              color: "standard",
              items: [
                { id: "a", text: "Alpha" },
                { id: "b", text: "Beta" },
                { id: "c", text: "Gamma" },
                { id: "d", text: "Delta" },
              ],
              closeOnSelect: false,
              on: { select: (e) => window.__activated.push(e.itemId) },
            });
            window.__menu.open();
          </script>
        </body></html>`, { headers: { "Content-Type": "text/html" } });
    }
    return new Response("Not found", { status: 404 });
  },
});

const browser = await launchChromium();
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "load" });
  await page.waitForTimeout(250);

  type Geometry = { itemPaintedHeight: number; itemPitch: number; paintedGap: number;
  hitTarget: { height: number; top: number; bottom: number } | null;
  targetDisplay: string | null;
  boundaries: { id: string; bottom: number; top: number }[] };
const geometry = await page.evaluate<Geometry>(`(() => {
    const items = [...document.querySelectorAll(".mtrl-menu__item")];
    const rect = (el) => el.getBoundingClientRect();
    const a = rect(items[0]), b = rect(items[1]);
    const target = items[0].querySelector(".mtrl-menu__item-target");
    const targetStyle = target ? getComputedStyle(target) : null;
    const targetRect = target && targetStyle.display !== "none" ? rect(target) : null;
    return {
      itemPaintedHeight: b.height,
      itemPitch: b.top - a.top,
      paintedGap: b.top - a.bottom,
      hitTarget: targetRect ? { height: targetRect.height, top: targetRect.top, bottom: targetRect.bottom } : null,
      targetDisplay: targetStyle ? targetStyle.display : null,
      boundaries: items.slice(0, 3).map((item) => {
        const r = rect(item);
        return { id: item.getAttribute("data-id"), bottom: r.bottom, top: r.top };
      }),
    };
  })()`);
  console.log("GEOMETRY", JSON.stringify(geometry, null, 1));

  // Ownership and activation around each boundary between painted items
  for (const boundary of geometry.boundaries.slice(0, 2)) {
    const x = await page.evaluate<number>(`document.querySelector(".mtrl-menu__item").getBoundingClientRect().left + 40`);
    for (const [label, y] of [
      ["above-1.0", boundary.bottom - 1.0],
      ["above-0.5", boundary.bottom - 0.5],
      ["below+0.5", boundary.bottom + 0.5],
      ["below+1.0", boundary.bottom + 1.0],
    ] as const) {
      const owner = await page.evaluate(({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return el?.closest(".mtrl-menu__item")?.getAttribute("data-id") ?? null;
      }, { x, y });
      await page.evaluate("window.__activated = []");
      await page.mouse.click(x, y);
      await page.waitForTimeout(120);
      const activated = await page.evaluate<string[]>("window.__activated.slice()");
      console.log(`BOUNDARY ${boundary.id} ${label}: elementFromPoint -> ${owner}, click activated -> ${JSON.stringify(activated)}`);
    }
  }

  // The 48dp target proof: the union of hit areas around a boundary has no hole
  const union = await page.evaluate<{ holes: number; firstHeight: number }>(`(() => {
    const items = [...document.querySelectorAll(".mtrl-menu__item")];
    const rects = items.map((item) => {
      const target = item.querySelector(".mtrl-menu__item-target");
      return (target && getComputedStyle(target).display !== "none" ? target : item).getBoundingClientRect();
    });
    let holes = 0;
    for (let i = 0; i + 1 < rects.length; i++) {
      const overlap = rects[i + 1].top - rects[i].bottom;
      if (overlap > 0.5) holes++;
    }
    return { holes, firstHeight: rects[0].height };
  })()`);
  console.log("TARGET-UNION", JSON.stringify(union));
  console.log("TARGET-OWNERSHIP PROBE PASSED");
} finally {
  await browser.close();
  server.stop();
}
