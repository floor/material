// The scaffold's layout, in a real browser: the size class from the frame's own
// width, the fit of two panes in the pane area, the regions, and what the
// factory reports and does with focus when the width changes. The stylesheet
// does the layout with no script; the factory only reads it.
//
//   bun run scripts/check-scaffold.ts                    the package check, then the three engines
//   bun run scripts/check-scaffold.ts --engine=firefox   one engine (chromium, firefox or webkit)
//
// Every expected width is arithmetic from the documented values: margins 16px
// under 600px and 24px from 600px, a 24px gap, a fixed pane of 360px from 840px
// and 412px from 1200px, and a flexible pane that keeps 320px or is not shown.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { chromium, firefox, webkit } from "playwright";
import * as sass from "sass";
import type * as Scaffold from "../src/components/scaffold";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const named = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1];
if (!named) {
  // The one command: where the scaffold is in the build and where it is not,
  // then each engine in a process of its own.
  const runs = [
    ["scripts/check-scaffold-package.ts"],
    ["scripts/check-scaffold-frame.ts"],
    ...Object.keys(engines).map((engine) => ["scripts/check-scaffold.ts", `--engine=${engine}`]),
    // The element, on the same stylesheet and controller: its attributes, events and slots, and the server's tree kept.
    ...Object.keys(engines).map((engine) => ["scripts/check-scaffold-element.ts", `--engine=${engine}`]),
  ];
  for (const args of runs) {
    const run = Bun.spawnSync(["bun", "run", ...args], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
    if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);
  }
  process.exit(0);
}
const requested: string = named;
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
        contents: `import { createScaffold } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/index.ts"))};\nwindow.createScaffold = createScaffold;\n`,
        loader: "ts",
      }));
    },
  }],
});
assert(build.success, String(build.logs));
const js = await build.outputs[0]!.text();

type Setup = {
  frame: number; leading?: number; trailing?: number; pane?: string; layout?: string;
  supportingPosition?: string; development?: boolean; transform?: number; zoom?: number;
  twoPaneMinWidth?: number; fixedPaneWidth?: number; zeroMargins?: boolean;
};
type Reading = { size: string; list: number | null; detail: number | null; leading: number | null; visible: string[]; overflow: number };

const browser = await engines[requested as keyof typeof engines].launch({ headless: true });
let checked = 0;
try {
  // A fresh page per case: a layout that is right only after a resize must not pass a cold load.
  const open = async (setup: Setup, context: Record<string, unknown> = {}) => {
    const page = await browser.newPage({ viewport: { width: 1800, height: 700 }, ...context });
    await page.setContent(`<!doctype html><html><head><style>${css}</style><style>body{margin:0}#wrap{margin:20px 0 0 40px;height:300px;zoom:${setup.zoom ?? 1}}${setup.transform ? `#wrap{transform:scale(${setup.transform})}` : ""}</style></head><body><input id="outside"><div id="wrap" style="width:${setup.frame}px"></div></body></html>`);
    const warnings: string[] = [];
    page.on("console", (message) => { if (message.type() === "warning") warnings.push(message.text()); });
    // What a bundler's development mode gives the library: without it nothing warns.
    if (setup.development) await page.evaluate(() => { (window as unknown as { process: unknown }).process = { env: { NODE_ENV: "development" } }; });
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
      const panes = layout === "supporting-pane" ? { main: pane("list"), supporting: pane("detail") }
        : layout === "single-pane" ? { main: pane("list") }
        : layout === "feed" ? { feed: pane("list") } : { list: pane("list"), detail: pane("detail") };
      const scaffold = createScaffold({
        layout,
        panes,
        twoPaneMinWidth: setup.twoPaneMinWidth,
        fixedPaneWidth: setup.fixedPaneWidth,
        ...(setup.pane ? { pane: setup.pane as Scaffold.ScaffoldPane } : {}),
        ...(setup.supportingPosition ? { supportingPosition: setup.supportingPosition as "leading" | "trailing" } : {}),
        ...(setup.leading ? { leading: Object.assign(box(setup.leading), { id: "leading" }) } : {}),
        ...(setup.trailing ? { trailing: Object.assign(box(setup.trailing), { id: "trailing" }) } : {}),
        container: document.getElementById("wrap") as HTMLElement,
      });
      if (setup.zeroMargins) {
        scaffold.element.style.setProperty("--mtrl-scaffold-margin-leading", "0px");
        scaffold.element.style.setProperty("--mtrl-scaffold-margin-trailing", "0px");
      }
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
    return { page, read, resize, settle, log, warnings };
  };

  const expectPanes = async (name: string, setup: Setup, expected: { size: string; list: number | null; detail: number | null }): Promise<void> => {
    const { page, read } = await open(setup);
    const reading = await read();
    assert.deepEqual({ size: reading.size, list: reading.list, detail: reading.detail }, expected, name);
    assert.equal(reading.overflow, 0, `${name}: no overflow`);
    checked += 1;
    await page.close();
  };

  // The stock constructor wires the scaffold before its container connects the panes.
  // Width configuration installs the sheet before the first controller read.
  {
    const { page, settle } = await open({ frame: 560 });
    const readings = [];
    for (const configured of [false, true]) {
      for (const [from, to, initial, events] of [
        [360, 900, ["detail"], ["sizechange:expanded", "panechange:detail:list+detail"]],
        [900, 1300, ["list", "detail"], ["sizechange:large"]],
        [1300, 360, ["list", "detail"], ["sizechange:compact", "panechange:detail:detail"]],
      ] as const) {
        const before = await page.evaluate(({ from, configured }) => {
          const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
          const holder = document.createElement("div");
          holder.style.cssText = `width:${from}px;height:300px`;
          document.body.append(holder);
          const trace: string[] = [];
          const name = `trace-pane-${from}-${Number(configured)}`;
          customElements.define(name, class extends HTMLElement {
            connectedCallback() {
              const scaffold = this.closest(".mtrl-scaffold")!;
              trace.push(`connected:${scaffold.getAttribute("data-layout")}:${scaffold.getAttribute("data-pane")}`);
            }
          });
          const scaffold = createScaffold({
            container: holder, panes: { list: document.createElement(name), detail: document.createElement("div") },
            ...(configured ? { twoPaneMinWidth: 560, fixedPaneWidth: 216 } : {}),
          });
          scaffold.on("panerequest", ({ pane, from }) => trace.push(`panerequest:${from}:${pane}`));
          scaffold.on("sizechange", ({ size }) => trace.push(`sizechange:${size}`));
          scaffold.on("panechange", ({ pane, visible }) => trace.push(`panechange:${pane}:${visible.join("+")}`));
          Object.assign(window, { containerTrace: { holder, scaffold, trace } });
          return trace.slice();
        }, { from, configured });
        assert.deepEqual(before, [configured ? "connected:null:null" : "connected:list-detail:list"], "container connects at the expected construction step");
        await settle();
        const sync = await page.evaluate(to => {
          const { holder, scaffold, trace } = (window as unknown as {
            containerTrace: { holder: HTMLElement; scaffold: Scaffold.ScaffoldComponent; trace: string[] };
          }).containerTrace;
          const initial = trace.splice(0);
          scaffold.show("detail");
          const visible = scaffold.getVisible();
          holder.style.width = `${to}px`;
          return { initial, visible, events: trace.splice(0) };
        }, to);
        assert.deepEqual(sync, { initial: before, visible: initial, events: ["panerequest:list:detail", `panechange:detail:${initial.join("+")}`] });
        await settle();
        const asyncEvents = await page.evaluate(() => {
          const { holder, scaffold, trace } = (window as unknown as {
            containerTrace: { holder: HTMLElement; scaffold: Scaffold.ScaffoldComponent; trace: string[] };
          }).containerTrace;
          scaffold.destroy();
          holder.remove();
          return trace;
        });
        assert.deepEqual(asyncEvents, events);
        readings.push({ from, to, configured, connected: before, synchronous: sync.events, afterResize: asyncEvents });
        checked++;
      }
    }
    console.log(`scaffold container events (${requested}): ${JSON.stringify(readings)}`);
    await page.close();
  }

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
  // 4px and 8px under the threshold, on a cold load. These rows pin the arithmetic at the
  // threshold. They are not a control for the reason the margins are outside the fit's
  // container: on a stand-in, Firefox kept two panes there when the margins were the query
  // container's own padding (the scaffold spec's width probe), but this stylesheet mutated
  // that way passes here, and passes the element's check over server markup too, in the
  // three engines. The structure is kept; no check here would catch its loss.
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
  await expectPanes("supporting-pane at the leading side, 900px", { frame: 900, layout: "supporting-pane", supportingPosition: "leading" }, { size: "expanded", list: 468, detail: 360 });
  await expectPanes("supporting-pane, 700px", { frame: 700, layout: "supporting-pane" }, { size: "medium", list: 652, detail: null });
  await expectPanes("feed, 1300px", { frame: 1300, layout: "feed" }, { size: "large", list: 1252, detail: null });
  await expectPanes("single pane, 1300px", { frame: 1300, layout: "single-pane" }, { size: "large", list: 1252, detail: null });

  const card = { layout: "supporting-pane", twoPaneMinWidth: 560, fixedPaneWidth: 216, zeroMargins: true };
  await expectPanes("card below threshold", { frame: 559, ...card }, { size: "compact", list: 559, detail: null });
  await expectPanes("card at threshold", { frame: 560, ...card }, { size: "compact", list: 320, detail: 216 });
  await expectPanes("card with the fixed pane leading", { frame: 560, ...card, supportingPosition: "leading" }, { size: "compact", list: 320, detail: 216 });
  await expectPanes("card without enough pane area", { frame: 560, ...card, zeroMargins: false }, { size: "compact", list: 528, detail: null });
  await expectPanes("fit with a higher frame threshold", { frame: 560, ...card, twoPaneMinWidth: 561 }, { size: "compact", list: 560, detail: null });
  await expectPanes("wide frame below its override", { frame: 900, ...card, twoPaneMinWidth: 901 }, { size: "expanded", list: 900, detail: null });
  await expectPanes("stock query cannot enable an unfit override", { frame: 840, twoPaneMinWidth: 900, fixedPaneWidth: 600 }, { size: "expanded", list: 792, detail: null });
  await expectPanes("fixed override needs space even above its threshold", { frame: 900, twoPaneMinWidth: 900, fixedPaneWidth: 600 }, { size: "expanded", list: 852, detail: null });
  await expectPanes("new threshold with the stock fixed width", { frame: 800, twoPaneMinWidth: 780 }, { size: "medium", list: 360, detail: 368 });
  await expectPanes("large frame with the stock large fixed width", { frame: 1200, twoPaneMinWidth: 780 }, { size: "large", list: 412, detail: 716 });
  await expectPanes("fixed override with the stock threshold", { frame: 840, fixedPaneWidth: 216 }, { size: "expanded", list: 216, detail: 552 });

  {
    const invalid = await open({ frame: 900, twoPaneMinWidth: 10_001, fixedPaneWidth: 216.5, development: true });
    const { list, detail, visible } = await invalid.read();
    assert.deepEqual([list, detail, visible], [360, 468, ["list", "detail"]], "invalid factory widths leave stock geometry");
    assert.deepEqual(invalid.warnings.map(text => text.includes("Scaffold") && text.includes("whole pixels")), [true], "both invalid factory options warn once");
    await invalid.page.close();
    checked++;
  }

  // Consult geometry in the same task as an append or a move.
  {
    const { page } = await open({ frame: 560, zeroMargins: true });
    const results = await page.evaluate(baseCSS => {
      const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
      const light = document.getElementById("wrap")!;
      const host = document.createElement("div");
      host.style.cssText = "width:560px;height:300px";
      document.body.append(host);
      const shadow = host.attachShadow({ mode: "open" });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(baseCSS);
      shadow.adoptedStyleSheets = [sheet];
      const make = (pane: Scaffold.ScaffoldPane = "main") => {
        const scaffold = createScaffold({
          layout: "supporting-pane", pane, twoPaneMinWidth: 560, fixedPaneWidth: 216,
          panes: { main: document.createElement("div"), supporting: document.createElement("div") },
        });
        scaffold.element.style.setProperty("--mtrl-scaffold-margin-leading", "0px");
        scaffold.element.style.setProperty("--mtrl-scaffold-margin-trailing", "0px");
        return scaffold;
      };
      const changes = (scaffold: Scaffold.ScaffoldComponent) => {
        const events: string[][] = [];
        scaffold.on("panechange", ({ visible }) => events.push(visible));
        return events;
      };

      const ordinary = make();
      light.append(ordinary.element);
      const immediateLight = ordinary.getVisible();
      ordinary.destroy();

      const sized = make();
      shadow.append(sized.element);
      const size = sized.getSize();
      const sheetAfterSize = shadow.adoptedStyleSheets.length;
      sized.destroy();

      const moved = make();
      light.append(moved.element);
      moved.getVisible();
      shadow.append(moved.element);
      const immediateShadowMove = moved.getVisible();
      const sheetsAfterMove = [document.adoptedStyleSheets.length, shadow.adoptedStyleSheets.length];
      light.append(moved.element);
      const immediateMoveBack = moved.getVisible();
      moved.destroy();

      const shown = make();
      const showEvents = changes(shown);
      shadow.append(shown.element);
      const show = shown.show("supporting");
      shown.destroy();

      const dismissed = make("supporting");
      const dismissEvents = changes(dismissed);
      shadow.append(dismissed.element);
      const dismiss = dismissed.dismiss();
      dismissed.destroy();

      const steady = make();
      shadow.append(steady.element);
      const initialShadow = steady.getVisible();
      const descriptor = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, "adoptedStyleSheets")!;
      let sheetReads = 0;
      let sheetWrites = 0;
      Object.defineProperty(shadow, "adoptedStyleSheets", {
        configurable: true,
        get() { sheetReads++; return descriptor.get!.call(shadow); },
        set(value) { sheetWrites++; descriptor.set!.call(shadow, value); },
      });
      steady.getVisible();
      steady.getSize();
      steady.show("supporting");
      steady.dismiss();
      Reflect.deleteProperty(shadow, "adoptedStyleSheets");
      steady.destroy();
      return {
        immediateLight, initialShadow, size, sheetAfterSize, immediateShadowMove, sheetsAfterMove, immediateMoveBack,
        show, showEvents, dismiss, dismissEvents, sheetReads, sheetWrites,
        afterDestroy: [document.adoptedStyleSheets.length, shadow.adoptedStyleSheets.length],
      };
    }, css);
    const both = ["main", "supporting"];
    assert.deepEqual(results, {
      immediateLight: both, initialShadow: both, size: "compact", sheetAfterSize: 2,
      immediateShadowMove: both, sheetsAfterMove: [0, 2], immediateMoveBack: both,
      show: true, showEvents: [both], dismiss: true, dismissEvents: [both], sheetReads: 0, sheetWrites: 0,
      afterDestroy: [0, 1],
    }, "factory reads and pane requests see the attached width rules in the same task");
    await page.close();
    checked++;
  }

  // A same-size move into a scope that already has the tuple stays painted.
  // If that scope's first user goes, the mover must pick up the ownership.
  {
    const { page } = await open({ frame: 560, zeroMargins: true });
    const trace = await page.evaluate(async baseCSS => {
      const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
      const wrap = document.getElementById("wrap")!;
      const roots = [wrap.attachShadow({ mode: "open" }), document.createElement("div").attachShadow({ mode: "closed" })];
      const secondHost = roots[1]!.host as HTMLElement;
      secondHost.style.cssText = "width:560px;height:300px";
      document.body.append(secondHost);
      for (const root of roots) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(baseCSS);
        root.adoptedStyleSheets = [sheet];
      }
      const active = new Set<ResizeObserver>();
      const NativeResizeObserver = ResizeObserver;
      window.ResizeObserver = class extends NativeResizeObserver {
        observe(target: Element, options?: ResizeObserverOptions) {
          active.add(this);
          super.observe(target, options);
        }

        disconnect() {
          active.delete(this);
          super.disconnect();
        }
      };
      const make = (widths: Pick<Scaffold.ScaffoldConfig, "twoPaneMinWidth" | "fixedPaneWidth"> = { twoPaneMinWidth: 560, fixedPaneWidth: 216 }) => {
        const scaffold = createScaffold({
          ...widths,
          panes: { list: document.createElement("div"), detail: document.createElement("div") },
        });
        scaffold.element.style.setProperty("--mtrl-scaffold-margin-leading", "0px");
        scaffold.element.style.setProperty("--mtrl-scaffold-margin-trailing", "0px");
        return scaffold;
      };
      const mover = make();
      const resident = make();
      const first = roots[0]!;
      const second = roots[1]!;
      const nextPaint = (change: () => void) => new Promise<void>(resolve => requestAnimationFrame(() => {
        change();
        requestAnimationFrame(() => resolve());
      }));
      const geometry = () => Array.from(mover.element.querySelectorAll(".mtrl-scaffold__pane"), cell => (cell as HTMLElement).clientWidth);
      const sheets = () => roots.map(root => root.adoptedStyleSheets.length);

      const light = document.createElement("div");
      light.style.cssText = "width:560px;height:300px";
      document.body.append(light);
      await nextPaint(() => light.append(mover.element));
      const inserted = { geometry: geometry(), sheets: document.adoptedStyleSheets.length };
      await nextPaint(() => { first.append(mover.element); second.append(resident.element); });
      const initialized = { geometry: geometry(), sheets: document.adoptedStyleSheets.length };
      await nextPaint(() => second.append(mover.element));
      const moved = geometry();
      await nextPaint(() => resident.destroy());
      const afterResident = geometry();
      await nextPaint(() => mover.element.remove());
      const removed = sheets();
      await nextPaint(() => first.append(mover.element));
      const returned = geometry();
      await nextPaint(() => mover.destroy());
      const afterDestroy = sheets();

      const older = make();
      const newer = make();
      await nextPaint(() => first.append(older.element, newer.element));
      const shared = sheets();
      await nextPaint(() => newer.destroy());
      const afterNewer = sheets();
      await nextPaint(() => older.destroy());
      const afterBoth = sheets();
      const onePaneMoves = [];
      for (const options of [{ twoPaneMinWidth: 561, fixedPaneWidth: 216 }, { twoPaneMinWidth: 560 }]) {
        const single = make(options);
        const events: string[][] = [];
        single.on("panechange", ({ visible }) => events.push(visible));
        await nextPaint(() => first.append(single.element));
        const mounted = { size: [single.element.clientWidth, single.element.clientHeight], visible: single.getVisible(), sheets: sheets() };
        await nextPaint(() => second.append(single.element));
        const relocated = { size: [single.element.clientWidth, single.element.clientHeight], visible: single.getVisible() };
        await nextPaint(() => { secondHost.style.width = "900px"; });
        const widened = { visible: single.getVisible(), sheets: sheets() };
        single.destroy();
        await nextPaint(() => { secondHost.style.width = "560px"; });
        onePaneMoves.push({ mounted, relocated, widened, events, released: sheets() });
      }

      light.style.width = "900px";
      const initialVisibility = [];
      for (const threshold of [901, 560]) {
        const detached = make({ twoPaneMinWidth: threshold, fixedPaneWidth: 216 });
        const events: string[][] = [];
        detached.on("panechange", ({ visible }) => events.push(visible));
        let beforeRead = false;
        let synchronous: string[] = [];
        const marked = detached.element.hasAttribute("data-scaffold-widths");
        await nextPaint(() => {
          light.append(detached.element);
          beforeRead = detached.element.querySelector(".mtrl-scaffold__pane--detail")!.getClientRects().length === 0;
          synchronous = detached.getVisible();
        });
        initialVisibility.push({ marked, beforeRead, synchronous, painted: detached.getVisible(), events });
        detached.destroy();
      }

      window.ResizeObserver = NativeResizeObserver;
      return { inserted, initialized, moved, afterResident, removed, returned, afterDestroy, shared, afterNewer, afterBoth, onePaneMoves, initialVisibility, observers: active.size };
    }, css);
    const { onePaneMoves, initialVisibility, ...lifetime } = trace;
    assert.deepEqual(onePaneMoves, Array.from({ length: 2 }, () => ({
      mounted: { size: [560, 300], visible: ["list"], sheets: [2, 1] },
      relocated: { size: [560, 300], visible: ["list"] },
      widened: { visible: ["list", "detail"], sheets: [1, 2] },
      events: [["list", "detail"]], released: [1, 1],
    })), "a same-size move keeps one pane, then widening shows two and transfers the sheet");
    assert.deepEqual(initialVisibility, [
      { marked: true, beforeRead: true, synchronous: ["list"], painted: ["list"], events: [] },
      { marked: true, beforeRead: true, synchronous: ["list", "detail"], painted: ["list", "detail"], events: [] },
    ], "detached insertion suppresses the stock query and first paint is silent");
    assert.deepEqual(lifetime, {
      inserted: { geometry: [216, 320], sheets: 1 }, initialized: { geometry: [216, 320], sheets: 0 },
      moved: [216, 320], afterResident: [216, 320], removed: [1, 1],
      returned: [216, 320], afterDestroy: [1, 1], shared: [2, 1], afterNewer: [2, 1], afterBoth: [1, 1], observers: 0,
    }, "an option sheet is in force at the first paint after insertion, relocation and reattachment");
    await page.close();
    checked++;
  }

  // No sheet for the default; one per configured tuple; move and release across roots.
  {
    const { page, settle } = await open({ frame: 560 });
    const initial = await page.evaluate((sheetText) => {
      type WindowWithScaffold = { createScaffold: typeof Scaffold.createScaffold; scaffold: Scaffold.ScaffoldComponent };
      const { createScaffold, scaffold } = window as unknown as WindowWithScaffold;
      const wrap = document.getElementById("wrap")!;
      const before = [document.adoptedStyleSheets.length, scaffold.element.hasAttribute("data-scaffold-widths")];
      const make = () => createScaffold({
        twoPaneMinWidth: 560, fixedPaneWidth: 216, container: wrap,
        panes: { list: document.createElement("div"), detail: document.createElement("div") },
      });
      const first = make();
      const second = make();
      const shared = document.adoptedStyleSheets.length;
      first.destroy();
      const remaining = document.adoptedStyleSheets.length;
      const host = document.createElement("div");
      const shadow = host.attachShadow({ mode: "closed" });
      const base = new CSSStyleSheet();
      base.replaceSync(sheetText);
      shadow.adoptedStyleSheets = [base];
      wrap.append(host);
      shadow.append(second.element);
      Object.assign(window, { movedWidths: { second, shadow } });
      return { before, shared, remaining };
    }, css);
    assert.deepEqual(initial, { before: [0, false], shared: 1, remaining: 1 });
    await settle();
    assert.deepEqual(await page.evaluate(() => {
      const { second, shadow } = (window as unknown as { movedWidths: { second: Scaffold.ScaffoldComponent; shadow: ShadowRoot } }).movedWidths;
      const moved = [document.adoptedStyleSheets.length, shadow.adoptedStyleSheets.length];
      second.destroy();
      return { moved, released: shadow.adoptedStyleSheets.length };
    }), { moved: [0, 2], released: 1 });

    await page.evaluate(() => {
      const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
      const late = createScaffold({
        twoPaneMinWidth: 560, fixedPaneWidth: 216,
        panes: { list: document.createElement("div"), detail: document.createElement("div") },
      });
      late.element.style.setProperty("--mtrl-scaffold-margin-leading", "0px");
      late.element.style.setProperty("--mtrl-scaffold-margin-trailing", "0px");
      Object.assign(window, { late });
    });
    await settle();
    await page.evaluate(() => {
      const { late, movedWidths } = window as unknown as { late: Scaffold.ScaffoldComponent; movedWidths: { shadow: ShadowRoot } };
      movedWidths.shadow.append(late.element);
    });
    await settle();
    assert.deepEqual(await page.evaluate(() => {
      const { late, movedWidths } = window as unknown as { late: Scaffold.ScaffoldComponent; movedWidths: { shadow: ShadowRoot } };
      const visible = late.getVisible();
      late.destroy();
      return [visible, movedWidths.shadow.adoptedStyleSheets.length];
    }), [["list", "detail"], 1], "a detached factory gets its closed shadow root's sheet on insertion");
    checked++;
    await page.close();
  }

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

  // CSS zoom can round the observer sentinel's computed size.
  {
    const { page, resize, log, read } = await open({ frame: 830, zoom: 0.6 });
    await resize(900);
    assert.deepEqual((await read()).visible, ["list", "detail"], "zoom: both panes fit");
    assert.deepEqual(await log(), ["sizechange:expanded", "panechange:list:list+detail"], "zoom: report the panes that fit");
    await resize(830);
    assert.deepEqual(await log(), ["sizechange:medium", "panechange:list:list"], "zoom: report when a pane stops fitting");
    checked += 3;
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

  // From 600px, a region that leaves the panes under 320px is not supported: one warning in
  // development, none when the panes have their 320px, none at compact (the region is not
  // rendered there), none outside development.
  {
    const narrow = await open({ frame: 700, leading: 400, development: true });
    assert.equal((await narrow.read()).list, 252, "a 400px region at 700px leaves the pane 252px");
    assert.deepEqual(narrow.warnings.map((text) => /Scaffold/.test(text) && /320px/.test(text)), [true], "one warning that names the 320px");
    await narrow.resize(1000);
    await narrow.resize(700);
    assert.equal(narrow.warnings.length, 1, "and only one, however often the width comes back");
    await narrow.page.close();
    for (const [setup, why] of [
      [{ frame: 700, leading: 200, development: true }, "the panes keep 320px"],
      [{ frame: 500, leading: 400, development: true }, "at compact the region is not rendered"],
      [{ frame: 340, leading: 400, development: true }, "at compact a narrow pane is the frame's doing, not a region's"],
      [{ frame: 700, leading: 400 }, "outside development"],
    ] as Array<[Setup, string]>) {
      const quiet = await open(setup);
      assert.deepEqual(quiet.warnings, [], `no warning: ${why}`);
      await quiet.page.close();
    }
    checked += 7;
  }

  // The same warning at its boundary: the pane area's width to the fraction, a pane area
  // of zero that is mounted, and a region made wider inside one size class and one fit.
  {
    const told = (warnings: string[]): number => warnings.filter((text) => /Scaffold/.test(text) && /320px/.test(text)).length;
    for (const [leading, expected, what] of [[232, 0, "exactly 320px is supported"], [232.5, 1, "319.5px is not"], [552, 1, "a mounted pane area of 0px is not"]] as const) {
      const edge = await open({ frame: 600, leading, development: true });
      assert.equal((await edge.read()).size, "medium", "the boundary cases are at 600px, medium");
      assert.equal(told(edge.warnings), expected, `at 600px with a ${leading}px region: ${what}`);
      await edge.page.close();
    }
    const late = await open({ frame: 600, leading: 231, development: true });
    assert.equal(told(late.warnings), 0, "a 231px region at 600px leaves 321px: nothing said");
    for (const width of [233, 235]) {
      await late.page.evaluate((width: number) => { (document.getElementById("leading") as HTMLElement).style.width = `${width}px`; }, width);
      await late.settle();
      assert.equal(told(late.warnings), 1, `the region made ${width}px wide in the same class: said once`);
    }
    await late.page.close();
    checked += 6;
  }

  // The supporting pane changes side at runtime: on screen and in the tab order, the cells
  // the same nodes, focus where it was, and the scroll kept. The offset is set and read on
  // the panes that do not hold focus: a browser keeps a focused field in view, which moves
  // the offset of its own pane whatever the scaffold does.
  // What each engine can show: without the offset written back the moved pane is at 0 in
  // Firefox and WebKit (Chromium keeps it through moveBefore); with the focused cell moved
  // focus is lost in WebKit only (it has no moveBefore; the other two keep focus through it).
  for (const held of ["detail", "list", null] as const) {
    const { page, read, settle } = await open({ frame: 900, layout: "supporting-pane" });
    const cellOf = { list: "main", detail: "supporting" } as const;
    const state = (): Promise<{ first: string; main: number; supporting: number; active: string | null; same: boolean }> => page.evaluate(() => {
      const cell = (name: string): HTMLElement => document.querySelector(`.mtrl-scaffold__pane--${name}`) as HTMLElement;
      const kept = window as unknown as { cells?: HTMLElement[] };
      const now = [cell("main"), cell("supporting")];
      kept.cells ??= now;
      return {
        first: cell("supporting").getBoundingClientRect().left < cell("main").getBoundingClientRect().left ? "supporting" : "main",
        main: Math.round(cell("main").scrollTop),
        supporting: Math.round(cell("supporting").scrollTop),
        active: document.activeElement?.id || null,
        same: kept.cells[0] === now[0] && kept.cells[1] === now[1],
      };
    });
    const scroll = async (names: string[]): Promise<void> => {
      await page.evaluate((names: string[]) => {
        for (const name of names) (document.querySelector(`.mtrl-scaffold__pane--${name}`) as HTMLElement).scrollTop = 300;
      }, names);
      await settle();
    };
    const side = async (next: "leading" | "trailing"): Promise<Awaited<ReturnType<typeof state>>> => {
      await page.evaluate((next) => { (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setSupportingPosition(next); }, next);
      return state();
    };
    if (held) await page.evaluate((id: string) => (document.getElementById(`${id}-in`) as HTMLElement).focus(), held);
    let free = (["main", "supporting"] as const).filter((name) => !held || cellOf[held] !== name);
    await scroll(free);
    const before = await state();
    assert.deepEqual([before.first, ...free.map((name) => before[name])], ["main", ...free.map(() => 300)], `supporting side, focus in ${held}: the start`);
    const atOnce = await side("leading");
    await settle();
    const after = await state();
    assert.equal(after.first, "supporting", `supporting side, focus in ${held}: the supporting pane is first on screen`);
    assert.deepEqual(free.flatMap((name) => [atOnce[name], after[name]]), free.flatMap(() => [300, 300]), `supporting side, focus in ${held}: a pane keeps its scroll, at once and after`);
    assert.equal(after.active, held ? `${held}-in` : null, `supporting side, focus in ${held}: focus stays where it was`);
    assert.equal(after.same, true, `supporting side, focus in ${held}: the cells are the same nodes`);
    assert.deepEqual((await read()).visible, ["supporting", "main"], `supporting side, focus in ${held}: reported in the order on screen`);
    if (held === "detail") {
      // The tab order is the order on screen: from the supporting pane's field to the main pane's.
      await page.keyboard.press(requested === "webkit" ? "Alt+Tab" : "Tab");
      assert.equal((await state()).active, "list-in", "supporting side: the next Tab goes to the main pane");
      checked += 1;
      // Focus is in the main pane now: the supporting pane is the free one for the way back.
      free = ["supporting"];
      await scroll(free);
    }
    const back = await side("trailing");
    await settle();
    const settled = await state();
    assert.deepEqual([settled.first, settled.same, ...free.flatMap((name) => [back[name], settled[name]])], ["main", true, ...free.flatMap(() => [300, 300])], `supporting side, focus in ${held}: and back`);
    await page.close();
    checked += 6;
  }

  // What the width reports after the pane was changed by a call, as exact sequences: the
  // visible panes the next report is compared with are the ones the call left.
  {
    const call = (page: import("playwright").Page, what: string): Promise<void> => page.evaluate((what: string) => {
      const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
      if (what === "write") scaffold.setPane("detail");
      if (what === "ask") scaffold.show("detail");
      if (what === "ask in a size listener") scaffold.on("sizechange", () => { scaffold.show("detail"); });
    }, what);

    const written = await open({ frame: 700 });
    await call(written.page, "write");
    await written.settle();
    assert.deepEqual(await written.log(), [], "a written pane reports nothing");
    await written.resize(500);
    assert.deepEqual(await written.log(), ["sizechange:compact"], "after a written pane, a narrower frame reports its size and no change of panes");
    assert.deepEqual((await written.read()).visible, ["detail"], "and the detail is still the pane shown");
    await written.page.close();

    const asked = await open({ frame: 700 });
    await call(asked.page, "ask");
    await asked.settle();
    assert.deepEqual(await asked.log(), ["panechange:detail:detail"], "an accepted request reports its change once");
    await asked.resize(500);
    assert.deepEqual(await asked.log(), ["sizechange:compact"], "and a narrower frame does not report it again");
    await asked.page.close();

    // A request from the listener reports immediately. The width still
    // delivers the pane and visible set it captured before that listener.
    const reentrant = await open({ frame: 900 });
    await call(reentrant.page, "ask in a size listener");
    await reentrant.resize(700);
    assert.deepEqual(await reentrant.log(), ["sizechange:medium", "panechange:detail:detail", "panechange:list:list"], "the request reports once, then the width reports its captured pane");
    assert.deepEqual((await reentrant.read()).visible, ["detail"], "and it is the pane shown");
    await reentrant.page.close();

    // A change of side changes the order of the visible panes and reports nothing; a wider
    // frame after it reports its size, not that order as a change of panes.
    const sided = await open({ frame: 900, layout: "supporting-pane" });
    await sided.page.evaluate(() => { (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setSupportingPosition("leading"); });
    await sided.settle();
    assert.deepEqual(await sided.log(), [], "a change of side reports nothing");
    await sided.resize(1300);
    assert.deepEqual(await sided.log(), ["sizechange:large"], "after a change of side, a wider frame reports its size and no change of panes");
    await sided.page.close();
    checked += 2;

    // Without a listener the width reports its own change, as before.
    const plain = await open({ frame: 900 });
    await plain.resize(700);
    assert.deepEqual(await plain.log(), ["sizechange:medium", "panechange:list:list"], "control: the width's own change is still reported");
    await plain.page.close();
    checked += 8;
  }

  // The width reports its own observation. A call before the observation
  // supplies the selected pane and order that the observer captures.
  {
    // A fit-only change at the same class, then a side change in the same task.
    const fit = await open({ frame: 900, layout: "supporting-pane", leading: 80 });
    assert.deepEqual((await fit.read()).visible, ["main", "supporting"], "900px with an 80px region shows both panes");
    await fit.page.evaluate(() => {
      (document.getElementById("leading") as HTMLElement).style.width = "160px";
      (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setSupportingPosition("leading");
    });
    await fit.settle();
    assert.deepEqual(await fit.log(), ["panechange:main:main"], "the fit hides the supporting pane, and a side change in the same task does not swallow it");
    assert.deepEqual((await fit.read()).visible, ["main"], "and main is the pane on screen");
    await fit.page.close();

    // A silent write in the same task: it reports nothing itself, and the width's change still comes.
    const silent = await open({ frame: 900, layout: "supporting-pane", leading: 80 });
    await silent.page.evaluate(() => {
      (document.getElementById("leading") as HTMLElement).style.width = "160px";
      (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setPane("supporting");
    });
    await silent.settle();
    assert.deepEqual(await silent.log(), ["panechange:supporting:supporting"], "a silent write after the fit changed: the width's change is reported with the pane written");
    await silent.page.close();

    // A size listener that changes the side while the class is reported.
    const listener = await open({ frame: 900, layout: "supporting-pane" });
    await listener.page.evaluate(() => {
      const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
      scaffold.on("sizechange", () => { scaffold.setSupportingPosition("leading"); });
    });
    await listener.resize(700);
    assert.deepEqual(await listener.log(), ["sizechange:medium", "panechange:main:main"], "a side change from a size listener: the class, then the panes the width hid");
    await listener.page.close();

    // The control that must keep passing: a silent write at a steady width reports nothing,
    // and the width after it reports its own change once.
    const steady = await open({ frame: 700 });
    await steady.page.evaluate(() => { (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setPane("detail"); });
    await steady.settle();
    assert.deepEqual(await steady.log(), [], "a silent write at a steady width reports nothing");
    await steady.resize(500);
    assert.deepEqual(await steady.log(), ["sizechange:compact"], "and the width after it reports its size, not the written pane");
    await steady.page.close();

    // A resize that changes no pane, then a silent write, then a resize that changes
    // the class: the write is not reported, though the width moved between them.
    const between = await open({ frame: 700 });
    await between.resize(710);
    assert.deepEqual(await between.log(), [], "700 to 710px at one pane reports nothing");
    await between.page.evaluate(() => { (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setPane("detail"); });
    await between.settle();
    assert.deepEqual(await between.log(), [], "the silent write after it reports nothing");
    await between.resize(500);
    assert.deepEqual(await between.log(), ["sizechange:compact"], "500px after it reports its size and no change of panes: detail was the pane shown all along");
    await between.page.close();
    checked += 9;
  }

  // A listener can write a pane without creating or removing the captured
  // width report. If the fit stays the same, only an accepted request reports.
  {
    const listener = async (call: "setPane" | "show"): Promise<{ log: string[]; visible: string[] }> => {
      const run = await open({ frame: 900 });
      await run.page.evaluate((call: string) => {
        const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
        if (call === "setPane") scaffold.on("sizechange", () => { scaffold.setPane("detail"); });
        else scaffold.on("sizechange", () => { scaffold.show("detail"); });
      }, call);
      await run.resize(700);
      const result = { log: await run.log(), visible: (await run.read()).visible };
      await run.page.close();
      return result;
    };
    // One pane through the fit change: the width changed nothing in the panes.
    const silentSame = await (async () => {
      const run = await open({ frame: 700 });
      await run.page.evaluate(() => {
        const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
        scaffold.on("sizechange", () => { scaffold.setPane("detail"); });
      });
      await run.resize(500);
      const result = { log: await run.log(), visible: (await run.read()).visible };
      await run.page.close();
      return result;
    })();
    assert.deepEqual(silentSame, { log: ["sizechange:compact"], visible: ["detail"] }, "a silent write from a size listener, one pane throughout: the size, and no change of panes");
    // One pane through the fit change, a reporting call: the call's own report is the last word.
    const shownSame = await (async () => {
      const run = await open({ frame: 700 });
      await run.page.evaluate(() => {
        const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
        scaffold.on("sizechange", () => { scaffold.show("detail"); });
      });
      await run.resize(500);
      const result = { log: await run.log(), visible: (await run.read()).visible };
      await run.page.close();
      return result;
    })();
    assert.deepEqual(shownSame, { log: ["sizechange:compact", "panechange:detail:detail"], visible: ["detail"] }, "an accepted request from a size listener, one pane throughout: its own report, once");
    // Two panes narrowing to one, a silent write from the listener: the width
    // reports the pane it captured, and the live layout shows the written pane.
    const silentFit = await listener("setPane");
    assert.deepEqual(silentFit, { log: ["sizechange:medium", "panechange:list:list"], visible: ["detail"] }, "a silent write from a size listener leaves the captured width report intact");
    // A write in the resize task is already visible when the observer samples.
    const writeFirst = await open({ frame: 900 });
    await writeFirst.page.evaluate(() => {
      const wrap = document.getElementById("wrap") as HTMLElement;
      wrap.style.width = "700px";
      (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setPane("detail");
    });
    await writeFirst.settle();
    assert.deepEqual({ log: await writeFirst.log(), visible: (await writeFirst.read()).visible }, { log: ["sizechange:medium", "panechange:detail:detail"], visible: ["detail"] }, "a silent write in the resize's task as the fit hides a pane: the width's change, with the pane written");
    await writeFirst.page.close();
    // A resize that changes no pane, the write in its task: nothing at all.
    const sameFit = await open({ frame: 700 });
    await sameFit.page.evaluate(() => {
      (document.getElementById("wrap") as HTMLElement).style.width = "710px";
      (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setPane("detail");
    });
    await sameFit.settle();
    assert.deepEqual({ log: await sameFit.log(), visible: (await sameFit.read()).visible }, { log: [], visible: ["detail"] }, "a silent write in the task of a resize that changes no pane: nothing, and the detail is shown");
    await sameFit.page.close();
    checked += 5;
  }

  // Hold selection fixed when deciding what the width changed. Exercise requests
  // before, during and after that decision in both visible and revealed layouts.
  {
    type Call = "setPane" | "show" | "setSupportingPosition" | "none";
    type Moment = "before" | "sizechange" | "panechange" | "after";
    const transitions = [
      { from: 700, to: 500, fromSize: "medium", toSize: "compact", fromTwo: false, toTwo: false },
      { from: 900, to: 1200, fromSize: "expanded", toSize: "large", fromTwo: true, toTwo: true },
      { from: 900, to: 700, fromSize: "expanded", toSize: "medium", fromTwo: true, toTwo: false },
      { from: 700, to: 900, fromSize: "medium", toSize: "expanded", fromTwo: false, toTwo: true },
      { from: 700, to: 700, fromSize: "medium", toSize: "medium", fromTwo: false, toTwo: false },
      { from: 900, to: 900, fromSize: "expanded", toSize: "expanded", fromTwo: true, toTwo: true },
    ];
    const moments: Moment[] = ["before", "sizechange", "panechange", "after"];
    const calls: Call[] = ["setPane", "show", "setSupportingPosition"];
    const actions: { call: Call; moment: Moment }[] = [
      { call: "none", moment: "before" },
      ...calls.flatMap(call => moments.map(moment => ({ call, moment }))),
    ];
    const cases = transitions.flatMap(transition =>
      (transition.from === transition.to ? [true] : [false, true]).flatMap(hidden =>
        actions.map(action => ({ ...transition, hidden, ...action }))));
    const run = await open({ frame: 700 }, { reducedMotion: "reduce" });
    const readings = await run.page.evaluate(async (cases) => {
      const w = window as unknown as {
        createScaffold: typeof Scaffold.createScaffold;
        scaffold: Scaffold.ScaffoldComponent;
      };
      const wrapper = document.getElementById("wrap") as HTMLElement;
      const settle = () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      w.scaffold.destroy();
      const results = [];
      for (const test of cases) {
        wrapper.style.display = "";
        wrapper.style.width = `${test.from}px`;
        const scaffold = w.createScaffold({
          layout: "supporting-pane",
          panes: { main: document.createElement("div"), supporting: document.createElement("div") },
          container: wrapper,
        });
        const log: string[] = [];
        const call = () => {
          if (test.call === "setSupportingPosition") scaffold.setSupportingPosition("leading");
          if (test.call === "setPane") scaffold.setPane("supporting");
          if (test.call === "show") scaffold.show("supporting");
        };
        let calledFromPane = false;
        scaffold.on("sizechange", ({ size }) => {
          log.push(`sizechange:${size}`);
          if (test.moment === "sizechange") call();
        });
        scaffold.on("panechange", ({ pane, visible }) => {
          log.push(`panechange:${pane}:${visible.join("+")}`);
          if (test.moment === "panechange" && !calledFromPane) {
            calledFromPane = true;
            call();
          }
        });
        await settle();
        if (test.hidden) {
          wrapper.style.display = "none";
          await settle();
        }
        if (test.moment === "before") call();
        wrapper.style.width = `${test.to}px`;
        if (test.hidden) await settle();
        const whileHidden = test.hidden ? [...log] : [];
        wrapper.style.display = "";
        await settle();
        if (test.moment === "after") {
          call();
          await settle();
        }
        results.push({ log, whileHidden, selected: scaffold.getPane(), visible: scaffold.getVisible() });
        scaffold.destroy();
      }
      return results;
    }, cases);
    await run.page.close();

    const outcomes = cases.map((test, index) => {
      let selected = "main";
      let ordered = ["main", "supporting"];
      const log: string[] = [];
      const shown = (two: boolean) => two ? ordered : [selected];
      const report = (visible: string[]) => log.push(`panechange:${selected}:${visible.join("+")}`);
      const call = (visible: () => string[]) => {
        if (test.call === "setSupportingPosition") ordered = ["supporting", "main"];
        if (test.call === "setPane" || test.call === "show") selected = "supporting";
        if (test.call === "show") report(visible());
      };
      if (test.moment === "before") call(() => test.hidden ? [] : shown(test.fromTwo));
      const whileHidden = test.hidden ? [...log] : [];
      const sizeChanged = test.fromSize !== test.toSize;
      const fitChanged = test.fromTwo !== test.toTwo;
      const callInSize = sizeChanged && test.moment === "sizechange";
      const widthReport = fitChanged ? `panechange:${selected}:${shown(test.toTwo).join("+")}` : null;
      if (sizeChanged) log.push(`sizechange:${test.toSize}`);
      if (callInSize) call(() => shown(test.toTwo));
      if (widthReport) {
        log.push(widthReport);
        if (test.moment === "panechange") call(() => shown(test.toTwo));
      }
      if (test.moment === "after") call(() => shown(test.toTwo));
      return {
        name: `${test.hidden ? "revealed" : "shown"} ${test.from} → ${test.to}, ${test.call} ${test.moment}`,
        actual: readings[index],
        expected: { log, whileHidden, selected, visible: shown(test.toTwo) },
      };
    });

    // These callbacks change layout again. Record both deliveries rather than
    // assuming the document still has the geometry sampled by the observer.
    const cycle = ["sizechange:medium", "panechange:list:list", "sizechange:expanded", "panechange:list:list+detail"];
    const callbacks = [
      { name: "restore from a width panechange", frame: 900, width: 700, trigger: "panechange", expected: cycle },
      { name: "restore from focus handoff", frame: 900, width: 700, trigger: "focus", expected: ["focus:list", ...cycle] },
      { name: "select from focus handoff", frame: 900, width: 700, trigger: "focus write", expected: ["focus:list", "sizechange:medium", "panechange:list:list"] },
      { name: "restore and request from sizechange", frame: 900, width: 700, trigger: "size show", expected: ["sizechange:medium", "panechange:detail:list+detail", "panechange:list:list", "sizechange:expanded", "panechange:detail:list+detail"] },
      { name: "widen from a class-only sizechange", frame: 700, width: 500, trigger: "sizechange", expected: ["sizechange:compact", "sizechange:expanded", "panechange:list:list+detail"] },
      { name: "hide from sizechange and reveal there", frame: 900, width: 700, trigger: "hide", expected: ["sizechange:medium", "panechange:list:list", "reveal"] },
      { name: "hide and reveal between observer deliveries", frame: 900, width: 700, trigger: "brief hide", expected: ["sizechange:medium", "panechange:list:list", "reveal"] },
      { name: "add a region and select, then remove it", frame: 900, width: 900, trigger: "region", expected: ["panechange:detail:detail", "panechange:detail:list+detail"] },
    ];
    for (const test of callbacks) {
      const row = await open({ frame: test.frame }, { reducedMotion: "reduce" });
      if (test.trigger.startsWith("focus")) await row.page.locator("#detail-in").focus();
      const actual = await row.page.evaluate(async ({ trigger, width }) => {
        const { scaffold, log } = window as unknown as { scaffold: Scaffold.ScaffoldComponent; log: string[] };
        const wrapper = document.getElementById("wrap") as HTMLElement;
        const nextFrame = () => new Promise<void>(done => requestAnimationFrame(() => done()));
        const settle = async () => { for (let frame = 0; frame < 4; frame++) await nextFrame(); };
        const restore = () => { wrapper.style.width = "900px"; };
        if (trigger === "panechange") {
          scaffold.on("panechange", ({ visible }) => { if (visible.length === 1) restore(); });
        }
        if (trigger.startsWith("focus")) {
          scaffold.element.querySelector('[aria-label="List"]')!.addEventListener("focus", () => {
            log.push(`focus:${scaffold.getVisible().join("+")}`);
            if (trigger === "focus write") scaffold.setPane("detail");
            else restore();
          }, { once: true });
        }
        if (trigger === "size show") {
          scaffold.on("sizechange", ({ size }) => {
            if (size !== "medium") return;
            restore();
            scaffold.show("detail");
          });
        }
        if (trigger === "sizechange") {
          scaffold.on("sizechange", ({ size }) => { if (size === "compact") restore(); });
        }
        const reveal = () => {
          log.push("reveal");
          wrapper.style.display = "";
        };
        if (trigger === "hide" || trigger === "brief hide") {
          scaffold.on("sizechange", ({ size }) => {
            if (size !== "medium") return;
            wrapper.style.display = "none";
            if (trigger === "brief hide") queueMicrotask(reveal);
          });
        }
        wrapper.style.width = `${width}px`;
        if (trigger === "region") {
          const rail = document.createElement("div");
          rail.style.width = "160px";
          scaffold.setRegion("leading", rail).setPane("detail");
        }
        await settle();
        if (trigger === "hide") reveal();
        if (trigger === "region") scaffold.setRegion("leading", null);
        await settle();
        return { log, whileHidden: [], selected: scaffold.getPane(), visible: scaffold.getVisible() };
      }, test);
      await row.page.close();
      const expected = {
        log: test.expected,
        whileHidden: [],
        selected: ["region", "focus write", "size show"].includes(test.trigger) ? "detail" : "list",
        visible: test.trigger === "focus write" ? ["detail"] :
          test.trigger.endsWith("hide") ? ["list"] : ["list", "detail"],
      };
      outcomes.push({ name: test.name, actual, expected });
    }
    const failures = outcomes.filter(({ actual, expected }) => !isDeepStrictEqual(actual, expected));
    assert.deepEqual(failures, [], "scaffold width report table");
    checked += outcomes.length;
  }

  // The observer hands off focus using the new layout before either width
  // event. Read all three pieces of live state in the focus handler.
  {
    const ordered = await open({ frame: 900 });
    await ordered.page.locator("#detail-in").focus();
    await ordered.page.evaluate(() => {
      const { scaffold, log } = window as unknown as { scaffold: Scaffold.ScaffoldComponent; log: string[] };
      scaffold.element.querySelector('[aria-label="List"]')!.addEventListener("focus", () => {
        log.push(`focus:${scaffold.getSize()}:${scaffold.getPane()}:${scaffold.getVisible().join("+")}`);
      }, { once: true });
    });
    await ordered.resize(700);
    assert.deepEqual(await ordered.log(), ["focus:medium:list:list", "sizechange:medium", "panechange:list:list"],
      "the new state is visible at focus, then the size and pane events arrive");
    await ordered.page.close();
    checked++;
  }

  // Changing sides changes screen order alone. A fit change later reports
  // membership and keeps the side's screen order in the payload.
  {
    const side = await open({ frame: 900, layout: "supporting-pane" });
    await side.page.evaluate(() => {
      (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setSupportingPosition("leading");
    });
    await side.settle();
    assert.deepEqual(await side.log(), []);
    assert.deepEqual((await side.read()).visible, ["supporting", "main"]);
    await side.page.evaluate(() => {
      const region = document.createElement("div");
      region.style.width = "160px";
      (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setRegion("leading", region);
    });
    await side.settle();
    assert.deepEqual(await side.log(), ["panechange:main:main"]);
    await side.page.evaluate(() => {
      (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setRegion("leading", null);
    });
    await side.settle();
    assert.deepEqual(await side.log(), ["panechange:main:supporting+main"]);
    await side.page.close();
    checked++;
  }

  // Override the stylesheet's layout and its sentinel at a fixed width.
  // A pixel threshold calculated in script would miss both fit reports.
  {
    const css = await open({ frame: 900 });
    const sheet = await css.page.addStyleTag({ content: `
      .mtrl-scaffold__state { --mtrl-scaffold-fit: 0 !important; }
      .mtrl-scaffold__pane--detail { display: none !important; }
    ` });
    await css.settle();
    assert.deepEqual((await css.read()).visible, ["list"]);
    assert.deepEqual(await css.log(), ["panechange:list:list"], "fit follows the stylesheet at the same frame width");
    await sheet.evaluate(node => { node.parentNode?.removeChild(node); });
    await css.settle();
    assert.deepEqual(await css.log(), ["panechange:list:list+detail"]);
    await css.page.close();
    checked++;
  }

  // An accepted request can expose the narrowed layout before the observer
  // sees it. Record how the engine handles a restore in that same task.
  {
    const sameTask = await open({ frame: 900 });
    const accepted = await sameTask.page.evaluate(() => {
      const { scaffold } = window as unknown as { scaffold: Scaffold.ScaffoldComponent };
      const wrapper = document.getElementById("wrap") as HTMLElement;
      scaffold.on("panechange", ({ visible }) => {
        if (visible.length === 1) wrapper.style.width = "900px";
      });
      wrapper.style.width = "700px";
      return scaffold.show("detail");
    });
    await sameTask.settle();
    const { size, visible } = await sameTask.read();
    const events = await sameTask.log();
    assert.equal(accepted, true);
    assert.equal(events[0], "panechange:detail:detail");
    assert.deepEqual({ size, visible }, { size: "expanded", visible: ["list", "detail"] });
    console.log(`scaffold same-task restore (${requested}): ${JSON.stringify({ events, visible })}`);
    await sameTask.page.close();
    checked++;
  }

  // The 320px warning reads the layout width, not the rendered rectangle: a
  // transform on an ancestor changes the rectangle and not the layout.
  {
    const told = (warnings: string[]): string[] => warnings.filter((text) => /Scaffold/.test(text) && /320px/.test(text));
    const scaled = await open({ frame: 600, leading: 233, development: true, transform: 2 });
    assert.equal((await scaled.read()).size, "medium", "the transformed case is at 600px, medium");
    assert.equal(told(scaled.warnings).length, 1, "a 319px pane area under scale(2) warns");
    assert.match(told(scaled.warnings)[0]!, /319px/, "the warning names the layout width, not the 638px rectangle");
    await scaled.page.close();
    const shrunk = await open({ frame: 600, leading: 231, development: true, transform: 0.5 });
    assert.deepEqual(told(shrunk.warnings), [], "a 321px pane area under scale(.5) stays quiet");
    await shrunk.page.close();
    checked += 3;
  }

  // An instance laid out, then hidden, resized and shown, reports its change: only an
  // instance that has never been laid out is silent at its first layout.
  {
    const reveal = await open({ frame: 900 });
    assert.deepEqual((await reveal.read()).visible, ["list", "detail"], "900px shows both panes before hiding");
    await reveal.page.evaluate(() => { (document.getElementById("wrap") as HTMLElement).style.display = "none"; });
    await reveal.settle();
    await reveal.page.evaluate(() => { (document.getElementById("wrap") as HTMLElement).style.width = "700px"; });
    await reveal.settle();
    await reveal.page.evaluate(() => { (document.getElementById("wrap") as HTMLElement).style.display = ""; });
    await reveal.settle();
    assert.deepEqual(await reveal.log(), ["sizechange:medium", "panechange:list:list"], "laid out, hidden, resized and shown: the class, then the panes");
    assert.deepEqual((await reveal.read()).visible, ["list"], "and the list is the pane on screen");
    await reveal.page.close();
    checked += 1;
  }

  // What the trim must not have changed, on a mounted scaffold in a plain page (no
  // development mode): a value that is not a name is refused without throwing, and the
  // size is one of the five words whatever the property it is read from holds.
  {
    const plain = await open({ frame: 900, layout: "supporting-pane" });
    const refused = await plain.page.evaluate(() => {
      const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
      const odd = Symbol("unknown") as never;
      const tried: string[] = [];
      for (const [name, call] of [["show", () => scaffold.show(odd)], ["setPane", () => scaffold.setPane(odd)], ["setSupportingPosition", () => scaffold.setSupportingPosition(odd)]] as const) {
        try {
          const result = call();
          tried.push(`${name}:${result === false ? "false" : result === scaffold ? "itself" : "other"}`);
        } catch (error) {
          tried.push(`${name}:threw ${(error as Error).name}`);
        }
      }
      return { tried, pane: scaffold.getPane(), visible: scaffold.getVisible() };
    });
    assert.deepEqual(refused, { tried: ["show:false", "setPane:itself", "setSupportingPosition:itself"], pane: "main", visible: ["main", "supporting"] }, "a Symbol is refused by show, setPane and setSupportingPosition, and nothing throws or changes");
    assert.equal((await plain.read()).size, "expanded", "the size before the property is spoiled");
    await plain.page.evaluate(() => { (document.querySelector(".mtrl-scaffold__state") as HTMLElement).style.setProperty("--mtrl-scaffold-size", "oops"); });
    assert.equal((await plain.read()).size, "compact", "a word that is not a size is answered as compact");
    await plain.page.close();
    checked += 3;
  }

  // A factory created with no container and mounted later: its first layout reports
  // nothing, as a factory created in its container does; what follows is reported.
  {
    const page = await browser.newPage({ viewport: { width: 1800, height: 700 } });
    await page.setContent(`<!doctype html><html><head><style>${css}</style><style>body{margin:0}#wrap{height:300px;width:900px}</style></head><body><div id="wrap"></div></body></html>`);
    await page.addScriptTag({ content: js });
    const late = await page.evaluate(async () => {
      const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
      const frames = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      const scaffold = createScaffold({ panes: { list: document.createElement("div"), detail: document.createElement("div") } });
      const log: string[] = [];
      scaffold.on("sizechange", ({ size }) => log.push(`sizechange:${size}`));
      scaffold.on("panechange", ({ pane, visible }) => log.push(`panechange:${pane}:${visible.join("+")}`));
      // Long enough for an observer on a detached node to deliver.
      await frames();
      await frames();
      const wrap = document.getElementById("wrap") as HTMLElement;
      wrap.append(scaffold.element);
      await frames();
      const mounted = { log: log.splice(0), size: scaffold.getSize(), visible: scaffold.getVisible() };
      wrap.style.width = "700px";
      await frames();
      return { mounted, after: log.splice(0) };
    });
    assert.deepEqual(late.mounted, { log: [], size: "expanded", visible: ["list", "detail"] }, "mounted later: the first layout reports nothing");
    assert.deepEqual(late.after, ["sizechange:medium", "panechange:list:list"], "mounted later: the next change of width is reported");
    await page.close();
    checked += 2;
  }

  // The factory in a shadow root the app owns: focus is in the list, the detail is requested
  // with one pane, and focus ends on the detail's container. In an open root, in a closed
  // one (which the document cannot see into), and with the pane's content slotted from
  // outside the root (focus is then in no node of that root).
  for (const mode of ["open", "closed", "open, the content slotted from outside"] as const) {
    const page = await browser.newPage({ viewport: { width: 1800, height: 700 } });
    await page.setContent(`<!doctype html><html><head><style>body{margin:0}</style></head><body><input id="outside"><div id="host"></div></body></html>`);
    await page.addScriptTag({ content: js });
    const result = await page.evaluate(async ({ mode, css }: { mode: string; css: string }) => {
      const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
      const frames = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      const host = document.getElementById("host") as HTMLElement;
      const shadow = host.attachShadow({ mode: mode === "closed" ? "closed" : "open" });
      const style = document.createElement("style");
      style.textContent = css;
      const wrap = document.createElement("div");
      wrap.style.cssText = "width:500px;height:300px";
      shadow.append(style, wrap);
      const field = document.createElement("input");
      const list = document.createElement("div");
      if (mode.includes("slotted")) {
        const slot = document.createElement("slot");
        slot.name = "list";
        list.append(slot);
        field.slot = "list";
        host.append(field);
      } else {
        list.append(field);
      }
      const detail = document.createElement("div");
      detail.textContent = "Detail";
      const scaffold = createScaffold({ panes: { list, detail }, container: wrap });
      await frames();
      field.focus();
      const before = (mode.includes("slotted") ? document.activeElement : shadow.activeElement) === field;
      const accepted = scaffold.show("detail");
      await frames();
      const active = shadow.activeElement;
      return { before, accepted, on: active?.getAttribute("aria-label") ?? null, cell: !!active?.classList.contains("mtrl-scaffold__pane--detail"), visible: scaffold.getVisible() };
    }, { mode, css });
    assert.deepEqual(result, { before: true, accepted: true, on: "Detail", cell: true, visible: ["detail"] }, `in an app's shadow root (${mode}): focus goes from the hidden list to the detail`);
    await page.close();
    checked += 1;
  }

  // A scaffold inside a pane of another. The inner one answers to its own state and its own
  // width: its class query resolves against its own frame (the nearest container), never
  // the outer one, and nothing the outer one selects or sets reaches its parts.
  {
    type Outer = { frame: number; layout?: string; pane?: string; supportingPosition?: string; moved?: boolean };
    type Inner = { width: number; layout?: string; pane?: string; leading?: number };
    type Nested = { size: string; visible: string[]; widths: Record<string, number | null>; order: string[]; leading: boolean; running: number; outer: string[] };
    const nested = async (outer: Outer, inner: Inner): Promise<Nested> => {
      const page = await browser.newPage({ viewport: { width: 1800, height: 700 } });
      await page.setContent(`<!doctype html><html><head><style>${css}</style><style>body{margin:0}#wrap{height:300px}</style></head><body><div id="wrap" style="width:${outer.frame}px"></div></body></html>`);
      await page.addScriptTag({ content: js });
      const result = await page.evaluate(async ({ outer, inner }: { outer: Outer; inner: Inner }) => {
        const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
        const frames = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
        const box = (id: string, width?: number): HTMLElement => {
          const node = document.createElement("div");
          node.id = id;
          node.style.cssText = `${width ? `width:${width}px;` : ""}height:100%`;
          return node;
        };
        const panesOf = (layout: string, prefix: string): Record<string, HTMLElement> =>
          Object.fromEntries((layout === "supporting-pane" ? ["main", "supporting"] : layout === "feed" ? ["feed"] : ["list", "detail"]).map((name) => [name, box(`${prefix}-${name}`)]));
        const outerLayout = outer.layout ?? "list-detail";
        const outerPanes = panesOf(outerLayout, "outer");
        const first = createScaffold({
          layout: outerLayout as Scaffold.ScaffoldLayout,
          panes: outerPanes,
          ...(outer.pane ? { pane: outer.pane as Scaffold.ScaffoldPane } : {}),
          ...(outer.supportingPosition ? { supportingPosition: outer.supportingPosition as "leading" | "trailing" } : {}),
          container: document.getElementById("wrap") as HTMLElement,
        });
        if (outer.moved) {
          // A change and back: the outer one is marked as moved from here on.
          const names = first.getVisible().length === 1 ? Object.keys(outerPanes) : [];
          first.setPane((names[1] ?? outer.pane ?? "detail") as Scaffold.ScaffoldPane);
          first.setPane((outer.pane ?? names[0] ?? "list") as Scaffold.ScaffoldPane);
          await frames();
          await Promise.all(document.getAnimations().map((animation) => animation.finished));
        }
        // The inner one stands in the outer pane that is selected, in a box of its own width.
        const host = box("inner-frame", inner.width);
        (outerPanes[first.getPane()] as HTMLElement).append(host);
        const innerLayout = inner.layout ?? "list-detail";
        const innerPanes = panesOf(innerLayout, "inner");
        const second = createScaffold({
          layout: innerLayout as Scaffold.ScaffoldLayout,
          panes: innerPanes,
          ...(inner.pane ? { pane: inner.pane as Scaffold.ScaffoldPane } : {}),
          ...(inner.leading ? { leading: box("inner-leading", inner.leading) } : {}),
          container: host,
        });
        const cells = [...second.element.querySelectorAll<HTMLElement>(":scope > .mtrl-scaffold__area .mtrl-scaffold__pane")];
        const running = cells.reduce((count, cell) => count + cell.getAnimations().length, 0);
        await frames();
        const rendered = (node: HTMLElement | null): boolean => !!node && node.getClientRects().length > 0;
        return {
          size: second.getSize(),
          visible: second.getVisible(),
          widths: Object.fromEntries(Object.entries(innerPanes).map(([name, node]) => [name, rendered(node) ? Math.round(node.getBoundingClientRect().width) : null])),
          order: Object.entries(innerPanes).filter(([, node]) => rendered(node)).sort(([, a], [, b]) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map(([name]) => name),
          leading: rendered(document.getElementById("inner-leading")),
          running,
          outer: first.getVisible(),
        };
      }, { outer, inner });
      await page.close();
      return result;
    };

    // The outer one shows its detail; the inner one, compact, has its list selected.
    const selected = await nested({ frame: 1300, pane: "detail" }, { width: 500, leading: 80 });
    assert.deepEqual([selected.outer, selected.size, selected.visible, selected.widths], [["list", "detail"], "compact", ["list"], { list: 468, detail: null }], "nested: the outer selected pane does not select the inner one's");
    assert.equal(selected.leading, false, "nested: the inner class is its own frame's, so its side region is not rendered at 500px inside a 1300px frame");
    // The inner frame's own class, at each side of 600px, inside a large outer frame.
    assert.equal((await nested({ frame: 1300, pane: "detail" }, { width: 700, leading: 80 })).size, "medium", "nested: 700px inside 1300px is medium");
    assert.equal((await nested({ frame: 1300, pane: "detail" }, { width: 700, leading: 80 })).leading, true, "nested: and its side region is rendered from 600px");
    // The outer one has its supporting pane at the trailing side; the inner list-detail keeps its fixed pane first.
    const sides = await nested({ frame: 1300, layout: "supporting-pane", supportingPosition: "trailing" }, { width: 900 });
    assert.deepEqual([sides.order, sides.widths.list], [["list", "detail"], 360], "nested: the outer side does not turn the inner columns round");
    // The outer one is not a feed; the inner one is, and stays one pane across its frame.
    const feed = await nested({ frame: 1300, pane: "detail" }, { width: 900, layout: "feed" });
    assert.deepEqual([feed.visible, feed.widths.feed], [["feed"], 852], "nested: a feed inside a list-detail is one pane across its frame");
    // The outer class wants two panes; the inner one is medium, with room for them, and shows one.
    for (const [frame, width] of [[1000, 800], [1300, 808]] as const) {
      const medium = await nested({ frame, pane: "detail" }, { width });
      assert.deepEqual([medium.size, medium.visible], ["medium", ["list"]], `nested: a ${width}px medium frame inside a ${frame}px one shows one pane`);
    }
    // The outer one has moved; an inner one created after that does not slide in.
    assert.equal((await nested({ frame: 700, moved: true }, { width: 400 })).running, 0, "nested: nothing moves when a scaffold is created inside one that has moved");
    // The review's setup: a 900px outer scaffold with its detail selected and a compact inner
    // one in that pane. What each says it shows and what it renders, with the two selections
    // different, then each changed on its own: the other one's does not follow.
    {
      const page = await browser.newPage({ viewport: { width: 1800, height: 700 } });
      await page.setContent(`<!doctype html><html><head><style>${css}</style><style>body{margin:0}#wrap{height:300px;width:900px}</style></head><body><div id="wrap"></div></body></html>`);
      await page.addScriptTag({ content: js });
      const steps = await page.evaluate(async () => {
        const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
        const frames = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
        const box = (width?: number): HTMLElement => {
          const node = document.createElement("div");
          node.style.cssText = `${width ? `width:${width}px;` : ""}height:100%`;
          return node;
        };
        const outerPanes = { list: box(), detail: box() };
        const innerPanes = { list: box(), detail: box() };
        const outer = createScaffold({ panes: outerPanes, pane: "detail", container: document.getElementById("wrap") as HTMLElement });
        const host = box(400);
        outerPanes.detail.append(host);
        const inner = createScaffold({ panes: innerPanes, container: host });
        const rendered = (panes: Record<string, HTMLElement>): string =>
          Object.entries(panes).filter(([, node]) => node.getClientRects().length > 0).map(([name]) => name).join("+");
        const read = (): Record<string, string[]> => ({
          outer: [outer.getPane(), outer.getVisible().join("+")],
          inner: [inner.getPane(), inner.getVisible().join("+"), rendered(innerPanes)],
        });
        await frames();
        const steps = [read()];
        inner.setPane("detail");
        await frames();
        steps.push(read());
        outer.setPane("list");
        await frames();
        steps.push(read());
        inner.setPane("list");
        await frames();
        steps.push(read());
        return steps;
      });
      assert.deepEqual(steps, [
        { outer: ["detail", "list+detail"], inner: ["list", "list", "list"] },
        { outer: ["detail", "list+detail"], inner: ["detail", "detail", "detail"] },
        { outer: ["list", "list+detail"], inner: ["detail", "detail", "detail"] },
        { outer: ["list", "list+detail"], inner: ["list", "list", "list"] },
      ], "nested: each scaffold's selection is its own, said and rendered");
      await page.close();
    }
    checked += 10;
  }

  // The same change of side where the browser has no moveBefore: the method is masked on
  // the grid, so every engine takes the insertBefore path. The cell that holds focus is not
  // the one moved, so focus stays; the moved pane's scroll is written back.
  for (const held of ["detail", "list"] as const) {
    const { page, settle } = await open({ frame: 900, layout: "supporting-pane" });
    const moved = held === "detail" ? "main" : "supporting";
    const result = await page.evaluate(async ({ held, moved }: { held: string; moved: string }) => {
      const frames = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      const cell = (name: string): HTMLElement => document.querySelector(`.mtrl-scaffold__pane--${name}`) as HTMLElement;
      const grid = document.querySelector(".mtrl-scaffold__grid") as HTMLElement;
      Object.defineProperty(grid, "moveBefore", { value: undefined, configurable: true });
      (document.getElementById(`${held}-in`) as HTMLElement).focus();
      cell(moved).scrollTop = 300;
      await frames();
      const before = Math.round(cell(moved).scrollTop);
      (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setSupportingPosition("leading");
      const atOnce = Math.round(cell(moved).scrollTop);
      await frames();
      return {
        masked: typeof (grid as unknown as { moveBefore?: unknown }).moveBefore,
        before, atOnce, after: Math.round(cell(moved).scrollTop),
        active: document.activeElement?.id ?? null,
        first: cell("supporting").getBoundingClientRect().left < cell("main").getBoundingClientRect().left ? "supporting" : "main",
      };
    }, { held, moved });
    await settle();
    assert.deepEqual(result, { masked: "undefined", before: 300, atOnce: 300, after: 300, active: `${held}-in`, first: "supporting" }, `without moveBefore, focus in ${held}: focus and the moved pane's scroll stay`);
    await page.close();
    checked += 1;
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

    // Where the slide starts, as a signed percentage of the pane's width.
    const start = (page: import("playwright").Page, pane: string): Promise<number> => page.evaluate((pane: string) => {
      const [transition] = (document.querySelector(`.mtrl-scaffold__pane--${pane}`) as HTMLElement).getAnimations();
      const first = (transition?.effect as KeyframeEffect | undefined)?.getKeyframes()[0];
      return parseFloat(String(first?.translate ?? "NaN"));
    }, pane);

    // Right to left, the trailing side is the left: the pane starts there.
    const mirrored = await open({ frame: 700 });
    await mirrored.page.evaluate(() => { (document.getElementById("wrap") as HTMLElement).dir = "rtl"; });
    await mirrored.settle();
    await show(mirrored.page, "detail");
    assert.deepEqual(await running(mirrored.page, "detail"), ["translate"], "right to left, the entering pane slides in too");
    assert.equal(await start(mirrored.page, "detail"), -100, "right to left, it starts one width to the left");
    await mirrored.page.close();
    checked += 3;

    const narrow = await open({ frame: 700 });
    assert.deepEqual(await running(narrow.page, "list"), [], "nothing moves at creation");
    await show(narrow.page, "detail");
    assert.deepEqual(await running(narrow.page, "detail"), ["translate"], "the entering pane slides in after a request");
    assert.equal(await start(narrow.page, "detail"), 100, "left to right, it starts one width to the right");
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
