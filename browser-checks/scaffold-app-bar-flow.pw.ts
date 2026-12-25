/**
 * Built-package browser check for app bars and bottom app bars placed in
 * `createScaffold` (`top`, `bottom`, and `paneBars`) when the page loads
 * `dist/styles.css` (unlayered) together with `dist/styles/scaffold.css`
 * (`@layer mtrl.scaffold`).
 *
 * Verifies:
 * - `createAppBar` in `top` (small, medium, large, medium-flexible,
 *   large-flexible, scrollable: false and scrollable: true) has
 *   `position: static`, gives `.mtrl-scaffold__top` non-zero height, and
 *   places the main pane below the bar with no overlap.
 * - `createBottomAppBar` in `bottom` has `position: static`, gives
 *   `.mtrl-scaffold__bottom` its 80px height, and does not cover the pane.
 * - Top and bottom bars in `paneBars` (`__pane-bar--top` / `__pane-bar--bottom`)
 *   participate in flow with `position: static`.
 * - `<m-app-bar slot="top">` inside `<m-scaffold>` keeps working.
 * - `createAppBar` and `createBottomAppBar` outside a scaffold keep
 *   `position: absolute`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");

let stylesCss = "";
let scaffoldCss = "";
let topBarCss = "";
let bottomBarCss = "";
let bundleJs = "";

interface CaseReport {
  position: string;
  regionHeight: number;
  barHeight: number;
  barBottom: number;
  barTop: number;
  paneTop: number;
  paneBottom: number;
}

interface CenterReport {
  position: string;
  zIndex: string;
  barCenterX: number;
  targetCenterX: number;
  deltaX: number;
  barCenterY: number;
  targetCenterY: number;
  deltaY: number;
}

interface FlowWindow extends Window {
  mountTopCase(opts: { type?: string; scrollable?: boolean }): CaseReport;
  mountBottomCase(): CaseReport;
  mountPaneBarCase(): { top: CaseReport; bottom: CaseReport };
  mountCenterCase(where: "regions" | "split-pane"): {
    topRest: CenterReport;
    bottomRest: CenterReport;
    topScrolled: CenterReport;
    bottomScrolled: CenterReport;
  };
  mountElementCenterCase(): CenterReport;
  mountElementCase(): CaseReport;
  mountNestedCase(outer: "top" | "bottom", inner: "factory" | "element"): nestedReport;
  mountOutsideCase(): { topPosition: string; bottomPosition: string };
}

interface nestedReport {
  outer: string;
  outerZ: string;
  inner: string;
  innerZ: string;
}

test.beforeAll(async () => {
  const stylesPath = resolve(dist, "styles.css");
  const scaffoldPath = resolve(dist, "styles/scaffold.css");
  const topBarPath = resolve(dist, "styles/top-app-bar.css");
  const bottomBarPath = resolve(dist, "styles/bottom-app-bar.css");
  assert(existsSync(stylesPath) && existsSync(scaffoldPath), "Run `bun run build` before scaffold-app-bar-flow.pw.ts");
  stylesCss = readFileSync(stylesPath, "utf8");
  scaffoldCss = readFileSync(scaffoldPath, "utf8");
  topBarCss = readFileSync(topBarPath, "utf8");
  bottomBarCss = readFileSync(bottomBarPath, "utf8");

  const entry = "scaffold-app-bar-flow-entry.ts";
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "scaffold-app-bar-flow-fixture",
      setup(build) {
        build.onResolve({ filter: /^scaffold-app-bar-flow-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        build.onLoad({ filter: /scaffold-app-bar-flow-entry\.ts$/ }, () => ({
          contents: `
            import { createScaffold } from ${JSON.stringify(resolve(dist, "components/scaffold/index.js"))};
            import { createAppBar } from ${JSON.stringify(resolve(dist, "components/top-app-bar/index.js"))};
            import { createBottomAppBar } from ${JSON.stringify(resolve(dist, "components/bottom-app-bar/index.js"))};
            import { defineScaffold } from ${JSON.stringify(resolve(dist, "components/scaffold/element.js"))};
            import { defineAppBar } from ${JSON.stringify(resolve(dist, "elements/app-bar.js"))};
            import { defineBottomAppBar } from ${JSON.stringify(resolve(dist, "elements/bottom-app-bar.js"))};
            import { registerStyles } from ${JSON.stringify(resolve(dist, "elements/styles.js"))};
            import ${JSON.stringify(resolve(dist, "elements/css/scaffold.js"))};
            import ${JSON.stringify(resolve(dist, "elements/css/top-app-bar.js"))};
            import ${JSON.stringify(resolve(dist, "elements/css/bottom-app-bar.js"))};

            defineScaffold();
            defineAppBar();
            defineBottomAppBar();

            const makePage = () => {
              const page = document.createElement("div");
              page.id = "page";
              page.style.minHeight = "200px";
              page.textContent = "Inbox content";
              return page;
            };

            const measure = (region: Element | null, bar: Element, pane: Element) => {
              const r = region?.getBoundingClientRect();
              const b = bar.getBoundingClientRect();
              const p = pane.getBoundingClientRect();
              return {
                position: getComputedStyle(bar).position,
                regionHeight: Math.round(r?.height ?? 0),
                barHeight: Math.round(b.height),
                barBottom: Math.round(b.bottom),
                barTop: Math.round(b.top),
                paneTop: Math.round(p.top),
                paneBottom: Math.round(p.bottom),
              };
            };

            const w = window as unknown as Record<string, unknown>;
            w.mountTopCase = (opts: { type?: string; scrollable?: boolean }) => {
              const page = makePage();
              const bar = createAppBar({
                title: "Inbox",
                ...(opts.type ? { type: opts.type as never } : {}),
                scrollable: opts.scrollable ?? false,
              });
              const scaffold = createScaffold({
                layout: "single-pane",
                top: bar.element,
                panes: { main: page },
              });
              scaffold.element.style.height = "600px";
              document.body.replaceChildren(scaffold.element);
              return measure(scaffold.element.querySelector(".mtrl-scaffold__top"), bar.element, page);
            };

            w.mountBottomCase = () => {
              const page = makePage();
              const bar = createBottomAppBar({});
              const scaffold = createScaffold({
                layout: "single-pane",
                bottom: bar.element,
                panes: { main: page },
              });
              scaffold.element.style.height = "600px";
              document.body.replaceChildren(scaffold.element);
              return measure(scaffold.element.querySelector(".mtrl-scaffold__bottom"), bar.element, page);
            };

            w.mountPaneBarCase = () => {
              const page = makePage();
              const topBar = createAppBar({ title: "Pane", scrollable: false });
              const bottomBar = createBottomAppBar({});
              const scaffold = createScaffold({
                layout: "single-pane",
                panes: { main: page },
              });
              scaffold.setPaneBar("main", "top", topBar.element);
              scaffold.setPaneBar("main", "bottom", bottomBar.element);
              scaffold.element.style.height = "600px";
              document.body.replaceChildren(scaffold.element);
              return {
                top: measure(scaffold.element.querySelector(".mtrl-scaffold__pane-bar--top"), topBar.element, page),
                bottom: measure(scaffold.element.querySelector(".mtrl-scaffold__pane-bar--bottom"), bottomBar.element, page),
              };
            };

            w.mountCenterCase = (where: "regions" | "split-pane") => {
              const makeScrollPage = (text: string) => {
                const page = document.createElement("div");
                page.style.height = "1200px";
                page.textContent = text;
                return page;
              };
              const topBar = createAppBar({ title: "Centered", type: "center", scrollable: false });
              const fab = document.createElement("button");
              fab.type = "button";
              fab.style.width = "56px";
              fab.style.height = "56px";
              fab.textContent = "+";
              const bottomBar = createBottomAppBar({ hasFab: true, fabPosition: "center", fabElement: fab });
              const detailPage = makeScrollPage("Detail content");
              const scaffold = where === "regions"
                ? createScaffold({
                    layout: "single-pane",
                    top: topBar.element,
                    bottom: bottomBar.element,
                    panes: { main: detailPage },
                  })
                : createScaffold({
                    layout: "list-detail",
                    panes: { list: makeScrollPage("List content"), detail: detailPage },
                  });
              if (where === "split-pane") {
                scaffold.setPaneBar("detail", "top", topBar.element);
                scaffold.setPaneBar("detail", "bottom", bottomBar.element);
              }
              scaffold.element.style.height = "500px";
              document.body.replaceChildren(scaffold.element);

              const measureCenter = (bar: Element, target: Element): CenterReport => {
                const b = bar.getBoundingClientRect();
                const t = target.getBoundingClientRect();
                const barCenterX = b.left + b.width / 2;
                const targetCenterX = t.left + t.width / 2;
                const barCenterY = b.top + b.height / 2;
                const targetCenterY = t.top + t.height / 2;
                const cs = getComputedStyle(bar);
                return {
                  position: cs.position,
                  zIndex: cs.zIndex,
                  barCenterX: Math.round(barCenterX * 10) / 10,
                  targetCenterX: Math.round(targetCenterX * 10) / 10,
                  deltaX: Math.round(Math.abs(targetCenterX - barCenterX) * 10) / 10,
                  barCenterY: Math.round(barCenterY * 10) / 10,
                  targetCenterY: Math.round(targetCenterY * 10) / 10,
                  deltaY: Math.round(Math.abs(targetCenterY - barCenterY) * 10) / 10,
                };
              };

              const headline = topBar.element.querySelector(".mtrl-top-app-bar__headline")!;
              const fabBox = bottomBar.element.querySelector(".mtrl-bottom-app-bar__fab-container")!;
              const topRest = measureCenter(topBar.element, headline);
              const bottomRest = measureCenter(bottomBar.element, fabBox);

              const scrollPane = detailPage.closest(".mtrl-scaffold__pane") as HTMLElement | null;
              if (scrollPane) scrollPane.scrollTop = 240;
              const topScrolled = measureCenter(topBar.element, headline);
              const bottomScrolled = measureCenter(bottomBar.element, fabBox);
              return { topRest, bottomRest, topScrolled, bottomScrolled };
            };

            w.mountElementCenterCase = () => {
              const host = document.createElement("m-scaffold");
              host.setAttribute("layout", "list-detail");
              host.style.height = "500px";
              const list = document.createElement("div");
              list.setAttribute("slot", "list");
              list.style.height = "600px";
              list.textContent = "List content";
              const detail = document.createElement("div");
              detail.setAttribute("slot", "detail");
              detail.style.height = "1200px";
              detail.textContent = "Detail content";
              const bar = document.createElement("m-app-bar");
              bar.setAttribute("slot", "detail-top");
              bar.setAttribute("type", "center");
              bar.setAttribute("headline", "Centered");
              host.append(list, detail, bar);
              document.body.replaceChildren(host);
              const inner = bar.shadowRoot?.querySelector(".mtrl-top-app-bar") as HTMLElement;
              const headline = inner.querySelector(".mtrl-top-app-bar__headline") as HTMLElement;
              const b = inner.getBoundingClientRect();
              const t = headline.getBoundingClientRect();
              const cs = getComputedStyle(inner);
              const barCenterX = b.left + b.width / 2;
              const targetCenterX = t.left + t.width / 2;
              const barCenterY = b.top + b.height / 2;
              const targetCenterY = t.top + t.height / 2;
              return {
                position: cs.position,
                zIndex: cs.zIndex,
                barCenterX: Math.round(barCenterX * 10) / 10,
                targetCenterX: Math.round(targetCenterX * 10) / 10,
                deltaX: Math.round(Math.abs(targetCenterX - barCenterX) * 10) / 10,
                barCenterY: Math.round(barCenterY * 10) / 10,
                targetCenterY: Math.round(targetCenterY * 10) / 10,
                deltaY: Math.round(Math.abs(targetCenterY - barCenterY) * 10) / 10,
              };
            };

            w.mountElementCase = () => {
              const host = document.createElement("m-scaffold");
              host.setAttribute("layout", "single-pane");
              host.style.height = "600px";
              const bar = document.createElement("m-app-bar");
              bar.setAttribute("slot", "top");
              bar.setAttribute("headline", "Inbox");
              const page = makePage();
              page.setAttribute("slot", "main");
              host.append(bar, page);
              document.body.replaceChildren(host);
              const region = host.shadowRoot?.querySelector(".mtrl-scaffold__top") ?? null;
              const innerBar = bar.shadowRoot?.querySelector(".mtrl-top-app-bar") ?? bar;
              return measure(region, innerBar, page);
            };

            w.mountNestedCase = (outerEdge: "top" | "bottom", innerForm: "factory" | "element") => {
              const page = makePage();
              let outer: HTMLElement;
              let nested: HTMLElement;
              if (outerEdge === "top") {
                const outerBar = createAppBar({ title: "Outer", scrollable: false });
                nested = innerForm === "factory"
                  ? createAppBar({ title: "Inner", scrollable: false }).element
                  : document.createElement("m-app-bar");
                if (innerForm === "element") (nested as HTMLElement).setAttribute("headline", "Inner");
                outerBar.addTrailingElement(nested);
                outer = outerBar.element;
                const scaffold = createScaffold({ layout: "single-pane", top: outer, panes: { main: page } });
                scaffold.element.style.height = "600px";
                document.body.replaceChildren(scaffold.element);
              } else {
                const outerBar = createBottomAppBar({});
                nested = innerForm === "factory"
                  ? createBottomAppBar({}).element
                  : document.createElement("m-bottom-app-bar");
                outerBar.addAction(nested);
                outer = outerBar.element;
                const scaffold = createScaffold({ layout: "single-pane", bottom: outer, panes: { main: page } });
                scaffold.element.style.height = "600px";
                document.body.replaceChildren(scaffold.element);
              }
              const kind = outerEdge;
              const innerOf = (bar: HTMLElement): HTMLElement => {
                if (bar.classList.contains(\`mtrl-\${kind}-app-bar\`)) return bar;
                return bar.shadowRoot?.querySelector<HTMLElement>(\`.mtrl-\${kind}-app-bar\`) ?? bar;
              };
              const outerStyle = getComputedStyle(innerOf(outer));
              const nestedStyle = getComputedStyle(innerOf(nested));
              return { outer: outerStyle.position, outerZ: outerStyle.zIndex, inner: nestedStyle.position, innerZ: nestedStyle.zIndex };
            };

            w.mountOutsideCase = () => {
              const wrap = document.createElement("div");
              wrap.style.position = "relative";
              wrap.style.height = "300px";
              const topBar = createAppBar({ title: "Standalone", scrollable: false });
              const bottomBar = createBottomAppBar({});
              wrap.append(topBar.element, bottomBar.element);
              document.body.replaceChildren(wrap);
              return {
                topPosition: getComputedStyle(topBar.element).position,
                bottomPosition: getComputedStyle(bottomBar.element).position,
              };
            };
            void registerStyles;
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  bundleJs = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

async function preparePage(page: Page) {
  await page.setViewportSize({ width: 412, height: 700 });
  await page.setContent('<!doctype html><html data-theme="baseline"><body style="margin:0"></body></html>');
  await page.addStyleTag({ content: stylesCss });
  await page.addStyleTag({ content: scaffoldCss });
  await page.addScriptTag({ content: bundleJs });
}

test("scaffold app bars take room in flow with dist/styles.css + dist/styles/scaffold.css", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await preparePage(page);

  // 1. Reported case + all top bar variants & scrollable: true
  const topCases: Array<{ label: string; opts: { type?: string; scrollable?: boolean }; minHeight: number }> = [
    { label: "default small (scrollable: false)", opts: { scrollable: false }, minHeight: 64 },
    { label: "small (scrollable: true)", opts: { type: "small", scrollable: true }, minHeight: 64 },
    { label: "medium", opts: { type: "medium", scrollable: false }, minHeight: 112 },
    { label: "large", opts: { type: "large", scrollable: false }, minHeight: 152 },
    { label: "medium-flexible", opts: { type: "medium-flexible", scrollable: false }, minHeight: 112 },
    { label: "large-flexible", opts: { type: "large-flexible", scrollable: false }, minHeight: 120 },
  ];
  for (const { label, opts, minHeight } of topCases) {
    const r = await page.evaluate((o) => (window as unknown as FlowWindow).mountTopCase(o), opts);
    assert.equal(r.position, "relative", `${label}: bar position must be relative (got ${JSON.stringify(r)})`);
    assert(r.regionHeight >= minHeight, `${label}: .mtrl-scaffold__top height ${r.regionHeight} < ${minHeight}`);
    assert(r.paneTop >= r.barBottom, `${label}: pane top ${r.paneTop} overlaps bar bottom ${r.barBottom}`);
  }

  // 2. Bottom app bar in scaffold bottom region
  const bottom = await page.evaluate(() => (window as unknown as FlowWindow).mountBottomCase());
  assert.equal(bottom.position, "relative", `bottom app bar position must be relative (got ${JSON.stringify(bottom)})`);
  assert(bottom.regionHeight >= 80, `bottom region height ${bottom.regionHeight} < 80`);
  assert(bottom.paneBottom <= bottom.barTop, `pane bottom ${bottom.paneBottom} overlaps bottom bar top ${bottom.barTop}`);

  // 3. Top and bottom bars inside a pane (paneBars)
  const paneBars = await page.evaluate(() => (window as unknown as FlowWindow).mountPaneBarCase());
  assert.equal(paneBars.top.position, "relative", `pane top bar position must be relative (got ${JSON.stringify(paneBars.top)})`);
  assert(paneBars.top.regionHeight >= 64, `pane top bar region height ${paneBars.top.regionHeight} < 64`);
  assert(paneBars.top.paneTop >= paneBars.top.barBottom, `pane top ${paneBars.top.paneTop} overlaps pane top bar ${paneBars.top.barBottom}`);
  assert.equal(paneBars.bottom.position, "relative", `pane bottom bar position must be relative (got ${JSON.stringify(paneBars.bottom)})`);
  assert(paneBars.bottom.regionHeight >= 80, `pane bottom bar region height ${paneBars.bottom.regionHeight} < 80`);
  assert(paneBars.bottom.paneBottom <= paneBars.bottom.barTop, `pane bottom ${paneBars.bottom.paneBottom} overlaps pane bottom bar ${paneBars.bottom.barTop}`);

  // 3b. Center-aligned title (--center) and centered FAB (--fab-center) in __top/__bottom and in a split-pane bar (at rest and scrolled)
  await page.setViewportSize({ width: 1000, height: 600 });
  for (const where of ["regions", "split-pane"] as const) {
    const c = await page.evaluate((w) => (window as unknown as FlowWindow).mountCenterCase(w), where);
    for (const [phase, r] of [
      [`${where} top rest`, c.topRest],
      [`${where} top scrolled`, c.topScrolled],
      [`${where} bottom rest`, c.bottomRest],
      [`${where} bottom scrolled`, c.bottomScrolled],
    ] as const) {
      assert.equal(r.position, "relative", `${phase}: position must be relative (got ${JSON.stringify(r)})`);
      assert.equal(r.zIndex, "auto", `${phase}: z-index must be auto (got ${JSON.stringify(r)})`);
      assert(r.deltaX <= 1, `${phase}: target center X ${r.targetCenterX} vs bar center X ${r.barCenterX} (delta ${r.deltaX})`);
      assert(r.deltaY <= 1, `${phase}: target center Y ${r.targetCenterY} vs bar center Y ${r.barCenterY} (delta ${r.deltaY})`);
    }
  }
  await page.setViewportSize({ width: 412, height: 700 });

  // 3c. Centre-aligned <m-app-bar> in a split layout pane bar keeps its title centred and forms no stacking context
  await page.setViewportSize({ width: 1000, height: 600 });
  const elementCenter = await page.evaluate(() => (window as unknown as FlowWindow).mountElementCenterCase());
  assert.equal(elementCenter.position, "relative", `element split-pane center: position must be relative (got ${JSON.stringify(elementCenter)})`);
  assert.equal(elementCenter.zIndex, "auto", `element split-pane center: z-index must be auto (got ${JSON.stringify(elementCenter)})`);
  assert(elementCenter.deltaX <= 1, `element split-pane center: target center X ${elementCenter.targetCenterX} vs bar center X ${elementCenter.barCenterX} (delta ${elementCenter.deltaX})`);
  assert(elementCenter.deltaY <= 1, `element split-pane center: target center Y ${elementCenter.targetCenterY} vs bar center Y ${elementCenter.barCenterY} (delta ${elementCenter.deltaY})`);
  await page.setViewportSize({ width: 412, height: 700 });

  // 4. <m-app-bar slot="top"> inside <m-scaffold> remains in flow
  const elCase = await page.evaluate(() => (window as unknown as FlowWindow).mountElementCase());
  assert.equal(elCase.position, "relative", `<m-app-bar slot="top"> must stay in flow as relative (got ${JSON.stringify(elCase)})`);
  assert(elCase.regionHeight >= 64, `<m-app-bar slot="top"> region height ${elCase.regionHeight} < 64`);
  assert(elCase.paneTop >= elCase.barBottom, `<m-app-bar slot="top"> pane top ${elCase.paneTop} overlaps bar bottom ${elCase.barBottom}`);

  // 4b. A nested app bar inside a factory scaffold bar keeps its outside position and z-index
  for (const outer of ["top", "bottom"] as const) for (const inner of ["factory", "element"] as const) {
    const nested = await page.evaluate(({ outer, inner }) => (window as unknown as FlowWindow).mountNestedCase(outer, inner), { outer, inner });
    assert.deepEqual(nested, { outer: "relative", outerZ: "auto", inner: "absolute", innerZ: "50" },
      `${outer} factory bar with nested ${inner} bar must keep the nested bar at absolute/50 (got ${JSON.stringify(nested)})`);
  }

  // 5. Bars outside a scaffold remain position: absolute
  const outside = await page.evaluate(() => (window as unknown as FlowWindow).mountOutsideCase());
  assert.equal(outside.topPosition, "absolute", "standalone createAppBar must stay position: absolute");
  assert.equal(outside.bottomPosition, "absolute", "standalone createBottomAppBar must stay position: absolute");

  // 6. Plain user CSS (0,1,0) after styles.css + scaffold.css wins on an app bar inside a scaffold (both sticky and fixed)
  await page.addStyleTag({ content: ".my-user-bar { position: sticky; } .my-bar { position: fixed; }" });
  const userOverride = await page.evaluate(() => {
    const r = (window as unknown as FlowWindow).mountTopCase({ scrollable: false });
    const bar = document.querySelector(".mtrl-top-app-bar")!;
    bar.classList.add("my-user-bar");
    const sticky = getComputedStyle(bar).position;
    bar.classList.remove("my-user-bar");
    bar.classList.add("my-bar");
    const fixed = getComputedStyle(bar).position;
    return { before: r.position, sticky, fixed };
  });
  assert.equal(userOverride.before, "relative");
  assert.equal(userOverride.sticky, "sticky", "plain user CSS .my-user-bar { position: sticky } after styles.css must win");
  assert.equal(userOverride.fixed, "fixed", "plain user CSS .my-bar { position: fixed } after styles.css must win");

  // 6a. A page rule m-app-bar::part(top-app-bar) { position: sticky } still wins on the element bar
  await page.addStyleTag({ content: "m-app-bar::part(top-app-bar) { position: sticky; }" });
  const elementUserOverride = await page.evaluate(() => {
    (window as unknown as FlowWindow).mountElementCase();
    const bar = document.querySelector("m-app-bar")!;
    const inner = bar.shadowRoot!.querySelector(".mtrl-top-app-bar")!;
    return { position: getComputedStyle(inner).position };
  });
  assert.equal(elementUserOverride.position, "sticky", "page rule m-app-bar::part(top-app-bar) { position: sticky } must win on the element bar");

  // 6b. A scrim beside the scaffold (position: absolute, inset: 0, no z-index, after it in the DOM) stays above the factory bar
  const scrimHit = await page.evaluate(() => {
    (window as unknown as FlowWindow).mountTopCase({ scrollable: false });
    const bar = document.querySelector(".mtrl-top-app-bar")!;
    const scrim = document.createElement("div");
    scrim.id = "scrim";
    scrim.style.position = "absolute";
    scrim.style.inset = "0";
    document.body.append(scrim);
    const b = bar.getBoundingClientRect();
    const y = Math.round(b.top + b.height / 2);
    const hits = [b.left + 16, b.left + b.width / 2, b.right - 16].map((x) => document.elementFromPoint(Math.round(x), y)?.id ?? null);
    return { zIndex: getComputedStyle(bar).zIndex, hits };
  });
  assert.equal(scrimHit.zIndex, "auto", "factory bar inside scaffold must have z-index: auto");
  assert.deepEqual(scrimHit.hits, ["scrim", "scrim", "scrim"], `scrim must stay above factory bar (got ${JSON.stringify(scrimHit)})`);

  // 7. Component sheets (layered) in both load orders: relative in scaffold, absolute outside, user CSS wins
  for (const [label, sheets] of [
    ["bar-then-scaffold", [topBarCss, bottomBarCss, scaffoldCss]],
    ["scaffold-then-bar", [scaffoldCss, topBarCss, bottomBarCss]],
  ] as const) {
    await page.setContent('<!doctype html><html data-theme="baseline"><body style="margin:0"></body></html>');
    for (const s of sheets) await page.addStyleTag({ content: s });
    await page.addScriptTag({ content: bundleJs });
    const t = await page.evaluate(() => (window as unknown as FlowWindow).mountTopCase({ scrollable: false }));
    assert.equal(t.position, "relative", `${label}: top bar must be relative`);
    const b = await page.evaluate(() => (window as unknown as FlowWindow).mountBottomCase());
    assert.equal(b.position, "relative", `${label}: bottom bar must be relative`);
    const o = await page.evaluate(() => (window as unknown as FlowWindow).mountOutsideCase());
    assert.equal(o.topPosition, "absolute", `${label}: outside top bar must stay absolute`);
    assert.equal(o.bottomPosition, "absolute", `${label}: outside bottom bar must stay absolute`);
    await page.addStyleTag({ content: ".my-user-bar { position: sticky; }" });
    const u = await page.evaluate(() => {
      (window as unknown as FlowWindow).mountTopCase({ scrollable: false });
      const bar = document.querySelector(".mtrl-top-app-bar")!;
      bar.classList.add("my-user-bar");
      return getComputedStyle(bar).position;
    });
    assert.equal(u, "sticky", `${label}: plain user CSS must win over layered component sheets`);
  }

  assert.deepEqual(errors, [], `unexpected page errors: ${errors.join("; ")}`);
});
