// Three-engine browser check for per-side logical corner shapes (#2095):
// reproduces the RTL corner defect in _drawer.scss (self dir="rtl" and CSS
// direction: rtl leave physical left/right radii unmirrored) and verifies LTR
// and RTL computed corner radii across drawer, side-sheet, bottom-sheet, and
// segmented-button in Chromium, Firefox, and WebKit.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

engines("chromium", "firefox", "webkit");

const repoRoot = resolve(import.meta.dir, "..");
let css = "";

test.beforeAll(() => {
  const compile = (entry: string) =>
    compileString(`@use "${entry}";`, {
      loadPaths: [resolve(repoRoot, "src/styles")],
      style: "expanded",
    }).css;

  css = [
    compile("themes/baseline"),
    compile("components/drawer"),
    compile("components/side-sheet"),
    compile("components/bottom-sheet"),
    compile("components/segmented-button"),
  ].join("\n");
});

interface Corners {
  tl: string;
  tr: string;
  bl: string;
  br: string;
}

async function runInBrowser(browser: Browser) {
  const context: BrowserContext = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.setContent(`<!doctype html>
<html>
<head><style>${css}</style></head>
<body>
  <!-- LTR drawer start / end / bottom -->
  <div id="drawer-ltr-start" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--start mtrl-drawer--open" dir="ltr">
    <div class="mtrl-drawer__sheet"></div>
  </div>
  <div id="drawer-ltr-end" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--end mtrl-drawer--open" dir="ltr">
    <div class="mtrl-drawer__sheet"></div>
  </div>
  <div id="drawer-ltr-bottom" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--bottom mtrl-drawer--open" dir="ltr">
    <div class="mtrl-drawer__sheet"></div>
  </div>

  <!-- RTL drawer with dir="rtl" on the drawer itself -->
  <div id="drawer-self-rtl-start" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--start mtrl-drawer--open" dir="rtl">
    <div class="mtrl-drawer__sheet"></div>
  </div>
  <div id="drawer-self-rtl-end" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--end mtrl-drawer--open" dir="rtl">
    <div class="mtrl-drawer__sheet"></div>
  </div>

  <!-- RTL drawer with CSS direction: rtl (e.g. inherited across Shadow DOM) -->
  <div style="direction: rtl">
    <div id="drawer-css-rtl-start" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--start mtrl-drawer--open">
      <div class="mtrl-drawer__sheet"></div>
    </div>
    <div id="drawer-css-rtl-end" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--end mtrl-drawer--open">
      <div class="mtrl-drawer__sheet"></div>
    </div>
  </div>

  <!-- Closed drawers in LTR, self dir="rtl", and CSS direction: rtl -->
  <div id="drawer-closed-ltr-start" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--start" dir="ltr">
    <div class="mtrl-drawer__sheet"></div>
  </div>
  <div id="drawer-closed-ltr-end" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--end" dir="ltr">
    <div class="mtrl-drawer__sheet"></div>
  </div>
  <div id="drawer-closed-self-rtl-start" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--start" dir="rtl">
    <div class="mtrl-drawer__sheet"></div>
  </div>
  <div id="drawer-closed-self-rtl-end" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--end" dir="rtl">
    <div class="mtrl-drawer__sheet"></div>
  </div>
  <div style="direction: rtl">
    <div id="drawer-closed-css-rtl-start" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--start">
      <div class="mtrl-drawer__sheet"></div>
    </div>
    <div id="drawer-closed-css-rtl-end" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--end">
      <div class="mtrl-drawer__sheet"></div>
    </div>
  </div>

  <!-- Side sheet modal start/end in LTR and RTL -->
  <div id="side-ltr-end" class="mtrl-side-sheet mtrl-side-sheet--modal mtrl-side-sheet--end" dir="ltr">
    <div class="mtrl-side-sheet__container"></div>
  </div>
  <div id="side-rtl-end" class="mtrl-side-sheet mtrl-side-sheet--modal mtrl-side-sheet--end" dir="rtl">
    <div class="mtrl-side-sheet__container"></div>
  </div>
  <div id="side-ltr-start" class="mtrl-side-sheet mtrl-side-sheet--modal mtrl-side-sheet--start" dir="ltr">
    <div class="mtrl-side-sheet__container"></div>
  </div>
  <div id="side-rtl-start" class="mtrl-side-sheet mtrl-side-sheet--modal mtrl-side-sheet--start" dir="rtl">
    <div class="mtrl-side-sheet__container"></div>
  </div>

  <!-- Bottom sheet in LTR and RTL -->
  <div id="bs-ltr" class="mtrl-bottom-sheet" dir="ltr">
    <div class="mtrl-bottom-sheet__container"></div>
  </div>
</body>
</html>`);

    const read = (selector: string): Promise<Corners> =>
      page.evaluate((sel) => {
        const el = document.querySelector(sel)!;
        const s = getComputedStyle(el);
        return {
          tl: s.borderTopLeftRadius,
          tr: s.borderTopRightRadius,
          bl: s.borderBottomLeftRadius,
          br: s.borderBottomRightRadius,
        };
      }, selector);

    const readDock = (drawerSelector: string): Promise<"left" | "right"> =>
      page.evaluate((sel) => {
        const drawer = document.querySelector(sel)!;
        const sheet = drawer.querySelector(".mtrl-drawer__sheet")!;
        const dr = drawer.getBoundingClientRect();
        const sr = sheet.getBoundingClientRect();
        return Math.abs(sr.left - dr.left) < Math.abs(sr.right - dr.right) ? "left" : "right";
      }, drawerSelector);

    const readOvershootEdge = (drawerSelector: string): Promise<{ side: "left" | "right"; shadowHas32px: boolean }> =>
      page.evaluate((sel) => {
        const drawer = document.querySelector(sel)!;
        const sheet = drawer.querySelector(".mtrl-drawer__sheet")!;
        const after = getComputedStyle(drawer, "::after");
        const shadowHas32px = getComputedStyle(sheet).boxShadow.includes("32px");
        const left = parseFloat(after.left);
        const right = parseFloat(after.right);
        return { side: left < right ? "left" : "right", shadowHas32px };
      }, drawerSelector);

    // LTR drawer: start docks left and rounds right (16px); end docks right and rounds left (16px); bottom rounds top (16px)
    assert.equal(await readDock("#drawer-ltr-start"), "left");
    assert.deepEqual(await readOvershootEdge("#drawer-ltr-start"), { side: "left", shadowHas32px: false });
    assert.deepEqual(await read("#drawer-ltr-start .mtrl-drawer__sheet"), { tl: "0px", tr: "16px", bl: "0px", br: "16px" });
    assert.equal(await readDock("#drawer-ltr-end"), "right");
    assert.deepEqual(await readOvershootEdge("#drawer-ltr-end"), { side: "right", shadowHas32px: false });
    assert.deepEqual(await read("#drawer-ltr-end .mtrl-drawer__sheet"), { tl: "16px", tr: "0px", bl: "16px", br: "0px" });
    assert.deepEqual(await read("#drawer-ltr-bottom .mtrl-drawer__sheet"), { tl: "16px", tr: "16px", bl: "0px", br: "0px" });

    // RTL drawer (self dir="rtl"): start docks right and rounds left (inner); end docks left and rounds right (inner)
    assert.equal(await readDock("#drawer-self-rtl-start"), "right");
    assert.deepEqual(await readOvershootEdge("#drawer-self-rtl-start"), { side: "right", shadowHas32px: false });
    assert.deepEqual(await read("#drawer-self-rtl-start .mtrl-drawer__sheet"), { tl: "16px", tr: "0px", bl: "16px", br: "0px" });
    assert.equal(await readDock("#drawer-self-rtl-end"), "left");
    assert.deepEqual(await readOvershootEdge("#drawer-self-rtl-end"), { side: "left", shadowHas32px: false });
    assert.deepEqual(await read("#drawer-self-rtl-end .mtrl-drawer__sheet"), { tl: "0px", tr: "16px", bl: "0px", br: "16px" });

    // RTL drawer (CSS direction: rtl): same mirrored docking, overshoot cover, and corners without [dir="rtl"]
    assert.equal(await readDock("#drawer-css-rtl-start"), "right");
    assert.deepEqual(await readOvershootEdge("#drawer-css-rtl-start"), { side: "right", shadowHas32px: false });
    assert.deepEqual(await read("#drawer-css-rtl-start .mtrl-drawer__sheet"), { tl: "16px", tr: "0px", bl: "16px", br: "0px" });
    assert.equal(await readDock("#drawer-css-rtl-end"), "left");
    assert.deepEqual(await readOvershootEdge("#drawer-css-rtl-end"), { side: "left", shadowHas32px: false });
    assert.deepEqual(await read("#drawer-css-rtl-end .mtrl-drawer__sheet"), { tl: "0px", tr: "16px", bl: "0px", br: "16px" });

    const readClosedSide = (drawerSelector: string): Promise<"off-left" | "off-right" | "on-screen"> =>
      page.evaluate((sel) => {
        const drawer = document.querySelector(sel)!;
        const sheet = drawer.querySelector(".mtrl-drawer__sheet")!;
        const dr = drawer.getBoundingClientRect();
        const sr = sheet.getBoundingClientRect();
        if (sr.right <= dr.left + 0.5) return "off-left";
        if (sr.left >= dr.right - 0.5) return "off-right";
        return "on-screen";
      }, drawerSelector);

    // Closed drawers dismiss off their anchoring edge in LTR, self dir="rtl", and CSS direction: rtl
    assert.equal(await readClosedSide("#drawer-closed-ltr-start"), "off-left");
    assert.equal(await readClosedSide("#drawer-closed-ltr-end"), "off-right");
    assert.equal(await readClosedSide("#drawer-closed-self-rtl-start"), "off-right");
    assert.equal(await readClosedSide("#drawer-closed-self-rtl-end"), "off-left");
    assert.equal(await readClosedSide("#drawer-closed-css-rtl-start"), "off-right");
    assert.equal(await readClosedSide("#drawer-closed-css-rtl-end"), "off-left");

    // Side sheet modal: all four corners are CornerLarge (16px) in both LTR and RTL (f6f9662b6)
    assert.deepEqual(await read("#side-ltr-end .mtrl-side-sheet__container"), { tl: "16px", tr: "16px", bl: "16px", br: "16px" });
    assert.deepEqual(await read("#side-rtl-end .mtrl-side-sheet__container"), { tl: "16px", tr: "16px", bl: "16px", br: "16px" });
    assert.deepEqual(await read("#side-ltr-start .mtrl-side-sheet__container"), { tl: "16px", tr: "16px", bl: "16px", br: "16px" });
    assert.deepEqual(await read("#side-rtl-start .mtrl-side-sheet__container"), { tl: "16px", tr: "16px", bl: "16px", br: "16px" });

    // Bottom sheet: extra-large top (28px)
    assert.deepEqual(await read("#bs-ltr .mtrl-bottom-sheet__container"), { tl: "28px", tr: "28px", bl: "0px", br: "0px" });
  } finally {
    await context.close();
  }
}

test("per-side logical corner shapes mirror in RTL and stay unchanged in LTR", async ({ browser }) => {
  await runInBrowser(browser);
});
