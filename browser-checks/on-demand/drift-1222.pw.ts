/**
 * Drift check for M3 bottom sheet side margins when viewport exceeds 640dp
 * (m3.material.io/components/bottom-sheets/specs, Measurements, snapshot 2026-11-19_06-20-01):
 * "Bottom sheets span the full window width up to 640dp. When the window width exceeds
 * 640dp, bottom sheets adjust to have a top margin of 56dp and side margins of 56dp."
 *
 * Verifies modal and standard bottom sheets at 600px (full width, 0px clearance),
 * 700px (588px width, 56px side clearance), and 800px (640px width, 80px clearance),
 * across Chromium and WebKit, LTR and CSS-only RTL.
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
    entrypoints: ["drift-bs-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^drift-bs-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-bs-entry.ts") }));
        build.onLoad({ filter: /drift-bs-entry\.ts$/ }, () => ({ contents: entrySource, loader: "ts" }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

test("bottom sheet side margins drift check", async ({ launchBrowser, browserName: engine }) => {
  const failures: string[] = [];
  let checks = 0;

  const browser = await launchBrowser();
  try {
    for (const dirMode of ["ltr", "css-rtl"] as const) {
      for (const [vw, wantWidth, wantSide] of [[600, 600, 0], [700, 588, 56], [800, 640, 80]] as const) {
        const page = await browser.newPage({ viewport: { width: vw, height: 600 } });
        await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8"><style>body{margin:0;${
          dirMode === "css-rtl" ? "direction:rtl;" : ""
        }}</style></head><body></body></html>`);
        await page.addStyleTag({ content: css });
        await page.addScriptTag({ content: js });

        const readings = await page.evaluate(async () => {
          const w = window as unknown as {
            mtrl: { createBottomSheet: (c: Record<string, unknown>) => { element: HTMLElement; open: () => void; destroy: () => void } };
          };
          const out: Array<{ variant: string; width: number; left: number; right: number }> = [];
          for (const variant of ["modal", "standard"] as const) {
            const bs = w.mtrl.createBottomSheet({ variant, content: "<p>Body</p>" });
            bs.open();
            await new Promise((r) => setTimeout(r, 350));
            const container = bs.element.querySelector<HTMLElement>(".mtrl-bottom-sheet__container")!;
            const rect = container.getBoundingClientRect();
            out.push({
              variant,
              width: Math.round(rect.width * 10) / 10,
              left: Math.round(rect.left * 10) / 10,
              right: Math.round((window.innerWidth - rect.right) * 10) / 10,
            });
            bs.destroy();
          }
          return out;
        });

        for (const r of readings) {
          const prefix = `${engine}/${dirMode}/${vw}px/${r.variant}`;
          checks += 3;
          if (Math.abs(r.width - wantWidth) > 0.5) failures.push(`FAIL ${prefix} width: got ${r.width}, want ${wantWidth}`);
          else console.log(`PASS ${prefix} width: ${r.width}`);
          if (Math.abs(r.left - wantSide) > 0.5) failures.push(`FAIL ${prefix} left: got ${r.left}, want ${wantSide}`);
          else console.log(`PASS ${prefix} left: ${r.left}`);
          if (Math.abs(r.right - wantSide) > 0.5) failures.push(`FAIL ${prefix} right: got ${r.right}, want ${wantSide}`);
          else console.log(`PASS ${prefix} right: ${r.right}`);
        }
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }

  if (failures.length > 0) {
    for (const f of failures) console.error(f);
    throw new Error(`BOTTOM-SHEET MARGINS DRIFT CHECK FAILED (${failures.length}/${checks} failed):\n${failures.join("\n")}`);
  }
  console.log(`BOTTOM-SHEET MARGINS DRIFT CHECK PASSED (${checks}/${checks}: ${engine}, ltr + css-rtl)`);
});
