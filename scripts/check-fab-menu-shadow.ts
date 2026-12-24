#!/usr/bin/env bun
/**
 * FAB menu item elevation shadow clipping check (#1928, #1935).
 *
 * Verifies in Chromium, Firefox and WebKit, for both factory (`createFabMenu`)
 * and custom element (`<m-fab-menu>`):
 *  1. When the open list fits the viewport, `.mtrl-fab-menu__list` keeps
 *     `overflow: visible` so hovered (Level 4) and keyboard-focused (Level 3)
 *     item shadows paint whole outside the item's left, right, and bottom edges.
 *  2. On a short viewport where neither side holds the full list, upward and
 *     downward, in LTR and RTL, the list scrolls vertically (`--list-scroll`,
 *     `overflow-y: auto`, `scrollHeight > clientHeight`), the hovered item's
 *     left and right shadows paint 4px outside the item, a click on the shadow
 *     room closes the list as an outside click does, a touch pan starting in
 *     the room and wheel, touch pan and a native scrollbar drag scroll the
 *     list, and every sampled point of the round FAB's face still hits the FAB.
 *  3. An overlay scrollbar drag (Chromium with the overlay feature, WebKit
 *     where the platform exposes a hit-testable overlay scrollbar) scrolls the
 *     list and keeps it open.
 *  4. At 390x330, for every placement (bottom-end, bottom-start, none), LTR
 *     and RTL, and both presentations, factory and element: the scrolling
 *     list's scrollport reaches the edge of the box it is in, with end padding
 *     and negative margin equal to that extra room, the last item still scrolls
 *     clear 8px above the close button, keyboard focus on the last item scrolls
 *     it clear of the button, an item scrolled into the button's band stays
 *     painted beside the button, the FAB stays on top and clickable, the side
 *     shadows and room click stay as they were, and the menu presentation is
 *     unchanged.
 *
 *   bun run scripts/check-fab-menu-shadow.ts
 */
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { firefox, webkit, type Browser, type BrowserContext, type Page } from "playwright";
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
  html { overflow: hidden; }
  html, body { margin: 0; padding: 0; background: #fff; width: 100%; height: 100%; }
  #stage { position: relative; width: 100vw; height: 100vh; background: #fff; }
  #under { position: absolute; z-index: 0; padding: 0; border: 0; background: transparent; color: transparent; }
  #anchor { position: absolute; right: 64px; bottom: 64px; }
</style>
</head><body>
<div id="stage"><button id="under" type="button">under</button><div id="anchor"></div></div>
<script type="module">
  import { createFabMenu } from "/dist/components/fab-menu/index.js";
  import { defineFabMenu } from "/dist/elements/fab-menu.js";
  import "/dist/elements/css/fab-menu.js";
  import "/dist/elements/css/fab.js";
  import "/dist/elements/css/button.js";
  defineFabMenu();
  window.__fm = { createFabMenu };
  window.__rec = { down: [], click: [], under: 0 };
  const what = (e) => {
    const t = e.composedPath()[0];
    if (t === document.getElementById("under")) return "under";
    if (t?.classList?.contains("mtrl-fab-menu__list")) return "list";
    if (t?.classList?.contains("mtrl-fab-menu__item")) return "item";
    return t?.id ? "#" + t.id : t?.tagName?.toLowerCase() || "none";
  };
  document.addEventListener("pointerdown", (e) => window.__rec.down.push(what(e)), true);
  document.addEventListener("click", (e) => window.__rec.click.push(what(e)), true);
  document.getElementById("under").addEventListener("click", () => window.__rec.under++);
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

const json = JSON.stringify;

const buildMenu = (page: Page, api: "factory" | "element", items: string[]): Promise<void> =>
  page.evaluate(
    ({ api, items }) => {
      const anchor = document.getElementById("anchor")!;
      anchor.replaceChildren();
      if (api === "factory") {
        const fm = (window as unknown as { __fm: { createFabMenu: (c: Record<string, unknown>) => { element: HTMLElement; open: () => void } } }).__fm.createFabMenu({
          icon: "+",
          ariaLabel: "Actions",
          presentation: "list",
          items: items.map((text, i) => ({ id: `i${i}`, text, icon: "A" })),
        });
        anchor.append(fm.element);
        fm.open();
      } else {
        const el = document.createElement("m-fab-menu") as HTMLElement & { show: () => void };
        el.setAttribute("aria-label", "Actions");
        el.setAttribute("presentation", "list");
        el.innerHTML = items.map((text, i) => `<m-fab-menu-item value="i${i}" text="${text}"></m-fab-menu-item>`).join("");
        anchor.append(el);
        el.show();
      }
    },
    { api, items },
  );

const resetScrollTop = (page: Page, api: "factory" | "element"): Promise<void> =>
  page.evaluate(({ api }) => {
    const anchor = document.getElementById("anchor")!;
    const rootEl = api === "element"
      ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
      : (anchor.firstElementChild as HTMLElement);
    (rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement).scrollTop = 0;
  }, { api });

const scrollTopOf = (page: Page, api: "factory" | "element"): Promise<number> =>
  page.evaluate(({ api }) => {
    const anchor = document.getElementById("anchor")!;
    const rootEl = api === "element"
      ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
      : (anchor.firstElementChild as HTMLElement);
    return (rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement).scrollTop;
  }, { api });

const isOpen = (page: Page, api: "factory" | "element"): Promise<boolean> =>
  page.evaluate(({ api }) => {
    const anchor = document.getElementById("anchor")!;
    const rootEl = api === "element"
      ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
      : (anchor.firstElementChild as HTMLElement);
    return rootEl.classList.contains("mtrl-fab-menu--open");
  }, { api });

const focusFirstItem = (page: Page, api: "factory" | "element"): Promise<boolean> =>
  page.evaluate(({ api }) => {
    const anchor = document.getElementById("anchor")!;
    const rootEl = api === "element"
      ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
      : (anchor.firstElementChild as HTMLElement);
    const item = rootEl.querySelector(".mtrl-fab-menu__item") as HTMLElement;
    item.focus();
    const scope = rootEl.getRootNode() as Document | ShadowRoot;
    return scope.activeElement === item;
  }, { api });

const focusFab = (page: Page, api: "factory" | "element"): Promise<boolean> =>
  page.evaluate(({ api }) => {
    const anchor = document.getElementById("anchor")!;
    const rootEl = api === "element"
      ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
      : (anchor.firstElementChild as HTMLElement);
    const fab = rootEl.querySelector(".mtrl-fab-menu__fab") as HTMLElement;
    fab.focus();
    const scope = rootEl.getRootNode() as Document | ShadowRoot;
    return scope.activeElement === fab;
  }, { api });

const fabHasFocus = (page: Page, api: "factory" | "element"): Promise<boolean> =>
  page.evaluate(({ api }) => {
    const anchor = document.getElementById("anchor")!;
    const rootEl = api === "element"
      ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
      : (anchor.firstElementChild as HTMLElement);
    const scope = rootEl.getRootNode() as Document | ShadowRoot;
    return scope.activeElement === rootEl.querySelector(".mtrl-fab-menu__fab");
  }, { api });

const resetRec = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const rec = (window as unknown as { __rec: { down: string[]; click: string[]; under: number } }).__rec;
    rec.down = [];
    rec.click = [];
    rec.under = 0;
  });

const readRecFor = (page: Page, api: "factory" | "element"): Promise<{ open: boolean; down: string[]; click: string[]; under: number }> =>
  page.evaluate(({ api }) => {
    const anchor = document.getElementById("anchor")!;
    const rootEl = api === "element"
      ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
      : (anchor.firstElementChild as HTMLElement);
    const rec = (window as unknown as { __rec: { down: string[]; click: string[]; under: number } }).__rec;
    return {
      open: rootEl.classList.contains("mtrl-fab-menu--open"),
      down: [...rec.down],
      click: [...rec.click],
      under: rec.under,
    };
  }, { api });

const openByFab = async (page: Page, api: "factory" | "element"): Promise<void> => {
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
  await resetScrollTop(page, api);
  await resetRec(page);
};

const setClassicScrollbar = (page: Page, api: "factory" | "element", enabled: boolean, eng: string): Promise<void> =>
  eng !== "webkit"
    ? Promise.resolve()
    : page.evaluate(({ api, enabled }) => {
        const id = "classic-sb-test";
        const anchor = document.getElementById("anchor")!;
        const target: ParentNode = api === "element"
          ? anchor.firstElementChild!.shadowRoot!
          : document.head;
        const existing = target.querySelector(`#${id}`);
        if (!enabled) {
          existing?.remove();
          return;
        }
        if (!existing) {
          const s = document.createElement("style");
          s.id = id;
          s.textContent = ".mtrl-fab-menu__list::-webkit-scrollbar { width: 14px; background: transparent; } .mtrl-fab-menu__list::-webkit-scrollbar-thumb { background: #888; }";
          target.appendChild(s);
        }
      }, { api, enabled });

const fixedItems = ["Bookmark this message", "Reply all", "Forward", "Archive", "Delete", "Move"];

/** Mounts a FAB menu directly in the 390x330 stage, with a placement and presentation. */
const buildFixedMenu = (
  page: Page,
  api: "factory" | "element",
  presentation: "list" | "menu",
  placement: "bottom-end" | "bottom-start" | "none",
  dir: "ltr" | "rtl",
  items: string[],
): Promise<void> =>
  page.evaluate(({ api, presentation, placement, dir, items }) => {
    document.documentElement.dir = dir;
    const stage = document.getElementById("stage")!;
    stage.replaceChildren();
    // Placement none stays in flow: a 16px inline gutter leaves the side
    // shadow room inside the window, as an anchor would.
    let mount: HTMLElement = stage;
    if (placement === "none") {
      const flow = document.createElement("div");
      flow.style.cssText = "box-sizing: border-box; width: 100%; padding: 0 16px;";
      stage.append(flow);
      mount = flow;
    }
    const w = window as unknown as {
      __fm: { createFabMenu: (c: Record<string, unknown>) => { element: HTMLElement; open: () => void } };
      __fixed: { root: HTMLElement };
    };
    if (api === "factory") {
      const fm = w.__fm.createFabMenu({
        icon: "+",
        ariaLabel: "Actions",
        presentation,
        placement,
        items: items.map((text, i) => ({ id: `i${i}`, text, icon: "A" })),
      });
      mount.append(fm.element);
      fm.open();
      w.__fixed = { root: fm.element };
    } else {
      const el = document.createElement("m-fab-menu") as HTMLElement & { show: () => void };
      el.setAttribute("aria-label", "Actions");
      el.setAttribute("presentation", presentation);
      el.setAttribute("placement", placement);
      el.innerHTML = items.map((text, i) => `<m-fab-menu-item value="i${i}" label="${text}"></m-fab-menu-item>`).join("");
      mount.append(el);
      el.show();
      w.__fixed = { root: el.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement };
    }
  }, { api, presentation, placement, dir, items });

const fixedRootState = (page: Page): Promise<{ open: boolean; expanded: boolean; hasMenu: boolean }> =>
  page.evaluate(() => {
    const rootEl = (window as unknown as { __fixed: { root: HTMLElement } }).__fixed.root;
    const scope = rootEl.getRootNode() as Document | ShadowRoot;
    return {
      open: rootEl.classList.contains("mtrl-fab-menu--open"),
      expanded: rootEl.querySelector(".mtrl-fab-menu__fab")!.getAttribute("aria-expanded") === "true",
      hasMenu: !!rootEl.querySelector(".mtrl-menu--visible") || !!scope.querySelector(".mtrl-menu--visible"),
    };
  });

try {
  for (const eng of ["chromium", "firefox", "webkit"] as const) {
    let wb: Browser | undefined;
    const ctx: BrowserContext = eng === "chromium"
      ? await launchChromium({
          viewport: { width: 600, height: 600 },
          reducedMotion: "reduce",
          hasTouch: true,
          ignoreDefaultArgs: ["--hide-scrollbars"],
        })
      : await (wb = await (eng === "firefox" ? firefox : webkit).launch()).newContext({
          viewport: { width: 600, height: 600 },
          reducedMotion: "reduce",
          hasTouch: true,
        });
    try {
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/harness.html`, { waitUntil: "networkidle" });

      for (const api of ["factory", "element"] as const) {
        // 1. Tall viewport (600x600): list fits without scrolling, shadow whole on all edges.
        await page.evaluate(() => {
          document.documentElement.dir = "ltr";
        });
        await page.setViewportSize({ width: 600, height: 600 });
        await buildMenu(page, api, ["First action", "Second longer action", "Third action"]);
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
          const lcs = getComputedStyle(list);
          return {
            clipping,
            hasScrollClass: rootEl.classList.contains("mtrl-fab-menu--list-scroll"),
            pointerEvents: lcs.pointerEvents,
            padding: `${lcs.paddingTop} ${lcs.paddingRight} ${lcs.paddingBottom} ${lcs.paddingLeft}`,
            margin: `${lcs.marginTop} ${lcs.marginRight} ${lcs.marginBottom} ${lcs.marginLeft}`,
            widest: { l: Math.round(wr.left), r: Math.round(wr.right), t: Math.round(wr.top), b: Math.round(wr.bottom) },
            bottom: { l: Math.round(br.left), r: Math.round(br.right), t: Math.round(br.top), b: Math.round(br.bottom) },
            itemGap: { x: Math.round((r0.left + r0.right) / 2), y: (r0.bottom + r1.top) / 2, size: r1.top - r0.bottom },
          };
        }, { api });

        check(fitGeom.clipping.length === 0, `${eng}/${api} fit: clipping ancestors found: ${fitGeom.clipping.join(", ")}`);
        check(!fitGeom.hasScrollClass, `${eng}/${api} fit: unexpected --list-scroll class`);
        check(fitGeom.pointerEvents === "auto", `${eng}/${api} fit: list pointer-events ${fitGeom.pointerEvents}, expected auto`);
        check(fitGeom.padding === "0px 0px 0px 0px", `${eng}/${api} fit: unexpected list padding ${fitGeom.padding}`);
        check(fitGeom.margin === "0px 0px 0px 0px", `${eng}/${api} fit: unexpected list margin ${fitGeom.margin}`);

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
        const fitGapOpen = await isOpen(page, api);
        check(fitGapOpen, `${eng}/${api} fit: pressing the 4px item gap closed the fit menu`);

        console.log(
          `${eng}/${api} fit: clipping=${fitGeom.clipping.length} gapOpen=${fitGapOpen} hover(L=${hoverLeft.join(",")},R=${hoverRight.join(",")},B=${hoverBottom.join(",")}) ` +
            `focus(R=${focusRight.join(",")},B=${focusBottom.join(",")})`,
        );

        // 2. Short viewport (600x260, 6 items), LTR and RTL, opening upward
        // (anchor at the bottom) and downward (anchor at the top): the list
        // scrolls vertically, keeps inline shadow room, the room closes the
        // list on a press as an outside press, the FAB still hits itself at
        // every sampled point of its box, and the list still scrolls natively.
        for (const dir of ["ltr", "rtl"] as const) {
          for (const place of ["up", "down"] as const) {
          await page.setViewportSize({ width: 600, height: 260 });
          await page.evaluate(({ dir, place }) => {
            document.documentElement.dir = dir;
            const anchor = document.getElementById("anchor") as HTMLElement;
            anchor.style.top = place === "down" ? "64px" : "";
            anchor.style.bottom = place === "down" ? "auto" : "";
          }, { dir, place });
          await buildMenu(page, api, ["One", "Two longer", "Three", "Four", "Five", "Six"]);
          await settle(page);

          // Every sampled point of the round FAB's face still hits the FAB,
          // including along its rim, where the upper list's lower shadow room
          // extends. Points outside the round face are not the FAB's shape.
          const fabHits = await page.evaluate(({ api }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            const fab = rootEl.querySelector(".mtrl-fab-menu__fab") as HTMLElement;
            const r = fab.getBoundingClientRect();
            const scope = fab.getRootNode() as Document | ShadowRoot;
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const face = Math.min(r.width, r.height) / 2 - 0.75;
            const misses: string[] = [];
            let count = 0;
            for (let a = 0; a < 24; a++) {
              for (const rad of [0, 0.2, 0.4, 0.6, 0.75, 0.88, 0.96]) {
                const ang = (a / 24) * 2 * Math.PI;
                const x = cx + Math.cos(ang) * face * rad;
                const y = cy + Math.sin(ang) * face * rad;
                count++;
                const hit = scope.elementFromPoint(x, y);
                if (!hit || !(hit === fab || fab.contains(hit))) {
                  misses.push(`${x.toFixed(1)},${y.toFixed(1)}:${(hit as HTMLElement | null)?.className || hit?.tagName || "none"}`);
                }
              }
            }
            return { misses: misses.slice(0, 6), count: misses.length, points: count };
          }, { api });
          check(fabHits.count === 0, `${eng}/${api} ${dir} ${place} short: FAB face points hit something else: ${fabHits.misses.join(" ")}`);

          const scrollGeom = await page.evaluate(({ api }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
            list.scrollTop = 0;
            const items = [...list.querySelectorAll<HTMLElement>(".mtrl-fab-menu__item")];
            const lr = list.getBoundingClientRect();
            const visible = items.filter((el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.top >= lr.top && r.bottom <= lr.bottom;
            });
            const pool = visible.length ? visible : items;
            const target = pool.reduce((a, b) => (a.getBoundingClientRect().width >= b.getBoundingClientRect().width ? a : b));
            const wr = target.getBoundingClientRect();
            const cs = getComputedStyle(list);
            const leftStrip = list.clientLeft;
            const rightStrip = list.offsetWidth - list.clientLeft - list.clientWidth;
            const inStrip = (x: number) =>
              (leftStrip > 0 && x >= lr.left && x <= lr.left + leftStrip) ||
              (rightStrip > 0 && x >= lr.right - rightStrip && x <= lr.right);
            const leftPoint = { x: Math.round(wr.left - 8), y: Math.round((wr.top + wr.bottom) / 2) };
            const rightPoint = { x: Math.round(wr.right + 8), y: Math.round((wr.top + wr.bottom) / 2) };
            return {
              hasScrollClass: rootEl.classList.contains("mtrl-fab-menu--list-scroll"),
              overflowY: cs.overflowY,
              pointerEvents: cs.pointerEvents,
              scrollH: list.scrollHeight,
              clientH: list.clientHeight,
              offsetW: list.offsetWidth,
              clientW: list.clientWidth,
              clientLeft: list.clientLeft,
              leftStrip,
              rightStrip,
              rect: { l: lr.left, r: lr.right, t: lr.top, b: lr.bottom, w: lr.width, h: lr.height },
              target: { l: Math.round(wr.left), r: Math.round(wr.right), t: Math.round(wr.top), b: Math.round(wr.bottom) },
              roomLeft: leftPoint,
              roomRight: rightPoint,
              leftOnStrip: inStrip(leftPoint.x),
              rightOnStrip: inStrip(rightPoint.x),
              leftSampleOnStrip: inStrip(Math.round(wr.left - 4)),
              rightSampleOnStrip: inStrip(Math.round(wr.right + 4)),
            };
          }, { api });

          check(scrollGeom.hasScrollClass, `${eng}/${api} ${dir} ${place} short: missing --list-scroll class`);
          check(scrollGeom.overflowY === "auto", `${eng}/${api} ${dir} ${place} short: overflow-y is ${scrollGeom.overflowY}, expected auto`);
          check(scrollGeom.scrollH > scrollGeom.clientH, `${eng}/${api} ${dir} ${place} short: list must scroll (${scrollGeom.scrollH} <= ${scrollGeom.clientH})`);

          // A sibling control under the room next to the widest visible item.
          await page.evaluate(({ geom }) => {
            const under = document.getElementById("under") as HTMLButtonElement;
            const l = geom.target.l - 28;
            const t = geom.target.t - 4;
            under.style.left = `${l}px`;
            under.style.top = `${t}px`;
            under.style.width = `${geom.target.r + 28 - l}px`;
            under.style.height = `${geom.target.b + 8 - t}px`;
          }, { geom: scrollGeom });
          await resetRec(page);

          // Hover the widest visible item and read the side shadows 4px outside.
          await page.mouse.move((scrollGeom.target.l + scrollGeom.target.r) / 2, (scrollGeom.target.t + scrollGeom.target.b) / 2);
          await settle(page);
          const pngScrollHover = await page.screenshot();
          const scrollLeftPx = readPngPixel(pngScrollHover, scrollGeom.target.l - 4, Math.round((scrollGeom.target.t + scrollGeom.target.b) / 2));
          const scrollRightPx = readPngPixel(pngScrollHover, scrollGeom.target.r + 4, Math.round((scrollGeom.target.t + scrollGeom.target.b) / 2));
          check(!scrollGeom.leftSampleOnStrip, `${eng}/${api} ${dir} ${place} short: left shadow sample 4px outside the item falls on the scrollbar strip`);
          check(!scrollGeom.rightSampleOnStrip, `${eng}/${api} ${dir} ${place} short: right shadow sample 4px outside the item falls on the scrollbar strip`);
          check(isShadowed(scrollLeftPx), `${eng}/${api} ${dir} ${place} short hover left shadow clipped: rgb=${scrollLeftPx.join(",")}`);
          check(isShadowed(scrollRightPx), `${eng}/${api} ${dir} ${place} short hover right shadow clipped: rgb=${scrollRightPx.join(",")}`);

          // Wheel over the item scrolls the list natively (no handler).
          await page.mouse.move((scrollGeom.target.l + scrollGeom.target.r) / 2, (scrollGeom.target.t + scrollGeom.target.b) / 2);
          await page.mouse.wheel(0, 90);
          await page.waitForTimeout(350);
          const wheeled = await scrollTopOf(page, api);
          check(wheeled > 0, `${eng}/${api} ${dir} ${place} short: wheel over an item did not scroll the list (scrollTop ${wheeled})`);
          await resetScrollTop(page, api);

          // Scrollbar drag (classic scrollbar strip): thumb/track press must
          // not close the list, and the drag scrolls it natively.
          await setClassicScrollbar(page, api, true, eng);
          await page.waitForTimeout(80);
          const sbGeom = await page.evaluate(({ api }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
            const r = list.getBoundingClientRect();
            const leftStrip = list.clientLeft;
            const rightStrip = list.offsetWidth - list.clientLeft - list.clientWidth;
            return { l: r.left, t: r.top, w: r.width, h: r.height, leftStrip, rightStrip };
          }, { api });
          const sbStrip = Math.max(sbGeom.leftStrip, sbGeom.rightStrip);
          let sbScroll = -1;
          let sbOpen = true;
          // Headless WebKit always uses overlay scrollbars (no layout strip),
          // so the drag runs wherever a classic strip has width.
          if (sbStrip >= 10) {
            const sbX = sbGeom.leftStrip >= sbGeom.rightStrip
              ? sbGeom.l + sbGeom.leftStrip / 2
              : sbGeom.l + sbGeom.w - sbGeom.rightStrip / 2;
            const sbY = sbGeom.t + sbGeom.h * 0.25;
            await resetRec(page);
            await page.mouse.move(sbX, sbY);
            await page.mouse.down();
            await page.mouse.move(sbX, sbY + 45, { steps: 5 });
            await page.mouse.up();
            await page.waitForTimeout(300);
            const sb = await readRecFor(page, api);
            sbScroll = await scrollTopOf(page, api);
            sbOpen = sb.open;
            check(sbScroll > 0, `${eng}/${api} ${dir} ${place} short: dragging the native scrollbar did not scroll (${sbScroll})`);
            check(sbOpen, `${eng}/${api} ${dir} ${place} short: pressing the native scrollbar closed the menu`);
          } else if (eng === "chromium") {
            check(false, `${eng}/${api} ${dir} ${place} short: expected classic scrollbar strip >=10px, got L=${sbGeom.leftStrip} R=${sbGeom.rightStrip}`);
          }
          await setClassicScrollbar(page, api, false, eng);
          await resetScrollTop(page, api);

          // Reopen fresh for the press and touch checks.
          if (!(await isOpen(page, api))) await openByFab(page, api);
          else await resetRec(page);

          // Touch pan over an item (Chromium through the input protocol):
          // a swipe scrolls the list and leaves the menu open.
          let touchScroll: number | null = null;
          if (eng === "chromium") {
            const tx = (scrollGeom.target.l + scrollGeom.target.r) / 2;
            const ty = (scrollGeom.target.t + scrollGeom.target.b) / 2 + 20;
            const session = await ctx.newCDPSession(page);
            await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: tx, y: ty, id: 1 }] });
            for (let i = 1; i <= 5; i++) {
              await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: tx, y: ty - i * 14, id: 1 }] });
              await page.waitForTimeout(30);
            }
            await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            await page.waitForTimeout(300);
            touchScroll = await scrollTopOf(page, api);
            check((touchScroll ?? 0) > 0, `${eng}/${api} ${dir} ${place} short: touch swipe over an item did not scroll the list (scrollTop ${touchScroll})`);
            await resetScrollTop(page, api);
          }

          // A touch pan starting in the room scrolls the list and keeps it open.
          let roomPanScroll: number | null = null;
          if (eng === "chromium") {
            const rp = !scrollGeom.leftOnStrip ? scrollGeom.roomLeft : scrollGeom.roomRight;
            const session = await ctx.newCDPSession(page);
            await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: rp.x, y: rp.y + 20, id: 2 }] });
            for (let i = 1; i <= 5; i++) {
              await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: rp.x, y: rp.y + 20 - i * 14, id: 2 }] });
              await page.waitForTimeout(30);
            }
            await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            await page.waitForTimeout(300);
            roomPanScroll = await scrollTopOf(page, api);
            check((roomPanScroll ?? 0) > 0, `${eng}/${api} ${dir} ${place} short: touch pan starting in the room did not scroll the list (scrollTop ${roomPanScroll})`);
            check(await isOpen(page, api), `${eng}/${api} ${dir} ${place} short: touch pan starting in the room closed the list`);
            await resetScrollTop(page, api);
          }

          // Press in the room next to the widest item: the list owns the room
          // and the press closes the list as an outside press does, returning
          // focus to the FAB when the list held it.
          const roomClicks: Record<string, { open: boolean; down: string[]; click: string[]; fabFocus: boolean }> = {};
          const roomSides: Array<["left" | "right", { x: number; y: number }]> = [];
          if (!scrollGeom.leftOnStrip) roomSides.push(["left", scrollGeom.roomLeft]);
          if (!scrollGeom.rightOnStrip) roomSides.push(["right", scrollGeom.roomRight]);
          check(roomSides.length > 0, `${eng}/${api} ${dir} ${place} short: no room side off the scrollbar strip`);
          for (const [name, point] of roomSides) {
            if (!(await isOpen(page, api))) await openByFab(page, api);
            await resetScrollTop(page, api);
            await resetRec(page);
            const itemFocused = await focusFirstItem(page, api);
            check(itemFocused, `${eng}/${api} ${dir} ${place} short: ${name} room press could not focus a list item`);
            await page.mouse.move(point.x, point.y);
            await page.mouse.down();
            await page.mouse.up();
            await page.waitForTimeout(450);
            const got = await readRecFor(page, api);
            const fabFocus = await fabHasFocus(page, api);
            roomClicks[name] = { open: got.open, down: got.down, click: got.click, fabFocus };
            check(got.down.length === 1 && got.down[0] === "list", `${eng}/${api} ${dir} ${place} short: ${name} room press targeted ${json(got.down)}, expected ["list"]`);
            check(!got.open, `${eng}/${api} ${dir} ${place} short: ${name} room press left the menu open`);
            check(fabFocus, `${eng}/${api} ${dir} ${place} short: ${name} room press did not return focus to the FAB`);
          }

          // (a) Room press with focus on the FAB (default after opening): focus must stay on the FAB.
          const fabRoomPoint = roomSides[0]![1];
          if (!(await isOpen(page, api))) await openByFab(page, api);
          await resetScrollTop(page, api);
          await resetRec(page);
          check(await focusFab(page, api), `${eng}/${api} ${dir} ${place} short: could not focus FAB before room press`);
          await page.mouse.move(fabRoomPoint.x, fabRoomPoint.y);
          await page.mouse.down();
          await page.mouse.up();
          await page.waitForTimeout(450);
          const fabRoomGot = await readRecFor(page, api);
          const fabRoomFocus = await fabHasFocus(page, api);
          check(!fabRoomGot.open, `${eng}/${api} ${dir} ${place} short: room press with focus on FAB left the menu open`);
          check(fabRoomFocus, `${eng}/${api} ${dir} ${place} short: room press with focus on FAB moved focus off the FAB`);

          // (c) Press started in the room and released outside: menu stays open, focus stays on the FAB,
          // and pressing Escape closes the menu with focus on the FAB.
          if (!(await isOpen(page, api))) await openByFab(page, api);
          await resetScrollTop(page, api);
          await resetRec(page);
          check(await focusFab(page, api), `${eng}/${api} ${dir} ${place} short: could not focus FAB before room-to-outside drag`);
          await page.mouse.move(fabRoomPoint.x, fabRoomPoint.y);
          await page.mouse.down();
          await page.mouse.move(80, 80);
          await page.mouse.up();
          await page.waitForTimeout(200);
          const dragOutOpen = await isOpen(page, api);
          const dragOutFocus = await fabHasFocus(page, api);
          check(dragOutOpen, `${eng}/${api} ${dir} ${place} short: room press released outside closed the menu`);
          check(dragOutFocus, `${eng}/${api} ${dir} ${place} short: room press released outside moved focus off the FAB`);
          await page.keyboard.press("Escape");
          await page.waitForTimeout(350);
          const escClosed = !(await isOpen(page, api));
          const escFocus = await fabHasFocus(page, api);
          check(escClosed, `${eng}/${api} ${dir} ${place} short: Escape after room press released outside did not close the menu`);
          check(escFocus, `${eng}/${api} ${dir} ${place} short: Escape after room press released outside did not keep focus on the FAB`);

          // (d) A touch tap in the room also closes the list and keeps focus on the FAB; as with the mouse
          // press, the pointerdown target must be the list itself so this check
          // goes red when the room point sits outside the unpadded list.
          if (!(await isOpen(page, api))) await openByFab(page, api);
          await resetScrollTop(page, api);
          await resetRec(page);
          check(await focusFab(page, api), `${eng}/${api} ${dir} ${place} short: could not focus FAB before room touch tap`);
          // Tap on the side opposite the scrollbar so Chromium touch-adjustment
          // does not snap a tap next to the RTL left scrollbar onto the item.
          const tapPoint = (dir === "rtl" ? roomSides.find(([n]) => n === "right") : roomSides.find(([n]) => n === "left"))?.[1] ?? roomSides[0]![1];
          await page.touchscreen.tap(tapPoint.x, tapPoint.y);
          await page.waitForTimeout(450);
          const roomTap = await readRecFor(page, api);
          const tapFabFocus = await fabHasFocus(page, api);
          check(roomTap.down.length === 1 && roomTap.down[0] === "list", `${eng}/${api} ${dir} ${place} short: touch tap in the room targeted ${json(roomTap.down)}, expected ["list"]`);
          check(!roomTap.open, `${eng}/${api} ${dir} ${place} short: touch tap in the room left the menu open`);
          check(tapFabFocus, `${eng}/${api} ${dir} ${place} short: touch tap in the room moved focus off the FAB`);

          console.log(
            `${eng}/${api} ${dir} ${place} short: scroll=${scrollGeom.scrollH}/${scrollGeom.clientH} oy=${scrollGeom.overflowY} ` +
              `fabFace=${fabHits.points - fabHits.count}/${fabHits.points} hover(L=${scrollLeftPx.join(",")},R=${scrollRightPx.join(",")}) wheel=${wheeled} touch=${touchScroll ?? "n/a"} roomPan=${roomPanScroll ?? "n/a"} ` +
              `sb=${sbStrip >= 10 ? `${sbStrip}px/scroll=${sbScroll}/open=${sbOpen}` : "overlay"} room=${json(roomClicks)} ` +
              `tap=${json({ down: roomTap.down, open: roomTap.open })}`,
          );

          if (await isOpen(page, api)) {
            await page.mouse.click(80, 80);
            await page.waitForTimeout(350);
          }
          }
        }
        await page.evaluate(() => {
          document.documentElement.dir = "ltr";
        });
      }

      const page390 = await ctx.newPage();
      await page390.goto(`${baseUrl}/harness.html`, { waitUntil: "networkidle" });
      // 4. 390x330: all placements, LTR and RTL, both presentations. The
      // scrolling list's scrollport reaches the edge of its fixed 390x330 box,
      // with end padding equal to the extra room, so the last item scrolls
      // clear 8px above the close button and keyboard focus on it scrolls it
      // clear too; an item scrolled into the button's band stays painted beside
      // it; the FAB stays on top and clickable; side shadows and the room click
      // stay as they were; the menu presentation is unchanged.
      await page390.setViewportSize({ width: 390, height: 330 });
      for (const api of ["factory", "element"] as const) {
        for (const presentation of ["list", "menu"] as const) {
          for (const placement of ["bottom-end", "bottom-start", "none"] as const) {
            for (const dir of ["ltr", "rtl"] as const) {
              const label = `${eng}/${api}/${presentation}/${placement}/${dir} 390x330`;
              await buildFixedMenu(page390, api, presentation, placement, dir, fixedItems);
              if (presentation === "menu") {
                await page390.waitForFunction(() => {
                  const rootEl = (window as unknown as { __fixed?: { root: HTMLElement } }).__fixed?.root;
                  if (!rootEl) return false;
                  const scope = rootEl.getRootNode() as Document | ShadowRoot;
                  return !!rootEl.querySelector(".mtrl-menu--visible") || !!scope.querySelector(".mtrl-menu--visible");
                }, null, { timeout: 4000 }).catch(() => {});
                await settle(page390);
                const menuState = await page390.evaluate(() => {
                  const rootEl = (window as unknown as { __fixed: { root: HTMLElement } }).__fixed.root;
                  const scope = rootEl.getRootNode() as Document | ShadowRoot;
                  const menu = rootEl.querySelector(".mtrl-menu--visible") ?? scope.querySelector(".mtrl-menu--visible");
                  const fab = rootEl.querySelector(".mtrl-fab-menu__fab") as HTMLElement;
                  const fr = fab.getBoundingClientRect();
                  const hit = scope.elementFromPoint(fr.left + fr.width / 2, fr.top + fr.height / 2);
                  return {
                    open: rootEl.classList.contains("mtrl-fab-menu--open"),
                    menuClass: rootEl.classList.contains("mtrl-fab-menu--menu"),
                    listScroll: rootEl.classList.contains("mtrl-fab-menu--list-scroll"),
                    scrollEnd: rootEl.style.getPropertyValue("--mtrl-fab-menu-scroll-end"),
                    expanded: fab.getAttribute("aria-expanded"),
                    menuItems: menu ? menu.querySelectorAll("[role=menuitem]").length : 0,
                    fabHit: !!hit && (hit === fab || fab.contains(hit)),
                  };
                });
                check(menuState.menuClass, `${label} menu: missing --menu class`);
                check(menuState.expanded === "true" && menuState.menuItems === fixedItems.length, `${label} menu: did not open (expanded=${menuState.expanded}, items=${menuState.menuItems})`);
                check(menuState.menuItems === fixedItems.length, `${label} menu: opened ${menuState.menuItems} items, expected ${fixedItems.length}`);
                check(!menuState.listScroll, `${label} menu: unexpected --list-scroll on menu presentation`);
                check(menuState.scrollEnd === "", `${label} menu: scroll-end room set on menu presentation (${menuState.scrollEnd})`);
                check(menuState.fabHit, `${label} menu: FAB center does not hit the FAB`);
                await page390.keyboard.press("Escape");
                await page390.waitForTimeout(300);
                const closed = await fixedRootState(page390);
                check(!closed.expanded && !closed.hasMenu, `${label} menu: Escape did not close the menu (expanded=${closed.expanded}, menu=${closed.hasMenu})`);
                console.log(`${label} menu: items=${menuState.menuItems} expanded=${menuState.expanded} fabHit=${menuState.fabHit} closed=${!closed.expanded && !closed.hasMenu}`);
                continue;
              }

              await settle(page390);
              const listG = await page390.evaluate(() => {
                const rootEl = (window as unknown as { __fixed: { root: HTMLElement } }).__fixed.root;
                const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
                const fab = rootEl.querySelector(".mtrl-fab-menu__fab") as HTMLElement;
                list.scrollTop = 0;
                const lr = list.getBoundingClientRect();
                const fr = fab.getBoundingClientRect();
                const cs = getComputedStyle(list);
                const px = (v: string): number => parseFloat(v) || 0;
                const items = [...list.querySelectorAll<HTMLElement>(".mtrl-fab-menu__item")];
                const first = items[0]!.getBoundingClientRect();
                const second = items[1]!.getBoundingClientRect();
                const downward = rootEl.classList.contains("mtrl-fab-menu--list-down");
                const maxH = px(cs.maxHeight);
                const stage = document.getElementById("stage")!.getBoundingClientRect();
                const clip = Math.min(stage.bottom, window.innerHeight);
                const padTop = px(cs.paddingTop);
                const padBottom = px(cs.paddingBottom);
                const padLeft = px(cs.paddingLeft);
                const padRight = px(cs.paddingRight);
                const expectedContentBottom = downward ? fr.bottom + 8 + maxH : fr.top - 8;
                const expectedContentTop = downward ? fr.bottom + 8 : fr.top - maxH - 8;
                const scope = rootEl.getRootNode() as Document | ShadowRoot;
                const cx = fr.left + fr.width / 2;
                const cy = fr.top + fr.height / 2;
                const face = Math.min(fr.width, fr.height) / 2 - 0.75;
                let fabMisses = 0;
                let fabPoints = 0;
                const fabMissSamples: string[] = [];
                for (let a = 0; a < 24; a++) {
                  for (const rad of [0, 0.5, 0.8, 0.95]) {
                    const ang = (a / 24) * 2 * Math.PI;
                    const x = cx + Math.cos(ang) * face * rad;
                    const y = cy + Math.sin(ang) * face * rad;
                    fabPoints++;
                    const hit = scope.elementFromPoint(x, y);
                    if (!hit || !(hit === fab || fab.contains(hit))) {
                      fabMisses++;
                      if (fabMissSamples.length < 3) fabMissSamples.push(`${x.toFixed(1)},${y.toFixed(1)}:${(hit as HTMLElement | null)?.className || hit?.tagName || "none"}`);
                    }
                  }
                }
                return {
                  hasScroll: rootEl.classList.contains("mtrl-fab-menu--list-scroll"),
                  overflowY: cs.overflowY,
                  scrollH: list.scrollHeight,
                  clientH: list.clientHeight,
                  rect: { l: lr.left, r: lr.right, t: lr.top, b: lr.bottom },
                  fab: { l: fr.left, r: fr.right, t: fr.top, b: fr.bottom },
                  clip,
                  padTop,
                  padBottom,
                  padLeft,
                  padRight,
                  marginTop: px(cs.marginTop),
                  marginBottom: px(cs.marginBottom),
                  marginLeft: px(cs.marginLeft),
                  marginRight: px(cs.marginRight),
                  scrollPadTop: px(cs.scrollPaddingTop),
                  scrollPadBottom: px(cs.scrollPaddingBottom),
                  maxH,
                  downward,
                  first: { l: first.left, r: first.right, t: first.top, b: first.bottom },
                  gap: second.top - first.bottom,
                  contentTop: lr.top + padTop,
                  contentBottom: lr.bottom - padBottom,
                  expectedContentBottom,
                  expectedContentTop,
                  expectedRoom: Math.max(0, clip - expectedContentBottom),
                  leftStrip: list.clientLeft,
                  rightStrip: list.offsetWidth - list.clientLeft - list.clientWidth,
                  fabMisses,
                  fabPoints,
                  fabMissSamples,
                };
              });
              check(listG.hasScroll, `${label} list: missing --list-scroll`);
              check(listG.overflowY === "auto", `${label} list: overflow-y ${listG.overflowY}, expected auto`);
              check(Math.abs(listG.rect.b - listG.clip) <= 0.5, `${label} list: scrollport bottom ${listG.rect.b} does not reach clip edge ${listG.clip}`);
              check(Math.abs(listG.padBottom - listG.expectedRoom) <= 0.5, `${label} list: end padding ${listG.padBottom}, expected room ${listG.expectedRoom}`);
              check(Math.abs(listG.marginBottom + listG.padBottom) <= 0.5, `${label} list: margin-bottom ${listG.marginBottom} does not match end padding ${listG.padBottom}`);
              check(listG.padTop === 8 && listG.padLeft === 16 && listG.padRight === 16, `${label} list: top/inline padding ${listG.padTop}/${listG.padLeft}/${listG.padRight}, expected 8/16/16`);
              check(listG.marginTop === -8 && listG.marginLeft === -16 && listG.marginRight === -16, `${label} list: top/inline margin ${listG.marginTop}/${listG.marginLeft}/${listG.marginRight}, expected -8/-16/-16`);
              check(Math.abs(listG.scrollPadTop - 8) <= 0.5 && Math.abs(listG.scrollPadBottom - listG.padBottom) <= 0.5, `${label} list: scroll-padding ${listG.scrollPadTop}/${listG.scrollPadBottom}, expected 8/${listG.padBottom}`);
              check(Math.abs(listG.contentBottom - listG.expectedContentBottom) <= 0.5, `${label} list: content bottom ${listG.contentBottom}, expected ${listG.expectedContentBottom}`);
              check(Math.abs(listG.contentTop - listG.expectedContentTop) <= 0.5, `${label} list: content top ${listG.contentTop}, expected ${listG.expectedContentTop}`);
              check(Math.abs(listG.first.t - listG.expectedContentTop) <= 0.5, `${label} list: first item top ${listG.first.t} moved from ${listG.expectedContentTop}`);
              check(Math.abs(listG.gap - 4) <= 0.5, `${label} list: item gap ${listG.gap}, expected 4`);
              check(listG.fabMisses === 0, `${label} list: ${listG.fabMisses}/${listG.fabPoints} FAB face points hit something else: ${listG.fabMissSamples.join(" ")}`);

              await page390.mouse.move((listG.first.l + listG.first.r) / 2, (listG.first.t + listG.first.b) / 2);
              await settle(page390);
              const pngList = await page390.screenshot();
              const listMidY = Math.round((listG.first.t + listG.first.b) / 2);
              const listLeftPx = readPngPixel(pngList, Math.round(listG.first.l) - 4, listMidY);
              const listRightPx = readPngPixel(pngList, Math.round(listG.first.r) + 4, listMidY);
              check(isShadowed(listLeftPx), `${label} list hover left shadow clipped: rgb=${listLeftPx.join(",")}`);
              check(isShadowed(listRightPx), `${label} list hover right shadow clipped: rgb=${listRightPx.join(",")}`);

              await page390.evaluate(() => {
                const rootEl = (window as unknown as { __fixed: { root: HTMLElement } }).__fixed.root;
                (rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement).scrollTop = 40;
              });
              await page390.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
              const behind = await page390.evaluate(() => {
                const rootEl = (window as unknown as { __fixed: { root: HTMLElement } }).__fixed.root;
                // A downward list hangs below the FAB and never shares its band.
                if (rootEl.classList.contains("mtrl-fab-menu--list-down")) return { skip: true as const };
                const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
                const fab = rootEl.querySelector(".mtrl-fab-menu__fab") as HTMLElement;
                const fr = fab.getBoundingClientRect();
                const scope = rootEl.getRootNode() as Document | ShadowRoot;
                const items = [...list.querySelectorAll<HTMLElement>(".mtrl-fab-menu__item")];
                let best: { overlap: number; x: number; y: number; el: HTMLElement } | null = null;
                for (const el of items) {
                  const r = el.getBoundingClientRect();
                  const top = Math.max(r.top, fr.top) + 2;
                  const bottom = Math.min(r.bottom, fr.bottom) - 2;
                  if (bottom <= top) continue;
                  const leftSpace = r.left < fr.left - 8;
                  const rightSpace = r.right > fr.right + 8;
                  if (!leftSpace && !rightSpace) continue;
                  const overlap = bottom - top;
                  if (!best || overlap > best.overlap) {
                    const y = Math.round((top + bottom) / 2);
                    const x = leftSpace
                      ? Math.round((Math.max(r.left, 0) + fr.left) / 2)
                      : Math.round((fr.right + Math.min(r.right, window.innerWidth)) / 2);
                    best = { overlap, x, y, el };
                  }
                }
                if (!best) return { skip: true as const };
                const hit = scope.elementFromPoint(best.x, best.y);
                return {
                  skip: false as const,
                  x: best.x,
                  y: best.y,
                  hitInside: !!hit && (hit === best.el || best.el.contains(hit)),
                  hitName: hit ? ((hit as HTMLElement).className || hit.tagName) : "none",
                };
              });
              if (!behind.skip) check(behind.hitInside, `${label} list: item beside the close button not painted at (${behind.x},${behind.y}) (hit ${behind.hitName})`);

              await page390.evaluate(() => {
                const rootEl = (window as unknown as { __fixed: { root: HTMLElement } }).__fixed.root;
                const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
                list.scrollTop = 0;
                (rootEl.querySelector(".mtrl-fab-menu__fab") as HTMLElement).focus();
              });
              await page390.keyboard.press("ArrowUp");
              await settle(page390);
              const focusG = await page390.evaluate(() => {
                const rootEl = (window as unknown as { __fixed: { root: HTMLElement } }).__fixed.root;
                const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
                const fab = rootEl.querySelector(".mtrl-fab-menu__fab") as HTMLElement;
                const items = [...list.querySelectorAll<HTMLElement>(".mtrl-fab-menu__item")];
                const last = items[items.length - 1]!;
                const scope = rootEl.getRootNode() as Document | ShadowRoot;
                const active = scope.activeElement;
                const lr = last.getBoundingClientRect();
                const fr = fab.getBoundingClientRect();
                const cs = getComputedStyle(list);
                const maxH = parseFloat(cs.maxHeight) || 0;
                const downward = rootEl.classList.contains("mtrl-fab-menu--list-down");
                const boundary = downward ? fr.bottom + 8 + maxH : fr.top - 8;
                return {
                  focused: active === last || (!!active && last.contains(active)),
                  scrollTop: list.scrollTop,
                  lastTop: lr.top,
                  lastBottom: lr.bottom,
                  boundary,
                  clip: Math.min(document.getElementById("stage")!.getBoundingClientRect().bottom, window.innerHeight),
                };
              });
              check(focusG.focused, `${label} list: ArrowUp did not focus the last item`);
              check(focusG.scrollTop > 0, `${label} list: focusing the last item did not scroll the list (${focusG.scrollTop})`);
              check(focusG.lastBottom <= focusG.boundary + 0.5, `${label} list: focused last item bottom ${focusG.lastBottom} not clear of the close button (boundary ${focusG.boundary})`);
              check(focusG.lastBottom <= focusG.clip + 0.5, `${label} list: focused last item bottom ${focusG.lastBottom} outside the box (${focusG.clip})`);

              await page390.keyboard.press("Escape");
              await page390.waitForTimeout(350);
              check(!(await fixedRootState(page390)).open, `${label} list: Escape did not close the list`);

              await page390.mouse.click((listG.fab.l + listG.fab.r) / 2, (listG.fab.t + listG.fab.b) / 2);
              await settle(page390);
              check((await fixedRootState(page390)).open, `${label} list: clicking the FAB did not reopen the list`);
              const roomPoint = await page390.evaluate(({ dir }) => {
                const rootEl = (window as unknown as { __fixed: { root: HTMLElement } }).__fixed.root;
                const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
                list.scrollTop = 0;
                const first = list.querySelector(".mtrl-fab-menu__item") as HTMLElement;
                const r = first.getBoundingClientRect();
                const lr = list.getBoundingClientRect();
                const leftStrip = list.clientLeft;
                const rightStrip = list.offsetWidth - list.clientLeft - list.clientWidth;
                const y = Math.round((r.top + r.bottom) / 2);
                const pref = dir === "rtl" ? "right" : "left";
                const scope = rootEl.getRootNode() as Document | ShadowRoot;
                const made: string[] = [];
                for (const side of [pref, pref === "left" ? "right" : "left"]) {
                  if ((side === "left" ? leftStrip : rightStrip) >= 10) continue;
                  const x = side === "left" ? Math.round(r.left - 8) : Math.round(r.right + 8);
                  const hit = scope.elementFromPoint(x, y);
                  made.push(`${side}:${x},${y}:${hit ? ((hit as HTMLElement).className || hit.tagName) : "none"}`);
                  if (hit === list) return { found: true, x, y, made, leftStrip, rightStrip, listRect: { l: lr.left, r: lr.right, t: lr.top, b: lr.bottom } };
                }
                return { found: false, x: 0, y: 0, made, leftStrip, rightStrip, listRect: { l: lr.left, r: lr.right, t: lr.top, b: lr.bottom } };
              }, { dir });
              check(roomPoint.found, `${label} list: no room point beside the first item hits the list (${json(roomPoint)})`);
              if (roomPoint.found) {
                await page390.mouse.click(roomPoint.x, roomPoint.y);
                await page390.waitForTimeout(450);
                check(!(await fixedRootState(page390)).open, `${label} list: click beside the list did not close it`);
              }
              console.log(
                `${label} list: bottom=${listG.rect.b}/${listG.clip} pad=${listG.padBottom}/${listG.expectedRoom} content=${listG.contentBottom}/${listG.expectedContentBottom} ` +
                  `fabFace=${listG.fabPoints - listG.fabMisses}/${listG.fabPoints} hover(L=${listLeftPx.join(",")},R=${listRightPx.join(",")}) ` +
                  `behind=${behind.skip ? "n/a" : `${behind.x},${behind.y}:${behind.hitInside}`} focusBottom=${focusG.lastBottom}/${focusG.boundary} room=${roomPoint.found ? `${roomPoint.x},${roomPoint.y}` : "none"}`,
              );
            }
          }
        }
      }
      await page390.close();
      await page.evaluate(() => {
        document.documentElement.dir = "ltr";
      });
      await page.close();
    } finally {
      await ctx.close();
      if (wb) await wb.close();
    }
  }

  // 3. Overlay scrollbar drag (Chromium with the overlay feature, WebKit):
  // the floating thumb sits inside the shadow room and a drag sends no click,
  // so dragging it scrolls the list and keeps the menu open. Linux headless
  // WebKit exposes no hit-testable overlay scrollbar (a press reaches the
  // list itself with no scroll), so the WebKit drag runs where the platform
  // has one (macOS).
  for (const label of ["chromium-overlay", "webkit"] as const) {
    const overlayDragSupported = label === "chromium-overlay" || process.platform === "darwin";
    let wb: Browser | undefined;
    const ctx = label === "chromium-overlay"
      ? await launchChromium({
          viewport: { width: 600, height: 260 },
          reducedMotion: "reduce",
          hasTouch: true,
          ignoreDefaultArgs: ["--hide-scrollbars"],
          args: ["--enable-features=OverlayScrollbar"],
        })
      : await (wb = await webkit.launch()).newContext({
          viewport: { width: 600, height: 260 },
          reducedMotion: "reduce",
          hasTouch: true,
        });
    try {
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/harness.html`, { waitUntil: "networkidle" });
      for (const api of ["factory", "element"] as const) {
        for (const dir of ["ltr", "rtl"] as const) {
          await page.setViewportSize({ width: 600, height: 260 });
          await page.evaluate(({ dir }) => {
            document.documentElement.dir = dir;
            const anchor = document.getElementById("anchor") as HTMLElement;
            anchor.style.top = "";
            anchor.style.bottom = "";
          }, { dir });
          await buildMenu(page, api, ["One", "Two longer", "Three", "Four", "Five", "Six"]);
          await settle(page);
          const g = await page.evaluate(({ api }) => {
            const anchor = document.getElementById("anchor")!;
            const rootEl = api === "element"
              ? (anchor.firstElementChild!.shadowRoot!.querySelector(".mtrl-fab-menu") as HTMLElement)
              : (anchor.firstElementChild as HTMLElement);
            const list = rootEl.querySelector(".mtrl-fab-menu__list") as HTMLElement;
            const r = list.getBoundingClientRect();
            const item = list.querySelector(".mtrl-fab-menu__item") as HTMLElement;
            const ir = item.getBoundingClientRect();
            return {
              rect: { l: r.left, r: r.right, t: r.top, b: r.bottom },
              cx: (ir.left + ir.right) / 2,
              cy: (ir.top + ir.bottom) / 2,
              strip: list.offsetWidth - list.clientWidth,
            };
          }, { api });
          if (!overlayDragSupported) {
            console.log(`${label}/${api} ${dir} overlay: n/a (${process.platform} headless WebKit has no hit-testable overlay scrollbar, strip ${g.strip})`);
            if (await isOpen(page, api)) {
              await page.mouse.click(80, 80);
              await page.waitForTimeout(350);
            }
            continue;
          }
          let best: { side: string; inset: number; delta: number; open: boolean } | null = null;
          for (const side of ["right", "left"] as const) {
            for (const inset of [5, 3, 8]) {
              if (best) break;
              if (!(await isOpen(page, api))) await openByFab(page, api);
              await resetScrollTop(page, api);
              await page.mouse.move(g.cx, g.cy);
              await page.mouse.wheel(0, 2);
              await page.waitForTimeout(120);
              const before = await scrollTopOf(page, api);
              const x = side === "right" ? Math.round(g.rect.r - inset) : Math.round(g.rect.l + inset);
              const y = Math.round(g.rect.t + 20);
              await page.mouse.move(x, y, { steps: 4 });
              await page.waitForTimeout(100);
              await page.mouse.down();
              await page.mouse.move(x, y + 120, { steps: 8 });
              await page.mouse.up();
              await page.waitForTimeout(150);
              const after = await scrollTopOf(page, api);
              const open = await isOpen(page, api);
              if (after > before) best = { side, inset, delta: after - before, open };
            }
          }
          check(best !== null, `${label}/${api} ${dir}: overlay scrollbar drag did not scroll the list (strip ${g.strip})`);
          check(best?.open === true, `${label}/${api} ${dir}: overlay scrollbar drag closed the list (strip ${g.strip})`);
          console.log(
            `${label}/${api} ${dir} overlay: strip=${g.strip} ` +
              (best ? `${best.side} -${best.inset}px scrolled=${Math.round(best.delta)} open=${best.open}` : "no scroll"),
          );
          if (await isOpen(page, api)) {
            await page.mouse.click(80, 80);
            await page.waitForTimeout(350);
          }
        }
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
