#!/usr/bin/env bun
/**
 * Tooltip stacking over modal/overlay surfaces (#1611).
 *
 * By default `createTooltip` appends its fixed surface to `document.body`.
 * The z-index scale must place `tooltip` above modal overlays (`modal: 1000`,
 * `menu: 700`, `drawer: 800`, `popover: 900`, `snackbar: 950`) so a tooltip
 * on a control inside an open dialog or menu paints in front of that surface.
 *
 *   bun run scripts/check-tooltip-stacking.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { webkit, type Browser, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const css = sass.compileString(
  '@use "components/tooltip";\n@use "components/dialog";\n@use "components/menu";\n',
  {
    loadPaths: [resolve(root, "src/styles")],
    logger: sass.Logger.silent,
  },
).css;

const bundleOne = async (rel: string): Promise<string> => {
  const out = await Bun.build({
    entrypoints: [resolve(root, rel)],
    minify: true,
    target: "browser",
  });
  assert(out.success, String(out.logs));
  return out.outputs[0].text();
};

const [tooltipJs, dialogJs, menuJs] = await Promise.all([
  bundleOne("src/components/tooltip/index.ts"),
  bundleOne("src/components/dialog/index.ts"),
  bundleOne("src/components/menu/index.ts"),
]);

const pageHtml = `<!doctype html><html><head><style>
${css}
body { margin: 0; font-family: sans-serif; }
.mtrl-tooltip, .mtrl-dialog, .mtrl-dialog__container, .mtrl-menu { transition: none !important; animation: none !important; }
#menu-trigger { position: fixed; top: 80px; left: 200px; width: 120px; height: 40px; }
</style></head><body>
<button id="menu-trigger" type="button">Open menu</button>
<script type="module">
import { createTooltip } from "/tooltip.js";
import { createDialog } from "/dialog.js";
import { createMenu } from "/menu.js";
window.__mtrl = { createTooltip, createDialog, createMenu };
window.__ready = true;
</script></body></html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/tooltip.js") return new Response(tooltipJs, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/dialog.js") return new Response(dialogJs, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/menu.js") return new Response(menuJs, { headers: { "Content-Type": "text/javascript" } });
    return new Response(pageHtml, { headers: { "Content-Type": "text/html" } });
  },
});

interface ProbeResult {
  tipZ: string;
  overlayZ: string;
  cx: number;
  cy: number;
  overOverlay: boolean;
  hitTag: string;
  hitClass: string;
  isTooltip: boolean;
}

const failures: string[] = [];

const checkEngine = async (engine: "chromium" | "webkit"): Promise<void> => {
  let browser: Browser | undefined;
  const ctx: BrowserContext = engine === "chromium"
    ? await launchChromium({ headless: true, viewport: { width: 800, height: 600 }, reducedMotion: "reduce" })
    : await (browser = await webkit.launch({ headless: true })).newContext({
      viewport: { width: 800, height: 600 },
      reducedMotion: "reduce",
    });

  try {
    // Case 1: Tooltip on a button inside an open modal dialog.
    {
      const page = await ctx.newPage();
      try {
        await page.goto(server.url.href);
        await page.waitForFunction(() => Reflect.get(window, "__ready") === true);

        const res = await page.evaluate(async (): Promise<ProbeResult> => {
          const { createDialog, createTooltip } = Reflect.get(window, "__mtrl") as {
            createDialog: (c: Record<string, unknown>) => { element: HTMLElement; open: () => void };
            createTooltip: (c: Record<string, unknown>) => { element: HTMLElement; show: () => void };
          };
          const btn = document.createElement("button");
          btn.id = "dialog-action";
          btn.type = "button";
          btn.textContent = "Inspect";
          btn.style.cssText = "width:120px;height:40px;";

          const dialog = createDialog({
            title: "Dialog stacking test",
            content: btn,
            buttons: [{ text: "Close", variant: "text" }],
          });
          dialog.open();

          for (let i = 0; i < 20; i++) {
            const r = btn.getBoundingClientRect();
            if (r.width > 0 && r.top > 50) break;
            await new Promise(r => requestAnimationFrame(r));
          }

          const tip = createTooltip({
            target: btn,
            text: "Tooltip inside dialog",
            position: "bottom",
            showDelay: 0,
            hideDelay: 0,
          });
          tip.show();

          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

          const overlay = document.querySelector<HTMLElement>(".mtrl-dialog__overlay") ?? dialog.element;
          const tipRect = tip.element.getBoundingClientRect();
          const dialogRect = overlay.getBoundingClientRect();
          const cx = tipRect.left + tipRect.width / 2;
          const cy = tipRect.top + tipRect.height / 2;
          const overOverlay = cx >= dialogRect.left && cx <= dialogRect.right && cy >= dialogRect.top && cy <= dialogRect.bottom;
          const hit = document.elementFromPoint(cx, cy);
          return {
            tipZ: getComputedStyle(tip.element).zIndex,
            overlayZ: getComputedStyle(overlay).zIndex,
            cx: Math.round(cx),
            cy: Math.round(cy),
            overOverlay,
            hitTag: hit?.tagName.toLowerCase() ?? "null",
            hitClass: hit instanceof Element ? hit.className : "",
            isTooltip: !!hit && (hit === tip.element || tip.element.contains(hit)),
          };
        });

        console.log(`${engine} dialog: tipZ=${res.tipZ} dialogZ=${res.overlayZ} center=(${res.cx},${res.cy}) overOverlay=${res.overOverlay} hit=${res.hitTag}.${res.hitClass} isTooltip=${res.isTooltip}`);
        if (!res.overOverlay || !res.isTooltip) {
          failures.push(`${engine} dialog: expected tooltip at (${res.cx},${res.cy}) (tipZ=${res.tipZ} vs dialogZ=${res.overlayZ}), got ${res.hitTag}.${res.hitClass}`);
        }
      } finally {
        await page.close();
      }
    }

    // Case 2: Tooltip on an item inside an open menu (positioned over the menu surface).
    {
      const page = await ctx.newPage();
      try {
        await page.goto(server.url.href);
        await page.waitForFunction(() => Reflect.get(window, "__ready") === true);

        const res = await page.evaluate(async (): Promise<ProbeResult> => {
          const { createMenu, createTooltip } = Reflect.get(window, "__mtrl") as {
            createMenu: (c: Record<string, unknown>) => { element: HTMLElement; open: () => void };
            createTooltip: (c: Record<string, unknown>) => { element: HTMLElement; show: () => void };
          };
          const trigger = document.getElementById("menu-trigger")!;
          const menu = createMenu({
            opener: trigger,
            items: [
              { id: "a", text: "First action" },
              { id: "b", text: "Second action" },
              { id: "c", text: "Third action" },
              { id: "d", text: "Fourth action" },
              { id: "e", text: "Fifth action" },
            ],
          });
          menu.open();

          let firstItem: HTMLElement | null = null;
          for (let i = 0; i < 30; i++) {
            firstItem = menu.element.querySelector<HTMLElement>('[role="menuitem"]');
            const r = firstItem?.getBoundingClientRect();
            if (r && r.width > 0 && r.top > 80) break;
            await new Promise(r => setTimeout(r, 16));
          }
          if (!firstItem) throw new Error("Menu item not found");

          const tip = createTooltip({
            target: firstItem,
            text: "Tooltip inside menu",
            position: "bottom",
            showDelay: 0,
            hideDelay: 0,
          });
          tip.show();

          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

          const tipRect = tip.element.getBoundingClientRect();
          const menuRect = menu.element.getBoundingClientRect();
          const cx = tipRect.left + tipRect.width / 2;
          const cy = tipRect.top + tipRect.height / 2;
          const overOverlay = cx >= menuRect.left && cx <= menuRect.right && cy >= menuRect.top && cy <= menuRect.bottom;
          const hit = document.elementFromPoint(cx, cy);
          return {
            tipZ: getComputedStyle(tip.element).zIndex,
            overlayZ: getComputedStyle(menu.element).zIndex,
            cx: Math.round(cx),
            cy: Math.round(cy),
            overOverlay,
            hitTag: hit?.tagName.toLowerCase() ?? "null",
            hitClass: hit instanceof Element ? hit.className : "",
            isTooltip: !!hit && (hit === tip.element || tip.element.contains(hit)),
          };
        });

        console.log(`${engine} menu: tipZ=${res.tipZ} menuZ=${res.overlayZ} center=(${res.cx},${res.cy}) overOverlay=${res.overOverlay} hit=${res.hitTag}.${res.hitClass} isTooltip=${res.isTooltip}`);
        if (!res.overOverlay || !res.isTooltip) {
          failures.push(`${engine} menu: expected tooltip at (${res.cx},${res.cy}) (tipZ=${res.tipZ} vs menuZ=${res.overlayZ}), got ${res.hitTag}.${res.hitClass}`);
        }
      } finally {
        await page.close();
      }
    }
  } finally {
    await ctx.close();
    await browser?.close();
  }
};

try {
  await checkEngine("chromium");
  await checkEngine("webkit");
} finally {
  server.stop();
}

if (failures.length > 0) {
  for (const f of failures) console.error("FAIL:", f);
  process.exit(1);
}

console.log("Tooltip stacking over dialog and menu passed in chromium and webkit.");
