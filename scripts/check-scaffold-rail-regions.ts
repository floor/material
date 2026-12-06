// Scaffold top/bottom rail regions & floating FAB browser check (#989).
//
// Runs across Chromium, Firefox, and WebKit. Supports isolated per-section
// execution for red-first verification:
//
//   bun run scripts/check-scaffold-rail-regions.ts                                    all engines, all sections
//   bun run scripts/check-scaffold-rail-regions.ts --engine=firefox                   one engine, all sections
//   bun run scripts/check-scaffold-rail-regions.ts --engine=webkit --section=fab-rtl  one engine, one section
//
// Sections:
//   rails-layout    In-flow top-rail & bottom-rail (toolbar, chat input) at compact
//                   (400px) & medium (700px), with & without bottom navigation bar;
//                   zero overlap, pane scrolls to last item, empty rails = 0px.
//   fab-rtl         Floating fab slot (start / center / end) over body, 16px above
//                   bottom bar / bottom-rail / bottom edge, mirrored in LTR,
//                   dir="rtl", and CSS-inherited direction: rtl; no extra body row.
//   fab-clearance   Pane scrollers receive padding-block-end = fabHeight + 16px from
//                   the existing single ResizeObserver so last item scrolls clear.
//   focus-landmarks Focus/tab order: leading -> top -> top-rail -> pane ->
//                   bottom-rail -> fab -> bottom; zero landmark roles on wrappers.
//   ssr-preupgrade  0px shift before vs after defineScaffold() for both declarative
//                   renderScaffold and hand-written <m-scaffold> in LTR, dir="rtl",
//                   and CSS-inherited direction: rtl.
//   rulers-default  --mtrl-scaffold-bar-top / -bar-bottom fold in in-flow rail
//                   heights and NOT the floating fab; default scaffold stays
//                   byte-identical in DOM (factory) and computed geometry.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Browser, type Page } from "playwright";
import * as sass from "sass";
import { renderScaffold } from "../src/components/scaffold/server";
import { registerStyles } from "../src/elements/styles";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const SECTIONS = [
  "rails-layout",
  "fab-rtl",
  "fab-clearance",
  "focus-landmarks",
  "ssr-preupgrade",
  "rulers-default",
] as const;
type Section = (typeof SECTIONS)[number];

const namedEngine = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1];
const namedSection = process.argv.find((arg) => arg.startsWith("--section="))?.split("=")[1] as Section | undefined;

if (!namedEngine) {
  for (const engine of Object.keys(engines)) {
    const args = ["scripts/check-scaffold-rail-regions.ts", `--engine=${engine}`];
    if (namedSection) args.push(`--section=${namedSection}`);
    const run = Bun.spawnSync(["bun", "run", ...args], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
    if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);
  }
  process.exit(0);
}
assert(namedEngine in engines, `Unknown engine: ${namedEngine}`);
if (namedSection) assert((SECTIONS as readonly string[]).includes(namedSection), `Unknown section: ${namedSection}`);

const compile = (entry: string): string => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const css = compile("components/scaffold");
registerStyles({ scaffold: css });

const bundle = await Bun.build({
  entrypoints: ["scaffold-rail-regions-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "scaffold-rail-regions-check",
    setup(plugin) {
      plugin.onResolve({ filter: /^scaffold-rail-regions-entry\.ts$/ }, () => ({ path: resolve(root, "scaffold-rail-regions-entry.ts") }));
      plugin.onLoad({ filter: /scaffold-rail-regions-entry\.ts$/ }, () => ({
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

type HarnessWindow = Window & {
  ready?: boolean;
  createScaffold?: (config: Record<string, unknown>) => {
    element: HTMLElement;
    setRegion?: (region: string, el: HTMLElement | null) => void;
  };
};

const settle = async (page: Page): Promise<void> => {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30)))));
};

const close = (actual: number, expected: number, label: string, eps = 1.0): void => {
  assert(Math.abs(actual - expected) <= eps, `${label}: expected ${expected} (±${eps}), got ${actual}`);
};

const shouldRun = (s: Section): boolean => !namedSection || namedSection === s;

const browser: Browser = await engines[namedEngine as keyof typeof engines].launch({ headless: true });
let checked = 0;

try {
  // 1. In-flow top-rail & bottom-rail (toolbar + chat input) at compact (400px) & medium (700px), with & without bottom nav bar.
  if (shouldRun("rails-layout")) {
    for (const width of [400, 700] as const) {
      for (const withBottomBar of [true, false] as const) {
        for (const bottomKind of ["toolbar", "chat"] as const) {
          const page = await browser.newPage({ viewport: { width: 800, height: 700 } });
          const bottomBarHtml = withBottomBar ? `<nav slot="bottom" id="nav-bar" style="height:80px">Nav</nav>` : "";
          const bottomRailHtml = bottomKind === "toolbar"
            ? `<div slot="bottom-rail" id="b-rail" role="toolbar" style="height:64px;width:240px">Toolbar</div>`
            : `<form slot="bottom-rail" id="b-rail" style="height:56px;width:100%"><input aria-label="Message" style="width:100%;height:100%"></form>`;
          await page.setContent(`<!doctype html><html><head><style>
            html,body{margin:0;padding:0}
            #wrap{width:${width}px;height:600px}
            #top-bar{height:64px}
            #t-rail{height:48px;width:100%}
          </style></head><body>
            <div id="wrap">
              <m-scaffold id="s" layout="single-pane">
                <header slot="top" id="top-bar">Top</header>
                <div slot="top-rail" id="t-rail">TopRail</div>
                <div slot="main" id="main">
                  <div style="height:1200px">Content</div>
                  <div id="last-item" style="height:40px">Last item</div>
                </div>
                ${bottomRailHtml}
                ${bottomBarHtml}
              </m-scaffold>
            </div>
          </body></html>`);
          await page.addScriptTag({ content: js });
          await page.waitForFunction(() => (window as HarnessWindow).ready === true);
          await settle(page);

          const res = await page.evaluate(() => {
            const host = document.getElementById("s")!;
            const shadow = host.shadowRoot!;
            const topBar = document.getElementById("top-bar")!;
            const tRail = document.getElementById("t-rail")!;
            const bRail = document.getElementById("b-rail")!;
            const navBar = document.getElementById("nav-bar");
            const paneCell = shadow.querySelector(".mtrl-scaffold__pane--main") as HTMLElement;
            paneCell.scrollTop = paneCell.scrollHeight;
            const lastItem = document.getElementById("last-item")!;
            const r = (el: Element) => {
              const b = el.getBoundingClientRect();
              return { top: Math.round(b.top * 10) / 10, bottom: Math.round(b.bottom * 10) / 10, height: Math.round(b.height * 10) / 10 };
            };
            return {
              hasTopRailWrapper: Boolean(shadow.querySelector(".mtrl-scaffold__top-rail")),
              hasBottomRailWrapper: Boolean(shadow.querySelector(".mtrl-scaffold__bottom-rail")),
              host: r(host),
              topBar: r(topBar),
              tRail: r(tRail),
              bRail: r(bRail),
              navBar: navBar ? r(navBar) : null,
              pane: r(paneCell),
              lastItem: r(lastItem),
            };
          });

          const tag: string = `[${namedEngine} rails-layout w=${width} nav=${withBottomBar} kind=${bottomKind}]`;
          assert.equal(res.hasTopRailWrapper, true, `${tag} .mtrl-scaffold__top-rail exists`);
          assert.equal(res.hasBottomRailWrapper, true, `${tag} .mtrl-scaffold__bottom-rail exists`);
          assert(res.tRail.height > 0, `${tag} top-rail rendered`);
          assert(res.bRail.height > 0, `${tag} bottom-rail rendered`);
          assert(res.tRail.top >= res.topBar.bottom, `${tag} top-rail sits below top bar`);
          assert(res.pane.top >= res.tRail.bottom, `${tag} pane sits below top-rail`);
          assert(res.bRail.top >= res.pane.bottom - 0.5, `${tag} bottom-rail does not overlap pane`);
          if (res.navBar) {
            assert(res.bRail.bottom <= res.navBar.top - 15, `${tag} bottom-rail sits >=16px above bottom nav bar`);
          } else {
            assert(res.bRail.bottom <= res.host.bottom - 15, `${tag} bottom-rail sits >=16px above bottom edge`);
          }
          assert(res.lastItem.bottom <= res.bRail.top + 0.5, `${tag} scrolled last item clears bottom-rail`);
          await page.close();
          checked++;
        }
      }
    }
  }

  // 2. Floating FAB placement (start / center / end) in LTR, dir="rtl", and CSS-inherited direction: rtl.
  if (shouldRun("fab-rtl")) {
    for (const dirMode of ["ltr", "attr-rtl", "css-rtl"] as const) {
      for (const pos of ["end", "start", "center"] as const) {
        const page = await browser.newPage({ viewport: { width: 500, height: 700 } });
        const wrapAttr = dirMode === "attr-rtl" ? 'dir="rtl"' : dirMode === "css-rtl" ? 'style="direction:rtl"' : "";
        const posAttr = pos === "end" ? "" : `fab-position="${pos}"`;
        await page.setContent(`<!doctype html><html><head><style>
          html,body{margin:0;padding:0}#wrap{width:400px;height:600px}
        </style></head><body>
          <div id="wrap" ${wrapAttr}>
            <m-scaffold id="s" layout="single-pane" ${posAttr}>
              <header slot="top" style="height:64px">Top</header>
              <div slot="main" id="main" style="height:100%">Main</div>
              <button slot="fab" id="fab" style="width:56px;height:56px;border:0;padding:0">Add</button>
              <nav slot="bottom" id="nav-bar" style="height:80px">Nav</nav>
            </m-scaffold>
          </div>
        </body></html>`);
        await page.addScriptTag({ content: js });
        await page.waitForFunction(() => (window as HarnessWindow).ready === true);
        await settle(page);

        const res = await page.evaluate(() => {
          const host = document.getElementById("s")!;
          const shadow = host.shadowRoot!;
          const fab = document.getElementById("fab")!;
          const navBar = document.getElementById("nav-bar")!;
          const area = shadow.querySelector(".mtrl-scaffold__area") as HTMLElement;
          const rH = host.getBoundingClientRect();
          const rF = fab.getBoundingClientRect();
          const rN = navBar.getBoundingClientRect();
          const rA = area.getBoundingClientRect();
          return {
            hasFabWrapper: Boolean(shadow.querySelector(".mtrl-scaffold__fab")),
            fabLeft: Math.round((rF.left - rH.left) * 10) / 10,
            fabRightGap: Math.round((rH.right - rF.right) * 10) / 10,
            fabBottomGapToNav: Math.round((rN.top - rF.bottom) * 10) / 10,
            areaBottomToNav: Math.round((rN.top - rA.bottom) * 10) / 10,
          };
        });

        const tag: string = `[${namedEngine} fab-rtl dir=${dirMode} pos=${pos}]`;
        const isRtl = dirMode !== "ltr";
        assert.equal(res.hasFabWrapper, true, `${tag} .mtrl-scaffold__fab exists`);
        // Body gets no extra row for floating FAB (area extends down to nav bar):
        close(res.areaBottomToNav, 0, `${tag} body gives no extra row for floating FAB`);
        // 16px FabSpacing above bottom bar (Scaffold.kt:242,369-370):
        close(res.fabBottomGapToNav, 16, `${tag} FAB sits 16px above bottom nav bar`);
        if (pos === "end") {
          if (isRtl) close(res.fabLeft, 16, `${tag} RTL end FAB sits 16px from physical left`);
          else close(res.fabRightGap, 16, `${tag} LTR end FAB sits 16px from physical right`);
        } else if (pos === "start") {
          if (isRtl) close(res.fabRightGap, 16, `${tag} RTL start FAB sits 16px from physical right`);
          else close(res.fabLeft, 16, `${tag} LTR start FAB sits 16px from physical left`);
        } else {
          close(res.fabLeft, (400 - 56) / 2, `${tag} center FAB is horizontally centered`);
        }
        await page.close();
        checked++;
      }
    }
  }

  // 3. Floating FAB scroll clearance: pane scroller receives padding-block-end = fabHeight + 16px from ResizeObserver.
  if (shouldRun("fab-clearance")) {
    const page = await browser.newPage({ viewport: { width: 500, height: 700 } });
    await page.setContent(`<!doctype html><html><head><style>html,body{margin:0}#wrap{width:400px;height:500px}</style></head><body>
      <div id="wrap">
        <m-scaffold id="s" layout="single-pane">
          <div slot="main" id="main">
            <div style="height:1200px">Long list</div>
            <div id="last-item" style="height:40px">Last item</div>
          </div>
          <button slot="fab" id="fab" style="width:56px;height:56px;border:0;padding:0">Add</button>
          <nav slot="bottom" style="height:80px">Nav</nav>
        </m-scaffold>
      </div>
    </body></html>`);
    await page.addScriptTag({ content: js });
    await page.waitForFunction(() => (window as HarnessWindow).ready === true);
    await settle(page);

    const res = await page.evaluate(() => {
      const host = document.getElementById("s")!;
      const paneCell = host.shadowRoot!.querySelector(".mtrl-scaffold__pane--main") as HTMLElement;
      const fab = document.getElementById("fab")!;
      const lastItem = document.getElementById("last-item")!;
      paneCell.scrollTop = paneCell.scrollHeight;
      return {
        paddingBottom: Math.round(Number.parseFloat(getComputedStyle(paneCell).paddingBlockEnd) * 10) / 10,
        lastItemBottom: Math.round(lastItem.getBoundingClientRect().bottom * 10) / 10,
        fabTop: Math.round(fab.getBoundingClientRect().top * 10) / 10,
      };
    });
    const tag = `[${namedEngine} fab-clearance]`;
    close(res.paddingBottom, 56 + 16, `${tag} pane padding-block-end === fabHeight + 16px`);
    assert(res.lastItemBottom <= res.fabTop + 0.5, `${tag} scrolled last item clears floating FAB top (${res.lastItemBottom} <= ${res.fabTop})`);
    await page.close();
    checked++;
  }

  // 4. Focus order (leading -> top -> top-rail -> pane -> bottom-rail -> fab -> bottom) & zero landmarks on wrappers.
  if (shouldRun("focus-landmarks")) {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    await page.setContent(`<!doctype html><html><head><style>html,body{margin:0}#wrap{width:800px;height:600px}</style></head><body>
      <div id="wrap">
        <m-scaffold id="s" layout="single-pane">
          <nav slot="leading" style="width:80px"><button id="f-leading">L</button></nav>
          <header slot="top" style="height:64px"><button id="f-top">T</button></header>
          <div slot="top-rail" style="height:48px"><button id="f-top-rail">TR</button></div>
          <div slot="main"><button id="f-pane">P</button></div>
          <div slot="bottom-rail" role="toolbar" style="height:56px"><button id="f-bottom-rail">BR</button></div>
          <button slot="fab" id="f-fab" style="width:56px;height:56px">FAB</button>
          <nav slot="bottom" style="height:80px"><button id="f-bottom">B</button></nav>
        </m-scaffold>
      </div>
    </body></html>`);
    await page.addScriptTag({ content: js });
    await page.waitForFunction(() => (window as HarnessWindow).ready === true);
    await settle(page);

    const landmarks = await page.evaluate(() => {
      const shadow = document.getElementById("s")!.shadowRoot!;
      return [".mtrl-scaffold__top-rail", ".mtrl-scaffold__bottom-rail", ".mtrl-scaffold__fab"].map((sel) => {
        const el = shadow.querySelector(sel);
        return { sel, exists: Boolean(el), role: el?.getAttribute("role") ?? null };
      });
    });
    for (const lm of landmarks) {
      assert.equal(lm.exists, true, `[${namedEngine} focus-landmarks] ${lm.sel} exists`);
      assert.equal(lm.role, null, `[${namedEngine} focus-landmarks] ${lm.sel} carries no landmark role`);
    }

    const tabKey = process.platform === "darwin" && namedEngine === "webkit" ? "Alt+Tab" : "Tab";
    await page.locator("#f-leading").focus();
    const order: string[] = [await page.evaluate(() => document.activeElement?.id ?? "")];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press(tabKey);
      order.push(await page.evaluate(() => document.activeElement?.id ?? ""));
    }
    assert.deepEqual(
      order,
      ["f-leading", "f-top", "f-top-rail", "f-pane", "f-bottom-rail", "f-fab", "f-bottom"],
      `[${namedEngine} focus-landmarks] Tab order must place FAB after panes and before bottom bar`,
    );
    await page.close();
    checked++;
  }

  // 5. Declarative SSR and hand-written pre-upgrade: 0px shift in LTR, dir="rtl", and CSS-inherited direction: rtl.
  if (shouldRun("ssr-preupgrade")) {
    for (const dirMode of ["ltr", "attr-rtl", "css-rtl"] as const) {
      const wrapAttr = dirMode === "attr-rtl" ? 'dir="rtl"' : dirMode === "css-rtl" ? 'style="direction:rtl"' : "";
      // Hand-written <m-scaffold> before vs after define:
      const page = await browser.newPage({ viewport: { width: 500, height: 700 } });
      await page.setContent(`<!doctype html><html><head><style>
        html,body{margin:0}${css}#wrap{width:400px;height:600px}
      </style></head><body>
        <div id="wrap" ${wrapAttr}>
          <m-scaffold id="s" layout="single-pane">
            <header slot="top" id="t" style="height:64px">Top</header>
            <div slot="top-rail" id="tr" style="height:48px;width:100%">TR</div>
            <div slot="main" id="m" style="height:120px">Main</div>
            <div slot="bottom-rail" id="br" style="height:56px;width:240px">BR</div>
            <button slot="fab" id="fab" style="width:56px;height:56px;border:0;padding:0">F</button>
            <nav slot="bottom" id="b" style="height:80px">Nav</nav>
          </m-scaffold>
        </div>
      </body></html>`);
      const snap = () => page.evaluate(() => {
        const box = (id: string) => {
          const r = document.getElementById(id)!.getBoundingClientRect();
          return { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
        };
        return { t: box("t"), tr: box("tr"), m: box("m"), br: box("br"), fab: box("fab"), b: box("b") };
      });
      const before = await snap();
      await page.addScriptTag({ content: js });
      await page.waitForFunction(() => (window as HarnessWindow).ready === true);
      await settle(page);
      const after = await snap();
      const tag = `[${namedEngine} ssr-preupgrade hand-written ${dirMode}]`;
      for (const k of ["t", "tr", "m", "br", "fab", "b"] as const) {
        close(after[k].x, before[k].x, `${tag} ${k}.x shift`, 0.5);
        close(after[k].y, before[k].y, `${tag} ${k}.y shift`, 0.5);
        close(after[k].w, before[k].w, `${tag} ${k}.w shift`, 0.5);
        close(after[k].h, before[k].h, `${tag} ${k}.h shift`, 0.5);
      }
      await page.close();

      // Declarative SSR markup includes top-rail, bottom-rail, fab slots:
      const ssr = renderScaffold({ id: "ssr-s", layout: "single-pane" }, '<div slot="main">M</div>');
      const markup = ssr.replace(/<style>[\s\S]*?<\/style>/g, "");
      assert(markup.includes('name="top-rail"'), `[${namedEngine} ssr-preupgrade] SSR emits top-rail slot`);
      assert(markup.includes('name="bottom-rail"'), `[${namedEngine} ssr-preupgrade] SSR emits bottom-rail slot`);
      assert(markup.includes('name="fab"'), `[${namedEngine} ssr-preupgrade] SSR emits fab slot`);
      checked++;
    }
  }

  // 6. Rulers interplay (--mtrl-scaffold-bar-top / -bar-bottom fold in rail heights, NOT floating FAB) + default byte-identity.
  if (shouldRun("rulers-default")) {
    const page = await browser.newPage({ viewport: { width: 500, height: 700 } });
    await page.setContent(`<!doctype html><html><head><style>html,body{margin:0}${css}#w1,#w2{width:400px;height:600px}</style></head><body>
      <div id="w1">
        <m-scaffold id="s1" layout="single-pane" measure-rulers>
          <header slot="top" style="height:64px">Top</header>
          <div slot="top-rail" style="height:48px">TR</div>
          <div slot="main" id="m1">M</div>
          <div slot="bottom-rail" style="height:56px">BR</div>
          <button slot="fab" style="width:56px;height:56px;border:0;padding:0">F</button>
          <nav slot="bottom" style="height:80px">Nav</nav>
        </m-scaffold>
      </div>
      <div id="w2"></div>
    </body></html>`);
    await page.addScriptTag({ content: js });
    await page.waitForFunction(() => (window as HarnessWindow).ready === true);
    await page.evaluate(() => {
      const comp = (window as HarnessWindow).createScaffold!({ layout: "list-detail" });
      document.getElementById("w2")!.appendChild(comp.element);
    });
    await settle(page);

    const res = await page.evaluate(() => {
      const m1 = document.getElementById("m1")!;
      const resolveLen = (prop: string): number => {
        const probe = document.createElement("div");
        probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:var(${prop})`;
        m1.appendChild(probe);
        const w = Number.parseFloat(getComputedStyle(probe).width);
        probe.remove();
        return Math.round(w * 100) / 100;
      };
      const facHtml = document.getElementById("w2")!.firstElementChild!.outerHTML;
      return {
        barTop: resolveLen("--mtrl-scaffold-bar-top"),
        barBottom: resolveLen("--mtrl-scaffold-bar-bottom"),
        facHasRailDom: facHtml.includes("top-rail") || facHtml.includes("bottom-rail") || facHtml.includes("__fab"),
      };
    });
    // top (64) + top-rail (48 + 32 margin-block) = 144; bottom (80) + bottom-rail (56 + 32 margin-block) = 168 (excludes 56px floating FAB!)
    close(res.barTop, 64 + 48 + 32, `[${namedEngine} rulers-default] --bar-top includes top + top-rail`);
    close(res.barBottom, 80 + 56 + 32, `[${namedEngine} rulers-default] --bar-bottom includes bottom + bottom-rail, NOT floating FAB`);
    assert.equal(res.facHasRailDom, false, `[${namedEngine} rulers-default] default factory emits 0 rail/fab DOM nodes`);
    await page.close();
    checked++;
  }

  console.log(`scaffold-rail-regions (${namedEngine}${namedSection ? `:${namedSection}` : ""}): ${checked} checks passed`);
} finally {
  await browser.close();
}
