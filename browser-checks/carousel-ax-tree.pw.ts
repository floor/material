/**
 * Carousel: every item stays in the accessibility tree at rest (#1587).
 *
 * M3 Carousel accessibility (vault snapshot 2026-11-19, read 2026-12-12):
 * - "All items are the same size."
 * - "For hero carousels with reduced motion, the small carousel item is only
 *   partially shown on screen."
 * The reader must be able to browse every item of the set at rest — the slides
 * are `role="group"`, "N of M" — so an item drawn away from the viewport may be
 * visually clipped but must not leave the tree (`visibility: hidden` or
 * `display: none` would). It and whatever it holds leave the Tab order while
 * off screen, and come back when the item is drawn.
 *
 * Verifies in Chromium and WebKit, LTR and RTL, hero with five items, at 1280
 * and 1440, reduced motion on and off, at rest and after one arrow reveal:
 * 1. the accessibility snapshot names all five groups ("N of 5");
 * 2. every item's computed visibility is `visible` and display is not `none`;
 * 3. `data-offscreen` marks exactly the items clipped to nothing; their
 *    tabindex is -1 and so is their inner control's; a drawn item is 0 and its
 *    control is back in the Tab order;
 * 4. a partly visible item keeps its pixels: never an `inset(50%)` clip;
 * 5. one arrow press (ArrowLeft in RTL) draws the next item, back in the tree
 *    and back in the Tab order.
 *
 * The entry bundle is built in memory; nothing is written beside this script.
 *   bun run scripts/check-carousel-ax-tree.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import type { Browser, BrowserContext } from "./fixtures";
import { engines, test } from "./fixtures";
import { settle } from "../scripts/browser-settle";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(source, {
  loadPaths: [resolve(root, "src/styles")], style: "compressed",
}).css;
const entry = "carousel-ax-tree-entry.ts";

type Item = {
  index: number; width: number; band: number; visibility: string; display: string;
  clipPath: string; offscreen: boolean; tabindex: string | null;
  inner: (string | null)[]; innerCount: number;
};

// The script ran in Chromium and WebKit only.
engines("chromium", "webkit");

let theme: string;
let sheets: { carousel: string; ripple: string };
let js: string;
let html: string;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  theme = compile('@use "themes/baseline"; @use "base/reset";');
  sheets = { carousel: compile('@use "components/carousel";'), ripple: compile('@use "utilities/ripple";') };

  const bundle = await Bun.build({
    entrypoints: [entry], target: "browser", format: "iife",
    plugins: [{
      name: "carousel-ax-tree",
      setup(plugin) {
        plugin.onResolve({ filter: /^carousel-ax-tree-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        plugin.onLoad({ filter: /carousel-ax-tree-entry\.ts$/ }, () => ({
          contents: `
          import { createCarousel } from "./src/components/carousel";
          import { registerStyles } from "./src/elements/styles";
          registerStyles(${JSON.stringify(sheets)});
          Object.assign(window, { createCarousel });
        `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();

  html = `<!doctype html><meta charset="utf-8">
<style>${theme}${sheets.carousel}
body { margin: 0; background: #fff; }
.host { height: 300px; }
.mtrl-carousel__item button { font: inherit; }
</style>
<div id="stage"></div>
<script src="/bundle.js"></script>
<script>
window.mount = ({ width, dir }) => {
  const stage = document.getElementById("stage");
  stage.innerHTML = "";
  stage.setAttribute("dir", dir);
  const wrap = document.createElement("div");
  wrap.className = "host";
  wrap.style.width = width + "px";
  stage.appendChild(wrap);
  const c = window.createCarousel({
    variant: "hero",
    slides: [1, 2, 3, 4, 5].map((n) => ({
      label: "Slide " + n,
      content: '<button type="button">Action ' + n + '</button>',
    })),
  });
  wrap.appendChild(c.element);
  window.__c = c;
};
window.read = () => {
  const scroller = window.__c.element.querySelector(".mtrl-carousel__scroller");
  const scs = getComputedStyle(scroller);
  const rtl = scs.direction === "rtl";
  const padL = parseFloat(scs.paddingLeft) || 0;
  const padR = parseFloat(scs.paddingRight) || 0;
  const rawBox = scroller.getBoundingClientRect();
  const box = { left: rawBox.left + padL, right: rawBox.right - padR, width: rawBox.width - padL - padR };
  return [...scroller.querySelectorAll(".mtrl-carousel__item")].map((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const start = rtl ? box.right - r.right : r.left - box.left;
    const end = rtl ? box.right - r.left : r.right - box.left;
    const inner = [...el.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')];
    return {
      index: Number(el.getAttribute("data-index")),
      width: Math.round(r.width * 100) / 100,
      band: Math.round((Math.max(0, Math.min(end, box.width)) - Math.max(start, 0)) * 100) / 100,
      visibility: s.visibility,
      display: s.display,
      clipPath: s.clipPath,
      offscreen: el.hasAttribute("data-offscreen"),
      tabindex: el.getAttribute("tabindex"),
      inner: inner.map((i) => i.getAttribute("tabindex")),
      innerCount: inner.length,
    };
  });
};
</script>`;

  server = Bun.serve({
    port: 0,
    fetch(req) {
      if (new URL(req.url).pathname === "/bundle.js") return new Response(js, { headers: { "content-type": "text/javascript; charset=utf-8" } });
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

test("carousel accessibility tree", async ({ launch, browserName: engine }) => {
  const failures: string[] = [];
  const check = async (engine: "chromium" | "webkit", width: number, reduced: boolean, dir: "ltr" | "rtl"): Promise<void> => {
    const opts = { viewport: { width, height: 900 }, reducedMotion: (reduced ? "reduce" : "no-preference") as "reduce" | "no-preference" };
    let browser: Browser | undefined;
    const ctx: BrowserContext = engine === "chromium" ? await launch(opts) as BrowserContext : await (browser = await launch() as Browser).newContext(opts);
    const label = `${engine} ${width} ${dir} reduced=${reduced}`;
    try {
      const page = await ctx.newPage();
      await page.goto(server.url.href, { waitUntil: "load" });
      await page.evaluate((o) => (window as unknown as { mount: (o: { width: number; dir: string }) => void }).mount(o), { width, dir });
      const read = (): Promise<Item[]> => page.evaluate(() => (window as unknown as { read: () => Item[] }).read());
      await settle(page, { target: ".mtrl-carousel", read, readCapMs: 2_000 });
      const named = async (): Promise<number[]> => {
        const aria = await page.locator(".mtrl-carousel").ariaSnapshot();
        return [...aria.matchAll(/"([0-9]+) of 5"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
      };

      const assertState = async (phase: string): Promise<Item[]> => {
        const items = await read();
        const names = await named();
        if (names.join(",") !== "1,2,3,4,5") failures.push(`${label} ${phase}: the tree names ${JSON.stringify(names)}, not 1..5`);
        for (const item of items) {
          const n = item.index + 1;
          if (item.visibility !== "visible" || item.display === "none") {
            failures.push(`${label} ${phase}: item ${n} is out of the tree (visibility=${item.visibility}, display=${item.display})`);
          }
          const wantTab = item.offscreen ? "-1" : "0";
          if (item.tabindex !== wantTab) {
            failures.push(`${label} ${phase}: item ${n} has tabindex ${JSON.stringify(item.tabindex)} offscreen=${item.offscreen}, wanted ${wantTab}`);
          }
          if (item.innerCount === 0) failures.push(`${label} ${phase}: item ${n} holds no control to test`);
          for (const inner of item.inner) {
            if (item.offscreen && inner !== "-1") failures.push(`${label} ${phase}: item ${n} holds a control at tabindex ${JSON.stringify(inner)} while off screen`);
            if (!item.offscreen && inner === "-1") failures.push(`${label} ${phase}: item ${n} holds a control still at tabindex -1 while drawn`);
          }
          const clipped = item.clipPath.replace(/\s+/g, "").startsWith("inset(50%");
          // Every slide outside the content box (pinned or not) is clipped to
          // nothing (#1618), while every slide inside the content box stays
          // unclipped. Unpinned off-screen slides carry data-offscreen and are
          // always clipped.
          if (item.offscreen && !clipped) {
            failures.push(`${label} ${phase}: item ${n} offscreen=true but clip ${item.clipPath}`);
          }
          if (item.band <= 0.5 && !clipped) {
            failures.push(`${label} ${phase}: item ${n} is outside the content box (band=${item.band}px) but clip ${item.clipPath}`);
          }
          if (item.band > 0.5 && clipped) {
            failures.push(`${label} ${phase}: item ${n} is drawn ${item.band}px of ${item.width}px in the content box but clipped to nothing`);
          }
        }
        const peeked = items.some((i) => !i.offscreen && i.band > 0.5 && i.band < i.width - 1);
        if (reduced && !peeked) failures.push(`${label} ${phase}: reduced motion shows no partly visible item, as M3 requires`);
        return items;
      };

      const before = await assertState("at rest");
      const drawn = before.filter((i) => !i.offscreen).map((i) => i.index);
      const target = Math.max(...drawn);
      const next = before.map((i) => i.index).find((i) => i > target && before.find((b) => b.index === i)?.offscreen);
      // The arrow is pressed on the last drawn item, as a reader sitting on it
      // would. It is physical: the next slide lies left of an RTL one.
      await page.locator(`.mtrl-carousel__item[data-index="${target}"]`).focus();
      await page.keyboard.press(dir === "rtl" ? "ArrowLeft" : "ArrowRight");
      await settle(page, {
        target: ".mtrl-carousel",
        until: next !== undefined
          ? () => page.evaluate(
              (idx) => !document.querySelector(`.mtrl-carousel__item[data-index="${idx}"]`)?.hasAttribute("data-offscreen"),
              next,
            )
          : undefined,
        read,
        untilCapMs: 2_000,
        readCapMs: 2_000,
      });
      const after = await assertState("after one arrow");
      if (next !== undefined) {
        const revealed = after.find((i) => i.index === next);
        if (!revealed || revealed.offscreen) failures.push(`${label}: the arrow did not draw item ${next + 1}, which was off screen at rest`);
      }
      console.log(`${label}: rest #${drawn.map((d) => d + 1).join("+")} drawn${next === undefined ? "" : `, arrow #${next + 1}`}`);
      await page.close();
    } finally {
      await ctx.close();
      if (browser) await browser.close();
    }
  };

  for (const width of [1280, 1440]) {
    for (const reduced of [true, false]) {
      for (const dir of ["ltr", "rtl"] as const) await check(engine as "chromium" | "webkit", width, reduced, dir);
    }
  }
  for (const failure of failures) console.error(failure);
  assert.deepEqual(failures, [], `Carousel accessibility tree: ${failures.length} failures`);
  console.log("Passed: every item stays in the accessibility tree, only drawn items and their controls are Tab stops, and an arrow brings the next one back.");
});
