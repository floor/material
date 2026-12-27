// Pre-upgrade server-rendered <m-side-sheet>: an open end sheet sits on the
// inline-end side in LTR and RTL (left in RTL), and both directions stay
// correct after the element upgrades. Material 3 side sheets appear on the
// trailing edge, which mirrors in right-to-left languages:
// https://m3.material.io/components/side-sheets/guidelines (read 2026-12-27).
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { baseStyles, componentStyles } from "../scripts/style-manifest";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
const VIEWPORT = 600;
const WIDTH = 300;

const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

let baseCss: string;
let preupgradeCss: string;
let js: string;
let markupOpen: string;
let markupClosed: string;

test.beforeAll(async () => {
  baseCss = compile(...baseStyles);
  preupgradeCss = compile("preupgrade");
  const sheets = {
    ripple: compile("utilities/ripple"),
    "icon-button": compile(componentStyles["icon-button"].source),
    "side-sheet": compile(componentStyles["side-sheet"].source),
  };
  registerStyles(sheets);
  markupOpen = renderElement("m-side-sheet", { headline: "Filters", width: WIDTH, open: true }, "Content");
  markupClosed = renderElement("m-side-sheet", { headline: "Filters", width: WIDTH }, "Content");
  const built = await Bun.build({
    entrypoints: ["side-sheet-preupgrade-rtl-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "side-sheet-preupgrade-rtl",
      setup(plugin) {
        plugin.onResolve({ filter: /^side-sheet-preupgrade-rtl-entry\.ts$/ }, () => ({
          path: resolve(root, "side-sheet-preupgrade-rtl-entry.ts"),
        }));
        plugin.onLoad({ filter: /side-sheet-preupgrade-rtl-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: `import { defineSideSheet } from ${JSON.stringify(resolve(root, "src/elements/side-sheet.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles(${JSON.stringify(sheets)});
window.upgradeSideSheet = () => defineSideSheet();
`,
        }));
      },
    }],
  });
  assert(built.success, String(built.logs));
  js = await built.outputs[0]!.text();
});

declare global {
  interface Window {
    upgradeSideSheet: () => void;
  }
}

test("side-sheet pre-upgrade RTL placement", async ({ launch, browserName: engine }) => {
  const handle = engine === "chromium"
    ? await launch({ viewport: { width: VIEWPORT, height: 600 } })
    : await launch();
  const context: BrowserContext | null = engine === "chromium" ? handle as BrowserContext : null;
  const browser: Browser | null = engine === "chromium" ? null : handle as Browser;
  const failures: string[] = [];
  try {
    for (const open of [true, false]) {
      for (const dirMode of ["ltr", "dir-rtl", "css-rtl"] as const) {
        const page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: VIEWPORT, height: 600 } });
        try {
          await page.emulateMedia({ reducedMotion: "reduce" });
          const htmlAttrs = dirMode === "dir-rtl" ? 'lang="en" dir="rtl" data-theme="baseline"' : 'lang="en" data-theme="baseline"';
          const bodyAttr = dirMode === "css-rtl" ? ' style="direction:rtl"' : "";
          const markup = open ? markupOpen : markupClosed;
          await page.setContent(`<!doctype html><html ${htmlAttrs}><head><meta charset="utf-8"><style>${baseCss}${preupgradeCss}body{margin:0}</style></head><body${bodyAttr}>${markup}</body></html>`);
          await page.evaluate(() => document.fonts.ready);
          const read = () => page.evaluate(() => {
            const host = document.querySelector("m-side-sheet")!;
            const root = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet")!;
            const container = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-side-sheet__container")!;
            const cb = container.getBoundingClientRect();
            const rb = root.getBoundingClientRect();
            return { direction: getComputedStyle(root).direction, rootX: rb.x, rootWidth: rb.width, x: cb.x, width: cb.width };
          });
          const before = await read();
          const expected = open ? (dirMode === "ltr" ? VIEWPORT - WIDTH : 0) : (dirMode === "ltr" ? VIEWPORT : -WIDTH);
          const state = open ? "open" : "closed";
          if (Math.abs(before.x - expected) > 0.5 || Math.abs(before.width - WIDTH) > 0.5 || Math.abs(before.rootX) > 0.5 || Math.abs(before.rootWidth - VIEWPORT) > 0.5) {
            failures.push(`${engine} ${dirMode} ${state} pre-upgrade: ${JSON.stringify(before)}; expected x=${expected} width=${WIDTH} root x=0 width=${VIEWPORT}`);
          }
          await page.addScriptTag({ content: js });
          await page.evaluate(() => window.upgradeSideSheet());
          await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
          const after = await read();
          if (Math.abs(after.x - expected) > 0.5 || Math.abs(after.width - WIDTH) > 0.5) {
            failures.push(`${engine} ${dirMode} ${state} post-upgrade: ${JSON.stringify(after)}; expected x=${expected} width=${WIDTH}`);
          }
        } finally {
          await page.close();
        }
      }
    }
    console.log(failures.length ? failures.join("\n") : `${engine}: pre-upgrade and upgraded LTR/RTL side-sheet placement ok`);
    assert.deepEqual(failures, [], failures.join("\n"));
  } finally {
    await context?.close();
    await browser?.close();
  }
});
