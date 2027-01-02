// Scaffold rulers & safe-areas browser check.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test, type Page } from "./fixtures";
import { renderScaffold } from "../src/components/scaffold/server";
import { registerStyles } from "../src/elements/styles";
import type { ScaffoldRulers, ScaffoldSize } from "../src/core/layout/scaffold/types";

const root = resolve(".");
// removed: assert(requested in engines, `Unknown engine: ${requested}`);
// removed: assert(row, `Unknown scaffold rulers row: ${selectedRow}`);

const compile = (entry: string): string =>
  sass.compileString(`@use "${entry}";`, {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

const settle = async (page: Page): Promise<void> => {
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30)))),
  );
};

const close = (actual: number, expected: number, label: string, eps = 0.6): void => {
  assert(Math.abs(actual - expected) <= eps, `${label}: expected ${expected} (±${eps}), got ${actual}`);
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

const reviewRows = ["first-paint", "frame-columns", "default-bars"] as const;
type ReviewRow = (typeof reviewRows)[number];

let css = "";
let js = "";

engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  css = compile("components/scaffold");
  registerStyles({ scaffold: css });

  const bundle = await Bun.build({
    entrypoints: ["scaffold-rulers-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "scaffold-rulers-check",
        setup(plugin) {
          plugin.onResolve({ filter: /^scaffold-rulers-entry\.ts$/ }, () => ({
            path: resolve(root, "scaffold-rulers-entry.ts"),
          }));
          plugin.onLoad({ filter: /scaffold-rulers-entry\.ts$/ }, () => ({
            contents: `import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
import { createScaffold } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/index.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles({ scaffold: ${JSON.stringify(css)} });
defineScaffold();
(window as any).createScaffold = createScaffold;
(window as any).ready = true;
`,
            loader: "ts",
          }));
        },
      },
    ],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

const contentAnchors = [1, 2, 3, 4].map(number =>
  `<span style="inset-block-start:var(--mtrl-scaffold-content-${number})"></span>`,
).join("");

const anchorStyle = `
  .anchors { block-size: 80px; position: relative; }
  .anchors > span { position: absolute; inline-size: 1px; block-size: 1px; }
  .pane-bar { block-size: 36px; }
`;

test("content rulers place anchors below pane bars across the frame bands", async ({ page }) => {
  const children = ["list", "detail"].map(pane => `
    <header id="${pane}-bar" slot="${pane}-top" class="pane-bar">${pane}</header>
    <div id="${pane}-anchors" slot="${pane}" class="anchors">${contentAnchors}</div>
  `).join("");
  const scaffold = renderScaffold({ layout: "list-detail", "pane-bars": "list-top detail-top" }, children);
  const mount = (markup: string, rules = "") => page.setContent(`<!doctype html><style>${anchorStyle}${rules}</style>
    <div id="frame" style="block-size:400px">${markup}</div>
  `);

  const checkBands = async () => {
    for (const width of EDGES) {
      await page.locator("#frame").evaluate((frame, width) => { frame.style.inlineSize = `${width}px`; }, width);
      const step = expectedColumns(width) * 2;
      const panes = width >= 840 ? ["list", "detail"] : ["list"];
      for (const pane of panes) {
        const offsets = await page.locator(`#${pane}-anchors`).evaluate((node, id) => {
          const bar = document.getElementById(id)!.getBoundingClientRect();
          return Array.from(node.children, child => child.getBoundingClientRect().top - bar.bottom);
        }, `${pane}-bar`);
        assert.deepEqual(offsets, [0, step, 2 * step, 3 * step], `${width}px ${pane}`);
      }
    }
  };
  await mount(`<m-scaffold layout="list-detail" pane-bars="list-top detail-top">${children}</m-scaffold>`, css);
  await checkBands();
  await mount(scaffold);
  await checkBands();
  await page.addScriptTag({ content: js });
  await page.waitForFunction(() => (window as HarnessWindow).ready === true);
  await checkBands();
});

test("content rulers restart for a nested frame and allow a local override", async ({ page }) => {
  const inner = renderScaffold(
    { layout: "single-pane", style: "width:420px; height:200px", slot: "list" },
    `<div id="inner" slot="main" class="anchors">${contentAnchors}</div>`,
  );
  const outer = renderScaffold({ layout: "list-detail" },
    `${inner}<div id="outer" slot="detail" class="anchors" style="--mtrl-scaffold-content-2:30px">${contentAnchors}</div>`,
  );
  await page.setContent(`<!doctype html><style>${anchorStyle}</style>
    <div style="width:1300px;height:400px">${outer}</div>
  `);
  const offsets = (selector: string) => page.locator(selector).evaluate(node => {
    const start = node.getBoundingClientRect().top;
    return Array.from(node.children, child => child.getBoundingClientRect().top - start);
  });
  assert.deepEqual(await offsets("#inner"), [0, 8, 16, 24]);
  assert.deepEqual(await offsets("#outer"), [0, 30, 48, 72]);
});

test("scaffold rulers and safe-areas", async ({ launchBrowser, browserName: requested }) => {
  const browser = await launchBrowser();
  let checked = 0;

  const checkReviewRow = async (row: ReviewRow): Promise<void> => {
    const page = await browser.newPage({ viewport: { width: 1400, height: 600 } });
    try {
      const children = `<header slot="top" class="top">Top</header>
      <nav slot="leading" class="rail">Rail</nav>
      <div slot="list" id="list">List</div><div slot="detail">Detail</div>
      <footer slot="bottom" class="bottom">Bottom</footer>`;
      const html = (body: string): string => `<!doctype html><head><style>
      html,body { margin: 0 }
      #frame { width: 1200px; height: 480px;
        --mtrl-scaffold-safe-area-top: 44px; --mtrl-scaffold-safe-area-bottom: 34px;
        --mtrl-scaffold-safe-area-left: 20px; --mtrl-scaffold-safe-area-right: 12px }
      .top { height: 64px } .bottom { height: 80px } .rail { width: 96px; height: 100% }
      ${css}
    </style></head><body><main id="frame">${body}</main></body>`;
      const upgrade = async (): Promise<void> => {
        await page.addScriptTag({ content: js });
        await settle(page);
      };

      if (row === "first-paint") {
        const rulers = () =>
          page.locator("#list").evaluate((list) => {
            const measured = ["safe-start", "safe-end", "bar-top", "bar-bottom", "rail-edge", "pane-width"];
            const style = getComputedStyle(list);
            const resolveLength = (suffix: string): number | null => {
              const property = `--mtrl-scaffold-${suffix}`;
              if (!style.getPropertyValue(property).trim()) return null;
              const probe = document.createElement("span");
              probe.style.cssText = `position:absolute;visibility:hidden;width:var(${property})`;
              list.append(probe);
              const val = Number.parseFloat(getComputedStyle(probe).width);
              probe.remove();
              return val;
            };
            return {
              measured: measured.map(resolveLength),
              stable: ["safe-left", "safe-right", "safe-top", "safe-bottom", "margin-start", "margin-end", "spacer"].map(
                resolveLength,
              ),
              columns: ["columns", "pane-columns"].map((suffix) => style.getPropertyValue(`--mtrl-scaffold-${suffix}`).trim()),
            };
          });
        const variants = {
          declarative: renderScaffold({ margins: "wide", "safe-areas": true, "measure-rulers": true }, children),
          "hand-written": `<m-scaffold margins="wide" safe-areas measure-rulers>${children}</m-scaffold>`,
        };
        for (const [mode, body] of Object.entries(variants)) {
          for (const direction of ["ltr", "attr-rtl", "css-rtl"]) {
            await page.goto("about:blank");
            const dir = direction === "attr-rtl" ? ' dir="rtl"' : "";
            const cssDir = direction === "css-rtl" ? "direction: rtl;" : "";
            await page.setContent(html(body).replace('<main id="frame">', `<main id="frame"${dir} style="${cssDir}">`));
            const before = await rulers();
            await upgrade();
            const after = await rulers();
            const tag = `[${requested} ${mode} ${direction}]`;
            assert.deepEqual(before.measured, Array(6).fill(null), `${tag} measured rulers unset before define`);
            assert.deepEqual(
              after.measured,
              [...(direction === "ltr" ? [20, 12] : [12, 20]), 108, 114, 96, 360],
              `${tag} measured rulers after define`,
            );
            assert.deepEqual(before.stable, [20, 12, 44, 34, 32, 32, 24], `${tag} CSS lengths before define`);
            assert.deepEqual(before.columns, ["8", "4"], `${tag} CSS columns before define`);
            assert.deepEqual(after.stable, before.stable, `${tag} CSS lengths stay the same on define`);
            assert.deepEqual(after.columns, before.columns, `${tag} CSS columns stay the same on define`);
          }
        }
      } else if (row === "frame-columns") {
        await page.setContent(html(`<m-scaffold>${children}</m-scaffold><div id="factory"></div>`));
        await upgrade();
        await page.evaluate(() => {
          const mount = document.querySelector("#factory")!;
          const factory = (window as HarnessWindow).createScaffold!({ layout: "list-detail" });
          mount.append(factory.element);
          (window as HarnessWindow).comp = factory;
        });
        const sizes = [
          [599, "compact", 4],
          [600, "medium", 8],
          [840, "expanded", 8],
          [1200, "large", 12],
          [1600, "extra-large", 12],
        ] as const;
        for (const [width, size, columns] of sizes) {
          await page.locator("#frame").evaluate((frame, px) => {
            frame.style.width = `${px}px`;
          }, width);
          await settle(page);
          const counts = await page.evaluate(() => {
            const host = document.querySelector("m-scaffold")! as HTMLElement & { rulers: ScaffoldRulers };
            const element = host.shadowRoot!.querySelector(".mtrl-scaffold")!;
            const factory = document.querySelector("#factory .mtrl-scaffold")!;
            const read = (frame: Element) => ({
              frame: getComputedStyle(frame).getPropertyValue("--mtrl-scaffold-columns").trim(),
              regions: Array.from(frame.children, (region) =>
                getComputedStyle(region).getPropertyValue("--mtrl-scaffold-columns").trim(),
              ),
            });
            return {
              element: read(element),
              factory: read(factory),
              snapshots: [host.rulers, (window as HarnessWindow).comp!.getRulers()],
            };
          });
          for (const surface of [counts.element, counts.factory]) {
            assert.equal(surface.frame, "", `[${requested} ${width}px] frame does not publish an unresponsive count`);
            assert(surface.regions.length > 0);
            for (const count of surface.regions) assert.equal(count, String(columns), `[${requested} ${width}px] region columns`);
          }
          for (const snapshot of counts.snapshots) {
            assert.equal(snapshot.size, size, `[${requested} ${width}px] measured size class`);
            assert.equal(snapshot.columns, columns, `[${requested} ${width}px] measured frame columns`);
          }
        }
      } else {
        await page.setContent(html(`<m-scaffold>${children}</m-scaffold><div id="factory"></div>`));
        await upgrade();
        await page.evaluate(() => {
          const scaffold = (window as unknown as {
            createScaffold: (config: { top: Element; bottom: Element; leading: Element }) => { element: HTMLElement };
          }).createScaffold;
          const part = (className: string): Element => {
            const element = document.createElement("div");
            element.className = className;
            return element;
          };
          const factory = scaffold({ top: part("top"), bottom: part("bottom"), leading: part("rail") });
          document.querySelector("#factory")!.append(factory.element);
        });
        await settle(page);
        const styles = () =>
          page.evaluate(() => {
            const element = document.querySelector("m-scaffold")!.shadowRoot!.querySelector(".mtrl-scaffold")!;
            const factory = document.querySelector("#factory .mtrl-scaffold")!;
            return [element, factory].map((frame) =>
              [frame, ...frame.querySelectorAll("[style]")].flatMap((node) =>
                node.hasAttribute("style") ? [node.getAttribute("style")] : [],
              ),
            );
          });
        assert.deepEqual(await styles(), [[], []], `[${requested}] default scaffolds with bars and rails write no inline rulers`);
        const host = page.locator("m-scaffold");
        await host.evaluate((el) => el.setAttribute("measure-rulers", ""));
        assert(
          (await styles())[0].some((style) => style?.includes("--mtrl-scaffold-bar-top")),
          `[${requested}] opt-in publishes cached rulers`,
        );
        await host.evaluate((el) => el.removeAttribute("measure-rulers"));
        assert.deepEqual(await styles(), [[], []], `[${requested}] removing the opt-in restores default markup`);
      }

      console.log(`scaffold-rulers (${requested}) ${row}: passed`);
    } finally {
      await page.close();
    }
  };

  try {
    // 1. All 8 breakpoint edges, without a rail and with a 96px leading rail.
    for (const railWidth of [0, 96] as const) {
      const page = await browser.newPage({ viewport: { width: 1650, height: 600 } });
      const leadingSlot =
        railWidth > 0 ? `<nav slot="leading" id="rail" style="width:${railWidth}px;height:100%;background:#eee"></nav>` : "";
      await page.setContent(`<!doctype html><html><head><style>
      html,body{margin:0;padding:0}
      #wrap{height:500px;width:599px}
      #top-bar{height:64px}
      #bottom-bar{height:80px}
      #list-inner,#detail-inner{height:100%;box-sizing:border-box}
    </style></head><body>
      <div id="wrap">
        <m-scaffold id="s" layout="list-detail" measure-rulers>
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
          const px = (node: Element, prop: string): number => Number.parseFloat(getComputedStyle(node).getPropertyValue(prop));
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
          <m-scaffold id="s" layout="single-pane" measure-rulers ${safeAttr}>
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
          await page.evaluate(
            ({ w, m }) => {
              (document.getElementById("wrap") as HTMLElement).style.width = `${w}px`;
              const s = document.getElementById("s") as HTMLElement;
              if (m === "standard") s.removeAttribute("margins");
              else s.setAttribute("margins", m);
            },
            { w: width, m: mode },
          );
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
      for (const [width, expCols] of [
        [840, 4],
        [1200, 6],
      ] as const) {
        await page.evaluate((w) => {
          (document.getElementById("wrap") as HTMLElement).style.width = `${w}px`;
        }, width);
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
      assert(
        afterRulers - beforeRulers <= 1,
        `[chromium] 50 dirty+rulers reads must not force synchronous layouts (delta=${afterRulers - beforeRulers})`,
      );
      assert.equal(readCount, 50 * 48, "[chromium] cached rulers returned expected values");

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
      assert(
        afterForced - beforeForced >= 50,
        `[chromium] LayoutCount probe must detect >=50 forced layouts (delta=${afterForced - beforeForced})`,
      );
      await context.close();
      checked++;
    }

    // 7. Hand-written pre-upgrade: 0px box shift & CSS rulers before define (LTR, dir="rtl", CSS direction: rtl).
    for (const dirMode of ["ltr", "attr-rtl", "css-rtl"] as const) {
      const page = await browser.newPage({ viewport: { width: 1300, height: 600 } });
      const wrapAttrs = dirMode === "attr-rtl" ? 'dir="rtl"' : dirMode === "css-rtl" ? 'style="direction:rtl"' : "";
      await page.setContent(`<!doctype html><html><head><style>
      html,body{margin:0;padding:0}${css}
      #wrap{
        width:1200px;height:500px;
        --mtrl-scaffold-safe-area-top:44px;
        --mtrl-scaffold-safe-area-bottom:34px;
        --mtrl-scaffold-safe-area-left:20px;
        --mtrl-scaffold-safe-area-right:12px;
      }
      #rail{width:96px;height:100%}
      #top-bar{height:64px}
      #bottom-bar{height:80px}
      #l,#d{height:100%}
    </style></head><body>
      <div id="wrap" ${wrapAttrs}>
        <m-scaffold id="s" layout="list-detail" margins="wide" safe-areas>
          <nav slot="leading" id="rail">Rail</nav>
          <header slot="top" id="top-bar">Top</header>
          <footer slot="bottom" id="bottom-bar">Bottom</footer>
          <div slot="list" id="l">List</div>
          <div slot="detail" id="d">Detail</div>
        </m-scaffold>
      </div>
    </body></html>`);
      const snapBoxesAndRulers = () =>
        page.evaluate(() => {
          const box = (id: string) => {
            const r = document.getElementById(id)!.getBoundingClientRect();
            return {
              x: Math.round(r.x * 10) / 10,
              y: Math.round(r.y * 10) / 10,
              w: Math.round(r.width * 10) / 10,
              h: Math.round(r.height * 10) / 10,
            };
          };
          const resolveLen = (id: string, prop: string): number => {
            const node = document.getElementById(id)!;
            const probe = document.createElement("div");
            probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:var(${prop})`;
            node.appendChild(probe);
            const w = Number.parseFloat(getComputedStyle(probe).width);
            probe.remove();
            return Math.round(w * 100) / 100;
          };
          return {
            boxes: { rail: box("rail"), top: box("top-bar"), bottom: box("bottom-bar"), list: box("l"), detail: box("d") },
            marginStart: resolveLen("l", "--mtrl-scaffold-margin-start"),
            spacer: resolveLen("l", "--mtrl-scaffold-spacer"),
            safeTop: resolveLen("l", "--mtrl-scaffold-safe-top"),
            columns: Number.parseFloat(getComputedStyle(document.getElementById("l")!).getPropertyValue("--mtrl-scaffold-columns")),
            listCols: Number.parseFloat(getComputedStyle(document.getElementById("l")!).getPropertyValue("--mtrl-scaffold-pane-columns")),
            detailCols: Number.parseFloat(getComputedStyle(document.getElementById("d")!).getPropertyValue("--mtrl-scaffold-pane-columns")),
          };
        });
      const before = await snapBoxesAndRulers();
      const tag = `[${requested} hand-written preupgrade ${dirMode}]`;
      close(before.marginStart, 32, `${tag} pre-define marginStart`);
      close(before.spacer, 24, `${tag} pre-define spacer`);
      close(before.safeTop, 44, `${tag} pre-define safeTop`);
      assert.equal(before.columns, 8, `${tag} pre-define columns`);
      assert.equal(before.listCols, 4, `${tag} pre-define list pane-columns`);
      assert.equal(before.detailCols, 4, `${tag} pre-define detail pane-columns`);

      await page.addScriptTag({ content: js });
      await page.waitForFunction(() => (window as HarnessWindow).ready === true);
      await settle(page);
      const after = await snapBoxesAndRulers();
      for (const key of ["rail", "top", "bottom", "list", "detail"] as const) {
        close(after.boxes[key].x, before.boxes[key].x, `${tag} ${key}.x shift`);
        close(after.boxes[key].y, before.boxes[key].y, `${tag} ${key}.y shift`);
        close(after.boxes[key].w, before.boxes[key].w, `${tag} ${key}.w shift`);
        close(after.boxes[key].h, before.boxes[key].h, `${tag} ${key}.h shift`);
      }
      await page.close();
      checked++;
    }

    // 8. Declarative SSR: both pane widths and logical insets become available after define.
    for (const dirMode of ["ltr", "attr-rtl"] as const) {
      const ssr = renderScaffold(
        { id: "ssr-r", layout: "list-detail", margins: "wide", "safe-areas": true, "measure-rulers": true },
        '<nav slot="leading" id="rail" style="width:96px;height:100%">R</nav><header slot="top" id="top-bar" style="height:64px">T</header><div slot="list" id="l" style="height:100%">L</div><div slot="detail" id="d" style="height:100%">D</div>',
      );
      const page = await browser.newPage({ viewport: { width: 1300, height: 600 } });
      const wrapAttr = dirMode === "attr-rtl" ? 'dir="rtl"' : "";
      await page.setContent(`<!doctype html><html><head><style>
      html,body{margin:0}#wrap{width:1200px;height:500px;--mtrl-scaffold-safe-area-top:44px;--mtrl-scaffold-safe-area-bottom:34px;--mtrl-scaffold-safe-area-left:20px;--mtrl-scaffold-safe-area-right:12px}
    </style></head><body><div id="wrap" ${wrapAttr}>${ssr}</div></body></html>`);
      const readSsr = () =>
        page.evaluate(() => {
          const resolveLen = (id: string, prop: string): number => {
            const node = document.getElementById(id)!;
            const probe = document.createElement("div");
            probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:var(${prop})`;
            node.appendChild(probe);
            const w = Number.parseFloat(getComputedStyle(probe).width);
            probe.remove();
            return Math.round(w * 100) / 100;
          };
          return {
            listW: resolveLen("l", "--mtrl-scaffold-pane-width"),
            detailW: resolveLen("d", "--mtrl-scaffold-pane-width"),
            safeStart: resolveLen("l", "--mtrl-scaffold-safe-start"),
            safeEnd: resolveLen("l", "--mtrl-scaffold-safe-end"),
          };
        });
      const before = await readSsr();
      const tag = `[${requested} SSR first-paint rulers ${dirMode}]`;
      assert.deepEqual(before, { listW: 0, detailW: 0, safeStart: 0, safeEnd: 0 }, `${tag} fallback widths before define`);

      await page.addScriptTag({ content: js });
      await page.waitForFunction(() => (window as HarnessWindow).ready === true);
      await settle(page);
      const after = await readSsr();
      close(after.listW, 360, `${tag} post-define list --pane-width`);
      close(after.detailW, 624, `${tag} post-define detail --pane-width`);
      close(after.safeStart, dirMode === "attr-rtl" ? 12 : 20, `${tag} post-define --safe-start`);
      close(after.safeEnd, dirMode === "attr-rtl" ? 20 : 12, `${tag} post-define --safe-end`);
      await page.close();
      checked++;
    }

    // 9. Live CSS direction: rtl flip without resize + non-px (2rem) safe-area unit resolution.
    {
      const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
      await page.setContent(`<!doctype html><html style="font-size:16px"><head><style>
      html,body{margin:0}#wrap{width:900px;height:400px;--mtrl-scaffold-safe-area-left:20px;--mtrl-scaffold-safe-area-right:12px}
    </style></head><body><div id="wrap"><m-scaffold id="s" layout="single-pane" safe-areas measure-rulers><div slot="main" id="m" style="height:100%">M</div></m-scaffold></div></body></html>`);
      await page.addScriptTag({ content: js });
      await page.waitForFunction(() => (window as HarnessWindow).ready === true);
      await settle(page);

      const readLive = () =>
        page.evaluate(() => {
          const el = document.getElementById("s") as HTMLElement & { rulers: ScaffoldRulers };
          const m = document.getElementById("m")!;
          const resolveLen = (prop: string): number => {
            const probe = document.createElement("div");
            probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:var(${prop})`;
            m.appendChild(probe);
            const w = Number.parseFloat(getComputedStyle(probe).width);
            probe.remove();
            return Math.round(w * 100) / 100;
          };
          return {
            rulers: el.rulers,
            cssSafeStart: resolveLen("--mtrl-scaffold-safe-start"),
            cssSafeEnd: resolveLen("--mtrl-scaffold-safe-end"),
            mainLeft: Math.round((m.getBoundingClientRect().left - el.getBoundingClientRect().left) * 100) / 100,
          };
        });

      const initial = await readLive();
      assert.equal(initial.rulers.safeStart, 20, `[${requested} live-dir] initial LTR safeStart`);
      assert.equal(initial.rulers.safeEnd, 12, `[${requested} live-dir] initial LTR safeEnd`);

      await page.evaluate(() => {
        (document.getElementById("wrap") as HTMLElement).style.direction = "rtl";
      });
      await settle(page);
      const flipped = await readLive();
      assert.equal(flipped.rulers.safeStart, 12, `[${requested} live-dir] flipped CSS RTL rulers.safeStart`);
      assert.equal(flipped.rulers.safeEnd, 20, `[${requested} live-dir] flipped CSS RTL rulers.safeEnd`);
      close(flipped.cssSafeStart, 12, `[${requested} live-dir] flipped CSS RTL --safe-start`);
      close(flipped.cssSafeEnd, 20, `[${requested} live-dir] flipped CSS RTL --safe-end`);

      await page.evaluate(() => {
        const w = document.getElementById("wrap") as HTMLElement;
        w.style.direction = "ltr";
        w.style.setProperty("--mtrl-scaffold-safe-area-left", "2rem");
      });
      await settle(page);
      const rem = await readLive();
      close(rem.rulers.safeLeft, 32, `[${requested} live-rem] 2rem resolved to 32px (not 2)`);
      close(rem.mainLeft, 32 + 24, `[${requested} live-rem] pane left matches 32px + 24px margin`);
      await page.close();
      checked++;
    }

    // 10. Custom fixed-pane-width & two-pane-min-width
    {
      const page = await browser.newPage({ viewport: { width: 1300, height: 600 } });
      await page.setContent(`<!doctype html><html><head><style>html,body{margin:0}#w1{width:1200px;height:300px}#w2{width:1000px;height:300px}</style></head><body>
      <div id="w1"><m-scaffold id="s1" layout="list-detail" fixed-pane-width="400" measure-rulers>
        <nav slot="leading" id="r1" style="width:96px;height:100%">R</nav>
        <div slot="list" id="l1" style="height:100%">L</div>
        <div slot="detail" id="d1" style="height:100%">D</div>
      </m-scaffold></div>
      <div id="w2"><m-scaffold id="s2" layout="split-pane" two-pane-min-width="650" measure-rulers>
        <div slot="primary" id="p2" style="height:100%">P</div>
        <div slot="secondary" id="q2" style="height:100%">Q</div>
      </m-scaffold></div>
    </body></html>`);
      await page.addScriptTag({ content: js });
      await page.waitForFunction(() => (window as HarnessWindow).ready === true);
      await settle(page);
      const got = await page.evaluate(() => {
        const s1 = document.getElementById("s1") as HTMLElement & { rulers: ScaffoldRulers };
        const s2 = document.getElementById("s2") as HTMLElement & { rulers: ScaffoldRulers };
        const px = (id: string, prop: string) => Number.parseFloat(getComputedStyle(document.getElementById(id)!).getPropertyValue(prop));
        const resolveLen = (id: string, prop: string): number => {
          const node = document.getElementById(id)!;
          const probe = document.createElement("div");
          probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:var(${prop})`;
          node.appendChild(probe);
          const w = Number.parseFloat(getComputedStyle(probe).width);
          probe.remove();
          return Math.round(w * 100) / 100;
        };
        return {
          s1Rulers: s1.rulers,
          l1Cols: px("l1", "--mtrl-scaffold-pane-columns"),
          d1Cols: px("d1", "--mtrl-scaffold-pane-columns"),
          l1W: resolveLen("l1", "--mtrl-scaffold-pane-width"),
          d1W: resolveLen("d1", "--mtrl-scaffold-pane-width"),
          r1Cols: px("r1", "--mtrl-scaffold-columns"),
          r1MarginStart: resolveLen("r1", "--mtrl-scaffold-margin-start"),
          s2Rulers: s2.rulers,
          p2Cols: px("p2", "--mtrl-scaffold-pane-columns"),
          q2Cols: px("q2", "--mtrl-scaffold-pane-columns"),
        };
      });
      assert.equal(got.l1Cols, got.s1Rulers.panes.list?.columns, `[${requested} custom-fixed] list CSS/JS columns agree`);
      assert.equal(got.d1Cols, got.s1Rulers.panes.detail?.columns, `[${requested} custom-fixed] detail CSS/JS columns agree`);
      assert.equal(got.l1Cols, 4, `[${requested} custom-fixed] list CSS columns = 4`);
      assert.equal(got.d1Cols, 8, `[${requested} custom-fixed] detail CSS columns = 8`);
      close(got.l1W, 400, `[${requested} custom-fixed] list CSS --pane-width = 400`);
      close(got.d1W, 632, `[${requested} custom-fixed] detail CSS --pane-width = 632`);
      assert.equal(got.r1Cols, 12, `[${requested} custom-fixed] rail reads frame --columns = 12`);
      close(got.r1MarginStart, 24, `[${requested} custom-fixed] rail reads --margin-start = 24`);
      assert.equal(got.p2Cols, got.s2Rulers.panes.primary?.columns, `[${requested} custom-split] primary CSS/JS columns agree`);
      assert.equal(got.q2Cols, got.s2Rulers.panes.secondary?.columns, `[${requested} custom-split] secondary CSS/JS columns agree`);
      assert.equal(got.p2Cols, 4, `[${requested} custom-split] primary CSS columns = 4`);
      assert.equal(got.q2Cols, 4, `[${requested} custom-split] secondary CSS columns = 4`);
      await page.close();
      checked++;
    }

    // 11. Default DOM serialization byte-identity at 1,000px
    {
      const page = await browser.newPage({ viewport: { width: 1100, height: 600 } });
      await page.setContent(`<!doctype html><html><head><style>html,body{margin:0}${css}#w1,#w2{width:1000px;height:300px}</style></head><body>
      <div id="w1"><m-scaffold id="s" layout="list-detail"><div slot="list">L</div><div slot="detail">D</div></m-scaffold></div>
      <div id="w2"></div>
    </body></html>`);
      await page.addScriptTag({ content: js });
      await page.waitForFunction(() => (window as HarnessWindow).ready === true);
      await page.evaluate(() => {
        const comp = (window as HarnessWindow).createScaffold!({ layout: "list-detail" });
        document.getElementById("w2")!.appendChild(comp.element);
      });
      await settle(page);
      const ser = await page.evaluate(() => {
        const el = document.getElementById("s")!;
        const fac = document.getElementById("w2")!.firstElementChild!;
        return {
          shadowHtml: el.shadowRoot!.innerHTML,
          factoryHtml: fac.outerHTML,
        };
      });
      assert(!ser.shadowHtml.includes("style="), `[${requested} default-dom] element shadow DOM has no inline style: ${ser.shadowHtml}`);
      assert(!ser.factoryHtml.includes("style="), `[${requested} default-dom] factory DOM has no inline style: ${ser.factoryHtml}`);
      assert(!ser.shadowHtml.includes("data-margins"), `[${requested} default-dom] element shadow DOM has no data-margins`);
      assert(!ser.shadowHtml.includes("data-safe-areas"), `[${requested} default-dom] element shadow DOM has no data-safe-areas`);
      assert(!ser.factoryHtml.includes("data-margins"), `[${requested} default-dom] factory DOM has no data-margins`);
      assert(!ser.factoryHtml.includes("data-safe-areas"), `[${requested} default-dom] factory DOM has no data-safe-areas`);
      await page.close();
      checked++;
    }

    for (const row of reviewRows) {
      await checkReviewRow(row);
      checked++;
    }
    console.log(`scaffold-rulers (${requested}): ${checked} checks passed`);
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    await browser.close();
  }
});
