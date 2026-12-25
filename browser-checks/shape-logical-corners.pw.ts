// Three-engine browser check for drawer docking, corner shapes, the overshoot
// guard and the closed side following one direction source: LTR, dir="rtl" on
// the drawer or an ancestor, an LTR island under dir="rtl", and a factory
// drawer under an inherited CSS direction: rtl with no dir attribute. Also
// verifies the side sheet and bottom sheet corner shapes stay as specified.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

engines("chromium", "firefox", "webkit");

const repoRoot = resolve(import.meta.dir, "..");
let css = "";
let js = "";

test.beforeAll(async () => {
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
  ].join("\n");

  const bundle = await Bun.build({
    entrypoints: ["shape-logical-corners-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^shape-logical-corners-entry\.ts$/ }, () => ({ path: "shape-logical-corners-entry.ts", namespace: "shape-logical-corners" }));
        build.onLoad({ filter: /.*/, namespace: "shape-logical-corners" }, () => ({
          contents: `import createDrawer from ${JSON.stringify(resolve(repoRoot, "src/components/drawer/index.ts"))};
window.createDrawer = createDrawer;`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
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
  <!-- Bottom drawer in LTR -->
  <div id="drawer-ltr-bottom" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--bottom mtrl-drawer--open" dir="ltr">
    <div class="mtrl-drawer__sheet"></div>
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
    await page.addScriptTag({ content: js });

    const mounted = await page.evaluate(() => {
      const createDrawer = (window as unknown as {
        createDrawer: (config: object) => { element: HTMLElement };
      }).createDrawer;
      document.body.style.margin = "0";
      const specs: Array<{
        key: string;
        wrapper?: { dir?: string; style?: string };
        root?: { dir?: string; style?: string };
      }> = [
        { key: "ltr", wrapper: { dir: "ltr" } },
        { key: "self-rtl", root: { dir: "rtl" } },
        { key: "inherited-rtl", wrapper: { dir: "rtl" } },
        { key: "css-rtl", wrapper: { style: "direction: rtl" } },
        { key: "ltr-island", wrapper: { dir: "rtl" }, root: { style: "direction: ltr" } },
      ];
      const ids: string[] = [];
      for (const spec of specs) {
        const wrapper = document.createElement("div");
        if (spec.wrapper?.dir) wrapper.setAttribute("dir", spec.wrapper.dir);
        if (spec.wrapper?.style) wrapper.style.cssText = spec.wrapper.style;
        document.body.append(wrapper);
        for (const position of ["start", "end"]) {
          for (const open of [true, false]) {
            const drawer = createDrawer({
              variant: "modal",
              position,
              open,
              headline: "Drawer",
              items: [{ id: "one", label: "One" }],
            });
            const id = `${spec.key}-${position}-${open ? "open" : "closed"}`;
            drawer.element.id = id;
            if (spec.root?.dir) drawer.element.setAttribute("dir", spec.root.dir);
            if (spec.root?.style) drawer.element.style.cssText = spec.root.style;
            wrapper.append(drawer.element);
            ids.push(id);
          }
        }
      }
      return ids;
    });
    // Let the direction tracker's observer callback write the root classes.
    const expectedClasses = Object.fromEntries(mounted.map((id) => [
      id,
      id.startsWith("ltr-island-") ? "mtrl-ltr" : id.startsWith("ltr-") ? "" : "mtrl-rtl",
    ]));
    await page.waitForFunction((expected: Record<string, string>) => Object.entries(expected).every(([id, expectedClass]) => {
      const root = document.getElementById(id)!;
      const actual = ["mtrl-rtl", "mtrl-ltr"].filter((name) => root.classList.contains(name)).join(" ");
      return actual === expectedClass;
    }), expectedClasses, { timeout: 5000 });
    // A direction class written after the first style calculation moves a
    // closed sheet to its new side on the transition; read once it settles.
    await page.evaluate(async () => {
      await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {})));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    });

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
        const evalLength = (token: string): number | null => {
          const trimmed = token.trim();
          if (/^calc\(/.test(trimmed)) {
            const inner = trimmed.slice(5, -1).replace(/px/g, "");
            try {
              const value = Number(Function(`"use strict"; return (${inner});`)());
              return Number.isFinite(value) ? value : null;
            } catch {
              return null;
            }
          }
          const match = trimmed.match(/^(-?[\d.]+)px$/);
          return match ? Number(match[1]) : null;
        };
        let side: "left" | "right" | "none" = "none";
        let shadowHas32px = false;
        for (const part of shadow.split(/,(?![^(]*\))/)) {
          const match = part.match(/(calc\([^)]*\)|-?[\d.]+px)\s+(calc\([^)]*\)|-?[\d.]+px)\s+(calc\([^)]*\)|[\d.]+px)\s+(calc\([^)]*\)|[\d.]+px)/);
          if (!match) continue;
          const [x, , blur, spread] = match.slice(1).map(evalLength);
          if (x === null || blur === null || spread === null) continue;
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

    const readDirectionClass = (drawerSelector: string): Promise<string> =>
      page.evaluate((sel) => {
        const drawer = document.querySelector(sel)!;
        return ["mtrl-rtl", "mtrl-ltr"].filter((name) => drawer.classList.contains(name)).join(" ");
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
      directionClass: string;
      dock: "left" | "right";
      guard: "left" | "right";
      corners: { tl: string; tr: string; bl: string; br: string };
      closedSide: "off-left" | "off-right";
    }> = [
      { key: "ltr-start", directionClass: "", dock: "left", guard: "left", corners: corner("0px", "16px", "0px", "16px"), closedSide: "off-left" },
      { key: "ltr-end", directionClass: "", dock: "right", guard: "right", corners: corner("16px", "0px", "16px", "0px"), closedSide: "off-right" },
      { key: "self-rtl-start", directionClass: "mtrl-rtl", dock: "right", guard: "right", corners: corner("16px", "0px", "16px", "0px"), closedSide: "off-right" },
      { key: "self-rtl-end", directionClass: "mtrl-rtl", dock: "left", guard: "left", corners: corner("0px", "16px", "0px", "16px"), closedSide: "off-left" },
      { key: "inherited-rtl-start", directionClass: "mtrl-rtl", dock: "right", guard: "right", corners: corner("16px", "0px", "16px", "0px"), closedSide: "off-right" },
      { key: "inherited-rtl-end", directionClass: "mtrl-rtl", dock: "left", guard: "left", corners: corner("0px", "16px", "0px", "16px"), closedSide: "off-left" },
      { key: "css-rtl-start", directionClass: "mtrl-rtl", dock: "right", guard: "right", corners: corner("16px", "0px", "16px", "0px"), closedSide: "off-right" },
      { key: "css-rtl-end", directionClass: "mtrl-rtl", dock: "left", guard: "left", corners: corner("0px", "16px", "0px", "16px"), closedSide: "off-left" },
      { key: "ltr-island-start", directionClass: "mtrl-ltr", dock: "left", guard: "left", corners: corner("0px", "16px", "0px", "16px"), closedSide: "off-left" },
      { key: "ltr-island-end", directionClass: "mtrl-ltr", dock: "right", guard: "right", corners: corner("16px", "0px", "16px", "0px"), closedSide: "off-right" },
    ];
    for (const c of cases) {
      const open = `#${c.key}-open`;
      const closedSelector = `#${c.key}-closed`;
      const directionClass = await readDirectionClass(open);
      const dock = await readDock(open);
      const guard = await readOvershootEdge(open);
      const corners = await read(`${open} .mtrl-drawer__sheet`);
      const side = await readClosedSide(closedSelector);
      readings[c.key] = { directionClass, dock, guard, corners, closedSide: side };
      expect(`${c.key} direction class`, directionClass, c.directionClass);
      expect(`${c.key} dock`, dock, c.dock);
      expect(`${c.key} guard`, guard, closed(c.guard, true));
      expect(`${c.key} corners`, corners, c.corners);
      expect(`${c.key} closed`, side, c.closedSide);
    }

    const bottom = await read("#drawer-ltr-bottom .mtrl-drawer__sheet");
    readings.bottom = bottom;
    expect("bottom corners", bottom, corner("16px", "16px", "0px", "0px"));

    // Side sheet modal rounds all four corners.
    const sides = {
      ltrEnd: await read("#side-ltr-end .mtrl-side-sheet__container"),
      rtlEnd: await read("#side-rtl-end .mtrl-side-sheet__container"),
      ltrStart: await read("#side-ltr-start .mtrl-side-sheet__container"),
      rtlStart: await read("#side-rtl-start .mtrl-side-sheet__container"),
    };
    readings.sideSheet = sides;
    for (const [name, value] of Object.entries(sides)) {
      expect(`side ${name}`, value, corner("16px", "16px", "16px", "16px"));
    }

    const bs = await read("#bs-ltr .mtrl-bottom-sheet__container");
    readings.bottomSheet = bs;
    expect("bottom sheet", bs, corner("28px", "28px", "0px", "0px"));

    console.log(`${engine} shape readings: ${JSON.stringify(readings)}`);
    assert.deepEqual(issues, [], issues.join("\n"));
  } finally {
    await context.close();
  }
}

test("drawer dock, corners, guard and closed side follow one direction source", async ({ browser, browserName }) => {
  await runInBrowser(browser, browserName);
});
