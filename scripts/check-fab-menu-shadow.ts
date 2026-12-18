#!/usr/bin/env bun
/**
 * FAB menu item elevation shadow clipping check (#1928).
 *
 * Verifies in Chromium and WebKit, for both factory (`createFabMenu`) and
 * custom element (`<m-fab-menu>`):
 *  1. When the open list fits the viewport, `.mtrl-fab-menu__list` keeps
 *     `overflow: visible` so hovered (Level 4) and keyboard-focused (Level 3)
 *     item shadows paint whole outside the item's left, right, and bottom edges.
 *  2. On a short viewport where neither side holds the full list, the list
 *     scrolls vertically (`--list-scroll`, `overflow-y: auto`,
 *     `scrollHeight > clientHeight`) while inline padding + matching negative
 *     margin keeps the hovered item's left and right shadows unclipped.
 *
 *   bun run scripts/check-fab-menu-shadow.ts
 */
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { webkit, type Browser } from "playwright";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";

const root = resolve(import.meta.dir, "..");
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

const pageHtml = `<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css">
<style>
  html, body { margin: 0; padding: 0; background: #fff; width: 100%; height: 100%; }
  #stage { position: relative; width: 100vw; height: 100vh; background: #fff; }
  #anchor { position: absolute; right: 64px; bottom: 64px; }
  /* A classic scrollbar, so the short list's scrollbar can be dragged in both engines. */
  .mtrl-fab-menu__list::-webkit-scrollbar { width: 12px; height: 12px; background: #eee; }
  .mtrl-fab-menu__list::-webkit-scrollbar-thumb { background: #888; }
</style>
</head><body>
<div id="stage"><div id="anchor"></div></div>
<script type="module">
  import { createFabMenu } from "/dist/components/fab-menu/index.js";
  import { defineFabMenu } from "/dist/elements/fab-menu.js";
  import "/dist/elements/css/fab-menu.js";
  import "/dist/elements/css/fab.js";
  import "/dist/elements/css/button.js";
  defineFabMenu();
  window.__fm = { createFabMenu };
</script></body></html>`;

function readPngPixel(buf: Buffer, x: number, y: number): [number, number, number] {
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  assert(x >= 0 && x < w && y >= 0 && y < h, `pixel (${x}, ${y}) out of bounds (${w}x${h})`);
  const colorType = buf[25]!;
  const bpp = colorType === 6 ? 4 : 3;
  const idats: Buffer[] = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString("ascii");
    if (type === "IDAT") idats.push(buf.subarray(off + 8, off + 8 + len));
    if (type === "IEND") break;
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idats));
  const stride = 1 + w * bpp;
  const recon = Buffer.alloc(w * (y + 1) * bpp);
  for (let row = 0; row <= y; row++) {
    const filter = raw[row * stride]!;
    for (let i = 0; i < w * bpp; i++) {
      const cur = raw[row * stride + 1 + i]!;
      const a = i >= bpp ? recon[row * w * bpp + i - bpp]! : 0;
      const b = row > 0 ? recon[(row - 1) * w * bpp + i]! : 0;
      const c = row > 0 && i >= bpp ? recon[(row - 1) * w * bpp + i - bpp]! : 0;
      let val = cur;
      if (filter === 1) val = (cur + a) & 255;
      else if (filter === 2) val = (cur + b) & 255;
      else if (filter === 3) val = (cur + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        val = (cur + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      recon[row * w * bpp + i] = val;
    }
  }
  const idx = (y * w + x) * bpp;
  return [recon[idx]!, recon[idx + 1]!, recon[idx + 2]!];
}

const isShadowed = ([r, g, b]: [number, number, number]): boolean => r < 252 || g < 252 || b < 252;

const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const p = decodeURIComponent(new URL(req.url).pathname);
    if (p === "/favicon.ico") return new Response("", { status: 204 });
    if (p === "/harness.html") return new Response(pageHtml, { headers: { "content-type": mime[".html"]! } });
    const file = Bun.file(join(root, p));
    if (!(await file.exists())) return new Response("Not found", { status: 404 });
    const ext = p.slice(p.lastIndexOf("."));
    return new Response(file, { headers: { "content-type": mime[ext] ?? "application/octet-stream" } });
  },
});

const baseUrl = `http://127.0.0.1:${server.port}`;
const failures: string[] = [];
const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
};

try {
  for (const eng of ["chromium", "webkit"] as const) {
    let wb: Browser | undefined;
    const ctx = eng === "chromium"
      ? await launchChromium({ viewport: { width: 600, height: 600 }, reducedMotion: "reduce", ignoreDefaultArgs: ["--hide-scrollbars"] })
      : await (wb = await webkit.launch()).newContext({ viewport: { width: 600, height: 600 }, reducedMotion: "reduce" });
    try {
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/harness.html`, { waitUntil: "networkidle" });

      for (const api of ["factory", "element"] as const) {
        // 1. Tall viewport (600x600): list fits without scrolling, shadow whole on all edges.
        await page.setViewportSize({ width: 600, height: 600 });
        await page.evaluate(({ api }) => {
          const anchor = document.getElementById("anchor")!;
          anchor.replaceChildren();
          if (api === "factory") {
            const fm = (window as unknown as { __fm: { createFabMenu: (c: Record<string, unknown>) => { element: HTMLElement; open: () => void } } }).__fm.createFabMenu({
              icon: "+",
              ariaLabel: "Actions",
              presentation: "list",
              items: [
                { id: "a", text: "First action", icon: "A" },
                { id: "b", text: "Second longer action", icon: "B" },
                { id: "c", text: "Third action", icon: "C" },
              ],
            });
            anchor.append(fm.element);
            fm.open();
          } else {
            const el = document.createElement("m-fab-menu") as HTMLElement & { show: () => void };
            el.setAttribute("aria-label", "Actions");
            el.setAttribute("presentation", "list");
            el.innerHTML = `
              <m-fab-menu-item value="a" text="First action"></m-fab-menu-item>
              <m-fab-menu-item value="b" text="Second longer action"></m-fab-menu-item>
              <m-fab-menu-item value="c" text="Third action"></m-fab-menu-item>
            `;
            anchor.append(el);
            el.show();
          }
        }, { api });
        await settle(page);

        const fitGeom = await page.evaluate(({ api }) => {
          const anchor = document.getElementById("anchor")!;
          const rootEl = api === "element"
            ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
            : (anchor.firstElementChild as HTMLElement);
          const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
          const items = [...list.querySelectorAll<HTMLElement>(".mtrl-fab-menu__item")];
          const bottomItem = items[items.length - 1]!;
          const widestItem = items.reduce((a, b) => (a.getBoundingClientRect().width >= b.getBoundingClientRect().width ? a : b));
          const wr = widestItem.getBoundingClientRect();
          const br = bottomItem.getBoundingClientRect();
          const clipping: string[] = [];
          let cur: Element | null = list;
          while (cur && cur !== document.documentElement) {
            const cs = getComputedStyle(cur);
            if (cs.overflowX !== "visible" || cs.overflowY !== "visible" || cs.clipPath !== "none" || cs.contain !== "none") {
              clipping.push(`${cur.tagName.toLowerCase()}.${cur.className}(ox=${cs.overflowX},oy=${cs.overflowY},clip=${cs.clipPath},contain=${cs.contain})`);
            }
            cur = cur.parentElement ?? ((cur.getRootNode() as ShadowRoot).host ?? null);
          }
          return {
            clipping,
            hasScrollClass: rootEl.classList.contains("mtrl-fab-menu--list-scroll"),
            widest: { l: Math.round(wr.left), r: Math.round(wr.right), t: Math.round(wr.top), b: Math.round(wr.bottom) },
            bottom: { l: Math.round(br.left), r: Math.round(br.right), t: Math.round(br.top), b: Math.round(br.bottom) },
          };
        }, { api });

        check(fitGeom.clipping.length === 0, `${eng}/${api} fit: clipping ancestors found: ${fitGeom.clipping.join(", ")}`);
        check(!fitGeom.hasScrollClass, `${eng}/${api} fit: unexpected --list-scroll class`);

        // Hover widest item: verify shadow pixels 4px outside left and right edges.
        await page.mouse.move((fitGeom.widest.l + fitGeom.widest.r) / 2, (fitGeom.widest.t + fitGeom.widest.b) / 2);
        await settle(page);
        const pngHoverWidest = await page.screenshot();
        const hoverLeft = readPngPixel(pngHoverWidest, fitGeom.widest.l - 4, Math.round((fitGeom.widest.t + fitGeom.widest.b) / 2));
        const hoverRight = readPngPixel(pngHoverWidest, fitGeom.widest.r + 4, Math.round((fitGeom.widest.t + fitGeom.widest.b) / 2));
        check(isShadowed(hoverLeft), `${eng}/${api} hover left shadow clipped: rgb=${hoverLeft.join(",")}`);
        check(isShadowed(hoverRight), `${eng}/${api} hover right shadow clipped: rgb=${hoverRight.join(",")}`);

        // Hover bottom item: verify shadow pixel 4px below bottom edge.
        await page.mouse.move((fitGeom.bottom.l + fitGeom.bottom.r) / 2, (fitGeom.bottom.t + fitGeom.bottom.b) / 2);
        await settle(page);
        const pngHoverBottom = await page.screenshot();
        const hoverBottom = readPngPixel(pngHoverBottom, Math.round((fitGeom.bottom.l + fitGeom.bottom.r) / 2), fitGeom.bottom.b + 4);
        check(isShadowed(hoverBottom), `${eng}/${api} hover bottom shadow clipped: rgb=${hoverBottom.join(",")}`);

        // Keyboard focus (ArrowDown from FAB -> first item, then navigate to bottom item): move pointer off first.
        await page.mouse.move(4, 4);
        await page.evaluate(({ api }) => {
          const anchor = document.getElementById("anchor")!;
          const rootEl = api === "element"
            ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
            : (anchor.firstElementChild as HTMLElement);
          (rootEl.querySelector(".mtrl-fab-menu__fab") as HTMLElement).focus();
        }, { api });
        await page.keyboard.press("ArrowUp");
        await settle(page);
        const pngFocusBottom = await page.screenshot();
        const focusBottom = readPngPixel(pngFocusBottom, Math.round((fitGeom.bottom.l + fitGeom.bottom.r) / 2), fitGeom.bottom.b + 4);
        const focusRight = readPngPixel(pngFocusBottom, fitGeom.bottom.r + 4, Math.round((fitGeom.bottom.t + fitGeom.bottom.b) / 2));
        check(isShadowed(focusBottom), `${eng}/${api} focus-visible bottom shadow clipped: rgb=${focusBottom.join(",")}`);
        check(isShadowed(focusRight), `${eng}/${api} focus-visible right shadow clipped: rgb=${focusRight.join(",")}`);

        console.log(
          `${eng}/${api} fit: clipping=${fitGeom.clipping.length} hover(L=${hoverLeft.join(",")},R=${hoverRight.join(",")},B=${hoverBottom.join(",")}) ` +
            `focus(R=${focusRight.join(",")},B=${focusBottom.join(",")})`,
        );

        // 2. Short viewport (600x260, 6 items): list scrolls vertically and keeps inline shadow room.
        await page.setViewportSize({ width: 600, height: 260 });
        await page.evaluate(({ api }) => {
          const anchor = document.getElementById("anchor")!;
          anchor.replaceChildren();
          const six = ["One", "Two longer", "Three", "Four", "Five", "Six"];
          if (api === "factory") {
            const fm = (window as unknown as { __fm: { createFabMenu: (c: Record<string, unknown>) => { element: HTMLElement; open: () => void } } }).__fm.createFabMenu({
              icon: "+",
              ariaLabel: "Actions",
              presentation: "list",
              items: six.map((text, i) => ({ id: `i${i}`, text, icon: "A" })),
            });
            anchor.append(fm.element);
            fm.open();
          } else {
            const el = document.createElement("m-fab-menu") as HTMLElement & { show: () => void; shadowRoot: ShadowRoot | null };
            el.setAttribute("aria-label", "Actions");
            el.setAttribute("presentation", "list");
            el.innerHTML = six.map((text, i) => `<m-fab-menu-item value="i${i}" text="${text}"></m-fab-menu-item>`).join("");
            anchor.append(el);
            const style = document.createElement("style");
            style.textContent = ".mtrl-fab-menu__list::-webkit-scrollbar { width: 12px; height: 12px; background: #eee; } .mtrl-fab-menu__list::-webkit-scrollbar-thumb { background: #888; }";
            el.shadowRoot?.append(style);
            el.show();
          }
        }, { api });
        await settle(page);

        const scrollGeom = await page.evaluate(({ api }) => {
          const anchor = document.getElementById("anchor")!;
          const rootEl = api === "element"
            ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
            : (anchor.firstElementChild as HTMLElement);
          const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
          const items = [...list.querySelectorAll<HTMLElement>(".mtrl-fab-menu__item")];
          const lr = list.getBoundingClientRect();
          // Pick a visible item inside the scrollport to hover and sample side shadows.
          const visible = items.filter((el) => {
            const r = el.getBoundingClientRect();
            return r.top >= lr.top && r.bottom <= lr.bottom;
          });
          const target = (visible.length ? visible : items).reduce((a, b) =>
            (a.getBoundingClientRect().width >= b.getBoundingClientRect().width ? a : b));
          const wr = target.getBoundingClientRect();
          const cs = getComputedStyle(list);
          const deepAt = (x: number, y: number): string => {
            let el = document.elementFromPoint(x, y) as Element | null;
            while (el && (el as HTMLElement).shadowRoot) {
              const inner = (el as HTMLElement).shadowRoot!.elementFromPoint(x, y);
              if (!inner || inner === el) break;
              el = inner;
            }
            if (!el) return "none";
            if (el.id === "stage") return "stage";
            if (el === document.body) return "body";
            if (el === document.documentElement) return "html";
            if (el.classList.contains("mtrl-fab-menu__list")) return "list";
            if (el.classList.contains("mtrl-fab-menu__item")) return "item";
            return `${el.tagName.toLowerCase()}.${el.className}`;
          };
          list.scrollTop = 0;
          const first = items[0]!.getBoundingClientRect();
          const cx = (wr.left + wr.right) / 2;
          const cy = (wr.top + wr.bottom) / 2;
          const gutters: Record<string, string> = {
            left: deepAt(wr.left - 8, cy),
            right: deepAt(wr.right + 8, cy),
            top: deepAt(cx, first.top - 4),
          };
          list.scrollTop = list.scrollHeight;
          const last = items[items.length - 1]!.getBoundingClientRect();
          const bottomY = Math.min(last.bottom + 8, lr.bottom - 4);
          gutters.bottom = deepAt(last.left + 8, bottomY);
          list.scrollTop = 0;
          return {
            hasScrollClass: rootEl.classList.contains("mtrl-fab-menu--list-scroll"),
            overflowY: cs.overflowY,
            scrollH: list.scrollHeight,
            clientH: list.clientHeight,
            scrollbarW: list.offsetWidth - list.clientWidth,
            leftClear: Math.round(wr.left - lr.left),
            rightClear: Math.round(lr.right - wr.right),
            target: { l: Math.round(wr.left), r: Math.round(wr.right), t: Math.round(wr.top), b: Math.round(wr.bottom) },
            list: { l: lr.left, r: lr.right, t: lr.top, b: lr.bottom },
            gutters,
          };
        }, { api });

        check(scrollGeom.hasScrollClass, `${eng}/${api} short: missing --list-scroll class`);
        check(scrollGeom.overflowY === "auto", `${eng}/${api} short: overflow-y is ${scrollGeom.overflowY}, expected auto`);
        check(scrollGeom.scrollH > scrollGeom.clientH, `${eng}/${api} short: list must scroll (${scrollGeom.scrollH} <= ${scrollGeom.clientH})`);
        check(scrollGeom.leftClear >= 14, `${eng}/${api} short: left inline clearance ${scrollGeom.leftClear}px < 14px`);
        check(scrollGeom.rightClear >= 14, `${eng}/${api} short: right inline clearance ${scrollGeom.rightClear}px < 14px`);

        // Hover the visible item inside the scrolling list and verify side shadows paint.
        await page.mouse.move((scrollGeom.target.l + scrollGeom.target.r) / 2, (scrollGeom.target.t + scrollGeom.target.b) / 2);
        await settle(page);
        const pngScrollHover = await page.screenshot();
        const scrollLeftPx = readPngPixel(pngScrollHover, scrollGeom.target.l - 4, Math.round((scrollGeom.target.t + scrollGeom.target.b) / 2));
        const scrollRightPx = readPngPixel(pngScrollHover, scrollGeom.target.r + 4, Math.round((scrollGeom.target.t + scrollGeom.target.b) / 2));
        check(isShadowed(scrollLeftPx), `${eng}/${api} short hover left shadow clipped: rgb=${scrollLeftPx.join(",")}`);
        check(isShadowed(scrollRightPx), `${eng}/${api} short hover right shadow clipped: rgb=${scrollRightPx.join(",")}`);

        // The padding that leaves room for the shadows must not take pointer
        // hits from the page in the gutters: a point in each gutter belongs to
        // the page (#stage), not the list, an item or the FAB.
        for (const [gutter, hit] of Object.entries(scrollGeom.gutters)) {
          check(
            hit === "stage" || hit === "body" || hit === "html",
            `${eng}/${api} short: ${gutter} gutter hits ${hit}, expected the page`,
          );
        }

        // Wheel scrolling over an item still scrolls the scrolling list.
        const scrollOf = (): Promise<number> =>
          page.evaluate(({ api }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            return (rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement).scrollTop;
          }, { api });
        await page.mouse.move((scrollGeom.target.l + scrollGeom.target.r) / 2, (scrollGeom.target.t + scrollGeom.target.b) / 2);
        await page.mouse.wheel(0, 90);
        await page.waitForTimeout(350);
        const wheeled = await scrollOf();
        check(wheeled > 0, `${eng}/${api} short: wheel over an item did not scroll the list (scrollTop ${wheeled})`);

        // Touch scrolling (Chromium through the input protocol): a swipe over
        // an item scrolls the list.
        let touchScroll: number | null = null;
        if (eng === "chromium") {
          await page.evaluate(({ api }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            (rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement).scrollTop = 0;
          }, { api });
          const session = await ctx.newCDPSession(page);
          const tx = (scrollGeom.target.l + scrollGeom.target.r) / 2;
          const ty = (scrollGeom.target.t + scrollGeom.target.b) / 2 + 20;
          await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: tx, y: ty, id: 1 }] });
          for (let i = 1; i <= 5; i++) {
            await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: tx, y: ty - i * 14, id: 1 }] });
            await page.waitForTimeout(30);
          }
          await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await page.waitForTimeout(300);
          touchScroll = await scrollOf();
          check((touchScroll ?? 0) > 0, `${eng}/${api} short: touch swipe over an item did not scroll the list (scrollTop ${touchScroll})`);
        }

        // Scrollbar drag when the engine paints a classic scrollbar.
        let scrollbarDrag: number | null = null;
        if (scrollGeom.scrollbarW > 0) {
          await page.evaluate(({ api }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            (rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement).scrollTop = 0;
          }, { api });
          const sx = scrollGeom.list.r - scrollGeom.scrollbarW / 2;
          await page.mouse.move(sx, scrollGeom.list.t + 16);
          await page.mouse.down();
          await page.mouse.move(sx, scrollGeom.list.b - 16, { steps: 4 });
          await page.mouse.up();
          await page.waitForTimeout(200);
          scrollbarDrag = await scrollOf();
          check(scrollbarDrag > 0, `${eng}/${api} short: dragging the scrollbar did not scroll the list (scrollTop ${scrollbarDrag})`);
        }

        console.log(
          `${eng}/${api} short: scroll=${scrollGeom.scrollH}/${scrollGeom.clientH} oy=${scrollGeom.overflowY} ` +
            `clear=(${scrollGeom.leftClear}px,${scrollGeom.rightClear}px) hover(L=${scrollLeftPx.join(",")},R=${scrollRightPx.join(",")}) ` +
            `gutters=${JSON.stringify(scrollGeom.gutters)} wheel=${wheeled} touch=${touchScroll ?? "n/a"} sbw=${scrollGeom.scrollbarW} sbDrag=${scrollbarDrag ?? "n/a"}`,
        );
      }
      await page.close();
    } finally {
      await ctx.close();
      if (wb) await wb.close();
    }
  }
} finally {
  server.stop(true);
}

for (const f of failures) console.error("FAIL:", f);
assert.deepEqual(failures, [], `FAB menu shadow check: ${failures.length} failure(s)`);
console.log("FAB menu shadow check passed.");
