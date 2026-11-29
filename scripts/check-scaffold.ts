// The scaffold's layout, in a real browser: the size class from the frame's own
// width, the fit of two panes in the pane area, the regions, and what the
// factory reports and does with focus when the width changes. The stylesheet
// does the layout with no script; the factory only reads it.
//
//   bun run scripts/check-scaffold.ts [--engine=chromium|firefox|webkit]
//
// Every expected width is arithmetic from the documented values: margins 16px
// under 600px and 24px from 600px, a 24px gap, a fixed pane of 360px from 840px
// and 412px from 1200px, and a flexible pane that keeps 320px or is not shown.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import * as sass from "sass";
import type * as Scaffold from "../src/components/scaffold";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const requested = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1] ?? "chromium";
assert(requested in engines, `Unknown engine: ${requested}`);

const css = sass.compileString('@use "components/scaffold";', {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const build = await Bun.build({
  entrypoints: ["scaffold-check-entry.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "scaffold-check",
    setup(plugin) {
      plugin.onResolve({ filter: /^scaffold-check-entry\.ts$/ }, () => ({ path: resolve(root, "scaffold-check-entry.ts") }));
      plugin.onLoad({ filter: /scaffold-check-entry\.ts$/ }, () => ({
        contents: `import { createScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/index.ts"))};\nwindow.createScaffold = createScaffold;\n`,
        loader: "ts",
      }));
    },
  }],
});
assert(build.success, String(build.logs));
const js = await build.outputs[0]!.text();

type Setup = { frame: number; leading?: number; trailing?: number; pane?: string; layout?: string; supporting?: string };
type Reading = { size: string; list: number | null; detail: number | null; leading: number | null; visible: string[]; overflow: number };

const browser = await engines[requested as keyof typeof engines].launch({ headless: true });
let checked = 0;
try {
  // A fresh page per case: a layout that is right only after a resize must not pass a cold load.
  const open = async (setup: Setup, context: Record<string, unknown> = {}) => {
    const page = await browser.newPage({ viewport: { width: 1800, height: 700 }, ...context });
    await page.setContent(`<!doctype html><html><head><style>${css}</style><style>body{margin:0}#wrap{margin:20px 0 0 40px;height:300px}</style></head><body><input id="outside"><div id="wrap" style="width:${setup.frame}px"></div></body></html>`);
    await page.addScriptTag({ content: js });
    await page.evaluate((setup: Setup) => {
      const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
      const box = (width: number): HTMLElement => {
        const node = document.createElement("div");
        node.style.cssText = `width:${width}px;height:100%`;
        return node;
      };
      const pane = (id: string): HTMLElement => {
        const node = document.createElement("div");
        node.id = id;
        const field = document.createElement("input");
        field.id = `${id}-in`;
        const tall = document.createElement("div");
        tall.style.height = "2000px";
        node.append(field, tall);
        return node;
      };
      const layout = (setup.layout ?? "list-detail") as Scaffold.ScaffoldLayout;
      const panes = layout === "supporting-pane" ? { main: pane("list"), supporting: pane("detail") } : layout === "feed" ? { feed: pane("list") } : { list: pane("list"), detail: pane("detail") };
      const scaffold = createScaffold({
        layout,
        panes,
        ...(setup.pane ? { pane: setup.pane as Scaffold.ScaffoldPane } : {}),
        ...(setup.supporting ? { supporting: setup.supporting as "leading" | "trailing" } : {}),
        ...(setup.leading ? { leading: Object.assign(box(setup.leading), { id: "leading" }) } : {}),
        ...(setup.trailing ? { trailing: Object.assign(box(setup.trailing), { id: "trailing" }) } : {}),
        container: document.getElementById("wrap") as HTMLElement,
      });
      const log: string[] = [];
      scaffold.on("sizechange", ({ size }) => log.push(`sizechange:${size}`));
      scaffold.on("panechange", ({ pane, visible }) => log.push(`panechange:${pane}:${visible.join("+")}`));
      Object.assign(window, { scaffold, log });
    }, setup);
    const read = (): Promise<Reading> => page.evaluate(() => {
      const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
      const width = (selector: string): number | null => {
        const node = document.querySelector(selector) as HTMLElement | null;
        if (!node || node.getClientRects().length === 0) return null;
        return Math.round(node.getBoundingClientRect().width * 10) / 10;
      };
      const wrap = document.getElementById("wrap") as HTMLElement;
      return {
        size: scaffold.getSize(),
        list: width("#list"),
        detail: width("#detail"),
        leading: width("#leading"),
        visible: scaffold.getVisible(),
        overflow: Math.round(Math.max(wrap.scrollWidth - wrap.clientWidth, scaffold.element.scrollWidth - scaffold.element.clientWidth)),
      };
    });
    const settle = (): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const resize = async (width: number): Promise<void> => {
      await page.evaluate((width: number) => { (document.getElementById("wrap") as HTMLElement).style.width = `${width}px`; }, width);
      await settle();
    };
    const log = (): Promise<string[]> => page.evaluate(() => (window as unknown as { log: string[] }).log.splice(0));
    await settle();
    return { page, read, resize, settle, log };
  };

  const expectPanes = async (name: string, setup: Setup, expected: { size: string; list: number | null; detail: number | null }): Promise<void> => {
    const { page, read } = await open(setup);
    const reading = await read();
    assert.deepEqual({ size: reading.size, list: reading.list, detail: reading.detail }, expected, name);
    assert.equal(reading.overflow, 0, `${name}: no overflow`);
    checked += 1;
    await page.close();
  };

  // The frame alone: the class at each boundary, one pane under 840px, two from it.
  await expectPanes("599.5px", { frame: 599.5 }, { size: "compact", list: 567.5, detail: null });
  await expectPanes("600px", { frame: 600 }, { size: "medium", list: 552, detail: null });
  await expectPanes("839.5px", { frame: 839.5 }, { size: "medium", list: 791.5, detail: null });
  await expectPanes("840px", { frame: 840 }, { size: "expanded", list: 360, detail: 408 });
  await expectPanes("1199.5px", { frame: 1199.5 }, { size: "expanded", list: 360, detail: 767.5 });
  await expectPanes("1200px", { frame: 1200 }, { size: "large", list: 412, detail: 716 });
  await expectPanes("1599.5px", { frame: 1599.5 }, { size: "large", list: 412, detail: 1115.5 });
  await expectPanes("1600px", { frame: 1600 }, { size: "extra-large", list: 412, detail: 1116 });

  // The selected pane is the one shown when one fits, and changes nothing when two do.
  await expectPanes("700px, detail selected", { frame: 700, pane: "detail" }, { size: "medium", list: null, detail: 652 });
  await expectPanes("840px, detail selected", { frame: 840, pane: "detail" }, { size: "expanded", list: 360, detail: 408 });

  // Fit: beside a region the second pane shows only if the flexible one keeps 320px.
  await expectPanes("840px, a 360px leading region", { frame: 840, leading: 360 }, { size: "expanded", list: 432, detail: null });
  await expectPanes("1200px, a 396px leading region", { frame: 1200, leading: 396 }, { size: "large", list: 412, detail: 320 });
  await expectPanes("1200px, a 400px leading region", { frame: 1200, leading: 400 }, { size: "large", list: 752, detail: null });
  await expectPanes("1200px, a 404px leading region", { frame: 1200, leading: 404 }, { size: "large", list: 748, detail: null });
  await expectPanes("1000px, a 248px leading region: the area is 704px", { frame: 1000, leading: 248 }, { size: "expanded", list: 360, detail: 320 });
  // 4px and 8px under the threshold, on a cold load. Firefox keeps two panes there when
  // the margins are the query container's own padding and the tree comes from server
  // markup. This factory builds its tree in one go, where that fault does not show (the
  // stylesheet mutated that way still passes here): the element's check, over server
  // markup, is the one that can catch it. These rows pin the arithmetic at the threshold.
  await expectPanes("1000px, a 252px leading region: the area is 700px, loaded", { frame: 1000, leading: 252 }, { size: "expanded", list: 700, detail: null });
  await expectPanes("1000px, a 256px leading region: the area is 696px, loaded", { frame: 1000, leading: 256 }, { size: "expanded", list: 696, detail: null });

  // The same two, reached by a resize, give the same panes.
  for (const leading of [252, 256]) {
    const { page, read, resize } = await open({ frame: 1300, leading });
    await resize(1000);
    const reading = await read();
    assert.deepEqual({ list: reading.list, detail: reading.detail }, { list: 1000 - leading - 48, detail: null }, `a ${leading}px leading region, resized to 1000px`);
    checked += 1;
    await page.close();
  }

  // Side regions are not rendered under 600px.
  {
    const { page, read } = await open({ frame: 500, leading: 360, trailing: 100 });
    const reading = await read();
    assert.deepEqual({ size: reading.size, list: reading.list, leading: reading.leading, overflow: reading.overflow }, { size: "compact", list: 468, leading: null, overflow: 0 }, "500px with side regions");
    checked += 1;
    await page.close();
  }

  // Supporting pane: the fixed pane is the supporting one, at either side; feed has one pane.
  await expectPanes("supporting-pane, 900px", { frame: 900, layout: "supporting-pane" }, { size: "expanded", list: 468, detail: 360 });
  await expectPanes("supporting-pane at the leading side, 900px", { frame: 900, layout: "supporting-pane", supporting: "leading" }, { size: "expanded", list: 468, detail: 360 });
  await expectPanes("supporting-pane, 700px", { frame: 700, layout: "supporting-pane" }, { size: "medium", list: 652, detail: null });
  await expectPanes("feed, 1300px", { frame: 1300, layout: "feed" }, { size: "large", list: 1252, detail: null });

  // What the factory reports as the width changes: once per change, the class first.
  {
    const { page, resize, log, read } = await open({ frame: 900 });
    assert.deepEqual(await log(), [], "nothing is reported at creation");
    await resize(880);
    assert.deepEqual(await log(), [], "nothing within a class");
    await resize(700);
    assert.deepEqual(await log(), ["sizechange:medium", "panechange:list:list"], "expanded to medium: the class, then the panes");
    await resize(900);
    assert.deepEqual(await log(), ["sizechange:expanded", "panechange:list:list+detail"], "medium to expanded");
    await resize(500);
    assert.deepEqual(await log(), ["sizechange:compact", "panechange:list:list"], "expanded to compact");
    assert.deepEqual((await read()).visible, ["list"]);
    checked += 4;
    await page.close();
  }

  // The fit alone changes the panes on screen, with the class unchanged.
  {
    const { page, resize, log } = await open({ frame: 1000, leading: 200 });
    assert.deepEqual(await log(), []);
    await page.evaluate(() => { (document.getElementById("leading") as HTMLElement).style.width = "300px"; });
    await resize(1000);
    assert.deepEqual(await log(), ["panechange:list:list"], "a wider region at the same class: the panes only");
    checked += 1;
    await page.close();
  }

  // Focus: a pane hidden by the width hands its focus to the pane shown; focus outside is left alone.
  {
    const { page, resize } = await open({ frame: 900 });
    await page.locator("#detail-in").focus();
    await resize(700);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "List", "focus moved to the list's container");
    await resize(900);
    await page.locator("#outside").focus();
    await resize(700);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "outside", "focus outside is not touched");
    checked += 2;
    await page.close();
  }

  // Focus on a request: with one pane it moves to the pane shown; with two it does not move.
  {
    const { page } = await open({ frame: 700 });
    await page.locator("#list-in").focus();
    const one = await page.evaluate(() => {
      const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
      const returned = scaffold.show("detail");
      return { returned, label: document.activeElement?.getAttribute("aria-label"), visible: scaffold.getVisible() };
    });
    assert.deepEqual(one, { returned: true, label: "Detail", visible: ["detail"] }, "one pane: focus follows the request");
    await page.close();
    const wide = await open({ frame: 900 });
    await wide.page.locator("#list-in").focus();
    const two = await wide.page.evaluate(() => {
      const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
      scaffold.show("detail");
      return { id: document.activeElement?.id, visible: scaffold.getVisible() };
    });
    assert.deepEqual(two, { id: "list-in", visible: ["list", "detail"] }, "two panes: focus stays");
    checked += 2;
    await wide.page.close();
  }

  // Scroll: a pane's own cell keeps its offset while it is not shown.
  {
    const { page, settle } = await open({ frame: 700 });
    const offsets = await page.evaluate(async () => {
      const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
      const cell = scaffold.element.querySelector(".mtrl-scaffold__pane--list") as HTMLElement;
      cell.scrollTop = 300;
      const before = cell.scrollTop;
      scaffold.show("detail");
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))));
      scaffold.dismiss();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))));
      return { before, after: cell.scrollTop };
    });
    await settle();
    assert.deepEqual(offsets, { before: 300, after: 300 }, "the list's scroll offset is kept through detail and back");
    checked += 1;
    await page.close();
  }

  // Motion: a pane that enters by a request slides in; nothing moves at creation, on a
  // change of width, or under reduced motion.
  {
    const running = (page: import("playwright").Page, pane: string): Promise<string[]> => page.evaluate((pane: string) => {
      const cell = document.querySelector(`.mtrl-scaffold__pane--${pane}`) as HTMLElement;
      void cell.offsetWidth;
      return cell.getAnimations().map((animation) => (animation as CSSTransition).transitionProperty ?? "animation");
    }, pane);
    const show = (page: import("playwright").Page, pane: string): Promise<boolean> => page.evaluate((pane: string) =>
      (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.show(pane as Scaffold.ScaffoldPane), pane);

    const narrow = await open({ frame: 700 });
    assert.deepEqual(await running(narrow.page, "list"), [], "nothing moves at creation");
    await show(narrow.page, "detail");
    assert.deepEqual(await running(narrow.page, "detail"), ["translate"], "the entering pane slides in after a request");
    await narrow.page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
    assert.equal(await narrow.page.evaluate(() => getComputedStyle(document.querySelector(".mtrl-scaffold__pane--detail") as HTMLElement).translate), "none", "it ends at rest");
    // Back, interrupted at once by the opposite request: it ends on the pane asked for last.
    await narrow.page.evaluate(() => {
      const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
      scaffold.dismiss();
      scaffold.show("detail");
    });
    await narrow.page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
    assert.deepEqual(await narrow.page.evaluate(() => (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.getVisible()), ["detail"], "interrupted, it ends on the pane asked for last");
    // A change of width that shows the second pane moves nothing, even after a request has run.
    await narrow.resize(900);
    assert.deepEqual(await running(narrow.page, "list"), [], "a pane shown by the width does not slide");
    await narrow.page.close();

    const reduced = await open({ frame: 700 }, { reducedMotion: "reduce" });
    await show(reduced.page, "detail");
    assert.deepEqual(await running(reduced.page, "detail"), [], "under reduced motion nothing moves");
    await reduced.page.close();

    // The slide does not widen the page while it runs.
    const sliding = await open({ frame: 700 });
    await show(sliding.page, "detail");
    assert.equal((await sliding.read()).overflow, 0, "no overflow while the pane slides");
    await sliding.page.close();
    checked += 7;
  }
} finally {
  await browser.close();
}
console.log(`ok scaffold layout (${requested}): ${checked} checks`);
