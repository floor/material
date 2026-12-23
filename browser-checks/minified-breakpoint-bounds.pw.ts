// M3 window size class bounds survive the shipped stylesheet's minification
// (https://m3.material.io/foundations/layout/breakpoints/overview, read 2026-12-23):
// compact is < 600px, medium is 600-839px and expanded starts at 840px.
// Media Queries Level 4 `(width < 600px)` is exact as shipped, but a
// downstream CSS minify lowers it to `(max-width: 599.999px)`, which Chromium
// matches at a 600px viewport; the stylesheets emit `not (width >= 600px)`
// instead, which minifies to the exact `not (min-width: 600px)`. This check
// measures both the built dist/styles.css as shipped and the same sheet after
// that minifier at the compact/medium (599/600/601px) and medium/expanded
// (839/840px) boundaries in all three engines.
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
let shipped = "";
let minified = "";

test.beforeAll(async () => {
  const built = resolve(root, "dist/styles.css");
  shipped = await Bun.file(built).text();
  const result = await Bun.build({ entrypoints: [built], format: "esm", target: "browser", minify: true });
  assert(result.success, String(result.logs));
  const output = result.outputs.find(item => item.path.endsWith(".css"));
  assert(output, "the minified stylesheet was produced");
  minified = await output.text();
});

const html = (css: string) => `<!doctype html>
<html lang="en" data-theme="baseline">
<head>
  <meta charset="utf-8">
  <style>html, body { margin: 0; }</style>
  <style>${css}</style>
</head>
<body>
  <div class="mtrl-dialog" id="dlg">Dialog</div>
  <header class="mtrl-top-app-bar" data-inset-layout="wide" id="bar">
    <div class="mtrl-top-app-bar__leading"><button>B</button></div>
  </header>
  <button class="mtrl-extended-fab mtrl-extended-fab--center-mobile" id="fab">Create</button>
  <div class="mtrl-snackbar mtrl-snackbar--start mtrl-snackbar--visible" id="snack">Message</div>
  <div class="mtrl-hide-md-down" id="hide-md-down">down</div>
  <div class="mtrl-show-md-down" id="show-md-down">down</div>
  <div class="mtrl-hide-md-up" id="hide-md-up">up</div>
  <div class="mtrl-show-md-up" id="show-md-up">up</div>
</body>
</html>`;

const measureAt = (target: Page, width: number) =>
  target.setViewportSize({ width, height: 720 })
    .then(() => target.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))))
    .then(() => target.evaluate(() => {
      const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
      const snack = box("snack");
      const display = (id: string) => getComputedStyle(document.getElementById(id)!).display;
      return {
        dialogWidth: Math.round(parseFloat(getComputedStyle(document.getElementById("dlg")!).width)),
        dialogMarginTop: Math.round(parseFloat(getComputedStyle(document.getElementById("dlg")!).marginTop)),
        topAppBarPaddingLeft: Math.round(parseFloat(getComputedStyle(document.getElementById("bar")!).paddingLeft)),
        extendedFabTransform: getComputedStyle(document.getElementById("fab")!).transform,
        snackbarWidth: Math.round(snack.width),
        snackbarRight: Math.round(innerWidth - snack.right),
        hideMdDown: display("hide-md-down"),
        showMdDown: display("show-md-down"),
        hideMdUp: display("hide-md-up"),
        showMdUp: display("show-md-up"),
      };
    }));

for (const label of ["shipped", "minified"] as const) {
  test(`the ${label} stylesheet keeps the 600px and 840px bounds exact`, async ({ page, browserName }) => {
    const css = label === "shipped" ? shipped : minified;
    assert(css.length > 1000, `${label} stylesheet loaded (${css.length} chars)`);
    assert.match(css, /@media[^{]*not\s*\([^{]*600px[^{]*\{\s*\.mtrl-snackbar/, `${label} stylesheet carries the compact snackbar rule`);
    await page.setContent(html(css));
    for (const width of [599, 600, 601]) {
      const measured = await measureAt(page, width);
      const compact = width < 600;
      assert.equal(measured.dialogWidth, compact ? 567 : 560, `${browserName} ${label} ${width}px dialog width`);
      assert.equal(measured.dialogMarginTop, compact ? 16 : 0, `${browserName} ${label} ${width}px dialog margin-top`);
      assert.equal(measured.topAppBarPaddingLeft, compact ? 12 : 16, `${browserName} ${label} ${width}px top-app-bar padding-left`);
      if (compact) {
        assert.notEqual(measured.extendedFabTransform, "none", `${browserName} ${label} ${width}px extended-fab--center-mobile is compact`);
        assert.equal(measured.snackbarWidth, 567, `${browserName} ${label} ${width}px snackbar compact width`);
      } else {
        assert.equal(measured.extendedFabTransform, "none", `${browserName} ${label} ${width}px extended-fab--center-mobile is medium`);
        assert.equal(measured.snackbarWidth, 320, `${browserName} ${label} ${width}px snackbar medium width`);
        assert.equal(measured.snackbarRight, width - 16 - 320, `${browserName} ${label} ${width}px snackbar medium right inset`);
      }
    }

    for (const width of [839, 840]) {
      const measured = await measureAt(page, width);
      const belowExpanded = width < 840;
      assert.equal(measured.hideMdDown, belowExpanded ? "none" : "block", `${browserName} ${label} ${width}px hide-md-down`);
      assert.equal(measured.showMdDown, belowExpanded ? "block" : "none", `${browserName} ${label} ${width}px show-md-down`);
      assert.equal(measured.hideMdUp, belowExpanded ? "block" : "none", `${browserName} ${label} ${width}px hide-md-up`);
      assert.equal(measured.showMdUp, belowExpanded ? "none" : "block", `${browserName} ${label} ${width}px show-md-up`);
    }
  });
}
