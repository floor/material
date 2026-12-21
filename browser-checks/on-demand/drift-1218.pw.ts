/**
 * Drift check for M3 flexible app-bar scrolled container elevation
 * (m3.material.io/components/app-bars/specs, App bar - Common,
 * md.comp.app-bar.on-scroll.container.elevation = Level2 / 3dp;
 * Compose AppBarTokens.kt:52 OnScrollContainerElevation = Level2).
 *
 * Runs in Chromium and WebKit, LTR and CSS-only RTL (no dir attribute), light and dark.
 *
 * Converted from scripts/check-drift-1218.ts: its loop over Chromium and WebKit
 * is the project; it opened a page with options per case, so it takes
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
    entrypoints: ["drift-app-bar-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^drift-app-bar-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-app-bar-entry.ts") }));
        build.onLoad({ filter: /drift-app-bar-entry\.ts$/ }, () => ({ contents: entrySource, loader: "ts" }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

engines("chromium", "webkit");

test("app bar drift #1218", async ({ launchBrowser, browserName }) => {
  const failures: string[] = [];
  let checks = 0;

  const browser = await launchBrowser();
  try {
    for (const dirMode of ["ltr", "css-rtl"] as const) {
      for (const themeMode of ["light", "dark"] as const) {
        const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
        await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="${themeMode}"><head><meta charset="utf-8"><style>${
          dirMode === "css-rtl" ? "body { direction: rtl; }" : ""
        }</style></head><body><div id="host"></div></body></html>`);
        await page.addStyleTag({ content: css });
        await page.addScriptTag({ content: js });

        const readings = await page.evaluate(async () => {
          const w = window as unknown as {
            mtrl: {
              createTopAppBar: (c: Record<string, unknown>) => { element: HTMLElement; setScrollState: (s: boolean) => void };
            };
          };
          const host = document.getElementById("host")!;
          const refBar = w.mtrl.createTopAppBar({ type: "small", title: "Ref" });
          host.append(refBar.element);
          refBar.setScrollState(true);

          const bars = (["medium-flexible", "large-flexible"] as const).map((type) => {
            const bar = w.mtrl.createTopAppBar({ type, title: "Title", subtitle: "Details" });
            host.append(bar.element);
            const restingShadow = getComputedStyle(bar.element).boxShadow;
            bar.setScrollState(true);
            return { type, bar, restingShadow };
          });
          // The shadow is a 0.3s transition that starts with the next frame, which
          // a busy page can hold back: wait for the transitions, not for a time.
          await Promise.all([refBar, ...bars.map(({ bar }) => bar)]
            .flatMap(({ element }) => element.getAnimations())
            .map((animation) => animation.finished));
          const expectedShadow = getComputedStyle(refBar.element).boxShadow;
          return bars.map(({ type, bar, restingShadow }) => ({
            type,
            restingShadow,
            scrolledShadow: getComputedStyle(bar.element).boxShadow,
            expectedShadow,
          }));
        });

        for (const r of readings) {
          const label = `${browserName}/${dirMode}/${themeMode}/${r.type}`;
          checks += 2;
          if (r.restingShadow !== "none") {
            failures.push(`FAIL ${label} resting: got ${r.restingShadow}, want none`);
          } else {
            console.log(`PASS ${label} resting: none`);
          }
          if (r.scrolledShadow === "none" || r.scrolledShadow !== r.expectedShadow) {
            failures.push(`FAIL ${label} scrolled: got ${r.scrolledShadow}, want ${r.expectedShadow}`);
          } else {
            console.log(`PASS ${label} scrolled: matches Level2`);
          }
        }
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }

  if (failures.length > 0) {
    for (const f of failures) console.error(f);
    throw new Error(`APP-BAR DRIFT CHECK FAILED (${failures.length}/${checks} failed)`);
  }
  console.log(`APP-BAR DRIFT CHECK PASSED (${checks}/${checks}: chromium + webkit, ltr + css-rtl, light + dark)`);
});
