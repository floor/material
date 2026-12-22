#!/usr/bin/env bun
/**
 * Select values inside submenus (#2072).
 *
 * M3 menus guidelines read 2026-12-22 (m3.material.io/components/menus/guidelines):
 * - "Submenus should open next to the parent menu item without overlapping it."
 * - "When a menu has multiple submenus, focus follows the current hovered or
 *   focused submenu."
 * - Submenu selection image alt: "A submenu opens to the right of its parent
 *   menu item, and doesn't cover it. A selected submenu item includes a
 *   checkmark and vibrant highlight."
 *   (https://lh3.googleusercontent.com/wBAjnITuO4nIlN8RvSpAVHkbc3gANFKKc3jwtPCcyNpCPLyXL_jAdKBAyRqNCswYoJ_94m1q2mFsddMLqHU0lkgkoHnpI_80X_MCKVU77bWgDA=w40)
 * So a selected option that lives in a submenu must carry its check there, and
 * picking it by pointer or keyboard must set the select's value like a
 * top-level option.
 *
 * Checks, in Chromium, Firefox and WebKit:
 * - setValue with a nested id shows the nested text in the field, returns it
 *   from getValue/getText, and marks the nested item selected in the submenu.
 * - Picking a nested item by pointer sets the value and fires change.
 * - Picking a nested item by keyboard sets the value and fires change.
 * - getOptions returns the option tree, nested options under their parent's
 *   `submenu`.
 *
 * Red on next (setValue/getOptions/setOptions look at the top level only),
 * green on the branch:
 *
 *   bun run scripts/check-select-submenu-values.ts
 */
import assert from "node:assert/strict";
import { basename, join, resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

import { firefox, webkit, type Browser, type BrowserContext } from "playwright";
import * as sass from "sass";

import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => sass.compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const componentSheets: Record<string, string> = {
  ripple: compile("utilities/ripple"),
  "text-field": compile("components/text-field"),
  menu: compile("components/menu"),
  select: compile("components/select"),
};
const css = [compile("themes/baseline"), compile("base/reset"), ...Object.values(componentSheets)].join("\n");

const entry = `
import { createSelect } from "./components/select/index.ts";
import { registerStyles } from "./elements/styles.ts";
registerStyles(${JSON.stringify(componentSheets)});
window.createSelect = createSelect;
window.__ready = true;
`;
const stub = join(root, "src/select-submenu-values-fixture.ts");
const outDir = mkdtempSync(join(tmpdir(), "select-submenu-values-"));
const bundle = await Bun.build({
  entrypoints: [stub],
  outdir: outDir,
  format: "esm",
  target: "browser",
  splitting: true,
  plugins: [{
    name: "select-submenu-values-fixture",
    setup(plugin) {
      plugin.onResolve({ filter: /select-submenu-values-fixture\.ts$/ }, () => ({ path: stub }));
      plugin.onLoad({ filter: /select-submenu-values-fixture\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
const entryName = bundle.outputs.map((output) => basename(output.path)).find((name) => name.startsWith("select-submenu-values-fixture"));
assert.ok(entryName, "the build produced no entry chunk");

const html = `<!doctype html><html data-theme="baseline"><head><style>${css}
body { margin: 0; padding: 24px; font-family: sans-serif; background: #fff; }
#mount { display: inline-block; width: 280px; }
</style></head><body><div id="mount"></div><script type="module" src="/${entryName}"></script></body></html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/") return new Response(html, { headers: { "Content-Type": "text/html" } });
    const file = Bun.file(join(outDir, url.pathname));
    if (!url.pathname.includes("..") && await file.exists()) {
      return new Response(file, { headers: { "Content-Type": "text/javascript" } });
    }
    return new Response("not found", { status: 404 });
  },
});

const OPTIONS = [
  { id: "light", text: "Light" },
  { id: "dark", text: "Dark" },
  {
    id: "more", text: "More colors", hasSubmenu: true,
    submenu: [
      { id: "ocean", text: "Ocean" },
      { id: "forest", text: "Forest" },
    ],
  },
];

const failures: string[] = [];
const check = (cond: boolean, msg: string): void => { if (!cond) failures.push(msg); };

interface SelectHandle {
  element: HTMLElement;
  setValue(v: string): unknown;
  getValue(): string | null;
  getText(): string;
  getOptions(): Array<{ id: string; text: string; hasSubmenu?: boolean; submenu?: unknown[] }>;
  open(): unknown;
  close(): unknown;
  on(event: string, handler: (e: unknown) => void): unknown;
  destroy(): void;
}

const runEngine = async (engine: string, host: Browser | BrowserContext): Promise<void> => {
  const ownsContext = "newContext" in host;
  const context: BrowserContext = ownsContext
    ? await (host as Browser).newContext({ viewport: { width: 900, height: 800 } })
    : (host as BrowserContext);
  const page = await context.newPage();
  try {
    await page.goto(`http://127.0.0.1:${server.port}/`);
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    const tag = engine;

    const makeSelect = async (): Promise<void> => {
      await page.evaluate((options) => {
        const mount = document.querySelector("#mount")!;
        mount.replaceChildren();
        document.querySelectorAll(".mtrl-menu, .mtrl-select__menu").forEach((el) => el.remove());
        const win = window as unknown as { createSelect: (cfg: Record<string, unknown>) => SelectHandleLike };
        const select = win.createSelect({ label: "Theme", options, name: "theme" });
        mount.appendChild(select.element);
        (window as unknown as { __select?: unknown }).__select = select;
        (window as unknown as { __changes?: string[] }).__changes = [];
        select.on("change", (e) => {
          const ev = e as { value?: string | null };
          (window as unknown as { __changes: string[] }).__changes.push(ev.value ?? "null");
        });
      }, OPTIONS);
      await settle(page);
    };
    type SelectHandleLike = SelectHandle;

    const fieldText = async (): Promise<string> =>
      page.evaluate(() => {
        const w = window as unknown as { __select: SelectHandle };
        const input = w.__select.element.querySelector("input");
        return input ? (input as HTMLInputElement).value : "";
      });

    // --- setValue with a nested id ---
    await makeSelect();
    await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      w.__select.setValue("ocean");
    });
    await settle(page);
    const v1 = await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      return { value: w.__select.getValue(), text: w.__select.getText() };
    });
    const t1 = await fieldText();
    check(v1.value === "ocean", `${tag} setValue nested: getValue ${JSON.stringify(v1.value)} expected "ocean"`);
    check(v1.text === "Ocean", `${tag} setValue nested: getText ${JSON.stringify(v1.text)} expected "Ocean"`);
    check(t1 === "Ocean", `${tag} setValue nested: field shows ${JSON.stringify(t1)} expected "Ocean"`);

    // --- the nested item is marked selected in the opened submenu ---
    await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      w.__select.open();
    });
    await settle(page);
    // open the submenu by clicking its parent item
    await page.evaluate(() => {
      const item = document.querySelector('.mtrl-menu:not(.mtrl-menu--submenu) [data-id="more"]') as HTMLElement | null;
      item?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await settle(page);
    const marked = await page.evaluate(() => {
      const sub = document.querySelector(".mtrl-menu--submenu");
      const item = sub?.querySelector('[data-id="ocean"]') as HTMLElement | null;
      if (!item) return { found: false };
      return {
        found: true,
        selectedClass: item.classList.contains("mtrl-menu__item--selected"),
        ariaChecked: item.getAttribute("aria-checked"),
      };
    });
    check(marked.found === true, `${tag} submenu item ocean present after opening submenu`);
    if (marked.found) {
      check(marked.selectedClass === true, `${tag} nested item marked selected (class), got ${marked.selectedClass}`);
      check(marked.ariaChecked === "true", `${tag} nested item aria-checked true, got ${JSON.stringify(marked.ariaChecked)}`);
    }
    await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      w.__select.close();
    });
    await settle(page);

    // --- pointer pick of a nested item ---
    await makeSelect();
    await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      w.__select.open();
    });
    await settle(page);
    await page.evaluate(() => {
      const item = document.querySelector('.mtrl-menu:not(.mtrl-menu--submenu) [data-id="more"]') as HTMLElement | null;
      item?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await settle(page);
    await page.evaluate(() => {
      const item = document.querySelector('.mtrl-menu--submenu [data-id="forest"]') as HTMLElement | null;
      item?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await settle(page);
    const v2 = await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle; __changes: string[] };
      return { value: w.__select.getValue(), text: w.__select.getText(), changes: [...w.__changes] };
    });
    const t2 = await fieldText();
    check(v2.value === "forest", `${tag} pointer pick nested: getValue ${JSON.stringify(v2.value)} expected "forest"`);
    check(v2.changes.includes("forest"), `${tag} pointer pick nested: change fired with forest, got ${JSON.stringify(v2.changes)}`);
    check(t2 === "Forest", `${tag} pointer pick nested: field shows ${JSON.stringify(t2)} expected "Forest"`);

    // --- keyboard pick of a nested item ---
    await makeSelect();
    await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      const input = w.__select.element.querySelector("input") as HTMLElement;
      input.focus();
    });
    await settle(page);
    await page.keyboard.press("ArrowDown"); // opens the menu (menu-button select)
    await settle(page);
    await page.keyboard.press("ArrowDown"); // Light -> Dark
    await page.keyboard.press("ArrowDown"); // Dark -> More colors
    await page.keyboard.press("ArrowRight"); // into the submenu
    await settle(page);
    await page.keyboard.press("ArrowDown"); // Ocean -> Forest
    await page.keyboard.press("Enter");
    await settle(page);
    const v3 = await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle; __changes: string[] };
      return { value: w.__select.getValue(), text: w.__select.getText(), changes: [...w.__changes] };
    });
    const t3 = await fieldText();
    check(v3.value === "forest", `${tag} keyboard pick nested: getValue ${JSON.stringify(v3.value)} expected "forest"`);
    check(v3.changes.includes("forest"), `${tag} keyboard pick nested: change fired with forest, got ${JSON.stringify(v3.changes)}`);
    check(t3 === "Forest", `${tag} keyboard pick nested: field shows ${JSON.stringify(t3)} expected "Forest"`);

    // --- getOptions reports the tree, nested under submenu ---
    const opts = await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      return w.__select.getOptions();
    });
    const more = opts.find((o) => o.id === "more");
    check(opts.length === 3, `${tag} getOptions: ${opts.length} top-level options expected 3`);
    check(!!more && Array.isArray(more.submenu) && (more.submenu as unknown[]).length === 2,
      `${tag} getOptions: nested options reported under parent submenu, got ${JSON.stringify(more?.submenu)}`);
  } finally {
    await page.close();
    if (ownsContext) await context.close();
  }
};

const chromiumHost = await launchChromium({ viewport: { width: 900, height: 800 } });
const ff = await firefox.launch({ headless: true });
const wk = await webkit.launch({ headless: true });
try {
  await Promise.all([
    runEngine("chromium", chromiumHost),
    runEngine("firefox", ff),
    runEngine("webkit", wk),
  ]);
} finally {
  await Promise.all([chromiumHost.close(), ff.close(), wk.close()]);
  server.stop(true);
  rmSync(outDir, { recursive: true, force: true });
}

if (failures.length > 0) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  process.exit(1);
}
console.log("select-submenu-values:check passed (chromium + firefox + webkit: setValue nested shows text and marks the submenu item, pointer and keyboard picks set value and fire change, getOptions reports the nested tree)");
