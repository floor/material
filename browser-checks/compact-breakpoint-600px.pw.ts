// Verifies M3 compact/medium boundary at 600px
// (https://m3.material.io/foundations/layout/breakpoints/overview, read 2026-12-23):
// Compact is < 600dp and Medium starts at 600dp (600-839dp).
// At 599px (compact), dialog, top-app-bar[data-inset-layout="wide"], and
// extended-fab--center-mobile apply compact rules; at 600px and 601px (medium),
// they must not — both on the shipped dist/styles.css and after a downstream
// Bun.build({ minify: true }) CSS pass (which lowers `(width < 600px)` to
// `max-width: 599.999px`, matching at 600px in Chromium).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distStylesPath = resolve(root, "dist/styles.css");

let shippedCss = "";
let reMinifiedCss = "";

test.beforeAll(() => {
  shippedCss = readFileSync(distStylesPath, "utf8");
  reMinifiedCss = execFileSync("bun", ["build", distStylesPath, "--minify"], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.ok(reMinifiedCss.length > 0, "bun build --minify produced empty CSS");
});

const htmlFor = (css: string) => `<!doctype html>
<html lang="en" data-theme="baseline">
<head>
  <meta charset="utf-8">
  <style>${css}\nhtml, body { margin: 0; }</style>
</head>
<body>
  <div class="mtrl-dialog" id="dlg">Dialog</div>
  <div class="mtrl-dialog__overlay" id="fs-overlay" style="position:static;opacity:1;visibility:visible;">
    <div class="mtrl-dialog mtrl-dialog--fullscreen" id="fs-dlg">Fullscreen</div>
  </div>
  <header class="mtrl-top-app-bar" data-inset-layout="wide" id="bar">
    <div class="mtrl-top-app-bar__leading"><button>B</button></div>
  </header>
  <button class="mtrl-extended-fab mtrl-extended-fab--center-mobile" id="fab">Create</button>
</body>
</html>`;

for (const mode of ["dist/styles.css", "Bun.build minified dist/styles.css"] as const) {
  test(`compact media queries apply at 599px and stop at 600px and 601px (${mode})`, async ({ page, browserName }) => {
    const css = mode === "dist/styles.css" ? shippedCss : reMinifiedCss;
    await page.setContent(htmlFor(css));

    const measureAt = async (width: number) => {
      await page.setViewportSize({ width, height: 720 });
      await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
      return page.evaluate(() => {
        const dlg = getComputedStyle(document.getElementById("dlg")!);
        const fsOverlay = getComputedStyle(document.getElementById("fs-overlay")!);
        const fsDlg = getComputedStyle(document.getElementById("fs-dlg")!);
        const bar = getComputedStyle(document.getElementById("bar")!);
        const fab = getComputedStyle(document.getElementById("fab")!);
        return {
          dialogWidth: Math.round(parseFloat(dlg.width)),
          dialogMarginTop: Math.round(parseFloat(dlg.marginTop)),
          fullscreenOverlayPadding: Math.round(parseFloat(fsOverlay.paddingLeft)),
          fullscreenDialogMinWidth: Math.round(parseFloat(fsDlg.minWidth)),
          topAppBarPaddingLeft: Math.round(parseFloat(bar.paddingLeft)),
          extendedFabTransform: fab.transform,
        };
      });
    };

    const at599 = await measureAt(599);
    const at600 = await measureAt(600);
    const at601 = await measureAt(601);

    // 599px is compact (< 600dp)
    assert.equal(at599.dialogWidth, 567, `${browserName} (${mode}) 599px dialog width should be calc(100% - 32px) = 567px`);
    assert.equal(at599.dialogMarginTop, 16, `${browserName} (${mode}) 599px dialog margin-top should be 16px`);
    assert.equal(at599.fullscreenOverlayPadding, 0, `${browserName} (${mode}) 599px fullscreen overlay padding should be 0px`);
    assert.equal(at599.fullscreenDialogMinWidth, 0, `${browserName} (${mode}) 599px fullscreen dialog min-width should be 0px`);
    assert.equal(at599.topAppBarPaddingLeft, 12, `${browserName} (${mode}) 599px wide top-app-bar padding-left should be 12px`);
    assert.notEqual(at599.extendedFabTransform, "none", `${browserName} (${mode}) 599px extended-fab--center-mobile should translateX(-50%)`);

    // 600px is medium (600-839dp): must match 601px, not 599px
    assert.equal(at600.dialogWidth, 560, `${browserName} (${mode}) 600px dialog width should be 560px (medium), got ${at600.dialogWidth}`);
    assert.equal(at600.dialogMarginTop, 0, `${browserName} (${mode}) 600px dialog margin-top should be 0px (medium), got ${at600.dialogMarginTop}`);
    assert.ok(at600.fullscreenOverlayPadding > 0, `${browserName} (${mode}) 600px fullscreen overlay padding should be non-zero (medium), got ${at600.fullscreenOverlayPadding}`);
    assert.equal(at600.fullscreenOverlayPadding, at601.fullscreenOverlayPadding, `${browserName} (${mode}) 600px fullscreen overlay padding should match 601px`);
    assert.equal(at600.fullscreenDialogMinWidth, at601.fullscreenDialogMinWidth, `${browserName} (${mode}) 600px fullscreen dialog min-width should match 601px`);
    assert.equal(at600.topAppBarPaddingLeft, 16, `${browserName} (${mode}) 600px wide top-app-bar padding-left should be 16px (medium), got ${at600.topAppBarPaddingLeft}`);
    assert.equal(at600.extendedFabTransform, "none", `${browserName} (${mode}) 600px extended-fab--center-mobile transform should be none (medium), got ${at600.extendedFabTransform}`);

    // 601px is medium
    assert.equal(at601.dialogWidth, 560, `${browserName} (${mode}) 601px dialog width should be 560px`);
    assert.equal(at601.dialogMarginTop, 0, `${browserName} (${mode}) 601px dialog margin-top should be 0px`);
    assert.ok(at601.fullscreenOverlayPadding > 0, `${browserName} (${mode}) 601px fullscreen overlay padding should be non-zero`);
    assert.equal(at601.topAppBarPaddingLeft, 16, `${browserName} (${mode}) 601px wide top-app-bar padding-left should be 16px`);
    assert.equal(at601.extendedFabTransform, "none", `${browserName} (${mode}) 601px extended-fab--center-mobile transform should be none`);
  });
}
