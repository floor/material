#!/usr/bin/env bun
/**
 * The detached side sheet option, in Chromium and WebKit, factory and element,
 * standard and modal, start and end, in LTR, dir="rtl" and CSS-inherited RTL:
 * - the container sits 16dp inside every screen edge
 *   (m3.material.io/components/side-sheets/specs, "Margins (when detached) 16dp");
 * - all four corners are CornerLarge 16dp
 *   (md.comp.sheet.side.detached.container.shape);
 * - closed, the sheet is fully outside the viewport, and a modal detached sheet
 *   keeps its focus and Escape dismissal.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
import * as sass from "sass";

const root = resolve(import.meta.dir, "..");
const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const entry = `
import { createSideSheet } from ${JSON.stringify(resolve(root, "src/components/side-sheet/index.ts"))};
import { defineSideSheet, registerStyles } from ${JSON.stringify(resolve(root, "src/elements/index.ts"))};
registerStyles({ "side-sheet": ${JSON.stringify(compile("components/side-sheet"))} });
defineSideSheet();
window.sideSheetDetached = { createSideSheet };
`;
const build = await Bun.build({
  entrypoints: ["side-sheet-detached-entry.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "side-sheet-detached",
    setup(plugin) {
      plugin.onResolve({ filter: /^side-sheet-detached-entry\.ts$/ }, () => ({ path: resolve(root, "side-sheet-detached-entry.ts") }));
      plugin.onLoad({ filter: /side-sheet-detached-entry\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert(build.success, String(build.logs));
const script = await build.outputs[0]!.text();

const failures: string[] = [];
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 }, reducedMotion: "reduce" });
    await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0"></body></html>');
    await page.addStyleTag({ content: compile("main") });
    await page.addScriptTag({ content: script });
    const result = await page.evaluate(async () => {
      type Sheet = {
        element: HTMLElement; open: () => void; close: () => void; isOpen: () => boolean; destroy: () => void;
      };
      type Host = HTMLElement & { show: () => void; close: () => void; remove: () => void };
      const api = (window as unknown as { sideSheetDetached: { createSideSheet(config: Record<string, unknown>): Sheet } }).sideSheetDetached;
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const out: string[] = [];
      const near = (a: number, b: number, tolerance = 0.5) => Math.abs(a - b) <= tolerance;
      for (const dirMode of ["ltr", "dir-rtl", "css-rtl"] as const) {
        document.documentElement.dir = dirMode === "dir-rtl" ? "rtl" : "ltr";
        document.body.style.direction = dirMode === "css-rtl" ? "rtl" : "";
        const rtl = dirMode !== "ltr";
        for (const variant of ["standard", "modal"] as const) {
          for (const position of ["start", "end"] as const) {
            for (const form of ["factory", "element"] as const) {
              document.body.replaceChildren();
              let sheet: Sheet;
              let rootScope: ParentNode;
              let rootElement: Element;
              let host: Host | undefined;
              if (form === "factory") {
                sheet = api.createSideSheet({ variant, position, detached: true, title: "Filters", content: "Body" });
                rootScope = sheet.element;
                rootElement = sheet.element;
                sheet.open();
              } else {
                host = document.createElement("m-side-sheet") as Host;
                host.setAttribute("variant", variant);
                host.setAttribute("position", position);
                host.setAttribute("headline", "Filters");
                host.setAttribute("detached", "");
                document.body.append(host);
                await frame();
                rootScope = host.shadowRoot!;
                rootElement = rootScope.querySelector(".mtrl-side-sheet")!;
                host.show();
                sheet = host as unknown as Sheet;
              }
              const label = `${dirMode} ${variant} ${position} ${form}`;
              await frame();
              const container = rootScope.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
              const box = container.getBoundingClientRect();
              const vw = window.innerWidth;
              const vh = window.innerHeight;
              const expectedLeft = position === "start" ? (rtl ? vw - 16 - 256 : 16) : (rtl ? 16 : vw - 16 - 256);
              const style = getComputedStyle(container);
              const corners = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius];
              if (!rootElement.classList.contains("mtrl-side-sheet--detached")) out.push(`${label}: missing detached class`);
              if (!near(box.left, expectedLeft) || !near(box.top, 16) || !near(box.width, 256) || !near(box.height, vh - 32)) {
                out.push(`${label} open: box ${JSON.stringify({ left: box.left, top: box.top, width: box.width, height: box.height })}, expected left ${expectedLeft}, top 16, width 256, height ${vh - 32}`);
              }
              if (!corners.every((value) => value === "16px")) out.push(`${label}: corners ${JSON.stringify(corners)}`);
              if (variant === "standard" && container.getAttribute("role") !== "complementary") out.push(`${label}: standard role ${container.getAttribute("role")}`);
              if (variant === "standard" && rootScope.querySelector(".mtrl-side-sheet__scrim")) out.push(`${label}: standard has a scrim`);
              sheet.close();
              await frame();
              const closed = container.getBoundingClientRect();
              if (!(closed.right <= 0.5 || closed.left >= vw - 0.5)) {
                out.push(`${label} closed: visible at ${JSON.stringify({ left: closed.left, right: closed.right })}`);
              }
              if (form === "factory") sheet.destroy();
              else host!.remove();
            }
          }
        }
      }
      document.documentElement.dir = "ltr";
      document.body.style.direction = "";

      // Modal detached keeps focus inside and Escape dismisses it.
      document.body.replaceChildren();
      const modal = api.createSideSheet({ variant: "modal", detached: true, title: "Filters", content: "Body" });
      modal.open();
      await frame();
      const container = modal.element.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
      const focusedInside = modal.element.contains(document.activeElement);
      const focusOnContainer = document.activeElement === container;
      modal.element.querySelector<HTMLButtonElement>(".mtrl-side-sheet__close")!.focus();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      const closedByEscape = !modal.isOpen();
      modal.destroy();
      out.push(...(!focusedInside || !focusOnContainer ? ["modal open did not focus the container"] : []));
      out.push(...(closedByEscape ? [] : ["modal Escape did not close"]));
      return out;
    });
    for (const failure of result) failures.push(`${engine.name()} ${failure}`);
  } finally {
    await browser.close();
  }
  console.log(`${engine.name()}: side sheet detached checks completed`);
}
assert.deepEqual(failures, [], `Side sheet detached failures:\n${failures.join("\n")}`);
console.log("All side sheet detached checks passed across Chromium and WebKit.");
