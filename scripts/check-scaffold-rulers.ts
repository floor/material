// Scaffold rulers & safe-areas browser check.
//
// Runs across Chromium, Firefox, and WebKit and verifies:
//   1. All 8 Material window-size breakpoint edges (599, 600, 839, 840, 1199,
//      1200, 1599, 1600 px), with and without a leading rail, comparing CSS
//      custom properties read from slotted pane content and slotted bars,
//      `el.rulers` / `comp.getRulers()`, and measured DOM geometry.
//   2. Physical safe-area insets (always exposed) and opt-in safe-area padding
//      (`safe-areas` attribute) across LTR, `dir="rtl"`, and CSS-inherited
//      `direction: rtl`.
//   3. Margin density steps (`compact` 8/16px, `standard` 16/24px, `wide` 24/32px).
//   4. Split-pane two-pane column counts (4+4 at expanded, 6+6 at large+).
//   5. Server-rendered pre-upgrade CSS rulers with JavaScript disabled.
//   6. Zero forced layout on `el.rulers` and `comp.getRulers()` (Chromium CDP
//      `LayoutCount` assertion, verified against a live layout trigger).
//   7. Default scaffold byte-identity: same DOM and same computed geometry
//      even when safe-area insets are present without `safe-areas`.
//
//   bun run scripts/check-scaffold-rulers.ts                    all three engines
//   bun run scripts/check-scaffold-rulers.ts --engine=firefox   one engine
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Browser, type Page } from "playwright";
import * as sass from "sass";
import { renderScaffold } from "../src/components/scaffold/server";
import { registerStyles } from "../src/elements/styles";
import type { ScaffoldRulers, ScaffoldSize } from "../src/components/scaffold/types";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const named = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1];
if (!named) {
  for (const engine of Object.keys(engines)) {
    const run = Bun.spawnSync(["bun", "run", "scripts/check-scaffold-rulers.ts", `--engine=${engine}`], {
      cwd: root,
      stdio: ["ignore", "inherit", "inherit"],
    });
    if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);
  }
  process.exit(0);
}
const requested: string = named;
assert(requested in engines, `Unknown engine: ${requested}`);

const compile = (entry: string): string => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const css = compile("components/scaffold");
registerStyles({ scaffold: css });

const bundle = await Bun.build({
  entrypoints: ["scaffold-rulers-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "scaffold-rulers-check",
    setup(plugin) {
      plugin.onResolve({ filter: /^scaffold-rulers-entry\.ts$/ }, () => ({ path: resolve(root, "scaffold-rulers-entry.ts") }));
      plugin.onLoad({ filter: /scaffold-rulers-entry\.ts$/ }, () => ({
        contents: `import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
import { createScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/index.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles({ scaffold: ${JSON.stringify(css)} });
defineScaffold();
(window as any).createScaffold = createScaffold;
(window as any).ready = true;
`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const settle = async (page: Page): Promise<void> => {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30)))));
};

const close = (actual: number, expected: number, label: string, eps = 0.6): void => {
  assert(
    Math.abs(actual - expected) <= eps,
    `${label}: expected ${expected} (±${eps}), got ${actual}`,
  );
};

const expectedSize = (w: number): ScaffoldSize =>
  w < 600 ? "compact" : w < 840 ? "medium" : w < 1200 ? "expanded" : w < 1600 ? "large" : "extra-large";
const expectedColumns = (w: number): number => (w < 600 ? 4 : w < 1200 ? 8 : 12);
const expectedMargin = (w: number, mode: "compact" | "standard" | "wide" = "standard"): number => {
  if (mode === "compact") return w < 600 ? 8 : 16;
  if (mode === "wide") return w < 600 ? 24 : 32;
  return w < 600 ? 16 : 24;
};

const EDGES = [599, 600, 839, 840, 1199, 1200, 1599, 1600] as const;

type HarnessWindow = Window & {
  ready?: boolean;
  createScaffold?: (config: { layout: string }) => { element: HTMLElement; getRulers: () => ScaffoldRulers };
  comp?: { getRulers: () => ScaffoldRulers };
};

const browser: Browser = await engines[requested as keyof typeof engines].launch({ headless: true });
let checked = 0;

try {
  // 1. All 8 breakpoint edges, without a rail and with a 96px leading rail.
  for (const railWidth of [0, 96] as const) {
    const page = await browser.newPage({ viewport: { width: 1650, height: 600 } });
    const leadingSlot = railWidth > 0
      ? `<nav slot="leading" id="rail" style="width:${railWidth}px;height:100%;background:#eee"></nav>`
      : "";
    await page.setContent(`<!doctype html><html><head><style>
      html,body{margin:0;padding:0}
      #wrap{height:500px;width:599px}
      #top-bar{height:64px}
      #bottom-bar{height:80px}
      #list-inner,#detail-inner{height:100%;box-sizing:border-box}
    </style></head><body>
      <div id="wrap">
        <m-scaffold id="s" layout="list-detail">
          ${leadingSlot}
          <header slot="top" id="top-bar">Top</header>
          <footer slot="bottom" id="bottom-bar">Bottom</footer>
          <div slot="list" id="list-inner">List</div>
          <div slot="detail" id="detail-inner">Detail</div>
        </m-scaffold>
      </div>
    </body></html>`);
    await page.addScriptTag({ content: js });
    await page.waitForFunction(() => (window as HarnessWindow).ready === true);

    for (const width of EDGES) {
      await page.evaluate((w) => {
        (document.getElementById("wrap") as HTMLElement).style.width = `${w}px`;
      }, width);
      await settle(page);

      const snap = await page.evaluate(() => {
        const el = document.getElementById("s") as HTMLElement & { rulers: ScaffoldRulers };
        const topBar = document.getElementById("top-bar")!;
        const listInner = document.getElementById("list-inner")!;
        const detailInner = document.getElementById("detail-inner")!;
        const px = (node: Element, prop: string): number => {
          // Resolve calc() via a temp length check on a probe? No — read computed
          // value directly for simple props, and use an element's own CSS for calc.
          return Number.parseFloat(getComputedStyle(node).getPropertyValue(prop));
        };
        const resolveLen = (node: Element, prop: string): number => {
          const probe = document.createElement("div");
          probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:var(${prop})`;
          node.appendChild(probe);
          const w = Number.parseFloat(getComputedStyle(probe).width);
          probe.remove();
          return Math.round(w * 100) / 100;
        };
        const rList = listInner.getBoundingClientRect();
        const rDetail = detailInner.getBoundingClientRect();
        const rHost = el.getBoundingClientRect();
        return {
          rulers: el.rulers,
          topCss: {
            marginStart: resolveLen(topBar, "--mtrl-scaffold-margin-start"),
            marginEnd: resolveLen(topBar, "--mtrl-scaffold-margin-end"),
            railEdge: resolveLen(topBar, "--mtrl-scaffold-rail-edge"),
            titleRuler: resolveLen(topBar, "--mtrl-scaffold-title-ruler"),
            barTop: resolveLen(topBar, "--mtrl-scaffold-bar-top"),
            barBottom: resolveLen(topBar, "--mtrl-scaffold-bar-bottom"),
            spacer: resolveLen(topBar, "--mtrl-scaffold-spacer"),
            columns: px(topBar, "--mtrl-scaffold-columns"),
          },
          listCss: {
            marginStart: resolveLen(listInner, "--mtrl-scaffold-margin-start"),
            marginEnd: resolveLen(listInner, "--mtrl-scaffold-margin-end"),
            paneColumns: px(listInner, "--mtrl-scaffold-pane-columns"),
            paneWidth: resolveLen(listInner, "--mtrl-scaffold-pane-width"),
            contentGutter: resolveLen(listInner, "--mtrl-scaffold-content-gutter"),
          },
          detailCss: {
            paneColumns: px(detailInner, "--mtrl-scaffold-pane-columns"),
            paneWidth: resolveLen(detailInner, "--mtrl-scaffold-pane-width"),
          },
          geom: {
            listLeft: Math.round((rList.left - rHost.left) * 100) / 100,
            listWidth: Math.round(rList.width * 100) / 100,
            detailWidth: Math.round(rDetail.width * 100) / 100,
            gap: rDetail.width > 0 ? Math.round((rDetail.left - rList.right) * 100) / 100 : null,
          },
        };
      });

      const size = expectedSize(width);
      const cols = expectedColumns(width);
      const margin = expectedMargin(width);
      const activeRail = width >= 600 ? railWidth : 0;
      const paneArea = width - activeRail - margin * 2;
      const fixedW = width >= 1200 ? 412 : 360;
      const twoPane = width >= 840 && paneArea >= fixedW + 24 + 320;
      const expListW = twoPane ? fixedW : paneArea;
      const expDetailW = twoPane ? paneArea - fixedW - 24 : 0;
      const expListCols = twoPane ? 4 : cols;
      const expDetailCols = twoPane ? (width >= 1200 ? 8 : 4) : cols;
      const tag = `[${requested} w=${width} rail=${railWidth}]`;

      assert.equal(snap.rulers.size, size, `${tag} size`);
      assert.equal(snap.rulers.columns, cols, `${tag} columns`);
      assert.equal(snap.rulers.marginStart, margin, `${tag} marginStart`);
      assert.equal(snap.rulers.marginEnd, margin, `${tag} marginEnd`);
      assert.equal(snap.rulers.spacer, 24, `${tag} spacer`);
      close(snap.rulers.barTop, 64, `${tag} barTop`);
      close(snap.rulers.barBottom, 80, `${tag} barBottom`);
      close(snap.rulers.railEdge, activeRail, `${tag} railEdge`);
      close(snap.rulers.titleRuler, activeRail + margin, `${tag} titleRuler`);
      assert.equal(snap.rulers.panes.list?.columns, expListCols, `${tag} rulers.panes.list.columns`);
      close(snap.rulers.panes.list?.width ?? -1, expListW, `${tag} rulers.panes.list.width`);
      assert.equal(snap.rulers.panes.detail?.columns, expDetailCols, `${tag} rulers.panes.detail.columns`);
      if (twoPane) close(snap.rulers.panes.detail?.width ?? -1, expDetailW, `${tag} rulers.panes.detail.width`);

      // CSS custom properties visible to slotted top bar and slotted panes:
      close(snap.topCss.marginStart, margin, `${tag} top --margin-start`);
      close(snap.topCss.marginEnd, margin, `${tag} top --margin-end`);
      close(snap.topCss.railEdge, activeRail, `${tag} top --rail-edge`);
      close(snap.topCss.titleRuler, activeRail + margin, `${tag} top --title-ruler`);
      close(snap.topCss.barTop, 64, `${tag} top --bar-top`);
      close(snap.topCss.barBottom, 80, `${tag} top --bar-bottom`);
      close(snap.topCss.spacer, 24, `${tag} top --spacer`);
      assert.equal(snap.topCss.columns, cols, `${tag} top --columns`);

      close(snap.listCss.marginStart, margin, `${tag} list --margin-start`);
      close(snap.listCss.marginEnd, margin, `${tag} list --margin-end`);
      assert.equal(snap.listCss.paneColumns, expListCols, `${tag} list --pane-columns`);
      close(snap.listCss.paneWidth, expListW, `${tag} list --pane-width`);
      close(snap.listCss.contentGutter, 24, `${tag} list --content-gutter`);
      if (twoPane) {
        assert.equal(snap.detailCss.paneColumns, expDetailCols, `${tag} detail --pane-columns`);
        close(snap.detailCss.paneWidth, expDetailW, `${tag} detail --pane-width`);
      }

      // DOM geometry matches rulers:
      close(snap.geom.listLeft, activeRail + margin, `${tag} DOM list left === titleRuler`);
      close(snap.geom.listWidth, expListW, `${tag} DOM list width`);
      if (twoPane) {
        close(snap.geom.detailWidth, expDetailW, `${tag} DOM detail width`);
        close(snap.geom.gap ?? -1, 24, `${tag} DOM spacer gap`);
      }
      checked++;
    }
    await page.close();
  }

  // 2. Safe areas (opt-in padding vs default byte-identity) in LTR, dir="rtl", and CSS-inherited direction: rtl.
  for (const dirMode of ["ltr", "attr-rtl", "css-rtl"] as const) {
    for (const safeOptIn of [false, true] as const) {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      const wrapAttrs = dirMode === "attr-rtl" ? 'dir="rtl"' : dirMode === "css-rtl" ? 'style="direction:rtl"' : "";
      const safeAttr = safeOptIn ? "safe-areas" : "";
      await page.setContent(`<!doctype html><html><head><style>
        html,body{margin:0;padding:0}
        #wrap{
          width:900px;height:500px;
          --mtrl-scaffold-safe-area-top:44px;
          --mtrl-scaffold-safe-area-bottom:34px;
          --mtrl-scaffold-safe-area-left:20px;
          --mtrl-scaffold-safe-area-right:12px;
        }
        #top-bar{height:64px}
        #bottom-bar{height:80px}
      </style></head><body>
        <div id="wrap" ${wrapAttrs}>
          <m-scaffold id="s" layout="single-pane" ${safeAttr}>
            <header slot="top" id="top-bar">Top</header>
            <footer slot="bottom" id="bottom-bar">Bottom</footer>
            <div slot="main" id="main-inner" style="height:100%">Main</div>
          </m-scaffold>
        </div>
      </body></html>`);
      await page.addScriptTag({ content: js });
      await page.waitForFunction(() => (window as HarnessWindow).ready === true);
      await settle(page);

      const res = await page.evaluate(() => {
        const el = document.getElementById("s") as HTMLElement & { rulers: ScaffoldRulers };
        const topBar = document.getElementById("top-bar")!;
        const bottomBar = document.getElementById("bottom-bar")!;
        const main = document.getElementById("main-inner")!;
        const resolveLen = (node: Element, prop: string): number => {
          const probe = document.createElement("div");
          probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:var(${prop})`;
          node.appendChild(probe);
          const w = Number.parseFloat(getComputedStyle(probe).width);
          probe.remove();
          return Math.round(w * 100) / 100;
        };
        const rHost = el.getBoundingClientRect();
        const rTop = topBar.getBoundingClientRect();
        const rBottom = bottomBar.getBoundingClientRect();
        const rMain = main.getBoundingClientRect();
        return {
          rulers: el.rulers,
          css: {
            safeTop: resolveLen(main, "--mtrl-scaffold-safe-top"),
            safeBottom: resolveLen(main, "--mtrl-scaffold-safe-bottom"),
            safeLeft: resolveLen(main, "--mtrl-scaffold-safe-left"),
            safeRight: resolveLen(main, "--mtrl-scaffold-safe-right"),
            safeStart: resolveLen(main, "--mtrl-scaffold-safe-start"),
            safeEnd: resolveLen(main, "--mtrl-scaffold-safe-end"),
            barTop: resolveLen(main, "--mtrl-scaffold-bar-top"),
            barBottom: resolveLen(main, "--mtrl-scaffold-bar-bottom"),
          },
          geom: {
            topY: Math.round((rTop.top - rHost.top) * 100) / 100,
            bottomGap: Math.round((rHost.bottom - rBottom.bottom) * 100) / 100,
            mainLeft: Math.round((rMain.left - rHost.left) * 100) / 100,
            mainRightGap: Math.round((rHost.right - rMain.right) * 100) / 100,
          },
        };
      });

      const isRtl = dirMode !== "ltr";
      const tag = `[${requested} ${dirMode} safe-areas=${safeOptIn}]`;
      // Safe-area properties are ALWAYS exposed:
      assert.equal(res.rulers.safeTop, 44, `${tag} rulers.safeTop`);
      assert.equal(res.rulers.safeBottom, 34, `${tag} rulers.safeBottom`);
      assert.equal(res.rulers.safeLeft, 20, `${tag} rulers.safeLeft`);
      assert.equal(res.rulers.safeRight, 12, `${tag} rulers.safeRight`);
      assert.equal(res.rulers.safeStart, isRtl ? 12 : 20, `${tag} rulers.safeStart`);
      assert.equal(res.rulers.safeEnd, isRtl ? 20 : 12, `${tag} rulers.safeEnd`);
      close(res.rulers.barTop, 108, `${tag} rulers.barTop`);
      close(res.rulers.barBottom, 114, `${tag} rulers.barBottom`);

      close(res.css.safeTop, 44, `${tag} css --safe-top`);
      close(res.css.safeBottom, 34, `${tag} css --safe-bottom`);
      close(res.css.safeLeft, 20, `${tag} css --safe-left`);
      close(res.css.safeRight, 12, `${tag} css --safe-right`);
      close(res.css.safeStart, isRtl ? 12 : 20, `${tag} css --safe-start`);
      close(res.css.safeEnd, isRtl ? 20 : 12, `${tag} css --safe-end`);
      close(res.css.barTop, 108, `${tag} css --bar-top`);
      close(res.css.barBottom, 114, `${tag} css --bar-bottom`);

      // Physical padding ONLY when safe-areas is set; identical physical left=20, right=12 in LTR & RTL:
      if (safeOptIn) {
        close(res.geom.topY, 44, `${tag} top bar cleared safeTop`);
        close(res.geom.bottomGap, 34, `${tag} bottom bar cleared safeBottom`);
        close(res.geom.mainLeft, 20 + 24, `${tag} main left cleared physical safeLeft + margin`);
        close(res.geom.mainRightGap, 12 + 24, `${tag} main right cleared physical safeRight + margin`);
      } else {
        close(res.geom.topY, 0, `${tag} default scaffold adds 0 top safe padding`);
        close(res.geom.bottomGap, 0, `${tag} default scaffold adds 0 bottom safe padding`);
        close(res.geom.mainLeft, 24, `${tag} default scaffold adds 0 left safe padding`);
        close(res.geom.mainRightGap, 24, `${tag} default scaffold adds 0 right safe padding`);
      }
      await page.close();
      checked++;
    }
  }

  // 3. Margins density steps (compact, standard, wide) at compact (599) and medium (600).
  {
    const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
    await page.setContent(`<!doctype html><html><head><style>html,body{margin:0}#wrap{width:599px;height:400px}</style></head><body>
      <div id="wrap"><m-scaffold id="s" layout="single-pane"><div slot="main" id="m" style="height:100%">M</div></m-scaffold></div>
    </body></html>`);
    await page.addScriptTag({ content: js });
    await page.waitForFunction(() => (window as HarnessWindow).ready === true);
    for (const width of [599, 600] as const) {
      for (const mode of ["compact", "standard", "wide"] as const) {
        await page.evaluate(({ w, m }) => {
          (document.getElementById("wrap") as HTMLElement).style.width = `${w}px`;
          const s = document.getElementById("s") as HTMLElement;
          if (m === "standard") s.removeAttribute("margins");
          else s.setAttribute("margins", m);
        }, { w: width, m: mode });
        await settle(page);
        const got = await page.evaluate(() => {
          const el = document.getElementById("s") as HTMLElement & { rulers: ScaffoldRulers };
          const m = document.getElementById("m")!;
          return {
            rulers: el.rulers,
            left: Math.round((m.getBoundingClientRect().left - el.getBoundingClientRect().left) * 100) / 100,
          };
        });
        const exp = expectedMargin(width, mode);
        assert.equal(got.rulers.marginStart, exp, `[${requested} margins=${mode} w=${width}] marginStart`);
        assert.equal(got.rulers.marginEnd, exp, `[${requested} margins=${mode} w=${width}] marginEnd`);
        close(got.left, exp, `[${requested} margins=${mode} w=${width}] DOM left`);
        checked++;
      }
    }
    await page.close();
  }

  // 4. Split-pane two-pane pane-columns (4+4 at expanded 840px, 6+6 at large 1200px).
  {
    const page = await browser.newPage({ viewport: { width: 1300, height: 500 } });
    await page.setContent(`<!doctype html><html><head><style>html,body{margin:0}#wrap{width:840px;height:400px}</style></head><body>
      <div id="wrap"><m-scaffold id="s" layout="split-pane">
        <div slot="primary" id="p" style="height:100%">P</div>
        <div slot="secondary" id="q" style="height:100%">Q</div>
      </m-scaffold></div>
    </body></html>`);
    await page.addScriptTag({ content: js });
    await page.waitForFunction(() => (window as HarnessWindow).ready === true);
    for (const [width, expCols] of [[840, 4], [1200, 6]] as const) {
      await page.evaluate((w) => { (document.getElementById("wrap") as HTMLElement).style.width = `${w}px`; }, width);
      await settle(page);
      const got = await page.evaluate(() => {
        const el = document.getElementById("s") as HTMLElement & { rulers: ScaffoldRulers };
        return {
          rulers: el.rulers,
          pCss: Number.parseFloat(getComputedStyle(document.getElementById("p")!).getPropertyValue("--mtrl-scaffold-pane-columns")),
          qCss: Number.parseFloat(getComputedStyle(document.getElementById("q")!).getPropertyValue("--mtrl-scaffold-pane-columns")),
        };
      });
      assert.equal(got.rulers.panes.primary?.columns, expCols, `[${requested} split-pane w=${width}] primary rulers`);
      assert.equal(got.rulers.panes.secondary?.columns, expCols, `[${requested} split-pane w=${width}] secondary rulers`);
      assert.equal(got.pCss, expCols, `[${requested} split-pane w=${width}] primary css`);
      assert.equal(got.qCss, expCols, `[${requested} split-pane w=${width}] secondary css`);
      checked++;
    }
    await page.close();
  }

  // 5. Server-rendered pre-upgrade CSS rulers with JavaScript disabled, plus default byte-identity.
  {
    const stripStyles = (html: string): string => html.replace(/<style>[\s\S]*?<\/style>/g, "");
    const plainSsr = renderScaffold({ id: "plain" }, '<div slot="list" id="l">L</div><div slot="detail" id="d">D</div>');
    const plainMarkup = stripStyles(plainSsr);
    assert(!plainMarkup.includes("data-margins"), "default renderScaffold emits no data-margins");
    assert(!plainMarkup.includes("data-safe-areas"), "default renderScaffold emits no data-safe-areas");

    const wideSafeSsr = renderScaffold(
      { id: "ws", margins: "wide", "safe-areas": true },
      '<div slot="list" id="l">L</div><div slot="detail" id="d">D</div>',
    );
    const wideSafeMarkup = stripStyles(wideSafeSsr);
    assert(wideSafeMarkup.includes('data-margins="wide"'), "renderScaffold forwards margins");
    assert(wideSafeMarkup.includes("data-safe-areas"), "renderScaffold forwards safe-areas");

    const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1300, height: 500 } });
    await page.setContent(`<!doctype html><html><head><style>
      html,body{margin:0}#wrap{width:1200px;height:400px;--mtrl-scaffold-safe-area-top:20px}
    </style></head><body><div id="wrap">${wideSafeSsr}</div></body></html>`);
    const ssrGeom = await page.evaluate(() => {
      const host = document.getElementById("ws")!;
      const l = document.getElementById("l")!;
      const d = document.getElementById("d")!;
      const rH = host.getBoundingClientRect();
      const rL = l.getBoundingClientRect();
      const rD = d.getBoundingClientRect();
      return {
        topOffset: Math.round((rL.top - rH.top) * 100) / 100,
        leftMargin: Math.round((rL.left - rH.left) * 100) / 100,
        listWidth: Math.round(rL.width * 100) / 100,
        gap: Math.round((rD.left - rL.right) * 100) / 100,
      };
    });
    close(ssrGeom.topOffset, 20, `[${requested} SSR] safe-areas top offset without JS`);
    close(ssrGeom.leftMargin, 32, `[${requested} SSR] wide margin at 1200px without JS`);
    close(ssrGeom.listWidth, 412, `[${requested} SSR] fixed list pane at 1200px without JS`);
    close(ssrGeom.gap, 24, `[${requested} SSR] spacer gap without JS`);
    await page.close();
    checked++;
  }

  // 6. Zero forced layout on el.rulers and comp.getRulers() (Chromium CDP LayoutCount).
  if (requested === "chromium") {
    const context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    await page.setContent(`<!doctype html><html><head><style>html,body{margin:0}${css}#f{width:900px;height:300px}</style></head><body>
      <div id="dirty" style="width:100px;height:10px"></div>
      <div style="width:900px;height:300px"><m-scaffold id="s" layout="list-detail"><div slot="list">L</div><div slot="detail">D</div></m-scaffold></div>
      <div id="f"></div>
    </body></html>`);
    await page.addScriptTag({ content: js });
    await page.waitForFunction(() => (window as HarnessWindow).ready === true);
    await page.evaluate(() => {
      const w = window as HarnessWindow;
      const comp = w.createScaffold!({ layout: "list-detail" });
      document.getElementById("f")!.appendChild(comp.element);
      w.comp = comp;
    });
    await settle(page);

    const layoutCount = async (): Promise<number> => {
      const { metrics } = await cdp.send("Performance.getMetrics");
      return metrics.find((m) => m.name === "LayoutCount")?.value ?? 0;
    };

    // Interleave 50 style writes with 50 el.rulers + comp.getRulers() reads in one
    // synchronous turn: cached rulers cause 0 synchronous forced layouts (at most
    // 1 async frame layout after the evaluate returns), whereas getBoundingClientRect
    // in the same loop forces >= 50 synchronous layouts.
    const beforeRulers = await layoutCount();
    const readCount = await page.evaluate(() => {
      const dirty = document.getElementById("dirty") as HTMLElement;
      const el = document.getElementById("s") as HTMLElement & { rulers: ScaffoldRulers };
      const comp = (window as HarnessWindow).comp!;
      let sum = 0;
      for (let i = 0; i < 50; i++) {
        dirty.style.width = `${100 + i}px`;
        sum += el.rulers.marginStart + comp.getRulers().marginStart;
      }
      return sum;
    });
    const afterRulers = await layoutCount();
    assert(afterRulers - beforeRulers <= 1, `[chromium] 50 dirty+rulers reads must not force synchronous layouts (delta=${afterRulers - beforeRulers})`);
    assert.equal(readCount, 50 * 48, "[chromium] cached rulers returned expected values");

    // Prove the meter is live: the same 50 dirty+getBoundingClientRect loop forces >= 50 layouts.
    const beforeForced = await layoutCount();
    await page.evaluate(() => {
      const dirty = document.getElementById("dirty") as HTMLElement;
      let sum = 0;
      for (let i = 0; i < 50; i++) {
        dirty.style.width = `${200 + i}px`;
        sum += dirty.getBoundingClientRect().width;
      }
      return sum;
    });
    const afterForced = await layoutCount();
    assert(afterForced - beforeForced >= 50, `[chromium] LayoutCount probe must detect >=50 forced layouts (delta=${afterForced - beforeForced})`);
    await context.close();
    checked++;
  }

  console.log(`scaffold-rulers (${requested}): ${checked} checks passed`);
} finally {
  await browser.close();
}
