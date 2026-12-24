/**
 * Drift check for M3 navigation drawer active item label weight
 * (m3.material.io/components/navigation-drawer/specs, snapshot 2026-11-19_06-20-01):
 * md.comp.navigation-drawer.active.label-text.weight = LabelLargeProminent (700; Compose: 500).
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
let css: string;
let js: string;

test.beforeAll(async () => {
  css = sass.compileString(`@use "main" as sheet;`, {
    loadPaths: [resolve(repoRoot, "src/styles"), repoRoot],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

  const bundle = await Bun.build({
    entrypoints: ["drift-drawer-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^drift-drawer-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-drawer-entry.ts") }));
        build.onLoad({ filter: /drift-drawer-entry\.ts$/ }, () => ({ contents: entrySource, loader: "ts" }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

test("navigation drawer active item label weight drift check", async ({ launchBrowser, browserName: engine }) => {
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

        const reading = await page.evaluate(() => {
          const w = window as unknown as {
            mtrl: { createDrawer: (c: Record<string, unknown>) => { element: HTMLElement } };
          };
          const drawer = w.mtrl.createDrawer({
            open: true,
            items: [
              { id: "home", label: "Home", active: true },
              { id: "sent", label: "Sent" },
            ],
          });
          document.getElementById("host")!.append(drawer.element);
          const active = drawer.element.querySelector<HTMLElement>('.mtrl-drawer__item[data-id="home"] .mtrl-drawer__item-label')!;
          const inactive = drawer.element.querySelector<HTMLElement>('.mtrl-drawer__item[data-id="sent"] .mtrl-drawer__item-label')!;
          return {
            activeWeight: getComputedStyle(active).fontWeight,
            inactiveWeight: getComputedStyle(inactive).fontWeight,
          };
        });

        const prefix = `${engine}/${dirMode}/${themeMode}`;
        checks += 2;
        if (reading.activeWeight !== "700") failures.push(`FAIL ${prefix} activeWeight: got ${reading.activeWeight}, want 700`);
        else console.log(`PASS ${prefix} activeWeight: ${reading.activeWeight}`);
        if (reading.inactiveWeight !== "500") failures.push(`FAIL ${prefix} inactiveWeight: got ${reading.inactiveWeight}, want 500`);
        else console.log(`PASS ${prefix} inactiveWeight: ${reading.inactiveWeight}`);
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }

  if (failures.length > 0) {
    for (const f of failures) console.error(f);
    throw new Error(`DRAWER LABEL WEIGHT DRIFT CHECK FAILED (${failures.length}/${checks} failed):\n${failures.join("\n")}`);
  }
  console.log(`DRAWER LABEL WEIGHT DRIFT CHECK PASSED (${checks}/${checks}: ${engine}, ltr + css-rtl, light + dark)`);
});
