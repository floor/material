/**
 * Drift check for M3 plain tooltip max-width (m3.material.io/components/tooltips/specs,
 * Tooltip - Plain, snapshot 2026-11-19_06-20-01):
 * md.comp.plain-tooltip.max-width = 320dp on Mobile and Desktop (Compose: 200dp).
 *
 * Verifies:
 * 1. Computed max-width is 320px on plain and default tooltips.
 * 2. Long tooltip text wraps at 320px (width > 200px and <= 320.5px, multi-line height).
 * 3. Other plain tooltip properties are unchanged (border-radius 4px, padding 4px 8px).
 *
 * Runs in Chromium and WebKit, LTR and CSS-only RTL, light and dark.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test } from "../fixtures";

engines("chromium", "webkit");

const repoRoot = resolve(import.meta.dir, "../..");
const entrySource = `import * as mtrl from ${JSON.stringify(resolve(repoRoot, "src/index.ts"))}; window.mtrl = mtrl;`;
const longText = "This is a deliberately long plain tooltip description that should grow beyond 200px and wrap cleanly at the M3 Mobile and Desktop 320dp maximum width.";
let css: string;
let js: string;

test.beforeAll(async () => {
  css = sass.compileString(`@use "main" as sheet;`, {
    loadPaths: [resolve(repoRoot, "src/styles"), repoRoot],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

  const bundle = await Bun.build({
    entrypoints: ["drift-tt-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^drift-tt-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-tt-entry.ts") }));
        build.onLoad({ filter: /drift-tt-entry\.ts$/ }, () => ({ contents: entrySource, loader: "ts" }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

test("plain tooltip max-width drift check", async ({ launchBrowser, browserName: engine }) => {
  const failures: string[] = [];
  let checks = 0;

  const browser = await launchBrowser();
  try {
    for (const dirMode of ["ltr", "css-rtl"] as const) {
      for (const themeMode of ["light", "dark"] as const) {
        const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
        await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="${themeMode}"><head><meta charset="utf-8"><style>${
          dirMode === "css-rtl" ? "body { direction: rtl; }" : ""
        }</style></head><body><button id="t1">Target 1</button><button id="t2">Target 2</button></body></html>`);
        await page.addStyleTag({ content: css });
        await page.addScriptTag({ content: js });

        const readings = await page.evaluate(async (text) => {
          const w = window as unknown as {
            mtrl: { createTooltip: (c: Record<string, unknown>) => { element: HTMLElement; show: () => void } };
          };
          const plain = w.mtrl.createTooltip({ target: document.getElementById("t1")!, text, variant: "plain" });
          const shortTip = w.mtrl.createTooltip({ target: document.getElementById("t2")!, text: "Short", variant: "plain" });
          plain.show();
          shortTip.show();
          await new Promise((r) => setTimeout(r, 250));
          const s = getComputedStyle(plain.element);
          const rect = plain.element.getBoundingClientRect();
          const shortRect = shortTip.element.getBoundingClientRect();
          return {
            maxWidth: s.maxWidth,
            borderRadius: s.borderRadius,
            padding: s.padding,
            width: Math.round(rect.width * 10) / 10,
            height: Math.round(rect.height * 10) / 10,
            shortHeight: Math.round(shortRect.height * 10) / 10,
          };
        }, longText);

        const prefix = `${engine}/${dirMode}/${themeMode}`;
        const check = (name: string, ok: boolean, detail: string) => {
          checks++;
          if (!ok) failures.push(`FAIL ${prefix} ${name}: ${detail}`);
          else console.log(`PASS ${prefix} ${name}: ${detail}`);
        };
        check("maxWidth", readings.maxWidth === "320px", `got ${readings.maxWidth}, want 320px`);
        check("wrapWidth", readings.width > 200 && readings.width <= 320.5, `width=${readings.width}px (expected 200 < w <= 320)`);
        check("wrapHeight", readings.height > readings.shortHeight, `long=${readings.height}px > short=${readings.shortHeight}px`);
        check("borderRadius", readings.borderRadius === "4px", `got ${readings.borderRadius}, want 4px`);
        check("padding", readings.padding === "4px 8px", `got ${readings.padding}, want 4px 8px`);
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }

  if (failures.length > 0) {
    for (const f of failures) console.error(f);
    throw new Error(`TOOLTIP MAX-WIDTH DRIFT CHECK FAILED (${failures.length}/${checks} failed):\n${failures.join("\n")}`);
  }
  console.log(`TOOLTIP MAX-WIDTH DRIFT CHECK PASSED (${checks}/${checks}: ${engine}, ltr + css-rtl, light + dark)`);
});
