#!/usr/bin/env bun
// scripts/check-dialog-small-viewport.ts
/**
 * A dialog taller than its window scrolls its content with the headline in
 * view, and a dialog that fits keeps the bottom-sheet placement.
 *
 * M3 dialogs, "Behavior": a dialog appears as a sheet on compact windows
 * (https://m3.material.io/components/dialogs/guidelines, read 2026-11-02).
 * Below the sm breakpoint the overlay aligns dialogs to its bottom edge. A
 * dialog taller than the window overflowed the overlay's start edge, where
 * `overflow: auto` cannot scroll: at 360×600 a basic dialog with long content
 * measured 992 px tall with its top at -424 and its headline at -400, and the
 * overlay's scrollHeight equalled its clientHeight (600), so nothing could
 * bring the headline back. The dialog is capped at the overlay's box now, its
 * header and actions stay put and its content scrolls between them; a dialog
 * that fits is still bottom-aligned.
 *
 * The check opens a basic dialog with long and with short content at 360×600
 * and 412×700, in both directions, and asserts:
 *
 * 1. the headline's top is inside the window at or below the dialog's top;
 * 2. the dialog's box is inside the window (top >= 0, bottom <= height);
 * 3. long content scrolls inside the dialog: the content's scrollHeight is
 *    greater than its clientHeight, and scrolling it to the end moves it;
 * 4. short content does not scroll and the dialog sits on the window's bottom
 *    edge (the sheet placement), not in the middle.
 *
 * A full-screen dialog fills compact windows and uses OnSurface for its close icon.
 *
 *   bun run scripts/check-dialog-small-viewport.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import * as sass from "sass";
import { chromium, webkit, type Browser, type Page } from "playwright";

import type { DialogComponent, DialogConfig } from "../src/components/dialog/types";
import { settle } from "./browser-settle";
import { directionArmsPrelude, sassOptions } from "./build-styles";

const entry = resolve("scripts/dialog-small-viewport-entry.ts");
const bundle = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", minify: true });
assert(bundle.success, String(bundle.logs));
const js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
const css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;
const dialogCss = sass.compileString(`@use "components/dialog";`, { loadPaths: ["src/styles"], style: "expanded", logger: sass.Logger.silent }).css;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/dialog.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
    return new Response(
      `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;font-family:sans-serif}</style></head>
<body><script>window.__dialogCss = ${JSON.stringify(dialogCss)};</script>
<script type="module">import "/dialog.js";</script></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

const LONG = Array.from({ length: 12 }, (_, index) => `<p>Paragraph ${index + 1}: a long body that has to scroll inside the dialog when the window is short.</p>`).join("");

type Measured = {
  viewport: { width: number; height: number };
  dialog: { left: number; top: number; right: number; bottom: number; height: number };
  closeColor: string | undefined;
  surfaceColor: string;
  titleTop: number;
  content: { scrollHeight: number; clientHeight: number; scrollTop: number; scrolledTop: number };
  padding: number;
  margin: number;
};

type DialogFixture = Window & {
  createDialog(config: DialogConfig): DialogComponent;
  defineDialog?: () => string;
  registerStyles?: (styles: Record<string, string>) => void;
  measuredDialog?: DialogComponent;
};

const ICON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/></svg>';

/** The basic dialog hero icon: 24dp secondary, centered above the headline with a 16dp gap. */
const checkDialogIcon = async (browser: Browser, engine: string) => {
  const rows: string[] = [];
  const failures: string[] = [];
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  try {
    await page.goto(`http://127.0.0.1:${server.port}`);
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
    await page.evaluate(() => {
      const fixture = window as unknown as DialogFixture & { __dialogCss: string };
      fixture.registerStyles!({ dialog: fixture.__dialogCss });
      if (!customElements.get("m-dialog")) fixture.defineDialog!();
    });
    const measure = async (mount: "factory" | "element", withIcon: boolean) => page.evaluate(async ({ mount, withIcon, icon }) => {
      const fixture = window as unknown as DialogFixture;
      document.body.replaceChildren();
      let root: ParentNode = document;
      let host: (HTMLElement & { show: () => void }) | null = null;
      if (mount === "factory") {
        const dialog = fixture.createDialog({
          title: "Delete file?", content: "This action cannot be undone.", animationDuration: 0,
          ...(withIcon ? { icon } : {}),
        });
        fixture.measuredDialog = dialog;
        dialog.open();
      } else {
        host = document.createElement("m-dialog") as HTMLElement & { show: () => void };
        host.setAttribute("headline", "Delete file?");
        host.innerHTML = `${withIcon ? icon.replace("<svg ", '<svg slot="icon" ') : ""}This action cannot be undone.`;
        document.body.append(host);
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        host.show();
        root = host.shadowRoot!;
      }
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      await new Promise<void>(resolve => setTimeout(resolve, 600));
      const el = root.querySelector(".mtrl-dialog") as HTMLElement | null;
      const iconEl = el?.querySelector<HTMLElement>(".mtrl-dialog__icon") ?? null;
      const svg = iconEl?.querySelector("svg") ?? host?.querySelector('svg[slot="icon"]') ?? null;
      const circle = svg?.querySelector("circle") ?? null;
      const title = el?.querySelector<HTMLElement>(".mtrl-dialog__header-title") ?? null;
      const content = el?.querySelector<HTMLElement>(".mtrl-dialog__content") ?? null;
      const probe = document.createElement("span");
      probe.style.color = "var(--mtrl-sys-color-secondary)";
      document.body.append(probe);
      const secondary = getComputedStyle(probe).color;
      probe.remove();
      const rect = (node: Element | null) => node ? node.getBoundingClientRect() : null;
      const iconRect = rect(iconEl);
      const svgRect = rect(svg);
      const titleRect = rect(title);
      const dialogRect = rect(el);
      const result = {
        withIconClass: !!el?.classList.contains("mtrl-dialog--with-icon"),
        icon: iconRect ? [Math.round(iconRect.width), Math.round(iconRect.height)] : null,
        svg: svgRect ? [Math.round(svgRect.width), Math.round(svgRect.height)] : null,
        iconDisplay: iconEl ? getComputedStyle(iconEl).display : null,
        color: iconEl ? getComputedStyle(iconEl).color : null,
        circleFill: circle ? getComputedStyle(circle).fill : null,
        secondary,
        titleAlign: title ? getComputedStyle(title).textAlign : null,
        contentAlign: content ? getComputedStyle(content).textAlign : null,
        gap: iconRect && titleRect ? Math.round(titleRect.top - iconRect.bottom) : null,
        centerDelta: iconRect && dialogRect
          ? Math.round(Math.abs((iconRect.left + iconRect.right) / 2 - (dialogRect.left + dialogRect.right) / 2) * 10) / 10
          : null,
      };
      if (mount === "factory") fixture.measuredDialog?.destroy();
      else {
        host?.remove();
      }
      document.body.replaceChildren();
      return result;
    }, { mount, withIcon, icon: ICON_SVG });
    for (const mount of ["factory", "element"] as const) {
      const row = await measure(mount, true);
      const label = `${engine} ${mount} dialog with icon`;
      if (!row.withIconClass) failures.push(`${label}: dialog carries mtrl-dialog--with-icon`);
      if (row.icon?.[0] !== 24 || row.icon?.[1] !== 24) failures.push(`${label}: icon box ${row.icon?.join("x") ?? "missing"}, expected 24x24`);
      if (row.svg?.[0] !== 24 || row.svg?.[1] !== 24) failures.push(`${label}: assigned SVG ${row.svg?.join("x") ?? "missing"}, expected 24x24`);
      if (row.color !== row.secondary) failures.push(`${label}: icon colour ${row.color}, expected secondary ${row.secondary}`);
      if (row.circleFill !== row.secondary) failures.push(`${label}: painted circle fill ${row.circleFill}, expected secondary ${row.secondary}`);
      if (row.titleAlign !== "center" || row.contentAlign !== "center") failures.push(`${label}: alignment title=${row.titleAlign} content=${row.contentAlign}, expected center`);
      if (row.gap !== 16) failures.push(`${label}: icon to title gap ${row.gap}, expected 16`);
      if (row.centerDelta === null || row.centerDelta > 0.5) failures.push(`${label}: icon centre off by ${row.centerDelta}px`);
      rows.push(`${label}: box ${row.icon?.join("x")} svg ${row.svg?.join("x")} colour ${row.color} gap ${row.gap} centre ${row.centerDelta} align ${row.titleAlign}/${row.contentAlign}`);
      const plain = await measure(mount, false);
      const plainLabel = `${engine} ${mount} dialog without icon`;
      if (plain.withIconClass) failures.push(`${plainLabel}: no --with-icon class`);
      if (plain.iconDisplay && plain.iconDisplay !== "none") failures.push(`${plainLabel}: icon wrapper ${plain.iconDisplay}, expected hidden`);
      if (plain.titleAlign !== "start" || plain.contentAlign !== "start") failures.push(`${plainLabel}: alignment title=${plain.titleAlign} content=${plain.contentAlign}, expected start`);
      rows.push(`${plainLabel}: class ${plain.withIconClass} icon ${plain.iconDisplay} align ${plain.titleAlign}/${plain.contentAlign}`);
    }
    const sync = await page.evaluate(async (icon) => {
      const fixture = window as unknown as DialogFixture;
      document.body.replaceChildren();
      const read = (dialog: DialogComponent) => {
        const iconEl = dialog.element.querySelector<HTMLElement>(".mtrl-dialog__icon");
        const title = dialog.element.querySelector<HTMLElement>(".mtrl-dialog__header-title");
        return {
          withIcon: dialog.element.classList.contains("mtrl-dialog--with-icon"),
          iconPresent: !!iconEl,
          titleAlign: title ? getComputedStyle(title).textAlign : null,
        };
      };
      const first = fixture.createDialog({ title: "Delete file?", content: "Body", icon, animationDuration: 0 });
      first.open();
      await new Promise(resolve => setTimeout(resolve, 100));
      const createdBasic = read(first);
      first.setSize("fullscreen");
      await new Promise(resolve => setTimeout(resolve, 100));
      const toFullscreen = read(first);
      first.setSize("medium");
      await new Promise(resolve => setTimeout(resolve, 100));
      const backToMedium = read(first);
      first.destroy();
      document.body.replaceChildren();
      const second = fixture.createDialog({ size: "fullscreen", title: "Delete file?", content: "Body", icon, animationDuration: 0 });
      second.open();
      await new Promise(resolve => setTimeout(resolve, 100));
      const createdFullscreen = read(second);
      second.setSize("medium");
      await new Promise(resolve => setTimeout(resolve, 100));
      const toMedium = read(second);
      second.destroy();
      document.body.replaceChildren();
      return { createdBasic, toFullscreen, backToMedium, createdFullscreen, toMedium };
    }, ICON_SVG);
    const syncLabel = `${engine} factory dialog setSize icon sync`;
    if (!sync.createdBasic.withIcon || !sync.createdBasic.iconPresent || sync.createdBasic.titleAlign !== "center") {
      failures.push(`${syncLabel}: basic creation ${JSON.stringify(sync.createdBasic)}`);
    }
    if (sync.toFullscreen.withIcon || sync.toFullscreen.iconPresent || sync.toFullscreen.titleAlign !== "start") {
      failures.push(`${syncLabel}: medium to fullscreen ${JSON.stringify(sync.toFullscreen)}`);
    }
    if (!sync.backToMedium.withIcon || !sync.backToMedium.iconPresent || sync.backToMedium.titleAlign !== "center") {
      failures.push(`${syncLabel}: fullscreen back to medium ${JSON.stringify(sync.backToMedium)}`);
    }
    if (sync.createdFullscreen.withIcon || sync.createdFullscreen.iconPresent || sync.createdFullscreen.titleAlign !== "start") {
      failures.push(`${syncLabel}: fullscreen creation ${JSON.stringify(sync.createdFullscreen)}`);
    }
    if (!sync.toMedium.withIcon || !sync.toMedium.iconPresent || sync.toMedium.titleAlign !== "center") {
      failures.push(`${syncLabel}: fullscreen to medium ${JSON.stringify(sync.toMedium)}`);
    }
    rows.push(`${syncLabel}: ${JSON.stringify(sync)}`);
  } finally {
    await page.close();
  }
  return { rows, failures };
};

const openDialog = async (
  page: Page,
  config: { dir: "ltr" | "rtl"; long: boolean; fullscreen?: boolean; topLayer?: boolean },
): Promise<Measured> => {
  try {
    await page.evaluate(({ dir, long, content, fullscreen, topLayer }) => {
      document.documentElement.dir = dir;
      const fixture = window as unknown as DialogFixture;
      const dialog = fixture.createDialog({
        title: "Headline",
        content: long ? content : "<p>Short body.</p>",
        ...(fullscreen ? { size: "fullscreen" } : {}),
        ...(topLayer ? { layer: "top" } : {}),
      });
      fixture.measuredDialog = dialog;
      document.body.append(dialog.element);
      dialog.open();
    }, { ...config, content: LONG });

    // The visible class is applied after open(). Settle the overlay and its
    // contents, or the visible surface itself for a native top-layer dialog.
    await page.locator(".mtrl-dialog--visible").waitFor();
    await settle(page, { target: ".mtrl-dialog__overlay, .mtrl-dialog--visible" });

    return await page.evaluate(() => {
      const root = (window as unknown as DialogFixture).measuredDialog!.element;
      const surface = root.matches(".mtrl-dialog") ? root : root.querySelector<HTMLElement>(".mtrl-dialog")!;
      const title = surface.querySelector<HTMLElement>(".mtrl-dialog__header-title")
        ?? surface.querySelector<HTMLElement>(".mtrl-dialog__header")!;
      const content = surface.querySelector<HTMLElement>(".mtrl-dialog__content")!;
      const overlay = surface.closest<HTMLElement>(".mtrl-dialog__overlay");
      const rect = surface.getBoundingClientRect();
      const close = surface.querySelector(".mtrl-dialog__header-close svg");
      const scrollTop = content.scrollTop;
      content.scrollTop = 9_999;
      const scrolledTop = content.scrollTop;
      content.scrollTop = scrollTop;
      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        dialog: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, height: rect.height },
        closeColor: close ? getComputedStyle(close).color : undefined,
        surfaceColor: getComputedStyle(surface).color,
        titleTop: title.getBoundingClientRect().top,
        content: { scrollHeight: content.scrollHeight, clientHeight: content.clientHeight, scrollTop, scrolledTop },
        padding: overlay ? parseFloat(getComputedStyle(overlay).paddingBottom) : 0,
        margin: parseFloat(getComputedStyle(surface).marginBottom),
      };
    });
  } finally {
    await page.evaluate(() => {
      const fixture = window as unknown as DialogFixture;
      fixture.measuredDialog?.destroy();
      delete fixture.measuredDialog;
    });
  }
};

const run = async (browser: Browser, engine: string) => {
  const rows: string[] = [];
  const failures: string[] = [];
  for (const [width, height] of [[360, 600], [412, 700]] as const) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(`http://127.0.0.1:${server.port}`);
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
    for (const dir of ["ltr", "rtl"] as const) {
      for (const long of [true, false]) {
        const label = `${engine} ${width}x${height} ${dir} ${long ? "long" : "short"}`;
        const measured = await openDialog(page, { dir, long });
        // 1. The headline is in the window, at or below the dialog's top.
        if (!(measured.titleTop >= 0 && measured.titleTop <= measured.viewport.height)) {
          failures.push(`${label}: the headline is in the window (top ${measured.titleTop.toFixed(1)})`);
        }
        // 2. The dialog's box is in the window.
        if (!(measured.dialog.top >= -0.5 && measured.dialog.bottom <= measured.viewport.height + 0.5)) {
          failures.push(`${label}: the dialog is inside the window (top ${measured.dialog.top.toFixed(1)}, bottom ${measured.dialog.bottom.toFixed(1)})`);
        }
        const gap = measured.viewport.height - measured.dialog.bottom;
        if (long) {
          // 3. Long content scrolls inside the dialog and reaches its end.
          if (!(measured.content.scrollHeight > measured.content.clientHeight + 1)) {
            failures.push(`${label}: the content scrolls (scrollHeight ${measured.content.scrollHeight}, clientHeight ${measured.content.clientHeight})`);
          }
          if (!(measured.content.scrolledTop > 0)) {
            failures.push(`${label}: scrolling the content moves it (scrollTop stays ${measured.content.scrolledTop})`);
          }
        } else {
          // 4. Short content does not scroll and sits on the bottom edge.
          if (measured.content.scrollHeight > measured.content.clientHeight + 1) {
            failures.push(`${label}: short content does not scroll`);
          }
          // The sheet placement: the dialog's own margin sits on the
          // overlay's padding, so its box ends that far above the window.
          const expected = measured.padding + measured.margin;
          if (!(Math.abs(gap - expected) <= 1)) {
            failures.push(`${label}: the short dialog sits on the bottom edge (gap ${gap.toFixed(1)} px, padding + margin ${expected})`);
          }
        }
        rows.push(`${label} gap ${gap.toFixed(1)} px, title ${measured.titleTop.toFixed(0)} dialog ${measured.dialog.top.toFixed(0)}..${measured.dialog.bottom.toFixed(0)} content ${measured.content.clientHeight}/${measured.content.scrollHeight}`);
      }
    }
    await page.close();
  }
  const fullscreenCases = [
    { width: 240, topLayer: false, inset: 0 },
    { width: 360, topLayer: false, inset: 0 },
    { width: 599, topLayer: false, inset: 0 },
    { width: 600, topLayer: false, inset: 24 },
    { width: 900, topLayer: false, inset: 24 },
    { width: 900, topLayer: true, inset: 0 },
  ];
  for (const { width, topLayer, inset } of fullscreenCases) {
    const page = await browser.newPage({ viewport: { width, height: 600 } });
    try {
      await page.goto(`http://127.0.0.1:${server.port}`);
      await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
      const { viewport, dialog, closeColor, surfaceColor } = await openDialog(page, { dir: "ltr", long: false, fullscreen: true, topLayer });
      const label = `${engine} ${width}px ${topLayer ? "top layer" : "overlay"} full-screen dialog`;
      const bounds = `${dialog.left},${dialog.top}–${dialog.right},${dialog.bottom}`;
      const expected = [inset, inset, viewport.width - inset, viewport.height - inset];
      const actual = [dialog.left, dialog.top, dialog.right, dialog.bottom];
      if (actual.some((edge, i) => Math.abs(edge - expected[i]!) > 0.5)) {
        failures.push(`${label}: expected bounds ${expected.join(", ")}, measured ${bounds}`);
      }
      if (closeColor !== surfaceColor) {
        failures.push(`${label}: close icon colour is ${surfaceColor}, measured ${closeColor}`);
      }
      rows.push(`${label}: bounds ${bounds}, close icon ${closeColor}`);
    } finally {
      await page.close();
    }
  }
  const icon = await checkDialogIcon(browser, engine);
  rows.push(...icon.rows);
  failures.push(...icon.failures);
  return { rows, failures };
};

const results = [];
const chromiumBrowser = await chromium.launch({ headless: true });
try { results.push(await run(chromiumBrowser, "chromium")); } finally { await chromiumBrowser.close(); }
let webkitBrowser: Browser | null = null;
try {
  webkitBrowser = await webkit.launch({ headless: true });
} catch (error) {
  if (process.env.CI) throw error;
  console.log("dialog small viewport: WebKit not installed here, skipped");
}
if (webkitBrowser) {
  try { results.push(await run(webkitBrowser, "webkit")); } finally { await webkitBrowser.close(); }
}
server.stop(true);
for (const result of results) for (const row of result.rows) console.log(row);
assert.deepEqual(results.flatMap(result => result.failures), [], "Dialog viewport geometry and close icon colour");
console.log("Dialog small viewport and full-screen checks passed.");
