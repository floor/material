#!/usr/bin/env bun
/**
 * menu.setItems / select.setOptions must not leave the old items' listeners
 * attached (#2081): rebuilding with the same options ten times has to return
 * the listener count to its starting value after each rebuild, while selection,
 * keyboard, submenus and the selected check keep working.
 *
 * The page wraps EventTarget.prototype.addEventListener/removeEventListener
 * before the bundle loads and counts net registrations on elements. Red on
 * next (about three listeners per item per rebuild accumulate), green on the
 * branch:
 *
 *   bun run scripts/check-menu-setitems-listeners.ts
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

// Count net element listeners from the very first script: wrap before the
// bundle's modules run.
let adds = 0;
let removes = 0;
const proto = EventTarget.prototype;
const origAdd = proto.addEventListener;
const origRemove = proto.removeEventListener;
proto.addEventListener = function (type, listener, options) {
  if (this instanceof HTMLElement) adds++;
  return origAdd.call(this, type, listener, options);
};
proto.removeEventListener = function (type, listener, options) {
  if (this instanceof HTMLElement) removes++;
  return origRemove.call(this, type, listener, options);
};
window.__listenerNet = () => adds - removes;

window.createSelect = createSelect;
window.__ready = true;
`;
const stub = join(root, "src/menu-setitems-listeners-fixture.ts");
const outDir = mkdtempSync(join(tmpdir(), "menu-setitems-listeners-"));
const bundle = await Bun.build({
  entrypoints: [stub],
  outdir: outDir,
  format: "esm",
  target: "browser",
  splitting: true,
  plugins: [{
    name: "menu-setitems-listeners-fixture",
    setup(plugin) {
      plugin.onResolve({ filter: /menu-setitems-listeners-fixture\.ts$/ }, () => ({ path: stub }));
      plugin.onLoad({ filter: /menu-setitems-listeners-fixture\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
const entryName = bundle.outputs.map((output) => basename(output.path)).find((name) => name.startsWith("menu-setitems-listeners-fixture"));
assert.ok(entryName, "the build produced no entry chunk");

type CheckOption = {
  id: string;
  text: string;
  icon?: string;
  hasSubmenu?: boolean;
  submenu?: Array<{ id: string; text: string }>;
};
const OPTIONS: CheckOption[] = Array.from({ length: 18 }, (_, i): CheckOption => ({
  id: `opt-${i}`,
  text: `Option ${i}`,
  icon: `<svg xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 0 24 24" width="24"><path d="M0 0h24v24H0z" fill="none"/><circle cx="12" cy="12" r="6"/></svg>`,
})).concat([{
  id: "more", text: "More", hasSubmenu: true,
  submenu: [
    { id: "nested-a", text: "Nested A" },
    { id: "nested-b", text: "Nested B" },
  ],
}]);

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

const failures: string[] = [];
const check = (cond: boolean, msg: string): void => { if (!cond) failures.push(msg); };

interface SelectHandle {
  element: HTMLElement;
  setOptions(options: unknown[]): unknown;
  setValue(v: string): unknown;
  getValue(): string | null;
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

    await page.evaluate((options) => {
      const mount = document.querySelector("#mount")!;
      const win = window as unknown as { createSelect: (cfg: Record<string, unknown>) => SelectHandleLike };
      const select = win.createSelect({ label: "Theme", options });
      mount.appendChild(select.element);
      const w = window as unknown as { __select?: unknown; __changes?: string[] };
      w.__select = select;
      w.__changes = [];
      select.on("change", (e) => {
        const ev = e as { value?: string | null };
        (window as unknown as { __changes: string[] }).__changes.push(ev.value ?? "null");
      });
    }, OPTIONS);
    type SelectHandleLike = SelectHandle;
    await settle(page);

    // Open once so the menu chunk loads and the items render (and attach
    // their listeners); the baseline is measured with the first render in.
    await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      w.__select.open();
    });
    await settle(page);

    const baseline = await page.evaluate(() => (window as unknown as { __listenerNet: () => number }).__listenerNet());

    // Rebuild with the same options ten times; the listener count has to
    // return to the starting value after each rebuild.
    for (let i = 0; i < 10; i++) {
      await page.evaluate((options) => {
        const w = window as unknown as { __select: SelectHandle };
        w.__select.setOptions(options);
      }, OPTIONS);
      await settle(page);
      const net = await page.evaluate(() => (window as unknown as { __listenerNet: () => number }).__listenerNet());
      check(net === baseline, `${tag} rebuild ${i}: net element listeners ${net}, expected ${baseline} (leak of ${net - baseline})`);
    }

    // Functionality after the rebuilds: pointer pick sets value and fires change.
    await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      w.__select.open();
    });
    await settle(page);
    await page.evaluate(() => {
      const item = document.querySelector('.mtrl-menu:not(.mtrl-menu--submenu) [data-id="opt-3"]') as HTMLElement | null;
      item?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await settle(page);
    const afterPick = await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle; __changes: string[] };
      return { value: w.__select.getValue(), changes: [...w.__changes] };
    });
    check(afterPick.value === "opt-3", `${tag} after rebuilds pointer pick: getValue ${JSON.stringify(afterPick.value)} expected "opt-3"`);
    check(afterPick.changes.includes("opt-3"), `${tag} after rebuilds pointer pick: change fired, got ${JSON.stringify(afterPick.changes)}`);

    // setValue marks the item selected after rebuilds.
    await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      w.__select.close();
      w.__select.setValue("opt-7");
      w.__select.open();
    });
    await settle(page);
    const marked = await page.evaluate(() => {
      const item = document.querySelector('.mtrl-menu:not(.mtrl-menu--submenu) [data-id="opt-7"]') as HTMLElement | null;
      return { found: !!item, selected: item?.classList.contains("mtrl-menu__item--selected") ?? false, checked: item?.getAttribute("aria-checked") };
    });
    check(marked.found && marked.selected && marked.checked === "true", `${tag} after rebuilds setValue marks item: ${JSON.stringify(marked)}`);

    // Submenu still opens after rebuilds and its item is pickable.
    await page.evaluate(() => {
      const item = document.querySelector('.mtrl-menu:not(.mtrl-menu--submenu) [data-id="more"]') as HTMLElement | null;
      item?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await settle(page);
    await page.evaluate(() => {
      const item = document.querySelector('.mtrl-menu--submenu [data-id="nested-a"]') as HTMLElement | null;
      item?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await settle(page);
    const afterNested = await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle; __changes: string[] };
      return { value: w.__select.getValue(), changes: [...w.__changes] };
    });
    check(afterNested.value === "nested-a", `${tag} after rebuilds submenu pick: getValue ${JSON.stringify(afterNested.value)} expected "nested-a"`);
    check(afterNested.changes.includes("nested-a"), `${tag} after rebuilds submenu pick: change fired, got ${JSON.stringify(afterNested.changes)}`);

    // Keyboard pick after rebuilds: ArrowDown opens, navigate, Enter selects.
    await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle };
      const input = w.__select.element.querySelector("input") as HTMLElement;
      input.focus();
    });
    await settle(page);
    await page.keyboard.press("ArrowDown");
    await settle(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await settle(page);
    const afterKeys = await page.evaluate(() => {
      const w = window as unknown as { __select: SelectHandle; __changes: string[] };
      return { value: w.__select.getValue(), changes: [...w.__changes] };
    });
    check(afterKeys.value !== null && afterKeys.changes.length >= 3, `${tag} after rebuilds keyboard pick: value ${JSON.stringify(afterKeys.value)}, changes ${JSON.stringify(afterKeys.changes)}`);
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
console.log("menu-setitems-listeners:check passed (chromium + firefox + webkit: net element listeners return to baseline after each of 10 setOptions rebuilds; pointer, keyboard, submenu and selected-mark still work)");
