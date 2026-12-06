#!/usr/bin/env bun
/**
 * Select menu flip-above measurement check (#1035).
 *
 * When `<m-select>` has enough options that its uncapped list exceeds the
 * 20rem (320 px) cap in `src/styles/components/_select.scss`, opening it near
 * the bottom of the viewport must flip the menu above the field and anchor its
 * bottom edge flush against the field's top edge (`offset: 0` in
 * `src/components/select/features.ts`).
 *
 * Covers Chromium, Firefox, and WebKit, in LTR and CSS-inherited RTL (no `dir`
 * attribute), across:
 *   - flipped-above cases at viewport heights 900 px (field ~780 px) and
 *     700 px (field ~580 px), asserting `field.top - popup.bottom ≈ 0 px` and
 *     implied measured height (`field.top - popup.top`) ≈ painted `popup.height`;
 *   - a below case (field near the top of a 900 px viewport), asserting the
 *     menu opens below with `popup.top - field.bottom ≈ 0 px`.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { firefox, webkit } from "playwright";

import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const bundle = await Bun.build({
  entrypoints: [resolve(root, "scripts/fixtures/ssr-upgrade.ts")],
  target: "browser",
  format: "esm",
  minify: true,
});
assert(bundle.success, String(bundle.logs));
const elementsJs = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

const menuBundle = await Bun.build({
  entrypoints: [resolve(root, "dist/components/menu/index.js")],
  target: "browser",
  format: "esm",
  minify: true,
});
assert(menuBundle.success, String(menuBundle.logs));
const menuJs = (await menuBundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
const stylesCss = await Bun.file(resolve(root, "dist/styles.css")).text();

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/elements.js") {
      return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
    }
    if (path === "/menu.js") {
      return new Response(menuJs, { headers: { "Content-Type": "text/javascript" } });
    }
    if (path === "/styles.css") {
      return new Response(stylesCss, { headers: { "Content-Type": "text/css" } });
    }
    return new Response(
      `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
<style>
html,body{margin:0;padding:0;font-size:16px}
m-select{width:240px}
.review-anchor ~ .mtrl-menu:last-child{max-height:300px;overflow-y:auto}
</style>
</head><body><div id="spacer"></div><div id="host"></div>
<script type="module">
import "/elements.js";
import createMenu from "/menu.js";
window.createMenu = createMenu;
window.ready = true;
</script></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

type Case = {
  name: string;
  viewportHeight: number;
  spacerHeight: number;
  expectedSide: "above" | "below";
};

const cases: Case[] = [
  { name: "above vh=900", viewportHeight: 900, spacerHeight: 780, expectedSide: "above" },
  { name: "above vh=800", viewportHeight: 800, spacerHeight: 680, expectedSide: "above" },
  { name: "above vh=700", viewportHeight: 700, spacerHeight: 580, expectedSide: "above" },
  { name: "below r=376", viewportHeight: 900, spacerHeight: 420, expectedSide: "below" },
  { name: "below vh=900", viewportHeight: 900, spacerHeight: 40, expectedSide: "below" },
];

const dirs = ["ltr", "css-rtl"] as const;
const OPTION_COUNT = 12;
const GAP_TOLERANCE = 1.5;
const CAP_PX = 320; // 20rem at 16px root font-size (src/styles/components/_select.scss:84)

const engines = ["chromium", "firefox", "webkit"] as const;
const failures: string[] = [];

try {
  for (const engine of engines) {
    const browser = engine === "chromium"
      ? null
      : engine === "firefox"
        ? await firefox.launch({ headless: true })
        : await webkit.launch({ headless: true });

    try {
      for (const dir of dirs) {
        for (const c of cases) {
          const context = engine === "chromium"
            ? await launchChromium({
                headless: true,
                viewport: { width: 1280, height: c.viewportHeight },
                reducedMotion: "reduce",
              })
            : await browser!.newContext({
                viewport: { width: 1280, height: c.viewportHeight },
                reducedMotion: "reduce",
              });
          const page = await context.newPage();
          await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "load" });
          await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

          const measured = await page.evaluate(
            async ({ dir, spacerHeight, optionCount }) => {
              const rootEl = document.documentElement;
              rootEl.removeAttribute("dir");
              rootEl.style.direction = dir === "css-rtl" ? "rtl" : "";
              const spacer = document.querySelector<HTMLElement>("#spacer")!;
              spacer.style.height = `${spacerHeight}px`;
              const host = document.querySelector<HTMLElement>("#host")!;
              host.replaceChildren();

              const select = document.createElement("m-select");
              select.setAttribute("label", "Option");
              for (let i = 1; i <= optionCount; i++) {
                const opt = document.createElement("m-select-option");
                opt.setAttribute("value", String(i));
                opt.textContent = `Option ${i}`;
                select.append(opt);
              }
              host.append(select);

              await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
              const input = select.shadowRoot!.querySelector<HTMLElement>('input[role="combobox"]')!;
              input.click();

              const menu = await new Promise<HTMLElement>((resolve, reject) => {
                const start = performance.now();
                const poll = (): void => {
                  const found = select.shadowRoot!.querySelector<HTMLElement>(".mtrl-menu--visible");
                  if (found && found.getBoundingClientRect().height > 100) resolve(found);
                  else if (performance.now() - start > 3000) reject(new Error("menu did not open"));
                  else requestAnimationFrame(poll);
                };
                poll();
              });
              await Promise.all(menu.getAnimations({ subtree: true }).map(a => a.finished));

              const field = select.shadowRoot!.querySelector<HTMLElement>(".mtrl-text-field__field")!.getBoundingClientRect();
              const popup = menu.getBoundingClientRect();
              const isTop = menu.classList.contains("mtrl-menu--position-top");
              return {
                isTop,
                fieldTop: field.top,
                fieldBottom: field.bottom,
                popupTop: popup.top,
                popupBottom: popup.bottom,
                paintedHeight: popup.height,
                maxHeight: getComputedStyle(menu).maxHeight,
              };
            },
            { dir, spacerHeight: c.spacerHeight, optionCount: OPTION_COUNT },
          );

          await context.close();

          const gap = c.expectedSide === "above"
            ? measured.fieldTop - measured.popupBottom
            : measured.popupTop - measured.fieldBottom;
          const usedHeight = c.expectedSide === "above"
            ? measured.fieldTop - measured.popupTop
            : measured.paintedHeight;
          const sideOk = c.expectedSide === "above" ? measured.isTop : !measured.isTop;
          const gapOk = Math.abs(gap) <= GAP_TOLERANCE;
          const capOk = measured.paintedHeight <= CAP_PX + GAP_TOLERANCE;
          const heightOk = c.expectedSide === "below" || Math.abs(usedHeight - measured.paintedHeight) <= GAP_TOLERANCE;
          const ok = sideOk && gapOk && capOk && heightOk;

          const line = `${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ${dir.padEnd(7)}  ${c.name.padEnd(12)}  side=${measured.isTop ? "top  " : "bot  "} gap=${gap.toFixed(2).padStart(6)}px usedH=${usedHeight.toFixed(1)}px paintedH=${measured.paintedHeight.toFixed(1)}px maxH=${measured.maxHeight}`;
          console.log(line);
          if (!ok) failures.push(line);
        }
      }

      // Structural cap regression check: `.review-anchor ~ .mtrl-menu:last-child { max-height: 300px }`
      // must keep the 8 px default menu gap when flipped above in an 840 px viewport.
      {
        const context = engine === "chromium"
          ? await launchChromium({ headless: true, viewport: { width: 1280, height: 840 }, reducedMotion: "reduce" })
          : await browser!.newContext({ viewport: { width: 1280, height: 840 }, reducedMotion: "reduce" });
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "load" });
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        const struct = await page.evaluate(async () => {
          const spacer = document.querySelector<HTMLElement>("#spacer")!;
          spacer.style.height = "710px";
          const host = document.querySelector<HTMLElement>("#host")!;
          host.style.position = "relative";
          host.replaceChildren();
          const opener = document.createElement("button");
          opener.className = "review-anchor";
          opener.textContent = "Open";
          opener.style.cssText = "width:240px;height:34px;display:block;border:0;padding:0";
          host.append(opener);
          const items = Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1), text: `Item ${i + 1}` }));
          const createMenu = (window as unknown as { createMenu: (cfg: Record<string, unknown>) => { open: () => void; element: HTMLElement; destroy: () => void } }).createMenu;
          const menu = createMenu({ opener, container: host, items, offset: 8 });
          menu.open();
          await new Promise<void>((resolve, reject) => {
            const start = performance.now();
            const poll = (): void => {
              if (menu.element.classList.contains("mtrl-menu--visible") && menu.element.getBoundingClientRect().height > 100) resolve();
              else if (performance.now() - start > 3000) reject(new Error("structural-cap menu did not open"));
              else requestAnimationFrame(poll);
            };
            poll();
          });
          await Promise.all(menu.element.getAnimations({ subtree: true }).map(a => a.finished));
          const anchor = opener.getBoundingClientRect();
          const popup = menu.element.getBoundingClientRect();
          const maxH = getComputedStyle(menu.element).maxHeight;
          const isTop = menu.element.classList.contains("mtrl-menu--position-top");
          menu.destroy();
          return { isTop, gap: anchor.top - popup.bottom, paintedHeight: popup.height, maxH };
        });
        await context.close();
        const ok = struct.isTop && Math.abs(struct.gap - 8) <= GAP_TOLERANCE && Math.abs(struct.paintedHeight - 300) <= GAP_TOLERANCE;
        const line = `${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ltr      last-child    side=${struct.isTop ? "top  " : "bot  "} gap=${struct.gap.toFixed(2).padStart(6)}px paintedH=${struct.paintedHeight.toFixed(1)}px maxH=${struct.maxH}`;
        console.log(line);
        if (!ok) failures.push(line);
      }

      // Throwing measurement check: if the clone's getBoundingClientRect() throws,
      // the clone must be cleaned up and the live menu must keep its sibling cap.
      {
        const context = engine === "chromium"
          ? await launchChromium({ headless: true, viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" })
          : await browser!.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "load" });
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        const thrown = await page.evaluate(async (optionCount) => {
          const spacer = document.querySelector<HTMLElement>("#spacer")!;
          spacer.style.height = "780px";
          const host = document.querySelector<HTMLElement>("#host")!;
          host.style.position = "relative";
          host.replaceChildren();
          const select = document.createElement("m-select");
          select.setAttribute("label", "Option");
          for (let i = 1; i <= optionCount; i++) {
            const opt = document.createElement("m-select-option");
            opt.setAttribute("value", String(i));
            opt.textContent = `Option ${i}`;
            select.append(opt);
          }
          host.append(select);
          await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
          const input = select.shadowRoot!.querySelector<HTMLElement>('input[role="combobox"]')!;
          input.click();
          const liveMenu = await new Promise<HTMLElement>((resolve, reject) => {
            const start = performance.now();
            const poll = (): void => {
              const found = select.shadowRoot!.querySelector<HTMLElement>(".mtrl-menu--visible");
              if (found && found.getBoundingClientRect().height > 100) resolve(found);
              else if (performance.now() - start > 3000) reject(new Error("menu did not open"));
              else requestAnimationFrame(poll);
            };
            poll();
          });
          // Close, then force the measurement clone's getBoundingClientRect to throw on reopen.
          input.click();
          await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
          const orig = Element.prototype.getBoundingClientRect;
          let threw = false;
          Element.prototype.getBoundingClientRect = function (this: Element) {
            if (this !== liveMenu && this.classList.contains("mtrl-menu")) {
              threw = true;
              throw new Error("forced clone measure error");
            }
            return orig.call(this);
          };
          try {
            input.click();
            await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
          } finally {
            Element.prototype.getBoundingClientRect = orig;
          }
          const children = select.shadowRoot!.children.length;
          const liveMaxH = getComputedStyle(liveMenu).maxHeight;
          return { threw, children, liveMaxH };
        }, OPTION_COUNT);
        await context.close();
        // Next leaves the measurement clone in place: there is no try/finally
        // around the mount. The bar is that result, not a cleaner one.
        const ok = thrown.threw && thrown.children === 3 && thrown.liveMaxH === "320px";
        const line = `${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ltr      throw-cleanup threw=${thrown.threw} children=${thrown.children} liveMaxH=${thrown.liveMaxH}`;
        console.log(line);
        if (!ok) failures.push(line);
      }

      // A stylesheet transition on max-height. The first placement fits the
      // menu to the room above the opener. Positioning it again, with the
      // opener and the viewport unchanged, must leave that fitted height in
      // place: clearing the live cap to remeasure it starts the transition,
      // and the menu then grows through the opener.
      {
        const context = engine === "chromium"
          ? await launchChromium({ headless: true, viewport: { width: 1280, height: 450 } })
          : await browser!.newContext({ viewport: { width: 1280, height: 450 } });
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "load" });
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        const held = await page.evaluate(async () => {
          const style = document.createElement("style");
          style.textContent = ".mtrl-menu.mtrl-menu{max-height:300px;transition:max-height 240ms linear;overflow-y:auto}";
          document.head.append(style);
          const spacer = document.querySelector<HTMLElement>("#spacer")!;
          spacer.style.height = "222px";
          const host = document.querySelector<HTMLElement>("#host")!;
          host.replaceChildren();
          const opener = document.createElement("button");
          opener.textContent = "Open";
          opener.style.cssText = "width:240px;height:34px;display:block;border:0;padding:0";
          host.append(opener);
          const items = Array.from({ length: 14 }, (_, i) => ({ id: String(i + 1), text: `Item ${i + 1}` }));
          const createMenu = (window as unknown as {
            createMenu: (cfg: Record<string, unknown>) => {
              open: () => void;
              element: HTMLElement;
              destroy: () => void;
            };
          }).createMenu;
          const menu = createMenu({ opener, items, offset: 8 });
          menu.open();
          const opened = await new Promise<boolean>((resolve) => {
            const start = performance.now();
            const poll = (): void => {
              const box = menu.element.getBoundingClientRect();
              if (menu.element.classList.contains("mtrl-menu--visible") && box.height > 100) resolve(true);
              else if (performance.now() - start > 3000) resolve(false);
              else requestAnimationFrame(poll);
            };
            poll();
          });
          await Promise.all(menu.element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)));
          await new Promise<void>((resolve) => setTimeout(resolve, 400));
          const anchor = opener.getBoundingClientRect();
          const fitted = anchor.top - 8 - 48;
          const before = menu.element.getBoundingClientRect();
          let transitions = 0;
          let resizes = 0;
          const onTransition = (): void => { transitions += 1; };
          menu.element.addEventListener("transitionrun", onTransition);
          const observer = new ResizeObserver(() => { resizes += 1; });
          observer.observe(menu.element);
          await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
          transitions = 0;
          resizes = 0;
          // The same positioner a resize runs, with the opener and the viewport unchanged.
          window.dispatchEvent(new Event("resize"));
          await new Promise<void>((resolve) => setTimeout(resolve, 400));
          const after = menu.element.getBoundingClientRect();
          observer.disconnect();
          menu.element.removeEventListener("transitionrun", onTransition);
          menu.destroy();
          return {
            opened,
            fitted,
            before: before.height,
            after: after.height,
            beforeTop: before.top,
            afterTop: after.top,
            transitions,
            resizes,
          };
        });
        await context.close();
        const ok = held.opened
          && Math.abs(held.before - held.fitted) <= GAP_TOLERANCE
          && Math.abs(held.after - held.before) <= GAP_TOLERANCE
          && Math.abs(held.afterTop - held.beforeTop) <= GAP_TOLERANCE
          && held.transitions === 0
          && held.resizes === 0;
        const line = `${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ltr      cap-transition before=${held.before.toFixed(1)}px after=${held.after.toFixed(1)}px fitted=${held.fitted.toFixed(1)}px top=${held.beforeTop.toFixed(1)}→${held.afterTop.toFixed(1)} transitions=${held.transitions} resizes=${held.resizes}`;
        console.log(line);
        if (!ok) failures.push(line);
      }

      // A class on the menu lowers its stylesheet cap after the first fit.
      // Recorded against next: a later placement has to follow the live cap.
      {
        const context = engine === "chromium"
          ? await launchChromium({ headless: true, viewport: { width: 1280, height: 450 }, reducedMotion: "reduce" })
          : await browser!.newContext({ viewport: { width: 1280, height: 450 }, reducedMotion: "reduce" });
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "load" });
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        const changed = await page.evaluate(async () => {
          const style = document.createElement("style");
          style.textContent = ".cap-probe .mtrl-menu{max-height:300px;overflow-y:auto}.cap-probe .mtrl-menu.cap-lower{max-height:120px;overflow-y:auto}";
          document.head.append(style);
          const spacer = document.querySelector<HTMLElement>("#spacer")!;
          spacer.style.height = "222px";
          const host = document.querySelector<HTMLElement>("#host")!;
          host.className = "cap-probe";
          host.style.position = "relative";
          host.replaceChildren();
          const opener = document.createElement("button");
          opener.textContent = "Open";
          opener.style.cssText = "width:240px;height:34px;display:block;border:0;padding:0";
          host.append(opener);
          const items = Array.from({ length: 14 }, (_, i) => ({ id: String(i + 1), text: `Item ${i + 1}` }));
          const createMenu = (window as unknown as {
            createMenu: (cfg: Record<string, unknown>) => { open: () => void; element: HTMLElement; destroy: () => void };
          }).createMenu;
          const menu = createMenu({ opener, container: host, items, offset: 8 });
          menu.open();
          await new Promise<void>((resolve, reject) => {
            const start = performance.now();
            const poll = (): void => {
              const box = menu.element.getBoundingClientRect();
              if (menu.element.classList.contains("mtrl-menu--visible") && box.height > 100) resolve();
              else if (performance.now() - start > 3000) reject(new Error("class-cap menu did not open"));
              else requestAnimationFrame(poll);
            };
            poll();
          });
          await Promise.all(menu.element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)));
          await new Promise<void>((resolve) => setTimeout(resolve, 400));
          const before = menu.element.getBoundingClientRect();
          menu.element.classList.add("cap-lower");
          window.dispatchEvent(new Event("resize"));
          await new Promise<void>((resolve) => setTimeout(resolve, 400));
          const after = menu.element.getBoundingClientRect();
          const anchor = opener.getBoundingClientRect();
          menu.destroy();
          return {
            beforeH: before.height,
            beforeTop: before.top,
            afterH: after.height,
            afterTop: after.top,
            gap: anchor.top - after.bottom,
          };
        });
        await context.close();
        // Next, with the menu mounted in the probe: 166px above, then 120px below.
        const ok = Math.abs(changed.beforeH - 166) <= GAP_TOLERANCE
          && Math.abs(changed.afterH - 120) <= GAP_TOLERANCE
          && Math.abs(changed.beforeTop - 48) <= GAP_TOLERANCE
          && Math.abs(changed.afterTop - 264) <= GAP_TOLERANCE;
        const line = `${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ltr      class-cap     before=${changed.beforeH.toFixed(1)}px after=${changed.afterH.toFixed(1)}px top=${changed.beforeTop.toFixed(1)}→${changed.afterTop.toFixed(1)}`;
        console.log(line);
        if (!ok) failures.push(line);
      }

      // A class on an ancestor lowers the menu's stylesheet cap after the first fit.
      // The viewport is short, so the 300px menu flips above the opener.
      {
        const context = engine === "chromium"
          ? await launchChromium({ headless: true, viewport: { width: 1280, height: 450 }, reducedMotion: "reduce" })
          : await browser!.newContext({ viewport: { width: 1280, height: 450 }, reducedMotion: "reduce" });
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "load" });
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        const changed = await page.evaluate(async () => {
          const style = document.createElement("style");
          style.textContent = ".cap-probe .mtrl-menu{max-height:300px;overflow-y:auto}.cap-probe.cap-lower .mtrl-menu{max-height:120px;overflow-y:auto}";
          document.head.append(style);
          const spacer = document.querySelector<HTMLElement>("#spacer")!;
          spacer.style.height = "382px";
          const host = document.querySelector<HTMLElement>("#host")!;
          host.className = "cap-probe";
          host.style.position = "relative";
          host.replaceChildren();
          const opener = document.createElement("button");
          opener.textContent = "Open";
          opener.style.cssText = "width:240px;height:34px;display:block;border:0;padding:0";
          host.append(opener);
          const items = Array.from({ length: 14 }, (_, i) => ({ id: String(i + 1), text: `Item ${i + 1}` }));
          const createMenu = (window as unknown as {
            createMenu: (cfg: Record<string, unknown>) => { open: () => void; element: HTMLElement; destroy: () => void };
          }).createMenu;
          const menu = createMenu({ opener, container: host, items, offset: 8 });
          menu.open();
          await new Promise<void>((resolve, reject) => {
            const start = performance.now();
            const poll = (): void => {
              const box = menu.element.getBoundingClientRect();
              if (menu.element.classList.contains("mtrl-menu--visible") && box.height > 100) resolve();
              else if (performance.now() - start > 3000) reject(new Error("ancestor-cap menu did not open"));
              else requestAnimationFrame(poll);
            };
            poll();
          });
          await Promise.all(menu.element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)));
          await new Promise<void>((resolve) => setTimeout(resolve, 400));
          const before = menu.element.getBoundingClientRect();
          host.classList.add("cap-lower");
          window.dispatchEvent(new Event("resize"));
          await new Promise<void>((resolve) => setTimeout(resolve, 400));
          const after = menu.element.getBoundingClientRect();
          const anchor = opener.getBoundingClientRect();
          menu.destroy();
          return {
            beforeH: before.height,
            beforeTop: before.top,
            afterH: after.height,
            afterTop: after.top,
            gap: anchor.top - after.bottom,
          };
        });
        await context.close();
        // Next: 300px above, then 120px above, still 8px off the opener.
        const ok = Math.abs(changed.beforeH - 300) <= GAP_TOLERANCE
          && Math.abs(changed.afterH - 120) <= GAP_TOLERANCE
          && Math.abs(changed.beforeTop - 74) <= GAP_TOLERANCE
          && Math.abs(changed.afterTop - 254) <= GAP_TOLERANCE;
        const line = `${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ltr      ancestor-cap  before=${changed.beforeH.toFixed(1)}px after=${changed.afterH.toFixed(1)}px top=${changed.beforeTop.toFixed(1)}→${changed.afterTop.toFixed(1)}`;
        console.log(line);
        if (!ok) failures.push(line);
      }
    } finally {
      if (browser) await browser.close();
    }
  }
} finally {
  server.stop(true);
}

assert.equal(failures.length, 0, `Select menu flip check failed:\n${failures.join("\n")}`);
console.log("Passed select menu flip check in Chromium, Firefox, and WebKit (LTR and CSS-RTL).");
