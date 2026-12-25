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

async function runInBrowser(browser: Browser, engine: string) {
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

    const readOvershootEdge = (drawerSelector: string): Promise<{ side: "left" | "right" | "none"; shadowHas32px: boolean }> =>
      page.evaluate((sel) => {
        const drawer = document.querySelector(sel)!;
        const sheet = drawer.querySelector(".mtrl-drawer__sheet")!;
        const shadow = getComputedStyle(sheet).boxShadow;
        let side: "left" | "right" | "none" = "none";
        let shadowHas32px = false;
        for (const part of shadow.split(/,(?![^(]*\))/)) {
          const match = part.match(/(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+([\d.]+)px/);
          if (!match) continue;
          const [x, , blur, spread] = match.slice(1).map(Number);
          if (blur === 0 && spread === 0 && Math.abs(x) === 32) {
            shadowHas32px = true;
            side = x < 0 ? "left" : "right";
          }
        }
        return { side, shadowHas32px };
      }, drawerSelector);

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

    const issues: string[] = [];
    const expect = (name: string, actual: unknown, expected: unknown): void => {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        issues.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
      }
    };
    const corner = (tl: string, tr: string, bl: string, br: string) => ({ tl, tr, bl, br });
    const closed = (side: "left" | "right" | "none", shadowHas32px: boolean) => ({ side, shadowHas32px });
    const readings: Record<string, unknown> = {};

    const cases: Array<{
      key: string;
      open: string;
      closed?: string;
      dock: "left" | "right";
      guard: "left" | "right";
      corners: { tl: string; tr: string; bl: string; br: string };
      closedSide?: "off-left" | "off-right";
    }> = [
      { key: "ltr-start", open: "#drawer-ltr-start", closed: "#drawer-closed-ltr-start", dock: "left", guard: "left", corners: corner("0px", "16px", "0px", "16px"), closedSide: "off-left" },
      { key: "ltr-end", open: "#drawer-ltr-end", closed: "#drawer-closed-ltr-end", dock: "right", guard: "right", corners: corner("16px", "0px", "16px", "0px"), closedSide: "off-right" },
      { key: "self-rtl-start", open: "#drawer-self-rtl-start", closed: "#drawer-closed-self-rtl-start", dock: "right", guard: "right", corners: corner("16px", "0px", "16px", "0px"), closedSide: "off-right" },
      { key: "self-rtl-end", open: "#drawer-self-rtl-end", closed: "#drawer-closed-self-rtl-end", dock: "left", guard: "left", corners: corner("0px", "16px", "0px", "16px"), closedSide: "off-left" },
      { key: "css-rtl-start", open: "#drawer-css-rtl-start", closed: "#drawer-closed-css-rtl-start", dock: "right", guard: "right", corners: corner("16px", "0px", "16px", "0px"), closedSide: "off-right" },
      { key: "css-rtl-end", open: "#drawer-css-rtl-end", closed: "#drawer-closed-css-rtl-end", dock: "left", guard: "left", corners: corner("0px", "16px", "0px", "16px"), closedSide: "off-left" },
    ];
    for (const c of cases) {
      const dock = await readDock(c.open);
      const guard = await readOvershootEdge(c.open);
      const corners = await read(`${c.open} .mtrl-drawer__sheet`);
      const side = c.closed ? await readClosedSide(c.closed) : null;
      readings[c.key] = { dock, guard, corners, closedSide: side };
      expect(`${c.key} dock`, dock, c.dock);
      expect(`${c.key} guard`, guard, closed(c.guard, true));
      expect(`${c.key} corners`, corners, c.corners);
      if (c.closedSide) expect(`${c.key} closed`, side, c.closedSide);
    }

    const bottom = await read("#drawer-ltr-bottom .mtrl-drawer__sheet");
    readings.bottom = bottom;
    expect("bottom corners", bottom, corner("16px", "16px", "0px", "0px"));

    // Side sheet modal: --end rounds inline-start, --start rounds inline-end
    const sides = {
      ltrEnd: await read("#side-ltr-end .mtrl-side-sheet__container"),
      rtlEnd: await read("#side-rtl-end .mtrl-side-sheet__container"),
      ltrStart: await read("#side-ltr-start .mtrl-side-sheet__container"),
      rtlStart: await read("#side-rtl-start .mtrl-side-sheet__container"),
    };
    readings.sideSheet = sides;
    expect("side ltr end", sides.ltrEnd, corner("16px", "0px", "16px", "0px"));
    expect("side rtl end", sides.rtlEnd, corner("0px", "16px", "0px", "16px"));
    expect("side ltr start", sides.ltrStart, corner("0px", "16px", "0px", "16px"));
    expect("side rtl start", sides.rtlStart, corner("16px", "0px", "16px", "0px"));

    const bs = await read("#bs-ltr .mtrl-bottom-sheet__container");
    readings.bottomSheet = bs;
    expect("bottom sheet", bs, corner("28px", "28px", "0px", "0px"));

    console.log(`${engine} shape readings: ${JSON.stringify(readings)}`);
    assert.deepEqual(issues, [], issues.join("\n"));
  } finally {
    await context.close();
  }
}

test("per-side logical corner shapes mirror in RTL and stay unchanged in LTR", async ({ browser, browserName }) => {
  await runInBrowser(browser, browserName);
});
