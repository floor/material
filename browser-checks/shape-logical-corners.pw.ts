// Three-engine browser check for drawer docking, corner shapes, the overshoot
// guard and the closed side following one direction source: [dir=rtl] on the
// drawer or an ancestor, and the runtime's mtrl-rtl class (on a factory root,
// an ancestor or an element host). Class-only markup under an inherited CSS
// direction: rtl with no script or runtime class stays fully LTR, closed off
// screen, as 3.23.6 did. Also verifies the side sheet and bottom sheet corner
// shapes stay as specified.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";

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
import { defineDrawer } from ${JSON.stringify(resolve(repoRoot, "src/elements/drawer.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
window.createDrawer = createDrawer;
window.defineDrawer = defineDrawer;
window.registerStyles = registerStyles;`,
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

interface Measurement {
  classes: string;
  direction: string;
  dock: "left" | "right" | "inside";
  guard: { side: "left" | "right" | "none"; shadowHas32px: boolean };
  corners: Corners;
  closedSide: "off-left" | "off-right" | "on-screen";
}

const measure = (page: Page, id: string, shadow = false): Promise<Measurement> =>
  page.evaluate(({ id, shadow }) => {
    const host = document.getElementById(id)!;
    const scope: ParentNode = shadow ? host.shadowRoot! : host;
    const sheet = scope.querySelector(".mtrl-drawer__sheet") as HTMLElement;
    const drawer = shadow ? (scope.querySelector(".mtrl-drawer") as HTMLElement | null) ?? host : host;
    const style = getComputedStyle(sheet);
    const sr = sheet.getBoundingClientRect();
    const vw = window.innerWidth;
    const dock = sr.left <= 0.5 ? "left" : sr.right >= vw - 0.5 ? "right" : "inside";
    const closedSide = sr.right <= 0.5 ? "off-left" : sr.left >= vw - 0.5 ? "off-right" : "on-screen";
    let guardSide: "left" | "right" | "none" = "none";
    let shadowHas32px = false;
    for (const part of style.boxShadow.split(/,(?![^(]*\))/)) {
      const match = part.match(/(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+([\d.]+)px/);
      if (!match) continue;
      const [x, , blur, spread] = match.slice(1).map(Number);
      if (blur === 0 && spread === 0 && Math.abs(x) === 32) {
        shadowHas32px = true;
        guardSide = x < 0 ? "left" : "right";
      }
    }
    return {
      classes: ["mtrl-rtl", "mtrl-ltr"].filter((name) => host.classList.contains(name)).join(" "),
      direction: getComputedStyle(drawer).direction,
      dock,
      guard: { side: guardSide, shadowHas32px },
      corners: {
        tl: style.borderTopLeftRadius,
        tr: style.borderTopRightRadius,
        bl: style.borderBottomLeftRadius,
        br: style.borderBottomRightRadius,
      },
      closedSide,
    };
  }, { id, shadow });

const corner = (tl: string, tr: string, bl: string, br: string) => ({ tl, tr, bl, br });

interface LayoutExpectation {
  dock: "left" | "right";
  guard: "left" | "right";
  corners: Corners;
  closedSide: "off-left" | "off-right";
}

const layoutFor = (position: "start" | "end", rtl: boolean): LayoutExpectation => {
  const start: LayoutExpectation = { dock: "left", guard: "left", corners: corner("0px", "16px", "0px", "16px"), closedSide: "off-left" };
  const end: LayoutExpectation = { dock: "right", guard: "right", corners: corner("16px", "0px", "16px", "0px"), closedSide: "off-right" };
  const rtlStart: LayoutExpectation = { dock: "right", guard: "right", corners: corner("16px", "0px", "16px", "0px"), closedSide: "off-right" };
  const rtlEnd: LayoutExpectation = { dock: "left", guard: "left", corners: corner("0px", "16px", "0px", "16px"), closedSide: "off-left" };
  if (rtl) return position === "start" ? rtlStart : rtlEnd;
  return position === "start" ? start : end;
};

const rawDrawer = (id: string, position: "start" | "end", open: boolean, extraClass = "", extraAttr = "") =>
  `<div id="${id}" class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--${position}${open ? " mtrl-drawer--open" : ""}${extraClass ? ` ${extraClass}` : ""}"${extraAttr ? ` ${extraAttr}` : ""}><div class="mtrl-drawer__sheet"></div></div>`;

async function checkRawMarkup(page: Page, engine: string, issues: string[], readings: Record<string, unknown>) {
  const names: Array<{ prefix: string; rtl: boolean; computedDirection?: string }> = [
    { prefix: "raw-self-rtl", rtl: true },
    { prefix: "raw-inherited-rtl", rtl: true },
    { prefix: "raw-self-class-rtl", rtl: true },
    { prefix: "raw-ancestor-class-rtl", rtl: true },
    { prefix: "raw-css-rtl", rtl: false, computedDirection: "rtl" },
  ];
  for (const { prefix, rtl, computedDirection } of names) {
    for (const position of ["start", "end"] as const) {
      const expected = layoutFor(position, rtl);
      const openId = `${prefix}-${position}-open`;
      const closedId = `${prefix}-${position}-closed`;
      const openReading = await measure(page, openId);
      const closedReading = await measure(page, closedId);
      readings[openId] = openReading;
      readings[closedId] = closedReading;
      const expect = (name: string, actual: unknown, wanted: unknown) => {
        if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
          issues.push(`${engine} ${name}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
        }
      };
      expect(`${openId} dock`, openReading.dock, expected.dock);
      expect(`${openId} guard`, openReading.guard, { side: expected.guard, shadowHas32px: true });
      expect(`${openId} corners`, openReading.corners, expected.corners);
      expect(`${closedId} closed`, closedReading.closedSide, expected.closedSide);
      if (computedDirection) expect(`${openId} computed direction`, openReading.direction, computedDirection);
    }
  }
}

async function runInBrowser(browser: Browser, engine: string) {
  const context: BrowserContext = await browser.newContext();
  try {
    const issues: string[] = [];
    const readings: Record<string, unknown> = {};
    const check = (name: string, actual: unknown, expected: unknown) => {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        issues.push(`${engine} ${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
      }
    };

    // Raw markup page: no script runs on it at all.
    const rawPage = await context.newPage();
    await rawPage.setContent(`<!doctype html>
<html>
<head><style>${css}</style></head>
<body>
  ${(["start", "end"] as const).flatMap((position) => [
    rawDrawer(`raw-self-rtl-${position}-open`, position, true, "", 'dir="rtl"'),
    rawDrawer(`raw-self-rtl-${position}-closed`, position, false, "", 'dir="rtl"'),
    rawDrawer(`raw-self-class-rtl-${position}-open`, position, true, "mtrl-rtl"),
    rawDrawer(`raw-self-class-rtl-${position}-closed`, position, false, "mtrl-rtl"),
  ]).join("\n")}
  <div dir="rtl">
    ${(["start", "end"] as const).flatMap((position) => [
      rawDrawer(`raw-inherited-rtl-${position}-open`, position, true),
      rawDrawer(`raw-inherited-rtl-${position}-closed`, position, false),
    ]).join("\n")}
  </div>
  <div class="mtrl-rtl">
    ${(["start", "end"] as const).flatMap((position) => [
      rawDrawer(`raw-ancestor-class-rtl-${position}-open`, position, true),
      rawDrawer(`raw-ancestor-class-rtl-${position}-closed`, position, false),
    ]).join("\n")}
  </div>
  <div style="direction: rtl">
    ${(["start", "end"] as const).flatMap((position) => [
      rawDrawer(`raw-css-rtl-${position}-open`, position, true),
      rawDrawer(`raw-css-rtl-${position}-closed`, position, false),
    ]).join("\n")}
  </div>
</body>
</html>`);
    await checkRawMarkup(rawPage, engine, issues, readings);
    await rawPage.close();

    // Factory and element host page, with the bundle and shadow styles.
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

  <!-- Bottom sheet in LTR -->
  <div id="bs-ltr" class="mtrl-bottom-sheet" dir="ltr">
    <div class="mtrl-bottom-sheet__container"></div>
  </div>
</body>
</html>`);
    await page.addScriptTag({ content: `${js}\nwindow.DRAWER_CSS = ${JSON.stringify(css)};` });

    const mounted = await page.evaluate(async () => {
      const win = window as unknown as {
        createDrawer: (config: object) => { element: HTMLElement };
        defineDrawer: () => void;
        registerStyles: (styles: Record<string, string>) => void;
        DRAWER_CSS: string;
      };
      win.registerStyles({ drawer: win.DRAWER_CSS });
      win.defineDrawer();
      document.body.style.margin = "0";
      const specs: Array<{
        key: string;
        wrapper?: { dir?: string; style?: string };
        root?: { dir?: string };
      }> = [
        { key: "factory-ltr", wrapper: { dir: "ltr" } },
        { key: "factory-self-rtl", root: { dir: "rtl" } },
        { key: "factory-inherited-rtl", wrapper: { dir: "rtl" } },
        { key: "factory-css-rtl", wrapper: { style: "direction: rtl" } },
        { key: "factory-ltr-island", wrapper: { dir: "rtl" }, root: { dir: "ltr" } },
      ];
      const expected: Record<string, string> = {};
      for (const spec of specs) {
        const wrapper = document.createElement("div");
        if (spec.wrapper?.dir) wrapper.setAttribute("dir", spec.wrapper.dir);
        if (spec.wrapper?.style) wrapper.style.cssText = spec.wrapper.style;
        document.body.append(wrapper);
        for (const position of ["start", "end"]) {
          for (const open of [true, false]) {
            const drawer = win.createDrawer({
              variant: "modal",
              position,
              open,
              headline: "Drawer",
              items: [{ id: "one", label: "One" }],
            });
            const id = `${spec.key}-${position}-${open ? "open" : "closed"}`;
            drawer.element.id = id;
            if (spec.root?.dir) drawer.element.setAttribute("dir", spec.root.dir);
            wrapper.append(drawer.element);
            const expectedClass = spec.key === "factory-self-rtl" || spec.key === "factory-inherited-rtl"
              ? "mtrl-rtl"
              : spec.key === "factory-ltr-island" ? "mtrl-ltr" : "";
            expected[id] = expectedClass;
          }
        }
      }
      const elementWrapper = document.createElement("div");
      elementWrapper.style.cssText = "direction: rtl";
      document.body.append(elementWrapper);
      for (const position of ["start", "end"]) {
        const host = document.createElement("m-drawer");
        host.id = `element-css-rtl-${position}-open`;
        host.setAttribute("modal", "");
        host.setAttribute("open", "");
        host.setAttribute("position", position);
        elementWrapper.append(host);
        expected[host.id] = "mtrl-rtl";
      }
      return expected;
    });

    await page.waitForFunction((expected: Record<string, string>) => Object.entries(expected).every(([id, expectedClass]) => {
      const root = document.getElementById(id)!;
      const actual = ["mtrl-rtl", "mtrl-ltr"].filter((name) => root.classList.contains(name)).join(" ");
      return actual === expectedClass;
    }), mounted, { timeout: 5000 });
    // A direction class written after the first style calculation moves a
    // closed sheet to its new side on the transition; read once it settles.
    await page.evaluate(async () => {
      await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {})));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    });

    const factoryExpectations: Array<{ key: string; rtl: boolean; expectedClass: string }> = [
      { key: "factory-ltr", rtl: false, expectedClass: "" },
      { key: "factory-self-rtl", rtl: true, expectedClass: "mtrl-rtl" },
      { key: "factory-inherited-rtl", rtl: true, expectedClass: "mtrl-rtl" },
      { key: "factory-css-rtl", rtl: false, expectedClass: "" },
      { key: "factory-ltr-island", rtl: false, expectedClass: "mtrl-ltr" },
    ];
    for (const { key, rtl, expectedClass } of factoryExpectations) {
      for (const position of ["start", "end"] as const) {
        const expected = layoutFor(position, rtl);
        const openId = `${key}-${position}-open`;
        const closedId = `${key}-${position}-closed`;
        const openReading = await measure(page, openId);
        const closedReading = await measure(page, closedId);
        readings[openId] = openReading;
        readings[closedId] = closedReading;
        check(`${openId} direction class`, openReading.classes, expectedClass);
        check(`${openId} dock`, openReading.dock, expected.dock);
        check(`${openId} guard`, openReading.guard, { side: expected.guard, shadowHas32px: true });
        check(`${openId} corners`, openReading.corners, expected.corners);
        check(`${closedId} closed`, closedReading.closedSide, expected.closedSide);
      }
    }

    for (const position of ["start", "end"] as const) {
      const expected = layoutFor(position, true);
      const id = `element-css-rtl-${position}-open`;
      const reading = await measure(page, id, true);
      readings[id] = reading;
      check(`${id} direction class`, reading.classes, "mtrl-rtl");
      check(`${id} dock`, reading.dock, expected.dock);
      check(`${id} guard`, reading.guard, { side: expected.guard, shadowHas32px: true });
      check(`${id} corners`, reading.corners, expected.corners);
    }

    // Static shape checks for drawer bottom, side sheet and bottom sheet.
    const bottom = await page.locator("#drawer-ltr-bottom .mtrl-drawer__sheet").evaluate((el) => {
      const s = getComputedStyle(el);
      return { tl: s.borderTopLeftRadius, tr: s.borderTopRightRadius, bl: s.borderBottomLeftRadius, br: s.borderBottomRightRadius };
    });
    readings.bottom = bottom;
    check("bottom corners", bottom, corner("16px", "16px", "0px", "0px"));

    for (const [name, selector] of [
      ["side-ltr-end", "#side-ltr-end .mtrl-side-sheet__container"],
      ["side-rtl-end", "#side-rtl-end .mtrl-side-sheet__container"],
      ["side-ltr-start", "#side-ltr-start .mtrl-side-sheet__container"],
      ["side-rtl-start", "#side-rtl-start .mtrl-side-sheet__container"],
    ] as const) {
      const value = await page.locator(selector).evaluate((el) => {
        const s = getComputedStyle(el);
        return { tl: s.borderTopLeftRadius, tr: s.borderTopRightRadius, bl: s.borderBottomLeftRadius, br: s.borderBottomRightRadius };
      });
      readings[name] = value;
      check(`${name} corners`, value, corner("16px", "16px", "16px", "16px"));
    }
    const bs = await page.locator("#bs-ltr .mtrl-bottom-sheet__container").evaluate((el) => {
      const s = getComputedStyle(el);
      return { tl: s.borderTopLeftRadius, tr: s.borderTopRightRadius, bl: s.borderBottomLeftRadius, br: s.borderBottomRightRadius };
    });
    readings.bottomSheet = bs;
    check("bottom sheet", bs, corner("28px", "28px", "0px", "0px"));

    console.log(`${engine} shape readings: ${JSON.stringify(readings)}`);
    assert.deepEqual(issues, [], issues.join("\n"));
  } finally {
    await context.close();
  }
}

test("drawer dock, corners, guard and closed side follow one direction source", async ({ browser, browserName }) => {
  await runInBrowser(browser, browserName);
});
