// Verifies M3 compact/medium boundary at 600px
// (https://m3.material.io/foundations/layout/breakpoints/overview, read 2026-12-23):
// Compact is < 600dp and Medium starts at 600dp (600-839dp).
// At 599px (compact), dialog, top-app-bar[data-inset-layout="wide"], and
// extended-fab--center-mobile apply compact rules; at 600px and 601px (medium),
// they must not.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";

import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
let css: string;

test.beforeAll(() => {
  const compile = (mod: string) =>
    sass.compileString(`@use "${mod}";`, {
      loadPaths: [resolve(root, "src/styles")],
      style: "compressed",
      logger: sass.Logger.silent,
    }).css;

  css = [
    compile("themes/baseline"),
    compile("base/reset"),
    compile("components/dialog"),
    compile("components/top-app-bar"),
    compile("components/extended-fab"),
  ].join("\n");
});

const html = () => `<!doctype html>
<html lang="en" data-theme="baseline">
<head>
  <meta charset="utf-8">
  <style>${css}\nhtml, body { margin: 0; }</style>
</head>
<body>
  <div class="mtrl-dialog" id="dlg">Dialog</div>
  <header class="mtrl-top-app-bar" data-inset-layout="wide" id="bar">
    <div class="mtrl-top-app-bar__leading"><button>B</button></div>
  </header>
  <button class="mtrl-extended-fab mtrl-extended-fab--center-mobile" id="fab">Create</button>
</body>
</html>`;

test("compact media queries apply at 599px and stop at 600px and 601px", async ({ page, browserName }) => {
  await page.setContent(html());

  const measureAt = async (width: number) => {
    await page.setViewportSize({ width, height: 720 });
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    return page.evaluate(() => {
      const dlg = getComputedStyle(document.getElementById("dlg")!);
      const bar = getComputedStyle(document.getElementById("bar")!);
      const fab = getComputedStyle(document.getElementById("fab")!);
      return {
        dialogWidth: Math.round(parseFloat(dlg.width)),
        dialogMarginTop: Math.round(parseFloat(dlg.marginTop)),
        topAppBarPaddingLeft: Math.round(parseFloat(bar.paddingLeft)),
        extendedFabTransform: fab.transform,
      };
    });
  };

  const at599 = await measureAt(599);
  const at600 = await measureAt(600);
  const at601 = await measureAt(601);

  // 599px is compact (< 600dp)
  assert.equal(at599.dialogWidth, 567, `${browserName} 599px dialog width should be calc(100% - 32px) = 567px`);
  assert.equal(at599.dialogMarginTop, 16, `${browserName} 599px dialog margin-top should be 16px`);
  assert.equal(at599.topAppBarPaddingLeft, 12, `${browserName} 599px wide top-app-bar padding-left should be 12px`);
  assert.notEqual(at599.extendedFabTransform, "none", `${browserName} 599px extended-fab--center-mobile should translateX(-50%)`);

  // 600px is medium (600-839dp): must match 601px, not 599px
  assert.equal(at600.dialogWidth, 560, `${browserName} 600px dialog width should be 560px (medium), got ${at600.dialogWidth}`);
  assert.equal(at600.dialogMarginTop, 0, `${browserName} 600px dialog margin-top should be 0px (medium), got ${at600.dialogMarginTop}`);
  assert.equal(at600.topAppBarPaddingLeft, 16, `${browserName} 600px wide top-app-bar padding-left should be 16px (medium), got ${at600.topAppBarPaddingLeft}`);
  assert.equal(at600.extendedFabTransform, "none", `${browserName} 600px extended-fab--center-mobile transform should be none (medium), got ${at600.extendedFabTransform}`);

  // 601px is medium
  assert.equal(at601.dialogWidth, 560, `${browserName} 601px dialog width should be 560px`);
  assert.equal(at601.dialogMarginTop, 0, `${browserName} 601px dialog margin-top should be 0px`);
  assert.equal(at601.topAppBarPaddingLeft, 16, `${browserName} 601px wide top-app-bar padding-left should be 16px`);
  assert.equal(at601.extendedFabTransform, "none", `${browserName} 601px extended-fab--center-mobile transform should be none`);
});
