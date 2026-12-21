/**
 * Drift check for M3 segmented/vertical menu tokens (m3.material.io/components/menus/specs, read 2026-11-27):
 * 1. md.comp.menus.group.padding = 2dp (was 4px)
 * 2. md.comp.menus.menu-item.label-text.font = LabelLarge (14px / 500 / 20px / 0.1px, was BodyLarge 16px / 400 / 24px / 0.5px)
 * 3. md.comp.menus.menu-item.supporting-text.font = BodySmall (12px / 400 / 16px / 0.4px, was BodyMedium 14px / 400 / 20px / 0.25px)
 * 4. md.comp.menus.menu-item.trailing-supporting-text.font = LabelLarge (14px / 500 / 20px / 0.1px, was LabelSmall 11px / 500 / 16px / 0.5px)
 *
 * Runs in Chromium and WebKit, LTR and CSS-only RTL (no dir attribute).
 *
 * Converted from scripts/check-drift-1217.ts: its loop over Chromium and WebKit
 * is the project; it opened a page with options per direction, so it takes
 * launchBrowser (the script called chromium.launch()).
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test } from "../fixtures";

const repoRoot = resolve(import.meta.dir, "../..");
let css: string;
let js: string;

const entrySource = `import * as mtrl from ${JSON.stringify(resolve(repoRoot, "src/index.ts"))}; window.mtrl = mtrl;`;

test.beforeAll(async () => {
  css = sass.compileString(`@use "main" as sheet;`, {
    loadPaths: [resolve(repoRoot, "src/styles"), repoRoot],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

  const bundle = await Bun.build({
    entrypoints: ["drift-menu-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^drift-menu-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-menu-entry.ts") }));
        build.onLoad({ filter: /drift-menu-entry\.ts$/ }, () => ({ contents: entrySource, loader: "ts" }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

engines("chromium", "webkit");

test("menu drift #1217", async ({ launchBrowser, browserName }) => {
  const failures: string[] = [];
  let checks = 0;

  const browser = await launchBrowser();
  try {
    for (const dirMode of ["ltr", "css-rtl"] as const) {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8"><style>${
        dirMode === "css-rtl" ? "body { direction: rtl; }" : ""
      }</style></head><body><button id="opener">Open</button></body></html>`);
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: js });

      const reading = await page.evaluate(async () => {
        const w = window as unknown as {
          mtrl: { createMenu: (c: Record<string, unknown>) => { element: HTMLElement; open: () => void } };
        };
        const opener = document.getElementById("opener")!;
        const menu = w.mtrl.createMenu({
          opener,
          variant: "vertical",
          items: [
            { id: "a", text: "First", supportingText: "Extra context", shortcut: "⌘A" },
            { id: "b", text: "Second" },
            { type: "gap" },
            { id: "c", text: "Third" },
          ],
        });
        menu.open();
        await new Promise((r) => setTimeout(r, 350));
        const group = menu.element.querySelector<HTMLElement>(".mtrl-menu__group")!;
        const label = menu.element.querySelector<HTMLElement>(".mtrl-menu__item[data-id='a'] .mtrl-menu__item-text")!;
        const supporting = menu.element.querySelector<HTMLElement>(".mtrl-menu__item[data-id='a'] .mtrl-menu__item-supporting")!;
        const shortcut = menu.element.querySelector<HTMLElement>(".mtrl-menu__item[data-id='a'] .mtrl-menu__item-shortcut")!;
        const readType = (el: HTMLElement) => {
          const s = getComputedStyle(el);
          return { fontSize: s.fontSize, fontWeight: s.fontWeight, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing };
        };
        const gs = getComputedStyle(group);
        return {
          direction: getComputedStyle(menu.element).direction,
          groupPadding: [gs.paddingTop, gs.paddingRight, gs.paddingBottom, gs.paddingLeft],
          label: readType(label),
          supporting: readType(supporting),
          shortcut: readType(shortcut),
        };
      });

      const prefix = `${browserName}/${dirMode}`;
      const expectEq = (name: string, actual: string, expected: string) => {
        checks++;
        if (actual !== expected) failures.push(`FAIL ${prefix} ${name}: got ${actual}, want ${expected}`);
        else console.log(`PASS ${prefix} ${name}: ${actual}`);
      };

      expectEq("group.paddingTop", reading.groupPadding[0]!, "2px");
      expectEq("label.fontSize", reading.label.fontSize, "14px");
      expectEq("label.fontWeight", reading.label.fontWeight, "500");
      expectEq("label.lineHeight", reading.label.lineHeight, "20px");
      expectEq("supporting.fontSize", reading.supporting.fontSize, "12px");
      expectEq("supporting.fontWeight", reading.supporting.fontWeight, "400");
      expectEq("supporting.lineHeight", reading.supporting.lineHeight, "16px");
      expectEq("shortcut.fontSize", reading.shortcut.fontSize, "14px");
      expectEq("shortcut.fontWeight", reading.shortcut.fontWeight, "500");
      expectEq("shortcut.lineHeight", reading.shortcut.lineHeight, "20px");

      await page.close();
    }
  } finally {
    await browser.close();
  }

  if (failures.length > 0) {
    for (const f of failures) console.error(f);
    throw new Error(`MENU DRIFT CHECK FAILED (${failures.length}/${checks} failed)`);
  }
  console.log(`MENU DRIFT CHECK PASSED (${checks}/${checks}: chromium + webkit, ltr + css-rtl)`);
});
