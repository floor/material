// Browser check for scaffold top and bottom rail regions (#989):
//   - Factory (createScaffold), element (<m-scaffold>) and hand-written
//     pre-upgrade scaffolds
//   - Widths: compact 500px and medium 700px; with and without a top bar and
//     a bottom navigation bar
//   - Controls in the regions: a toolbar, a FAB and a chat input
//   - Directions: LTR, dir="rtl", and CSS-inherited direction: rtl
//   - Empty rail regions take no space; the pane still scrolls to its end
//   - Engines: Chromium, Firefox, WebKit
//
//   bun run scripts/check-scaffold-rail-regions.ts
//   bun run scripts/check-scaffold-rail-regions.ts --engine=chromium
//   bun run scripts/check-scaffold-rail-regions.ts --engine=chromium --report-all
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { registerStyles } from "../src/elements/styles";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const named = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1];
const reportAll = process.argv.includes("--report-all");

if (!named) {
  for (const engine of Object.keys(engines)) {
    const args = ["bun", "run", "scripts/check-scaffold-rail-regions.ts", `--engine=${engine}`];
    if (reportAll) args.push("--report-all");
    const run = Bun.spawnSync(args, { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
    if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);
  }
  console.log("Scaffold rail-regions check passed in all three engines.");
  process.exit(0);
}
assert(named in engines, `Unknown engine: ${named}`);
const engineName = named as keyof typeof engines;

const css = sass.compileString('@use "components/scaffold";', {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
registerStyles({ scaffold: css });

const bundle = await Bun.build({
  entrypoints: ["rail-regions-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "rail-regions-check",
    setup(plugin) {
      plugin.onResolve({ filter: /^rail-regions-entry\.ts$/ }, () => ({ path: "rail-regions-entry.ts", namespace: "virtual" }));
      plugin.onLoad({ filter: /^rail-regions-entry\.ts$/, namespace: "virtual" }, () => ({
        contents: `
          import createScaffold from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/scaffold.ts"))};
          import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
          import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
          window.__railTest = { createScaffold, defineScaffold, registerStyles };
        `,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, bundle.logs.map(String).join("\n"));
const scriptText = await bundle.outputs[0]!.text();

type Direction = "ltr" | "dir-rtl" | "css-rtl";
type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };
const TOL = 0.5;
const TOP_BAR = 64;
const BOTTOM_BAR = 56;
const TOOLBAR = 40;
const FAB = 56;
const CHAT = 48;

const wrapHtml = (direction: Direction, body: string, includeScript = true): string => {
  const htmlDir = direction === "dir-rtl" ? ' dir="rtl"' : "";
  const wrapStyle = direction === "css-rtl" ? "direction:rtl;" : "";
  return `<!doctype html><html${htmlDir}><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;height:100%}
    #host{${wrapStyle}height:520px}
    .bar{height:${TOP_BAR}px;background:#dde}
    .nav{height:${BOTTOM_BAR}px;background:#edd}
    .toolbar{height:${TOOLBAR}px;background:#cfc;display:flex;align-items:center}
    .fab{height:${FAB}px;width:${FAB}px;border-radius:16px;background:#fcd}
    .chat{height:${CHAT}px;background:#eef}
    .pane-content{height:100%}
    .tall{height:1600px;display:flex;flex-direction:column}
    .last{height:40px;background:#333;color:#fff}
  </style><style id="scaffold-css">${css}</style></head><body><div id="host">${body}</div>${includeScript ? `<script src="/bundle.js"></script>` : ""}</body></html>`;
};

const close = (a: number, b: number, label: string): void => {
  assert(Math.abs(a - b) <= TOL, `${label}: expected ${b.toFixed(2)}, got ${a.toFixed(2)} (delta ${(a - b).toFixed(2)}px)`);
};

const server = Bun.serve({
  port: 0,
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/bundle.js") {
      return new Response(scriptText, { headers: { "content-type": "application/javascript" } });
    }
    return new Response("ok");
  },
});
const origin = `http://127.0.0.1:${server.port}`;

const browser = await engines[engineName].launch();
const context = await browser.newContext({ viewport: { width: 1200, height: 600 } });
const page = await context.newPage();

let passed = 0;
const runRow = async (name: string, fn: () => Promise<void>): Promise<void> => {
  try {
    await fn();
    passed++;
  } catch (err) {
    throw new Error(`${engineName} | ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
};

const loadPage = async (p: Page, html: string, width: number): Promise<void> => {
  await p.setViewportSize({ width, height: 600 });
  await p.route(`${origin}/test`, (route) => route.fulfill({ body: html, contentType: "text/html" }));
  await p.goto(`${origin}/test`, { waitUntil: "load" });
  await p.unroute(`${origin}/test`);
  await settle(p);
};

const settle = async (p: Page): Promise<void> => {
  await p.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
};

/** Loads the standalone page and mounts a scaffold with the rail controls. */
const mountFactory = async (p: Page, direction: Direction, width: number, parts: {
  top: boolean; bottom: boolean; topRail: boolean; bottomRail: boolean;
}): Promise<void> => {
  await loadPage(p, wrapHtml(direction, ""), width);
  await p.evaluate((opts) => {
    const { createScaffold } = (window as unknown as { __railTest: { createScaffold: (c: Record<string, unknown>) => { element: HTMLElement } } }).__railTest;
    const host = document.getElementById("host")!;
    const make = (className: string): HTMLElement => Object.assign(document.createElement("div"), { className });
    const tall = make("pane-content tall");
    const last = make("last");
    tall.append(last);
    const detail = make("pane-content");
    const config: Record<string, unknown> = {
      layout: "list-detail",
      container: host,
      panes: { list: tall, detail },
    };
    if (opts.top) config.top = make("bar");
    if (opts.bottom) config.bottom = make("nav");
    if (opts.topRail) config.topRail = make("toolbar");
    if (opts.bottomRail) {
      const rail = make("toolbar");
      const fab = make("fab");
      const chat = make("chat");
      rail.style.height = "auto";
      rail.append(chat, fab);
      config.bottomRail = rail;
    }
    createScaffold(config);
  }, parts);
  await settle(p);
};

/** Mounts the element with the given slotted markup and defines it. */
const mountElement = async (p: Page, direction: Direction, width: number, slots: string): Promise<void> => {
  const body = `<m-scaffold layout="list-detail">${slots}</m-scaffold>`;
  await loadPage(p, wrapHtml(direction, body), width);
  await p.evaluate(() => {
    const { defineScaffold, registerStyles } = (window as unknown as { __railTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__railTest;
    registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
    defineScaffold();
  });
  await settle(p);
};

/** The boxes the assertions read, by part, from the factory or element tree. */
const measure = (p: Page) => p.evaluate(() => {
  const box = (el: Element | null): Box | null => {
    if (!el || el.getClientRects().length === 0) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
  };
  const host = document.querySelector("m-scaffold");
  const sr = host?.shadowRoot ?? null;
  const rootEl = (document.querySelector(".mtrl-scaffold") ?? sr?.querySelector(".mtrl-scaffold")) as HTMLElement | null;
  const domed = (sel: string): Element | null => (sr ? sr.querySelector(sel) : document.querySelector(sel));
  const slotted = (slot: string): Element | null => host?.querySelector(`[slot="${slot}"]`) ?? null;
  const topRail = domed(".mtrl-scaffold__top-rail");
  const bottomRail = domed(".mtrl-scaffold__bottom-rail");
  // A hand-written scaffold before upgrade has no region boxes: the slotted
  // children are the regions the preview stylesheet places.
  const topEl = domed(".mtrl-scaffold__top") ?? slotted("top");
  const paneEl = domed(".mtrl-scaffold__pane--list") ?? slotted("list");
  const last = paneEl?.querySelector(".last") ?? null;
  if (paneEl) (paneEl as HTMLElement).scrollTop = (paneEl as HTMLElement).scrollHeight;
  return {
    left: rootEl ? rootEl.getBoundingClientRect().left : 0,
    top: box(topEl),
    topRail: box(topRail ?? slotted("top-rail")),
    area: box(domed(".mtrl-scaffold__area")),
    pane: box(paneEl),
    last: box(last),
    bottomRail: box(bottomRail ?? slotted("bottom-rail")),
    bottom: box(domed(".mtrl-scaffold__bottom") ?? slotted("bottom")),
    topControl: box(slotted("top-rail") ?? topRail?.firstElementChild ?? null),
    bottomControl: box(slotted("bottom-rail") ?? bottomRail?.firstElementChild ?? null),
    fab: box(domed(".fab") ?? (sr?.querySelector(".fab") ?? document.querySelector(".fab"))),
    scrollTop: paneEl ? Math.round((paneEl as HTMLElement).scrollTop) : 0,
    scrollMax: paneEl ? Math.round((paneEl as HTMLElement).scrollHeight - (paneEl as HTMLElement).clientHeight) : 0,
    emptyRailHeights: ["top-rail", "bottom-rail"].map((name) => {
      const rail = domed(`.mtrl-scaffold__${name}`);
      return rail ? (rail as HTMLElement).getBoundingClientRect().height : 0;
    }),
  };
});

for (const direction of ["ltr", "dir-rtl", "css-rtl"] as const) {
  for (const width of [500, 700]) {
    const label = `${direction} ${width}px`;
    await runRow(`factory: the bottom rail sits between the pane and the navigation bar (${label})`, async () => {
      await mountFactory(page, direction, width, { top: true, bottom: true, topRail: true, bottomRail: true });
      const m = await measure(page);
      assert(m.top && m.topRail && m.area && m.pane && m.bottomRail && m.bottom, `${label}: boxes missing`);
      close(m.topRail.top, m.top.bottom, `${label} top rail under the top bar`);
      close(m.area.top, m.topRail.bottom, `${label} panes under the top rail`);
      close(m.bottomRail.top, m.pane.bottom, `${label} bottom rail under the pane`);
      close(m.bottom.top, m.bottomRail.bottom, `${label} navigation bar under the bottom rail`);
      // The rail controls use the panes' inline margins, mirrored in RTL.
      assert(m.topControl && m.bottomControl, `${label}: control boxes missing`);
      close(m.topControl.left, m.pane.left, `${label} top control start edge`);
      close(m.topControl.right, m.pane.right, `${label} top control end edge`);
      close(m.bottomControl.left, m.pane.left, `${label} bottom control start edge`);
      close(m.bottomControl.right, m.pane.right, `${label} bottom control end edge`);
      // The pane scrolls to its end and its last content is not under a rail: the
      // pane box ends above the bottom rail.
      assert(m.scrollMax > 0, `${label}: the pane is expected to scroll`);
      close(m.scrollTop, m.scrollMax, `${label} pane scrolled to its end`);
      assert(m.last && m.last.bottom <= m.pane.bottom + TOL, `${label}: the last content ends after the pane box`);
      assert(m.scrollTop > 0, `${label}: the pane did not scroll`);
      // A FAB in the bottom rail stays above the navigation bar.
      assert(m.fab, `${label}: the FAB box is missing`);
      assert(m.fab.bottom <= m.bottom.top + TOL, `${label}: the FAB overlaps the navigation bar`);
    });

    await runRow(`factory: a bottom rail with no navigation bar ends the frame (${label})`, async () => {
      await mountFactory(page, direction, width, { top: false, bottom: false, topRail: false, bottomRail: true });
      const m = await measure(page);
      assert(m.bottomRail && m.pane, `${label}: boxes missing`);
      close(m.bottomRail.top, m.pane.bottom, `${label} pane ends at the bottom rail`);
      assert(!m.top, `${label}: an absent top bar renders no box`);
      assert(!m.bottom, `${label}: an absent navigation bar renders no box`);
    });
  }

  await runRow(`empty rail regions take no space (${direction})`, async () => {
    await mountFactory(page, direction, 700, { top: true, bottom: true, topRail: false, bottomRail: false });
    const without = await measure(page);
    await mountFactory(page, direction, 700, { top: true, bottom: true, topRail: true, bottomRail: true });
    const filled = await measure(page);
    assert(without.pane && filled.pane && without.area && filled.area, `${direction}: boxes missing`);
    // The controls move the panes; the empty region boxes themselves are absent
    // from the factory tree, and the element below shows they cost no space.
    assert(without.pane.height > filled.pane.height, `${direction}: the rails must shorten the pane`);
    // The element always carries the two rail region divs; without assigned
    // nodes they must cost no space, exactly like the factory without regions.
    await mountElement(page, direction, 700, `<div slot="top" class="bar"></div>
      <div slot="list" class="pane-content tall"><div class="last"></div></div>
      <div slot="detail" class="pane-content"></div>
      <div slot="bottom" class="nav"></div>`);
    const bare = await measure(page);
    assert(bare.emptyRailHeights.every((height) => height < TOL), `${direction}: an empty rail region has height 0`);
    assert(bare.pane && without.pane, `${direction}: boxes missing`);
    close(bare.pane.top, without.pane.top, `${direction} empty rails: pane top unchanged`);
    close(bare.pane.height, without.pane.height, `${direction} empty rails: pane height unchanged`);
  });
}

const railSlots = `<div slot="top" class="bar"></div><div slot="top-rail" class="toolbar"></div>
  <div slot="list" class="pane-content tall"><div class="last"></div></div>
  <div slot="detail" class="pane-content"></div>
  <div slot="bottom-rail" class="toolbar"></div><div slot="bottom" class="nav"></div>`;

// A hand-written preview sizes its panes by the flex line, not by an inner
// scroller, so the pre-upgrade rows use panes that fit.
const previewSlots = `<div slot="top" class="bar"></div><div slot="top-rail" class="toolbar"></div>
  <div slot="list" class="pane-content"></div>
  <div slot="detail" class="pane-content"></div>
  <div slot="bottom-rail" class="toolbar"></div><div slot="bottom" class="nav"></div>`;

for (const direction of ["ltr", "dir-rtl", "css-rtl"] as const) {
  await runRow(`element: the rail slots are placed like the factory (${direction})`, async () => {
    await mountElement(page, direction, 700, railSlots);
    const m = await measure(page);
    assert(m.top && m.topRail && m.pane && m.bottomRail && m.bottom, `${direction}: boxes missing`);
    close(m.topRail.top, m.top.bottom, `${direction} element top rail under the top bar`);
    close(m.pane.top, m.topRail.bottom, `${direction} element panes under the top rail`);
    close(m.bottomRail.top, m.pane.bottom, `${direction} element bottom rail under the pane`);
    close(m.bottom.top, m.bottomRail.bottom, `${direction} element navigation bar under the bottom rail`);
    assert(m.bottomControl, `${direction}: element bottom control missing`);
    close(m.bottomControl.left, m.pane.left, `${direction} element bottom control start edge`);
    close(m.bottomControl.right, m.pane.right, `${direction} element bottom control end edge`);
  });

  await runRow(`pre-upgrade: a hand-written scaffold places the rail slots before definition (${direction})`, async () => {
    await loadPage(page, wrapHtml(direction, `<m-scaffold layout="list-detail">${previewSlots}</m-scaffold>`), 700);
    const before = await measure(page);
    assert(before.topRail && before.bottomRail && before.pane, `${direction}: pre-upgrade boxes missing`);
    close(before.topRail.top, before.top!.bottom, `${direction} pre-upgrade top rail under the top bar`);
    close(before.bottomRail.top, before.pane.bottom, `${direction} pre-upgrade bottom rail under the pane`);
    close(before.bottom!.top, before.bottomRail.bottom, `${direction} pre-upgrade navigation bar under the bottom rail`);
    await page.evaluate(() => {
      const { defineScaffold, registerStyles } = (window as unknown as { __railTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__railTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
      defineScaffold();
    });
    await settle(page);
    const after = await measure(page);
    close(after.topRail!.top, before.topRail.top, `${direction} upgrade keeps the top rail top`);
    close(after.pane!.top, before.pane.top, `${direction} upgrade keeps the pane top`);
    // The upgraded pane is a row that scrolls; the preview pane sizes by its
    // content. The order is what must survive: pane, rail, bar.
    assert(after.bottomRail!.top >= after.pane!.bottom - TOL, `${direction} upgraded bottom rail under the pane`);
    close(after.bottom!.top, after.bottomRail!.bottom, `${direction} upgraded bar under the bottom rail`);
  });
}

await browser.close();
server.stop();
console.log(`Scaffold rail-regions check passed (${engineName}, ${passed} rows).`);
