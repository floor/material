#!/usr/bin/env bun
/**
 * WebKit + Chromium (mobile touch emulation) touch-control & selection check.
 *
 * Verifies the shared @mixin touch-control rule across every interactive control:
 *  - `-webkit-user-select: none`, `user-select: none`, `-webkit-touch-callout: none`
 *  - `-webkit-tap-highlight-color: transparent`
 *  - `touch-action: manipulation` (or the component's own gesture touch-action on
 *    slider, bottom sheet, scaffold, scroll field, and time picker dial)
 *  - Button and Extended FAB (factory + custom element, standalone and nested
 *    inside `<a>` and `.mtrl-card--link`) reject drag selection
 *  - Dynamic discovery sweep verifies every interactive control (`button`,
 *    `[role=button|tab|radio|checkbox|switch|menuitem|option|slider]`, excluding
 *    `a[href]`) in light DOM and shadow roots
 *  - Selectable content (expressive text field, link cards, timepicker text input,
 *    static cards/list/dialog/snackbar) never sets `-webkit-user-select: none` or
 *    `user-select: none`.
 *
 *   bun run scripts/check-touch-selection.ts
 */
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { chromium, devices, webkit } from "playwright";

const root = resolve(import.meta.dir, "..");
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const controlStylesheets = [
  "dist/styles/bottom-sheet.css",
  "dist/styles/button.css",
  "dist/styles/card.css",
  "dist/styles/carousel.css",
  "dist/styles/checkbox.css",
  "dist/styles/chips.css",
  "dist/styles/dialog.css",
  "dist/styles/drawer.css",
  "dist/styles/extended-fab.css",
  "dist/styles/fab.css",
  "dist/styles/icon-button.css",
  "dist/styles/list.css",
  "dist/styles/listbox.css",
  "dist/styles/menu.css",
  "dist/styles/navigation-bar.css",
  "dist/styles/navigation-rail.css",
  "dist/styles/radios.css",
  "dist/styles/scaffold.css",
  "dist/styles/scroll-field.css",
  "dist/styles/segmented-button.css",
  "dist/styles/slider.css",
  "dist/styles/switch.css",
  "dist/styles/tabs.css",
  "dist/styles/timepicker.css",
  "dist/elements/css/button.css",
  "dist/elements/css/extended-fab.css",
];

const pageHtml = `<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css">
<link rel="stylesheet" href="/dist/styles/segmented-button.css">
<link rel="stylesheet" href="/dist/styles/listbox.css">
<link rel="stylesheet" href="/dist/styles/scaffold.css">
<link rel="stylesheet" href="/dist/styles/scroll-field.css">
<link rel="stylesheet" href="/dist/styles/timepicker.css">
<style>body{margin:24px;display:flex;flex-direction:column;gap:16px;align-items:flex-start}</style>
</head><body>
<div id="host"></div>
<div id="controls">
  <button class="mtrl-fab" data-ctrl="fab">F</button>
  <button class="mtrl-icon-button" data-ctrl="icon-button">I</button>
  <div class="mtrl-chip" role="button" data-ctrl="chip"><span class="mtrl-chip__label">Chip</span></div>
  <div class="mtrl-segmented-button"><button class="mtrl-segmented-button__segment" data-ctrl="segmented-button">Seg</button></div>
  <button class="mtrl-button mtrl-tab" role="tab" data-ctrl="tab">Tab</button>
  <div class="mtrl-switch" role="switch" data-ctrl="switch">Switch</div>
  <div class="mtrl-checkbox" role="checkbox" data-ctrl="checkbox">Check</div>
  <div class="mtrl-radios"><div class="mtrl-radios__item" role="radio" data-ctrl="radio">Radio</div></div>
  <div class="mtrl-menu">
    <button class="mtrl-menu__opener mtrl-menu__opener--icon-button" data-ctrl="menu-opener">O</button>
    <div class="mtrl-menu__section-label" data-non-control="menu-section-label">Section</div>
    <div class="mtrl-menu__item" role="menuitem" data-ctrl="menu-item">Menu</div>
  </div>
  <div class="mtrl-list">
    <div class="mtrl-list__item" data-content="list-static">Static row</div>
    <div class="mtrl-list__item"><button class="mtrl-list__action" data-ctrl="list-action">Action</button></div>
    <div class="mtrl-list__item" role="option" data-ctrl="list-option">Option</div>
  </div>
  <div class="mtrl-listbox"><div class="mtrl-listbox__option" role="option" data-ctrl="listbox-option">Listbox</div></div>
  <nav class="mtrl-navigation-bar"><button class="mtrl-navigation-bar__item" data-ctrl="nav-bar-item">Nav</button></nav>
  <nav class="mtrl-navigation-rail"><button class="mtrl-navigation-rail__item" data-ctrl="nav-rail-item">Rail</button></nav>
  <aside class="mtrl-drawer">
    <a class="mtrl-drawer__item" data-ctrl="drawer-item">Drawer</a>
    <button class="mtrl-drawer__item-toggle" data-ctrl="drawer-toggle">Toggle</button>
  </aside>
  <div class="mtrl-carousel"><div class="mtrl-carousel__item" data-ctrl="carousel-item">Slide</div></div>
  <div class="mtrl-card mtrl-card--interactive" data-ctrl="card-interactive"><div class="mtrl-card__content">Interactive</div></div>
  <div class="mtrl-card"><div class="mtrl-card__content" data-content="card-static">Static card text</div></div>
  <div class="mtrl-dialog">
    <button class="mtrl-dialog__header-close" data-ctrl="dialog-close">X</button>
    <div class="mtrl-dialog__content" data-content="dialog-content">Dialog body text</div>
  </div>
  <div class="mtrl-snackbar"><div class="mtrl-snackbar__text" data-content="snackbar-text">Snackbar message</div></div>
  <div class="mtrl-slider" role="slider" data-ctrl="slider" data-touch-action="none"></div>
  <div class="mtrl-bottom-sheet"><button class="mtrl-bottom-sheet__handle" data-ctrl="bottom-sheet-handle" data-touch-action="none"></button></div>
  <div class="mtrl-scaffold"><div class="mtrl-scaffold__handle" data-ctrl="scaffold-handle" data-touch-action="none"></div></div>
  <div class="mtrl-scroll-field"><div class="mtrl-scroll-field__container" data-ctrl="scroll-field" data-touch-action="pan-x pinch-zoom"></div></div>
  <div class="mtrl-time-picker">
    <button class="mtrl-time-picker__hours" role="radio" data-ctrl="timepicker-hours">12</button>
    <input type="text" class="mtrl-time-picker__hours" value="12" data-content="timepicker-text-input">
    <div class="mtrl-time-picker__period-am" role="radio" data-ctrl="timepicker-period-am">AM</div>
    <div class="mtrl-time-picker__dial-face" data-ctrl="timepicker-dial" data-touch-action="none"></div>
  </div>
</div>
<script type="module">
  import { createExtendedFab } from "/dist/components/extended-fab/index.js";
  import { createButton } from "/dist/components/button/index.js";
  import { createCard } from "/dist/components/card/index.js";
  import { createTextField } from "/dist/components/text-field/index.js";
  import { defineExtendedFab } from "/dist/elements/extended-fab.js";
  import { defineButton } from "/dist/elements/button.js";
  import { defineCard } from "/dist/elements/card.js";
  import { defineTextField } from "/dist/elements/text-field.js";
  import "/dist/elements/css/extended-fab.js";
  import "/dist/elements/css/button.js";
  import "/dist/elements/css/card.js";
  import "/dist/elements/css/text-field.js";
  window.__m = {
    createExtendedFab, createButton, createCard, createTextField,
    defineExtendedFab, defineButton, defineCard, defineTextField,
  };
</script></body></html>`;

const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    if (path === "/favicon.ico") return new Response("", { status: 204 });
    if (path === "/harness.html") return new Response(pageHtml, { headers: { "content-type": mime[".html"]! } });
    const file = Bun.file(join(root, path));
    if (!(await file.exists())) return new Response("Not found", { status: 404 });
    const ext = path.slice(path.lastIndexOf("."));
    return new Response(file, { headers: { "content-type": mime[ext] ?? "application/octet-stream" } });
  },
});

const baseUrl = `http://127.0.0.1:${server.port}`;
const failures: string[] = [];
const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
};

// Verify compiled CSS carries -webkit-user-select:none, -webkit-touch-callout:none,
// and -webkit-tap-highlight-color:transparent (desktop WebKit/Chromium do not expose
// iOS-only -webkit-touch-callout via getComputedStyle).
for (const cssFile of controlStylesheets) {
  const css = await Bun.file(join(root, cssFile)).text();
  check(
    css.includes("-webkit-user-select:none") || css.includes("-webkit-user-select: none"),
    `${cssFile}: missing -webkit-user-select: none`,
  );
  check(
    css.includes("-webkit-touch-callout:none") || css.includes("-webkit-touch-callout: none"),
    `${cssFile}: missing -webkit-touch-callout: none`,
  );
  check(
    /-webkit-tap-highlight-color:\s*(transparent|#0000|rgba\(0,\s*0,\s*0,\s*0\))/.test(css),
    `${cssFile}: missing -webkit-tap-highlight-color: transparent`,
  );
}

const iphone = devices["iPhone 15"];
const engines = [
  { name: "webkit", launch: () => webkit.launch() },
  { name: "chromium", launch: () => chromium.launch() },
] as const;

try {
  for (const eng of engines) {
    const browser = await eng.launch();
    try {
      const context = await browser.newContext({
        viewport: iphone.viewport,
        userAgent: iphone.userAgent,
        deviceScaleFactor: iphone.deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
      });
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}/harness.html`, { waitUntil: "networkidle" });
        await page.evaluate(() => {
          const m = (window as unknown as {
            __m: {
              createExtendedFab: (c: Record<string, unknown>) => { element: HTMLElement };
              createButton: (c: Record<string, unknown>) => { element: HTMLElement };
              createCard: (c: Record<string, unknown>) => { element: HTMLElement };
              createTextField: (c: Record<string, unknown>) => { element: HTMLElement };
              defineExtendedFab: () => void;
              defineButton: () => void;
              defineCard: () => void;
              defineTextField: () => void;
            };
          }).__m;
          m.defineExtendedFab();
          m.defineButton();
          m.defineCard();
          m.defineTextField();
          const host = document.getElementById("host")!;

          const facEfab = m.createExtendedFab({ text: "Compose" });
          facEfab.element.id = "fac-efab";
          host.append(facEfab.element);

          const elEfab = document.createElement("m-extended-fab");
          elEfab.id = "el-efab";
          elEfab.setAttribute("text", "Compose");
          host.append(elEfab);

          const facBtn = m.createButton({ text: "Save" });
          facBtn.element.id = "fac-btn";
          host.append(facBtn.element);

          const elBtn = document.createElement("m-button");
          elBtn.id = "el-btn";
          elBtn.textContent = "Save";
          host.append(elBtn);

          const facCardLink = m.createCard({ href: "#dest", content: "Link card text" });
          facCardLink.element.id = "fac-card-link";
          host.append(facCardLink.element);

          const facField = m.createTextField({ label: "Name", value: "Editable text" });
          facField.element.id = "fac-field";
          host.append(facField.element);

          // Gallery-card setting: Extended FAB ("New task") inside an <a> and inside a link card.
          const linkWrapFac = document.createElement("a");
          linkWrapFac.href = "#extended-fab";
          const facEfabInLink = m.createExtendedFab({ text: "New task" });
          facEfabInLink.element.id = "fac-efab-in-link";
          linkWrapFac.append(facEfabInLink.element);
          host.append(linkWrapFac);

          const linkWrapEl = document.createElement("a");
          linkWrapEl.href = "#extended-fab";
          const elEfabInLink = document.createElement("m-extended-fab");
          elEfabInLink.id = "el-efab-in-link";
          elEfabInLink.setAttribute("text", "New task");
          linkWrapEl.append(elEfabInLink);
          host.append(linkWrapEl);

          const cardWrapFac = m.createCard({ href: "#extended-fab" });
          const facEfabInCard = m.createExtendedFab({ text: "New task" });
          facEfabInCard.element.id = "fac-efab-in-card-link";
          cardWrapFac.element.append(facEfabInCard.element);
          host.append(cardWrapFac.element);

          const cardWrapEl = m.createCard({ href: "#extended-fab" });
          const elEfabInCard = document.createElement("m-extended-fab");
          elEfabInCard.id = "el-efab-in-card-link";
          elEfabInCard.setAttribute("text", "New task");
          cardWrapEl.element.append(elEfabInCard);
          host.append(cardWrapEl.element);
        });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        // 1. Factory + Element interactive checks (Button, Extended FAB, nested in <a> and link card, Link Card, Expressive Text Field).
        const targets: Array<{ id: string; shadow: boolean; inner: string; expectControl: boolean }> = [
          { id: "fac-efab", shadow: false, inner: ".mtrl-extended-fab__text", expectControl: true },
          { id: "el-efab", shadow: true, inner: ".mtrl-extended-fab__text", expectControl: true },
          { id: "fac-efab-in-link", shadow: false, inner: ".mtrl-extended-fab__text", expectControl: true },
          { id: "el-efab-in-link", shadow: true, inner: ".mtrl-extended-fab__text", expectControl: true },
          { id: "fac-efab-in-card-link", shadow: false, inner: ".mtrl-extended-fab__text", expectControl: true },
          { id: "el-efab-in-card-link", shadow: true, inner: ".mtrl-extended-fab__text", expectControl: true },
          { id: "fac-btn", shadow: false, inner: ".mtrl-button__text", expectControl: true },
          { id: "el-btn", shadow: true, inner: ".mtrl-button__text", expectControl: true },
          { id: "fac-card-link", shadow: false, inner: ".mtrl-card__content", expectControl: false },
          { id: "fac-field", shadow: false, inner: "input", expectControl: false },
        ];

        for (const t of targets) {
          const info = await page.evaluate(({ id, shadow, inner }) => {
            const host = document.getElementById(id)!;
            const rootNode: ParentNode = shadow ? host.shadowRoot! : host;
            const ctrl = (shadow ? rootNode.firstElementChild : host) as HTMLElement;
            const node = (rootNode.querySelector(inner) ?? ctrl) as HTMLElement;
            const csNode = getComputedStyle(node);
            const csCtrl = getComputedStyle(ctrl);
            const r = node.getBoundingClientRect();
            return {
              userSelect: csNode.getPropertyValue("user-select"),
              webkitUserSelect: csNode.getPropertyValue("-webkit-user-select"),
              tapHighlight: csCtrl.getPropertyValue("-webkit-tap-highlight-color"),
              touchAction: csCtrl.getPropertyValue("touch-action"),
              rect: { x: r.x, y: r.y, w: r.width, h: r.height },
            };
          }, t);

          await page.evaluate(() => window.getSelection()?.removeAllRanges());
          await page.mouse.move(info.rect.x + 2, info.rect.y + info.rect.h / 2);
          await page.mouse.down();
          await page.mouse.move(info.rect.x + Math.max(8, info.rect.w - 2), info.rect.y + info.rect.h / 2, { steps: 6 });
          await page.mouse.up();
          const selected = await page.evaluate(() => (window.getSelection()?.toString() ?? "").trim());

          console.log(
            `${eng.name}-iphone ${t.id}: user-select=${info.userSelect} -webkit-user-select=${info.webkitUserSelect} ` +
              `tap-highlight=${info.tapHighlight} touch-action=${info.touchAction} selected=${JSON.stringify(selected)}`,
          );

          if (t.expectControl) {
            check(info.webkitUserSelect === "none", `${eng.name} ${t.id}: -webkit-user-select is ${JSON.stringify(info.webkitUserSelect)}, expected "none"`);
            check(info.tapHighlight === "rgba(0, 0, 0, 0)", `${eng.name} ${t.id}: -webkit-tap-highlight-color is ${JSON.stringify(info.tapHighlight)}, expected "rgba(0, 0, 0, 0)"`);
            check(info.touchAction === "manipulation", `${eng.name} ${t.id}: touch-action is ${JSON.stringify(info.touchAction)}, expected "manipulation"`);
            check(selected === "", `${eng.name} ${t.id}: label was selected (${JSON.stringify(selected)})`);
          } else {
            check(info.webkitUserSelect !== "none", `${eng.name} ${t.id}: -webkit-user-select must not be "none" on text fields or links`);
            check(info.userSelect !== "none", `${eng.name} ${t.id}: user-select must not be "none" on text fields or links`);
          }
        }

        // 2. Explicit matrix + automatic interactive-control discovery across light DOM and shadow roots.
        const matrix = await page.evaluate(() => {
          const ctrls = [...document.querySelectorAll<HTMLElement>("[data-ctrl]")].map((el) => {
            const cs = getComputedStyle(el);
            return {
              name: el.dataset.ctrl!,
              expectedTouchAction: el.dataset.touchAction ?? "manipulation",
              webkitUserSelect: cs.getPropertyValue("-webkit-user-select"),
              userSelect: cs.getPropertyValue("user-select"),
              tapHighlight: cs.getPropertyValue("-webkit-tap-highlight-color"),
              touchAction: cs.getPropertyValue("touch-action"),
            };
          });
          const content = [...document.querySelectorAll<HTMLElement>("[data-content]")].map((el) => {
            const cs = getComputedStyle(el);
            return {
              name: el.dataset.content!,
              webkitUserSelect: cs.getPropertyValue("-webkit-user-select"),
              userSelect: cs.getPropertyValue("user-select"),
            };
          });
          const nonControls = [...document.querySelectorAll<HTMLElement>("[data-non-control]")].map((el) => {
            const cs = getComputedStyle(el);
            return {
              name: el.dataset.nonControl!,
              touchAction: cs.getPropertyValue("touch-action"),
            };
          });

          // Discover every interactive control (excluding a[href]) across light DOM and shadow roots.
          const interactiveSelector =
            'button, [role="button"], [role="tab"], [role="radio"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="option"], [role="slider"]';
          const discovered: Array<{
            desc: string;
            webkitUserSelect: string;
            tapHighlight: string;
            touchAction: string;
          }> = [];
          const walk = (rootNode: ParentNode) => {
            for (const el of rootNode.querySelectorAll<HTMLElement>(interactiveSelector)) {
              if (el.matches("a[href]")) continue;
              const cs = getComputedStyle(el);
              discovered.push({
                desc: `${el.tagName.toLowerCase()}.${[...el.classList].join(".") || "(none)"}`,
                webkitUserSelect: cs.getPropertyValue("-webkit-user-select"),
                tapHighlight: cs.getPropertyValue("-webkit-tap-highlight-color"),
                touchAction: cs.getPropertyValue("touch-action"),
              });
            }
            for (const el of rootNode.querySelectorAll<HTMLElement>("*")) {
              if (el.shadowRoot) walk(el.shadowRoot);
            }
          };
          walk(document.body);

          return { ctrls, content, nonControls, discovered };
        });

        for (const c of matrix.ctrls) {
          check(c.webkitUserSelect === "none", `${eng.name} ${c.name}: -webkit-user-select is ${JSON.stringify(c.webkitUserSelect)}, expected "none"`);
          check(c.tapHighlight === "rgba(0, 0, 0, 0)", `${eng.name} ${c.name}: -webkit-tap-highlight-color is ${JSON.stringify(c.tapHighlight)}, expected "rgba(0, 0, 0, 0)"`);
          check(
            c.touchAction === c.expectedTouchAction,
            `${eng.name} ${c.name}: touch-action is ${JSON.stringify(c.touchAction)}, expected ${JSON.stringify(c.expectedTouchAction)}`,
          );
        }
        for (const c of matrix.content) {
          check(c.webkitUserSelect !== "none", `${eng.name} ${c.name}: selectable content must not set -webkit-user-select: none`);
          check(c.userSelect !== "none", `${eng.name} ${c.name}: selectable content must not set user-select: none`);
        }
        for (const nc of matrix.nonControls) {
          check(nc.touchAction !== "manipulation", `${eng.name} ${nc.name}: non-control must not carry touch-action: manipulation`);
        }
        for (const d of matrix.discovered) {
          check(d.webkitUserSelect === "none", `${eng.name} discovered ${d.desc}: -webkit-user-select is ${JSON.stringify(d.webkitUserSelect)}, expected "none"`);
          check(d.tapHighlight === "rgba(0, 0, 0, 0)", `${eng.name} discovered ${d.desc}: -webkit-tap-highlight-color is ${JSON.stringify(d.tapHighlight)}, expected "rgba(0, 0, 0, 0)"`);
        }

        console.log(
          `${eng.name}-iphone matrix: ${matrix.ctrls.length} controls, ${matrix.discovered.length} discovered interactive elements, ` +
            `${matrix.content.length} selectable content surfaces, ${controlStylesheets.length} compiled CSS files checked`,
        );
      } finally {
        await context.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop();
}

for (const f of failures) console.error("FAIL:", f);
assert.deepEqual(failures, [], `Touch selection check: ${failures.length} failure(s)`);
console.log("Touch selection check passed (WebKit + Chromium).");
