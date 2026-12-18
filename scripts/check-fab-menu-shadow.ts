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
  window.__rec = { down: [], click: [] };
  const what = (e) => {
    const t = e.composedPath()[0];
    if (t === document.getElementById("stage")) return "stage";
    if (t?.classList?.contains("mtrl-fab-menu__list")) return "list";
    return t?.id ? "#" + t.id : t?.tagName?.toLowerCase() || "none";
  };
  document.addEventListener("pointerdown", (e) => window.__rec.down.push(what(e)), true);
  document.addEventListener("click", (e) => window.__rec.click.push(what(e)), true);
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
          const r0 = items[0]!.getBoundingClientRect();
          const r1 = items[1]!.getBoundingClientRect();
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
            itemGap: { x: Math.round((r0.left + r0.right) / 2), y: (r0.bottom + r1.top) / 2, size: r1.top - r0.bottom },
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

        // Fit list: a press in the 4px gap between items must not close the menu.
        check(fitGeom.itemGap.size >= 2, `${eng}/${api} fit: expected >=2px item gap, got ${fitGeom.itemGap.size}`);
        await page.mouse.click(fitGeom.itemGap.x, fitGeom.itemGap.y);
        await page.waitForTimeout(300);
        const fitGapOpen = await page.evaluate(({ api }) => {
          const anchor = document.getElementById("anchor")!;
          const rootEl = api === "element"
            ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
            : (anchor.firstElementChild as HTMLElement);
          return rootEl.classList.contains("mtrl-fab-menu--open");
        }, { api });
        check(fitGapOpen, `${eng}/${api} fit: pressing the 4px item gap closed the fit menu`);

        console.log(
          `${eng}/${api} fit: clipping=${fitGeom.clipping.length} gapOpen=${fitGapOpen} hover(L=${hoverLeft.join(",")},R=${hoverRight.join(",")},B=${hoverBottom.join(",")}) ` +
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
            const el = document.createElement("m-fab-menu") as HTMLElement & { show: () => void };
            el.setAttribute("aria-label", "Actions");
            el.setAttribute("presentation", "list");
            el.innerHTML = six.map((text, i) => `<m-fab-menu-item value="i${i}" text="${text}"></m-fab-menu-item>`).join("");
            anchor.append(el);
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
          list.scrollTop = 0;
          const first = items[0]!.getBoundingClientRect();
          const cx = (wr.left + wr.right) / 2;
          const cy = (wr.top + wr.bottom) / 2;
          return {
            hasScrollClass: rootEl.classList.contains("mtrl-fab-menu--list-scroll"),
            overflowY: cs.overflowY,
            scrollH: list.scrollHeight,
            clientH: list.clientHeight,
            clientLeft: list.clientLeft,
            clientWidth: list.clientWidth,
            rect: { l: lr.left, r: lr.right, t: lr.top, b: lr.bottom, w: lr.width, h: lr.height },
            leftClear: Math.round(wr.left - lr.left),
            rightClear: Math.round(lr.right - wr.right),
            target: { l: Math.round(wr.left), r: Math.round(wr.right), t: Math.round(wr.top), b: Math.round(wr.bottom) },
            gutterLeft: { x: wr.left - 8, y: Math.round(cy) },
            gutterTop: { x: Math.round(cx), y: Math.round(first.top - 4) },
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

        // Wheel scrolling over an item scrolls the list natively: no handler.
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

        // A click on the list itself (its shadow padding gutter) behaves like a
        // click outside the open menu: the menu closes and the click reaches
        // the page (#stage), while the press targets the list.
        const readClickState = (): Promise<{ open: boolean; down: string[]; click: string[] }> =>
          page.evaluate(({ api }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            const rec = (window as unknown as { __rec: { down: string[]; click: string[] } }).__rec;
            return {
              open: rootEl.classList.contains("mtrl-fab-menu--open"),
              down: rec.down.splice(0),
              click: rec.click.splice(0),
            };
          }, { api });
        await page.evaluate(() => {
          const rec = (window as unknown as { __rec: { down: string[]; click: string[] } }).__rec;
          rec.down = [];
          rec.click = [];
        });
        await page.mouse.click(80, 80);
        await page.waitForTimeout(450);
        const outsideClick = await readClickState();
        check(!outsideClick.open, `${eng}/${api} short: clicking outside did not close the menu`);
        check(outsideClick.click.length === 1 && outsideClick.click[0] === "stage", `${eng}/${api} short: outside click reached ${JSON.stringify(outsideClick.click)}, expected [stage]`);

        const openAgain = async (): Promise<void> => {
          const fab = await page.evaluate(({ api }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            const b = (rootEl.querySelector(".mtrl-fab-menu__fab") as HTMLElement).getBoundingClientRect();
            return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
          }, { api });
          await page.mouse.click(fab.x, fab.y);
          await settle(page);
          await page.evaluate(({ api }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            (rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement).scrollTop = 0;
            const rec = (window as unknown as { __rec: { down: string[]; click: string[] } }).__rec;
            rec.down = [];
            rec.click = [];
          }, { api });
        };

        const gutterClicks: Record<string, { open: boolean; down: string[]; click: string[] }> = {};
        for (const [name, point] of [["left", scrollGeom.gutterLeft], ["top", scrollGeom.gutterTop]] as const) {
          await openAgain();
          await page.mouse.click(point.x, point.y);
          await page.waitForTimeout(450);
          const gutter = await readClickState();
          gutterClicks[name] = gutter;
          check(gutter.down.length === 1 && gutter.down[0] === "list", `${eng}/${api} short: ${name} gutter press targeted ${JSON.stringify(gutter.down)}, expected [list]`);
          check(gutter.open === outsideClick.open, `${eng}/${api} short: ${name} gutter click left the menu open=${gutter.open}, outside click open=${outsideClick.open}`);
          check(JSON.stringify(gutter.click) === JSON.stringify(outsideClick.click), `${eng}/${api} short: ${name} gutter click reached ${JSON.stringify(gutter.click)}, outside click ${JSON.stringify(outsideClick.click)}`);
        }

        // Scrollbar press (LTR and RTL): Chromium renders classic scrollbars
        // when --hide-scrollbars is omitted (right in LTR, left via clientLeft
        // in RTL); WebKit headless uses overlay scrollbars by default, so inject
        // a 14px ::-webkit-scrollbar during this sub-test to exercise a real
        // non-zero scrollbar strip there too.
        const setClassicScrollbar = (enabled: boolean): Promise<void> =>
          eng === "chromium"
            ? Promise.resolve()
            : page.evaluate(({ api, enabled }) => {
                const id = "classic-sb-test";
                const target: ParentNode = api === "element"
                  ? document.getElementById("anchor")!.firstElementChild!.shadowRoot!
                  : document.head;
                const existing = target.querySelector(`#${id}`);
                if (!enabled) {
                  existing?.remove();
                  return;
                }
                if (!existing) {
                  const s = document.createElement("style");
                  s.id = id;
                  s.textContent = ".mtrl-fab-menu__list::-webkit-scrollbar { width: 14px; } .mtrl-fab-menu__list::-webkit-scrollbar-thumb { background: #888; }";
                  target.appendChild(s);
                }
              }, { api, enabled });

        await setClassicScrollbar(true);
        await openAgain();
        const ltrSbGeom = await page.evaluate(({ api }) => {
          const anchor = document.getElementById("anchor")!;
          const rootEl = api === "element"
            ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
            : (anchor.firstElementChild as HTMLElement);
          const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
          const r = list.getBoundingClientRect();
          return { clientLeft: list.clientLeft, clientWidth: list.clientWidth, l: r.left, t: r.top, w: r.width, h: r.height };
        }, { api });
        const ltrSbWidth = ltrSbGeom.w - ltrSbGeom.clientLeft - ltrSbGeom.clientWidth;
        check(ltrSbWidth >= 10, `${eng}/${api} short LTR: expected classic scrollbar strip >=10px, got ${ltrSbWidth}`);
        const ltrSbX = ltrSbGeom.l + ltrSbGeom.clientLeft + ltrSbGeom.clientWidth + ltrSbWidth / 2;
        const ltrSbY = ltrSbGeom.t + ltrSbGeom.h * 0.75;
        await page.mouse.click(ltrSbX, ltrSbY);
        await page.waitForTimeout(300);
        const ltrSbState = await readClickState();
        const ltrSbScroll = await scrollOf();
        check(ltrSbState.open, `${eng}/${api} short LTR: pressing the native scrollbar closed the menu`);
        check(ltrSbScroll > 0, `${eng}/${api} short LTR: pressing the native scrollbar track did not scroll (${ltrSbScroll})`);

        // Scrollbar press (RTL): Chromium places the vertical scrollbar on the
        // left (clientLeft >= 10); WebKit GTK keeps it on the right. Pressing
        // whichever side holds the scrollbar strip must leave the menu open.
        await page.evaluate(() => { document.documentElement.dir = "rtl"; });
        if (ltrSbState.open) {
          await page.mouse.click(80, 80);
          await page.waitForTimeout(350);
        }
        await openAgain();
        const rtlGeom = await page.evaluate(({ api }) => {
          const anchor = document.getElementById("anchor")!;
          const rootEl = api === "element"
            ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
            : (anchor.firstElementChild as HTMLElement);
          const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
          const r = list.getBoundingClientRect();
          return { clientLeft: list.clientLeft, clientWidth: list.clientWidth, l: r.left, t: r.top, w: r.width, h: r.height };
        }, { api });
        const rtlRightSb = rtlGeom.w - rtlGeom.clientLeft - rtlGeom.clientWidth;
        if (eng === "chromium") {
          check(rtlGeom.clientLeft >= 10, `${eng}/${api} short RTL: expected clientLeft >=10px for left scrollbar, got ${rtlGeom.clientLeft}`);
        } else {
          check(rtlGeom.clientLeft >= 10 || rtlRightSb >= 10, `${eng}/${api} short RTL: expected scrollbar strip >=10px, got L=${rtlGeom.clientLeft} R=${rtlRightSb}`);
        }
        const rtlSbX = rtlGeom.clientLeft >= 10
          ? rtlGeom.l + rtlGeom.clientLeft / 2
          : rtlGeom.l + rtlGeom.clientLeft + rtlGeom.clientWidth + rtlRightSb / 2;
        const rtlSbY = rtlGeom.t + rtlGeom.h * 0.75;
        await page.mouse.click(rtlSbX, rtlSbY);
        await page.waitForTimeout(300);
        const rtlSbState = await readClickState();
        const rtlSbScroll = await scrollOf();
        check(rtlSbState.open, `${eng}/${api} short RTL: pressing the native scrollbar closed the menu`);
        if (eng === "chromium") {
          check(rtlSbScroll > 0, `${eng}/${api} short RTL: pressing the native scrollbar track did not scroll (${rtlSbScroll})`);
        }
        await page.evaluate(() => { document.documentElement.dir = "ltr"; });
        await setClassicScrollbar(false);
        if (rtlSbState.open) {
          await page.mouse.click(80, 80);
          await page.waitForTimeout(350);
        }

        // Touch pan starting in the gutter must NOT close the menu (and scrolls
        // in Chromium via real touch input).
        await openAgain();
        let gutterPanScroll: number | null = null;
        if (eng === "chromium") {
          const session = await ctx.newCDPSession(page);
          const gx = scrollGeom.gutterLeft.x;
          const gy = scrollGeom.gutterLeft.y + 20;
          await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: gx, y: gy, id: 2 }] });
          for (let i = 1; i <= 5; i++) {
            await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: gx, y: gy - i * 14, id: 2 }] });
            await page.waitForTimeout(30);
          }
          await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await page.waitForTimeout(300);
          gutterPanScroll = await scrollOf();
          check((gutterPanScroll ?? 0) > 0, `${eng}/${api} short: touch pan starting in gutter did not scroll (scrollTop ${gutterPanScroll})`);
        } else {
          await page.evaluate(({ api, pt }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
            list.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 11, pointerType: "touch", clientX: pt.x, clientY: pt.y }));
            list.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, composed: true, pointerId: 11, pointerType: "touch", clientX: pt.x, clientY: pt.y - 40 }));
            list.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, composed: true, pointerId: 11, pointerType: "touch", clientX: pt.x, clientY: pt.y - 40 }));
          }, { api, pt: scrollGeom.gutterLeft });
          await page.waitForTimeout(300);
        }
        const gutterPanState = await readClickState();
        check(gutterPanState.open, `${eng}/${api} short: touch pan starting in gutter closed the menu`);
        if (gutterPanState.open) {
          await page.mouse.click(80, 80);
          await page.waitForTimeout(350);
        }

        // Touch tap in the gutter (no pan) MUST close the menu.
        await openAgain();
        if (eng === "chromium") {
          const session = await ctx.newCDPSession(page);
          const gx = scrollGeom.gutterLeft.x;
          const gy = scrollGeom.gutterLeft.y;
          await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: gx, y: gy, id: 3 }] });
          await page.waitForTimeout(30);
          await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await page.waitForTimeout(350);
        } else {
          await page.evaluate(({ api, pt }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
            list.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 12, pointerType: "touch", clientX: pt.x, clientY: pt.y }));
            list.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, composed: true, pointerId: 12, pointerType: "touch", clientX: pt.x, clientY: pt.y }));
          }, { api, pt: scrollGeom.gutterLeft });
          await page.waitForTimeout(350);
        }
        const gutterTapState = await readClickState();
        check(!gutterTapState.open, `${eng}/${api} short: touch tap in gutter did not close the menu`);

        console.log(
          `${eng}/${api} short: scroll=${scrollGeom.scrollH}/${scrollGeom.clientH} oy=${scrollGeom.overflowY} ` +
            `clear=(${scrollGeom.leftClear}px,${scrollGeom.rightClear}px) hover(L=${scrollLeftPx.join(",")},R=${scrollRightPx.join(",")}) ` +
            `wheel=${wheeled} touch=${touchScroll ?? "n/a"} ltrSbOpen=${ltrSbState.open}(scroll=${ltrSbScroll}) rtlSbOpen=${rtlSbState.open} ` +
            `gutterPanOpen=${gutterPanState.open}(scroll=${gutterPanScroll ?? "n/a"}) gutterTapOpen=${gutterTapState.open} ` +
            `outside=${JSON.stringify(outsideClick)} gutters=${JSON.stringify(gutterClicks)}`,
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
