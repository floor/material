// The scaffold's layout, in a real browser.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import * as sass from "sass";
import type * as Scaffold from "../src/components/scaffold";
import { engines, test, type Page } from "./fixtures";

const root = resolve(".");
// removed: assert(requested in engines, `Unknown engine: ${requested}`);

type Setup = {
  frame: number;
  leading?: number;
  trailing?: number;
  pane?: string;
  layout?: string;
  supportingPosition?: string;
  development?: boolean;
  transform?: number;
  zoom?: number;
  twoPaneMinWidth?: number;
  fixedPaneWidth?: number;
  zeroMargins?: boolean;
};
type Reading = { size: string; list: number | null; detail: number | null; leading: number | null; visible: string[]; overflow: number };

let css = "";
let js = "";

engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  css = sass.compileString('@use "components/scaffold";', {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;
  const build = await Bun.build({
    entrypoints: ["scaffold-check-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "scaffold-check",
        setup(plugin) {
          plugin.onResolve({ filter: /^scaffold-check-entry\.ts$/ }, () => ({ path: resolve(root, "scaffold-check-entry.ts") }));
          plugin.onLoad({ filter: /scaffold-check-entry\.ts$/ }, () => ({
            contents: `import { createScaffold, defineLayout } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/index.ts"))};\nObject.assign(window, { createScaffold, defineLayout });\n`,
            loader: "ts",
          }));
        },
      },
    ],
  });
  assert(build.success, String(build.logs));
  js = await build.outputs[0]!.text();
});

test("scaffold layout", async ({ launchBrowser, browserName: requested }) => {
  const browser = await launchBrowser();
  let checked = 0;
  try {
    // A fresh page per case: a layout that is right only after a resize must not pass a cold load.
    const open = async (setup: Setup, context: Record<string, unknown> = {}) => {
      const page = await browser.newPage({ viewport: { width: 1800, height: 700 }, ...context });
      await page.setContent(
        `<!doctype html><html><head><style>${css}</style><style>body{margin:0}#wrap{margin:20px 0 0 40px;height:300px;zoom:${setup.zoom ?? 1}}${setup.transform ? `#wrap{transform:scale(${setup.transform})}` : ""}</style></head><body><input id="outside"><div id="wrap" style="width:${setup.frame}px"></div></body></html>`,
      );
      const warnings: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "warning") warnings.push(message.text());
      });
      if (setup.development) await page.evaluate(() => {
        (window as unknown as { process: unknown }).process = { env: { NODE_ENV: "development" } };
      });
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
        const panes =
          layout === "supporting-pane"
            ? { main: pane("list"), supporting: pane("detail") }
            : layout === "single-pane"
              ? { main: pane("list") }
              : layout === "feed"
                ? { feed: pane("list") }
                : { list: pane("list"), detail: pane("detail") };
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
      const read = (): Promise<Reading> =>
        page.evaluate(() => {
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
            overflow: Math.round(
              Math.max(wrap.scrollWidth - wrap.clientWidth, scaffold.element.scrollWidth - scaffold.element.clientWidth),
            ),
          };
        });
      const settle = (): Promise<void> =>
        page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const resize = async (width: number): Promise<void> => {
        await page.evaluate((width: number) => {
          (document.getElementById("wrap") as HTMLElement).style.width = `${width}px`;
        }, width);
        await settle();
      };
      const log = (): Promise<string[]> => page.evaluate(() => (window as unknown as { log: string[] }).log.splice(0));
      await settle();
      return { page, read, resize, settle, log, warnings };
    };

    const expectPanes = async (
      name: string,
      setup: Setup,
      expected: { size: string; list: number | null; detail: number | null },
    ): Promise<void> => {
      const { page, read } = await open(setup);
      const reading = await read();
      assert.deepEqual({ size: reading.size, list: reading.list, detail: reading.detail }, expected, name);
      assert.equal(reading.overflow, 0, `${name}: no overflow`);
      checked += 1;
      await page.close();
    };

    // A custom sheet needs a connected root before selection. Invalid widths need no sheet.
    {
      const { page, settle } = await open({ frame: 900 });
      for (const custom of [true, false]) {
        const trace = await page.evaluate((custom) => {
          const { createScaffold, defineLayout } = window as unknown as typeof Scaffold;
          const holder = document.createElement("div");
          holder.style.cssText = "width:900px;height:300px";
          document.body.append(holder);
          const connections: (string | null)[][] = [];
          const name = custom ? "trace-custom" : "trace-invalid";
          customElements.define(name, class extends HTMLElement {
            connectedCallback() {
              const root = this.closest(".mtrl-scaffold")!;
              connections.push(["data-layout", "data-pane", "data-scaffold-selected"].map(key => root.getAttribute(key)));
            }
          });
          const top = document.createElement("header");
          top.style.height = "32px";
          const scaffold = createScaffold({
            container: holder, top, measureRulers: true,
            panes: { list: document.createElement(name), detail: document.createElement("div") },
            ...(custom ? { layout: defineLayout({ panes: [{ name: "list", width: 240 }, { name: "detail", width: "flex" }] }) }
              : { twoPaneMinWidth: 0, fixedPaneWidth: -1 }),
          });
          Object.assign(window, { traceFrame: scaffold });
          return { connections, selected: scaffold.getPane(), ordinal: scaffold.element.getAttribute("data-scaffold-selected") };
        }, custom);
        assert.deepEqual(trace, {
          connections: [custom ? [null, null, null] : ["list-detail", "list", null]],
          selected: "list", ordinal: custom ? "0" : null,
        });
        const ruler = () => page.evaluate(() => (window as unknown as { traceFrame: Scaffold.ScaffoldComponent }).traceFrame.getRulers().barTop);
        await settle();
        assert.equal(await ruler(), 32);
        await page.evaluate(() => {
          const frame = (window as unknown as { traceFrame: Scaffold.ScaffoldComponent }).traceFrame;
          const next = document.createElement("header");
          next.style.height = "48px";
          frame.setRegion("top", next);
        });
        await settle();
        assert.equal(await ruler(), 48);
        await page.evaluate(() => {
          const frame = (window as unknown as { traceFrame: Scaffold.ScaffoldComponent }).traceFrame;
          frame.setRegion("top", null);
        });
        assert.equal(await ruler(), 0);
        await page.evaluate(() => (window as unknown as { traceFrame: Scaffold.ScaffoldComponent }).traceFrame.destroy());
        checked++;
      }
      await page.close();
    }

    // Container events and initial setup
    {
      const { page, settle } = await open({ frame: 560 });
      const readings = [];
      for (const configured of [false, true]) {
        for (const [from, to, initial, events] of [
          [360, 900, ["detail"], ["sizechange:expanded", "panechange:detail:list+detail"]],
          [900, 1300, ["list", "detail"], ["sizechange:large"]],
          [1300, 360, ["list", "detail"], ["sizechange:compact", "panechange:detail:detail"]],
        ] as const) {
          const before = await page.evaluate(
            ({ from, configured }) => {
              const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
              const holder = document.createElement("div");
              holder.style.cssText = `width:${from}px;height:300px`;
              document.body.append(holder);
              const trace: string[] = [];
              const name = `trace-pane-${from}-${Number(configured)}`;
              customElements.define(
                name,
                class extends HTMLElement {
                  connectedCallback() {
                    const scaffold = this.closest(".mtrl-scaffold")!;
                    trace.push(`connected:${scaffold.getAttribute("data-layout")}:${scaffold.getAttribute("data-pane")}`);
                  }
                },
              );
              const scaffold = createScaffold({
                container: holder,
                panes: { list: document.createElement(name), detail: document.createElement("div") },
                ...(configured ? { twoPaneMinWidth: 560, fixedPaneWidth: 216 } : {}),
              });
              scaffold.on("panerequest", ({ pane, from }) => trace.push(`panerequest:${from}:${pane}`));
              scaffold.on("sizechange", ({ size }) => trace.push(`sizechange:${size}`));
              scaffold.on("panechange", ({ pane, visible }) => trace.push(`panechange:${pane}:${visible.join("+")}`));
              Object.assign(window, { containerTrace: { holder, scaffold, trace } });
              return trace.slice();
            },
            { from, configured },
          );
          assert.deepEqual(
            before,
            [configured ? "connected:null:null" : "connected:list-detail:list"],
            "container connects at the expected construction step",
          );
          await settle();
          const sync = await page.evaluate((to) => {
            const { holder, scaffold, trace } = (window as unknown as {
              containerTrace: { holder: HTMLElement; scaffold: Scaffold.ScaffoldComponent; trace: string[] };
            }).containerTrace;
            const initial = trace.splice(0);
            scaffold.show("detail");
            const visible = scaffold.getVisible();
            holder.style.width = `${to}px`;
            return { initial, visible, events: trace.splice(0) };
          }, to);
          assert.deepEqual(sync, {
            initial: before,
            visible: initial,
            events: ["panerequest:list:detail", `panechange:detail:${initial.join("+")}`],
          });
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

    await expectPanes("599.5px", { frame: 599.5 }, { size: "compact", list: 567.5, detail: null });
    await expectPanes("600px", { frame: 600 }, { size: "medium", list: 552, detail: null });
    await expectPanes("839.5px", { frame: 839.5 }, { size: "medium", list: 791.5, detail: null });
    await expectPanes("840px", { frame: 840 }, { size: "expanded", list: 360, detail: 408 });
    await expectPanes("1199.5px", { frame: 1199.5 }, { size: "expanded", list: 360, detail: 767.5 });
    await expectPanes("1200px", { frame: 1200 }, { size: "large", list: 412, detail: 716 });
    await expectPanes("1599.5px", { frame: 1599.5 }, { size: "large", list: 412, detail: 1115.5 });
    await expectPanes("1600px", { frame: 1600 }, { size: "extra-large", list: 412, detail: 1116 });

    await expectPanes("700px, detail selected", { frame: 700, pane: "detail" }, { size: "medium", list: null, detail: 652 });
    await expectPanes("840px, detail selected", { frame: 840, pane: "detail" }, { size: "expanded", list: 360, detail: 408 });

    await expectPanes("840px, a 360px leading region", { frame: 840, leading: 360 }, { size: "expanded", list: 432, detail: null });
    await expectPanes("1200px, a 396px leading region", { frame: 1200, leading: 396 }, { size: "large", list: 412, detail: 320 });
    await expectPanes("1200px, a 400px leading region", { frame: 1200, leading: 400 }, { size: "large", list: 752, detail: null });
    await expectPanes("1200px, a 404px leading region", { frame: 1200, leading: 404 }, { size: "large", list: 748, detail: null });
    await expectPanes("1000px, a 248px leading region: the area is 704px", { frame: 1000, leading: 248 }, { size: "expanded", list: 360, detail: 320 });
    await expectPanes("1000px, a 252px leading region: the area is 700px, loaded", { frame: 1000, leading: 252 }, { size: "expanded", list: 700, detail: null });
    await expectPanes("1000px, a 256px leading region: the area is 696px, loaded", { frame: 1000, leading: 256 }, { size: "expanded", list: 696, detail: null });

    for (const leading of [252, 256]) {
      const { page, read, resize } = await open({ frame: 1300, leading });
      await resize(1000);
      const reading = await read();
      assert.deepEqual(
        { list: reading.list, detail: reading.detail },
        { list: 1000 - leading - 48, detail: null },
        `a ${leading}px leading region, resized to 1000px`,
      );
      checked += 1;
      await page.close();
    }

    {
      const { page, read } = await open({ frame: 500, leading: 360, trailing: 100 });
      const reading = await read();
      assert.deepEqual(
        { size: reading.size, list: reading.list, leading: reading.leading, overflow: reading.overflow },
        { size: "compact", list: 468, leading: null, overflow: 0 },
        "500px with side regions",
      );
      checked += 1;
      await page.close();
    }

    await expectPanes("supporting-pane, 900px", { frame: 900, layout: "supporting-pane" }, { size: "expanded", list: 468, detail: 360 });
    await expectPanes(
      "supporting-pane at the leading side, 900px",
      { frame: 900, layout: "supporting-pane", supportingPosition: "leading" },
      { size: "expanded", list: 468, detail: 360 },
    );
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
      assert.deepEqual(
        invalid.warnings.map((text) => text.includes("Scaffold") && text.includes("whole pixels")),
        [true],
        "both invalid factory options warn once",
      );
      await invalid.page.close();
      checked++;
    }

    // Consult geometry in the same task as an append or a move.
    {
      const { page } = await open({ frame: 560, zeroMargins: true });
      const results = await page.evaluate((baseCSS) => {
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
            layout: "supporting-pane",
            pane,
            twoPaneMinWidth: 560,
            fixedPaneWidth: 216,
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
          get() {
            sheetReads++;
            return descriptor.get!.call(shadow);
          },
          set(value) {
            sheetWrites++;
            descriptor.set!.call(shadow, value);
          },
        });
        steady.getVisible();
        steady.getSize();
        steady.show("supporting");
        steady.dismiss();
        Reflect.deleteProperty(shadow, "adoptedStyleSheets");
        steady.destroy();
        return {
          immediateLight,
          initialShadow,
          size,
          sheetAfterSize,
          immediateShadowMove,
          sheetsAfterMove,
          immediateMoveBack,
          show,
          showEvents,
          dismiss,
          dismissEvents,
          sheetReads,
          sheetWrites,
          afterDestroy: [document.adoptedStyleSheets.length, shadow.adoptedStyleSheets.length],
        };
      }, css);
      const both = ["main", "supporting"];
      assert.deepEqual(
        results,
        {
          immediateLight: both,
          initialShadow: both,
          size: "compact",
          sheetAfterSize: 2,
          immediateShadowMove: both,
          sheetsAfterMove: [0, 2],
          immediateMoveBack: both,
          show: true,
          showEvents: [both],
          dismiss: true,
          dismissEvents: [both],
          sheetReads: 0,
          sheetWrites: 0,
          afterDestroy: [0, 1],
        },
        "factory reads and pane requests see the attached width rules in the same task",
      );
      await page.close();
      checked++;
    }

    // Same-size move into a scope that already has the tuple
    {
      const { page } = await open({ frame: 560, zeroMargins: true });
      const trace = await page.evaluate(async (baseCSS) => {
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
        const make = (
          widths: Pick<Scaffold.ScaffoldConfig, "twoPaneMinWidth" | "fixedPaneWidth"> = {
            twoPaneMinWidth: 560,
            fixedPaneWidth: 216,
          },
        ) => {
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
        const nextPaint = (change: () => void) =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => {
              change();
              requestAnimationFrame(() => resolve());
            }),
          );
        const geometry = () => Array.from(mover.element.querySelectorAll(".mtrl-scaffold__pane"), (cell) => (cell as HTMLElement).clientWidth);
        const sheets = () => roots.map((root) => root.adoptedStyleSheets.length);

        const light = document.createElement("div");
        light.style.cssText = "width:560px;height:300px";
        document.body.append(light);
        await nextPaint(() => light.append(mover.element));
        const inserted = { geometry: geometry(), sheets: document.adoptedStyleSheets.length };
        await nextPaint(() => {
          first.append(mover.element);
          second.append(resident.element);
        });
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
          await nextPaint(() => {
            secondHost.style.width = "900px";
          });
          const widened = { visible: single.getVisible(), sheets: sheets() };
          single.destroy();
          await nextPaint(() => {
            secondHost.style.width = "560px";
          });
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
        return {
          inserted,
          initialized,
          moved,
          afterResident,
          removed,
          returned,
          afterDestroy,
          shared,
          afterNewer,
          afterBoth,
          onePaneMoves,
          initialVisibility,
          observers: active.size,
        };
      }, css);
      const { onePaneMoves, initialVisibility, ...lifetime } = trace;
      assert.deepEqual(
        onePaneMoves,
        Array.from({ length: 2 }, () => ({
          mounted: { size: [560, 300], visible: ["list"], sheets: [2, 1] },
          relocated: { size: [560, 300], visible: ["list"] },
          widened: { visible: ["list", "detail"], sheets: [1, 2] },
          events: [["list", "detail"]],
          released: [1, 1],
        })),
        "a same-size move keeps one pane, then widening shows two and transfers the sheet",
      );
      assert.deepEqual(
        initialVisibility,
        [
          { marked: true, beforeRead: true, synchronous: ["list"], painted: ["list"], events: [] },
          { marked: true, beforeRead: true, synchronous: ["list", "detail"], painted: ["list", "detail"], events: [] },
        ],
        "detached insertion suppresses the stock query and first paint is silent",
      );
      assert.deepEqual(
        lifetime,
        {
          inserted: { geometry: [216, 320], sheets: 1 },
          initialized: { geometry: [216, 320], sheets: 0 },
          moved: [216, 320],
          afterResident: [216, 320],
          removed: [1, 1],
          returned: [216, 320],
          afterDestroy: [1, 1],
          shared: [2, 1],
          afterNewer: [2, 1],
          afterBoth: [1, 1],
          observers: 0,
        },
        "an option sheet is in force at the first paint after insertion, relocation and reattachment",
      );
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
        const make = () =>
          createScaffold({
            twoPaneMinWidth: 560,
            fixedPaneWidth: 216,
            container: wrap,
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
      assert.deepEqual(
        await page.evaluate(() => {
          const { second, shadow } = (window as unknown as { movedWidths: { second: Scaffold.ScaffoldComponent; shadow: ShadowRoot } })
            .movedWidths;
          const moved = [document.adoptedStyleSheets.length, shadow.adoptedStyleSheets.length];
          second.destroy();
          return { moved, released: shadow.adoptedStyleSheets.length };
        }),
        { moved: [0, 2], released: 1 },
      );

      await page.evaluate(() => {
        const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
        const late = createScaffold({
          twoPaneMinWidth: 560,
          fixedPaneWidth: 216,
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
      assert.deepEqual(
        await page.evaluate(() => {
          const { late, movedWidths } = window as unknown as { late: Scaffold.ScaffoldComponent; movedWidths: { shadow: ShadowRoot } };
          const visible = late.getVisible();
          late.destroy();
          return [visible, movedWidths.shadow.adoptedStyleSheets.length];
        }),
        [["list", "detail"], 1],
        "a detached factory gets its closed shadow root's sheet on insertion",
      );
      checked++;
      await page.close();
    }

    // What the factory reports as the width changes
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

    // CSS zoom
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

    // The fit alone changes the panes on screen
    {
      const { page, resize, log } = await open({ frame: 1000, leading: 200 });
      assert.deepEqual(await log(), []);
      await page.evaluate(() => {
        (document.getElementById("leading") as HTMLElement).style.width = "300px";
      });
      await resize(1000);
      assert.deepEqual(await log(), ["panechange:list:list"], "a wider region at the same class: the panes only");
      checked += 1;
      await page.close();
    }

    // Focus handoff on narrow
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

    // Focus on request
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

    // Scroll retention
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

    // 320px development warning
    {
      const narrow = await open({ frame: 700, leading: 400, development: true });
      assert.equal((await narrow.read()).list, 252, "a 400px region at 700px leaves the pane 252px");
      assert.deepEqual(
        narrow.warnings.map((text) => /Scaffold/.test(text) && /320px/.test(text)),
        [true],
        "one warning that names the 320px",
      );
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

    // Boundary warnings
    {
      const told = (warnings: string[]): number => warnings.filter((text) => /Scaffold/.test(text) && /320px/.test(text)).length;
      for (const [leading, expected, what] of [
        [232, 0, "exactly 320px is supported"],
        [232.5, 1, "319.5px is not"],
        [552, 1, "a mounted pane area of 0px is not"],
      ] as const) {
        const edge = await open({ frame: 600, leading, development: true });
        assert.equal((await edge.read()).size, "medium", "the boundary cases are at 600px, medium");
        assert.equal(told(edge.warnings), expected, `at 600px with a ${leading}px region: ${what}`);
        await edge.page.close();
      }
      const late = await open({ frame: 600, leading: 231, development: true });
      assert.equal(told(late.warnings), 0, "a 231px region at 600px leaves 321px: nothing said");
      for (const width of [233, 235]) {
        await late.page.evaluate((width: number) => {
          (document.getElementById("leading") as HTMLElement).style.width = `${width}px`;
        }, width);
        await late.settle();
        assert.equal(told(late.warnings), 1, `the region made ${width}px wide in the same class: said once`);
      }
      await late.page.close();
      checked += 6;
    }

    // Supporting pane changes side at runtime
    for (const held of ["detail", "list", null] as const) {
      const { page, read, settle } = await open({ frame: 900, layout: "supporting-pane" });
      const cellOf = { list: "main", detail: "supporting" } as const;
      const state = (): Promise<{ first: string; main: number; supporting: number; active: string | null; same: boolean }> =>
        page.evaluate(() => {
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
        await page.evaluate((next) => {
          (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setSupportingPosition(next);
        }, next);
        return state();
      };
      if (held)
        await page.evaluate((id: string) => (document.getElementById(`${id}-in`) as HTMLElement).focus(), held);
      let free = (["main", "supporting"] as const).filter((name) => !held || cellOf[held] !== name);
      await scroll(free);
      const before = await state();
      assert.deepEqual(
        [before.first, ...free.map((name) => before[name])],
        ["main", ...free.map(() => 300)],
        `supporting side, focus in ${held}: the start`,
      );
      const atOnce = await side("leading");
      await settle();
      const after = await state();
      assert.equal(after.first, "supporting", `supporting side, focus in ${held}: the supporting pane is first on screen`);
      assert.deepEqual(
        free.flatMap((name) => [atOnce[name], after[name]]),
        free.flatMap(() => [300, 300]),
        `supporting side, focus in ${held}: a pane keeps its scroll, at once and after`,
      );
      assert.equal(after.active, held ? `${held}-in` : null, `supporting side, focus in ${held}: focus stays where it was`);
      assert.equal(after.same, true, `supporting side, focus in ${held}: the cells are the same nodes`);
      assert.deepEqual((await read()).visible, ["supporting", "main"], `supporting side, focus in ${held}: reported in the order on screen`);
      if (held === "detail") {
        await page.keyboard.press(requested === "webkit" ? "Alt+Tab" : "Tab");
        assert.equal((await state()).active, "list-in", "supporting side: the next Tab goes to the main pane");
        checked += 1;
        free = ["supporting"];
        await scroll(free);
      }
      const back = await side("trailing");
      await settle();
      const settled = await state();
      assert.deepEqual(
        [settled.first, settled.same, ...free.flatMap((name) => [back[name], settled[name]])],
        ["main", true, ...free.flatMap(() => [300, 300])],
        `supporting side, focus in ${held}: and back`,
      );
      await page.close();
      checked += 6;
    }

    // Exact event sequences
    {
      const call = (page: Page, what: string): Promise<void> =>
        page.evaluate((what: string) => {
          const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
          if (what === "write") scaffold.setPane("detail");
          if (what === "ask") scaffold.show("detail");
          if (what === "ask in a size listener")
            scaffold.on("sizechange", () => {
              scaffold.show("detail");
            });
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

      const reentrant = await open({ frame: 900 });
      await call(reentrant.page, "ask in a size listener");
      await reentrant.resize(700);
      assert.deepEqual(
        await reentrant.log(),
        ["sizechange:medium", "panechange:detail:detail", "panechange:list:list"],
        "the request reports once, then the width reports its captured pane",
      );
      assert.deepEqual((await reentrant.read()).visible, ["detail"], "and it is the pane shown");
      await reentrant.page.close();

      const sided = await open({ frame: 900, layout: "supporting-pane" });
      await sided.page.evaluate(() => {
        (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setSupportingPosition("leading");
      });
      await sided.settle();
      assert.deepEqual(await sided.log(), [], "a change of side reports nothing");
      await sided.resize(1300);
      assert.deepEqual(await sided.log(), ["sizechange:large"], "after a change of side, a wider frame reports its size and no change of panes");
      await sided.page.close();
      checked += 2;

      const plain = await open({ frame: 900 });
      await plain.resize(700);
      assert.deepEqual(await plain.log(), ["sizechange:medium", "panechange:list:list"], "control: the width's own change is still reported");
      await plain.page.close();
      checked += 8;
    }

    // Observation and silent writes
    {
      const fit = await open({ frame: 900, layout: "supporting-pane", leading: 80 });
      assert.deepEqual((await fit.read()).visible, ["main", "supporting"], "900px with an 80px region shows both panes");
      await fit.page.evaluate(() => {
        (document.getElementById("leading") as HTMLElement).style.width = "160px";
        (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setSupportingPosition("leading");
      });
      await fit.settle();
      assert.deepEqual(
        await fit.log(),
        ["panechange:main:main"],
        "the fit hides the supporting pane, and a side change in the same task does not swallow it",
      );
      assert.deepEqual((await fit.read()).visible, ["main"], "and main is the pane on screen");
      await fit.page.close();

      const silent = await open({ frame: 900, layout: "supporting-pane", leading: 80 });
      await silent.page.evaluate(() => {
        (document.getElementById("leading") as HTMLElement).style.width = "160px";
        (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setPane("supporting");
      });
      await silent.settle();
      assert.deepEqual(
        await silent.log(),
        ["panechange:supporting:supporting"],
        "a silent write after the fit changed: the width's change is reported with the pane written",
      );
      await silent.page.close();

      const listener = await open({ frame: 900, layout: "supporting-pane" });
      await listener.page.evaluate(() => {
        const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
        scaffold.on("sizechange", () => {
          scaffold.setSupportingPosition("leading");
        });
      });
      await listener.resize(700);
      assert.deepEqual(await listener.log(), ["sizechange:medium", "panechange:main:main"], "a side change from a size listener: the class, then the panes the width hid");
      await listener.page.close();

      const steady = await open({ frame: 700 });
      await steady.page.evaluate(() => {
        (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setPane("detail");
      });
      await steady.settle();
      assert.deepEqual(await steady.log(), [], "a silent write at a steady width reports nothing");
      await steady.resize(500);
      assert.deepEqual(await steady.log(), ["sizechange:compact"], "and the width after it reports its size, not the written pane");
      await steady.page.close();

      const between = await open({ frame: 700 });
      await between.resize(710);
      assert.deepEqual(await between.log(), [], "700 to 710px at one pane reports nothing");
      await between.page.evaluate(() => {
        (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setPane("detail");
      });
      await between.settle();
      assert.deepEqual(await between.log(), [], "the silent write after it reports nothing");
      await between.resize(500);
      assert.deepEqual(
        await between.log(),
        ["sizechange:compact"],
        "500px after it reports its size and no change of panes: detail was the pane shown all along",
      );
      await between.page.close();
      checked += 9;
    }

    // Listener writes
    {
      const listener = async (call: "setPane" | "show"): Promise<{ log: string[]; visible: string[] }> => {
        const run = await open({ frame: 900 });
        await run.page.evaluate((call: string) => {
          const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
          if (call === "setPane")
            scaffold.on("sizechange", () => {
              scaffold.setPane("detail");
            });
          else
            scaffold.on("sizechange", () => {
              scaffold.show("detail");
            });
        }, call);
        await run.resize(700);
        const result = { log: await run.log(), visible: (await run.read()).visible };
        await run.page.close();
        return result;
      };
      const silentSame = await (async () => {
        const run = await open({ frame: 700 });
        await run.page.evaluate(() => {
          const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
          scaffold.on("sizechange", () => {
            scaffold.setPane("detail");
          });
        });
        await run.resize(500);
        const result = { log: await run.log(), visible: (await run.read()).visible };
        await run.page.close();
        return result;
      })();
      assert.deepEqual(
        silentSame,
        { log: ["sizechange:compact"], visible: ["detail"] },
        "a silent write from a size listener, one pane throughout: the size, and no change of panes",
      );
      const shownSame = await (async () => {
        const run = await open({ frame: 700 });
        await run.page.evaluate(() => {
          const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
          scaffold.on("sizechange", () => {
            scaffold.show("detail");
          });
        });
        await run.resize(500);
        const result = { log: await run.log(), visible: (await run.read()).visible };
        await run.page.close();
        return result;
      })();
      assert.deepEqual(
        shownSame,
        { log: ["sizechange:compact", "panechange:detail:detail"], visible: ["detail"] },
        "an accepted request from a size listener, one pane throughout: its own report, once",
      );
      const silentFit = await listener("setPane");
      assert.deepEqual(
        silentFit,
        { log: ["sizechange:medium", "panechange:list:list"], visible: ["detail"] },
        "a silent write from a size listener leaves the captured width report intact",
      );
      const writeFirst = await open({ frame: 900 });
      await writeFirst.page.evaluate(() => {
        const wrap = document.getElementById("wrap") as HTMLElement;
        wrap.style.width = "700px";
        (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setPane("detail");
      });
      await writeFirst.settle();
      assert.deepEqual(
        { log: await writeFirst.log(), visible: (await writeFirst.read()).visible },
        { log: ["sizechange:medium", "panechange:detail:detail"], visible: ["detail"] },
        "a silent write in the resize's task as the fit hides a pane: the width's change, with the pane written",
      );
      await writeFirst.page.close();
      const sameFit = await open({ frame: 700 });
      await sameFit.page.evaluate(() => {
        (document.getElementById("wrap") as HTMLElement).style.width = "710px";
        (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.setPane("detail");
      });
      await sameFit.settle();
      assert.deepEqual(
        { log: await sameFit.log(), visible: (await sameFit.read()).visible },
        { log: [], visible: ["detail"] },
        "a silent write in the task of a resize that changes no pane: nothing, and the detail is shown",
      );
      await sameFit.page.close();
      checked += 5;
    }

    // Width report table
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
        ...calls.flatMap((call) => moments.map((moment) => ({ call, moment }))),
      ];
      const cases = transitions.flatMap((transition) =>
        (transition.from === transition.to ? [true] : [false, true]).flatMap((hidden) =>
          actions.map((action) => ({ ...transition, hidden, ...action })),
        ),
      );
      const run = await open({ frame: 700 }, { reducedMotion: "reduce" });
      const readings = await run.page.evaluate(async (cases) => {
        const w = window as unknown as {
          createScaffold: typeof Scaffold.createScaffold;
          scaffold: Scaffold.ScaffoldComponent;
        };
        const wrapper = document.getElementById("wrap") as HTMLElement;
        const settle = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
        w.scaffold.destroy();
        const results = [];
        for (const item of cases) {
          wrapper.style.display = "";
          wrapper.style.width = `${item.from}px`;
          const scaffold = w.createScaffold({
            layout: "supporting-pane",
            panes: { main: document.createElement("div"), supporting: document.createElement("div") },
            container: wrapper,
          });
          const log: string[] = [];
          const call = () => {
            if (item.call === "setSupportingPosition") scaffold.setSupportingPosition("leading");
            if (item.call === "setPane") scaffold.setPane("supporting");
            if (item.call === "show") scaffold.show("supporting");
          };
          let calledFromPane = false;
          scaffold.on("sizechange", ({ size }) => {
            log.push(`sizechange:${size}`);
            if (item.moment === "sizechange") call();
          });
          scaffold.on("panechange", ({ pane, visible }) => {
            log.push(`panechange:${pane}:${visible.join("+")}`);
            if (item.moment === "panechange" && !calledFromPane) {
              calledFromPane = true;
              call();
            }
          });
          await settle();
          if (item.hidden) {
            wrapper.style.display = "none";
            await settle();
          }
          if (item.moment === "before") call();
          wrapper.style.width = `${item.to}px`;
          if (item.hidden) await settle();
          const whileHidden = item.hidden ? [...log] : [];
          wrapper.style.display = "";
          await settle();
          if (item.moment === "after") {
            call();
            await settle();
          }
          results.push({ log, whileHidden, selected: scaffold.getPane(), visible: scaffold.getVisible() });
          scaffold.destroy();
        }
        return results;
      }, cases);
      await run.page.close();

      const outcomes = cases.map((item, index) => {
        let selected = "main";
        let ordered = ["main", "supporting"];
        const log: string[] = [];
        const shown = (two: boolean) => (two ? ordered : [selected]);
        const report = (visible: string[]) => log.push(`panechange:${selected}:${visible.join("+")}`);
        const call = (visible: () => string[]) => {
          if (item.call === "setSupportingPosition") ordered = ["supporting", "main"];
          if (item.call === "setPane" || item.call === "show") selected = "supporting";
          if (item.call === "show") report(visible());
        };
        if (item.moment === "before") call(() => (item.hidden ? [] : shown(item.fromTwo)));
        const whileHidden = item.hidden ? [...log] : [];
        const sizeChanged = item.fromSize !== item.toSize;
        const fitChanged = item.fromTwo !== item.toTwo;
        const callInSize = sizeChanged && item.moment === "sizechange";
        const widthReport = fitChanged ? `panechange:${selected}:${shown(item.toTwo).join("+")}` : null;
        if (sizeChanged) log.push(`sizechange:${item.toSize}`);
        if (callInSize) call(() => shown(item.toTwo));
        if (widthReport) {
          log.push(widthReport);
          if (item.moment === "panechange") call(() => shown(item.toTwo));
        }
        if (item.moment === "after") call(() => shown(item.toTwo));
        return {
          name: `${item.hidden ? "revealed" : "shown"} ${item.from} → ${item.to}, ${item.call} ${item.moment}`,
          actual: readings[index],
          expected: { log, whileHidden, selected, visible: shown(item.toTwo) },
        };
      });

      const cycle = ["sizechange:medium", "panechange:list:list", "sizechange:expanded", "panechange:list:list+detail"];
      const callbacks = [
        { name: "restore from a width panechange", frame: 900, width: 700, trigger: "panechange", expected: cycle },
        { name: "restore from focus handoff", frame: 900, width: 700, trigger: "focus", expected: ["focus:list", ...cycle] },
        {
          name: "select from focus handoff",
          frame: 900,
          width: 700,
          trigger: "focus write",
          expected: ["focus:list", "sizechange:medium", "panechange:list:list"],
        },
        {
          name: "restore and request from sizechange",
          frame: 900,
          width: 700,
          trigger: "size show",
          expected: ["sizechange:medium", "panechange:detail:list+detail", "panechange:list:list", "sizechange:expanded", "panechange:detail:list+detail"],
        },
        {
          name: "widen from a class-only sizechange",
          frame: 700,
          width: 500,
          trigger: "sizechange",
          expected: ["sizechange:compact", "sizechange:expanded", "panechange:list:list+detail"],
        },
        { name: "hide from sizechange and reveal there", frame: 900, width: 700, trigger: "hide", expected: ["sizechange:medium", "panechange:list:list", "reveal"] },
        { name: "hide and reveal between observer deliveries", frame: 900, width: 700, trigger: "brief hide", expected: ["sizechange:medium", "panechange:list:list", "reveal"] },
        { name: "add a region and select, then remove it", frame: 900, width: 900, trigger: "region", expected: ["panechange:detail:detail", "panechange:detail:list+detail"] },
      ];
      for (const item of callbacks) {
        const row = await open({ frame: item.frame }, { reducedMotion: "reduce" });
        if (item.trigger.startsWith("focus")) await row.page.locator("#detail-in").focus();
        const actual = await row.page.evaluate(async ({ trigger, width }) => {
          const { scaffold, log } = window as unknown as { scaffold: Scaffold.ScaffoldComponent; log: string[] };
          const wrapper = document.getElementById("wrap") as HTMLElement;
          const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
          const settle = async () => {
            for (let frame = 0; frame < 4; frame++) await nextFrame();
          };
          const restore = () => {
            wrapper.style.width = "900px";
          };
          if (trigger === "panechange") {
            scaffold.on("panechange", ({ visible }) => {
              if (visible.length === 1) restore();
            });
          }
          if (trigger.startsWith("focus")) {
            scaffold.element.querySelector('[aria-label="List"]')!.addEventListener(
              "focus",
              () => {
                log.push(`focus:${scaffold.getVisible().join("+")}`);
                if (trigger === "focus write") scaffold.setPane("detail");
                else restore();
              },
              { once: true },
            );
          }
          if (trigger === "size show") {
            scaffold.on("sizechange", ({ size }) => {
              if (size !== "medium") return;
              restore();
              scaffold.show("detail");
            });
          }
          if (trigger === "sizechange") {
            scaffold.on("sizechange", ({ size }) => {
              if (size === "compact") restore();
            });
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
        }, item);
        await row.page.close();
        const expected = {
          log: item.expected,
          whileHidden: [],
          selected: ["region", "focus write", "size show"].includes(item.trigger) ? "detail" : "list",
          visible: item.trigger === "focus write" ? ["detail"] : item.trigger.endsWith("hide") ? ["list"] : ["list", "detail"],
        };
        outcomes.push({ name: item.name, actual, expected });
      }
      const failures = outcomes.filter(({ actual, expected }) => !isDeepStrictEqual(actual, expected));
      assert.deepEqual(failures, [], "scaffold width report table");
      checked += outcomes.length;
    }

    // Live state in focus handler
    {
      const ordered = await open({ frame: 900 });
      await ordered.page.locator("#detail-in").focus();
      await ordered.page.evaluate(() => {
        const { scaffold, log } = window as unknown as { scaffold: Scaffold.ScaffoldComponent; log: string[] };
        scaffold.element.querySelector('[aria-label="List"]')!.addEventListener(
          "focus",
          () => {
            log.push(`focus:${scaffold.getSize()}:${scaffold.getPane()}:${scaffold.getVisible().join("+")}`);
          },
          { once: true },
        );
      });
      await ordered.resize(700);
      assert.deepEqual(
        await ordered.log(),
        ["focus:medium:list:list", "sizechange:medium", "panechange:list:list"],
        "the new state is visible at focus, then the size and pane events arrive",
      );
      await ordered.page.close();
      checked++;
    }

    // Side change then fit change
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

    // Stylesheet override
    {
      const cssRun = await open({ frame: 900 });
      const sheet = await cssRun.page.addStyleTag({
        content: `
      .mtrl-scaffold__state { --mtrl-scaffold-fit: 0 !important; }
      .mtrl-scaffold__pane--detail { display: none !important; }
    `,
      });
      await cssRun.settle();
      assert.deepEqual((await cssRun.read()).visible, ["list"]);
      assert.deepEqual(await cssRun.log(), ["panechange:list:list"], "fit follows the stylesheet at the same frame width");
      await sheet.evaluate((node) => {
        node.parentNode?.removeChild(node);
      });
      await cssRun.settle();
      assert.deepEqual(await cssRun.log(), ["panechange:list:list+detail"]);
      await cssRun.page.close();
      checked++;
    }

    // Same-task restore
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

    // 320px warning under transform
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

    // Laid out, hidden, resized, and shown
    {
      const reveal = await open({ frame: 900 });
      assert.deepEqual((await reveal.read()).visible, ["list", "detail"], "900px shows both panes before hiding");
      await reveal.page.evaluate(() => {
        (document.getElementById("wrap") as HTMLElement).style.display = "none";
      });
      await reveal.settle();
      await reveal.page.evaluate(() => {
        (document.getElementById("wrap") as HTMLElement).style.width = "700px";
      });
      await reveal.settle();
      await reveal.page.evaluate(() => {
        (document.getElementById("wrap") as HTMLElement).style.display = "";
      });
      await reveal.settle();
      assert.deepEqual(
        await reveal.log(),
        ["sizechange:medium", "panechange:list:list"],
        "laid out, hidden, resized and shown: the class, then the panes",
      );
      assert.deepEqual((await reveal.read()).visible, ["list"], "and the list is the pane on screen");
      await reveal.page.close();
      checked += 1;
    }

    // Invalid names / properties
    {
      const plain = await open({ frame: 900, layout: "supporting-pane" });
      const refused = await plain.page.evaluate(() => {
        const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
        const odd = Symbol("unknown") as never;
        const tried: string[] = [];
        for (const [name, call] of [
          ["show", () => scaffold.show(odd)],
          ["setPane", () => scaffold.setPane(odd)],
          ["setSupportingPosition", () => scaffold.setSupportingPosition(odd)],
        ] as const) {
          try {
            const result = call();
            tried.push(`${name}:${result === false ? "false" : result === scaffold ? "itself" : "other"}`);
          } catch (error) {
            tried.push(`${name}:threw ${(error as Error).name}`);
          }
        }
        return { tried, pane: scaffold.getPane(), visible: scaffold.getVisible() };
      });
      assert.deepEqual(
        refused,
        { tried: ["show:false", "setPane:itself", "setSupportingPosition:itself"], pane: "main", visible: ["main", "supporting"] },
        "a Symbol is refused by show, setPane and setSupportingPosition, and nothing throws or changes",
      );
      assert.equal((await plain.read()).size, "expanded", "the size before the property is spoiled");
      await plain.page.evaluate(() => {
        (document.querySelector(".mtrl-scaffold__state") as HTMLElement).style.setProperty("--mtrl-scaffold-size", "oops");
      });
      assert.equal((await plain.read()).size, "compact", "a word that is not a size is answered as compact");
      await plain.page.close();
      checked += 3;
    }

    // Created with no container and mounted later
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

    // Factory in a shadow root the app owns
    for (const mode of ["open", "closed", "open, the content slotted from outside"] as const) {
      const page = await browser.newPage({ viewport: { width: 1800, height: 700 } });
      await page.setContent(`<!doctype html><html><head><style>body{margin:0}</style></head><body><input id="outside"><div id="host"></div></body></html>`);
      await page.addScriptTag({ content: js });
      const result = await page.evaluate(
        async ({ mode, css }: { mode: string; css: string }) => {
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
          return {
            before,
            accepted,
            on: active?.getAttribute("aria-label") ?? null,
            cell: !!active?.classList.contains("mtrl-scaffold__pane--detail"),
            visible: scaffold.getVisible(),
          };
        },
        { mode, css },
      );
      assert.deepEqual(
        result,
        { before: true, accepted: true, on: "Detail", cell: true, visible: ["detail"] },
        `in an app's shadow root (${mode}): focus goes from the hidden list to the detail`,
      );
      await page.close();
      checked += 1;
    }

    // Nested scaffolds
    {
      type Outer = { frame: number; layout?: string; pane?: string; supportingPosition?: string; moved?: boolean };
      type Inner = { width: number; layout?: string; pane?: string; leading?: number };
      type Nested = {
        size: string;
        visible: string[];
        widths: Record<string, number | null>;
        order: string[];
        leading: boolean;
        running: number;
        outer: string[];
      };
      const nested = async (outer: Outer, inner: Inner): Promise<Nested> => {
        const page = await browser.newPage({ viewport: { width: 1800, height: 700 } });
        await page.setContent(`<!doctype html><html><head><style>${css}</style><style>body{margin:0}#wrap{height:300px}</style></head><body><div id="wrap" style="width:${outer.frame}px"></div></body></html>`);
        await page.addScriptTag({ content: js });
        const result = await page.evaluate(
          async ({ outer, inner }: { outer: Outer; inner: Inner }) => {
            const { createScaffold } = window as unknown as { createScaffold: typeof Scaffold.createScaffold };
            const frames = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
            const box = (id: string, width?: number): HTMLElement => {
              const node = document.createElement("div");
              node.id = id;
              node.style.cssText = `${width ? `width:${width}px;` : ""}height:100%`;
              return node;
            };
            const panesOf = (layout: string, prefix: string): Record<string, HTMLElement> =>
              Object.fromEntries(
                (layout === "supporting-pane" ? ["main", "supporting"] : layout === "feed" ? ["feed"] : ["list", "detail"]).map((name) => [
                  name,
                  box(`${prefix}-${name}`),
                ]),
              );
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
              const names = first.getVisible().length === 1 ? Object.keys(outerPanes) : [];
              first.setPane((names[1] ?? outer.pane ?? "detail") as Scaffold.ScaffoldPane);
              first.setPane((outer.pane ?? names[0] ?? "list") as Scaffold.ScaffoldPane);
              await frames();
              await Promise.all(document.getAnimations().map((animation) => animation.finished));
            }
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
              widths: Object.fromEntries(
                Object.entries(innerPanes).map(([name, node]) => [
                  name,
                  rendered(node) ? Math.round(node.getBoundingClientRect().width) : null,
                ]),
              ),
              order: Object.entries(innerPanes)
                .filter(([, node]) => rendered(node))
                .sort(([, a], [, b]) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
                .map(([name]) => name),
              leading: rendered(document.getElementById("inner-leading")),
              running,
              outer: first.getVisible(),
            };
          },
          { outer, inner },
        );
        await page.close();
        return result;
      };

      const selected = await nested({ frame: 1300, pane: "detail" }, { width: 500, leading: 80 });
      assert.deepEqual(
        [selected.outer, selected.size, selected.visible, selected.widths],
        [["list", "detail"], "compact", ["list"], { list: 500, detail: null }],
        "nested: the outer selected pane does not select the inner one's",
      );
      assert.equal(
        selected.leading,
        false,
        "nested: the inner class is its own frame's, so its side region is not rendered at 500px inside a 1300px frame",
      );
      assert.equal((await nested({ frame: 1300, pane: "detail" }, { width: 700, leading: 80 })).size, "medium", "nested: 700px inside 1300px is medium");
      assert.equal((await nested({ frame: 1300, pane: "detail" }, { width: 700, leading: 80 })).leading, true, "nested: and its side region is rendered from 600px");
      const sides = await nested({ frame: 1300, layout: "supporting-pane", supportingPosition: "trailing" }, { width: 900 });
      assert.deepEqual([sides.order, sides.widths.list], [["list", "detail"], 360], "nested: the outer side does not turn the inner columns round");
      const feed = await nested({ frame: 1300, pane: "detail" }, { width: 900, layout: "feed" });
      assert.deepEqual([feed.visible, feed.widths.feed], [["feed"], 900], "nested: a feed inside a list-detail is one pane across its frame");
      for (const [frame, width] of [
        [1000, 800],
        [1300, 808],
      ] as const) {
        const medium = await nested({ frame, pane: "detail" }, { width });
        assert.deepEqual(
          [medium.size, medium.visible],
          ["medium", ["list"]],
          `nested: a ${width}px medium frame inside a ${frame}px one shows one pane`,
        );
      }
      assert.equal(
        (await nested({ frame: 700, moved: true }, { width: 400 })).running,
        0,
        "nested: nothing moves when a scaffold is created inside one that has moved",
      );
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
            Object.entries(panes)
              .filter(([, node]) => node.getClientRects().length > 0)
              .map(([name]) => name)
              .join("+");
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
        assert.deepEqual(
          steps,
          [
            { outer: ["detail", "list+detail"], inner: ["list", "list", "list"] },
            { outer: ["detail", "list+detail"], inner: ["detail", "detail", "detail"] },
            { outer: ["list", "list+detail"], inner: ["detail", "detail", "detail"] },
            { outer: ["list", "list+detail"], inner: ["list", "list", "list"] },
          ],
          "nested: each scaffold's selection is its own, said and rendered",
        );
        await page.close();
      }
      checked += 10;
    }

    // Without moveBefore
    for (const held of ["detail", "list"] as const) {
      const { page, settle } = await open({ frame: 900, layout: "supporting-pane" });
      const moved = held === "detail" ? "main" : "supporting";
      const result = await page.evaluate(
        async ({ held, moved }: { held: string; moved: string }) => {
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
            before,
            atOnce,
            after: Math.round(cell(moved).scrollTop),
            active: document.activeElement?.id ?? null,
            first: cell("supporting").getBoundingClientRect().left < cell("main").getBoundingClientRect().left ? "supporting" : "main",
          };
        },
        { held, moved },
      );
      await settle();
      assert.deepEqual(
        result,
        { masked: "undefined", before: 300, atOnce: 300, after: 300, active: `${held}-in`, first: "supporting" },
        `without moveBefore, focus in ${held}: focus and the moved pane's scroll stay`,
      );
      await page.close();
      checked += 1;
    }

    // Motion
    {
      const running = (page: Page, pane: string): Promise<string[]> =>
        page.evaluate((pane: string) => {
          const cell = document.querySelector(`.mtrl-scaffold__pane--${pane}`) as HTMLElement;
          void cell.offsetWidth;
          return cell.getAnimations().map((animation) => (animation as CSSTransition).transitionProperty ?? "animation");
        }, pane);
      const show = (page: Page, pane: string): Promise<boolean> =>
        page.evaluate(
          (pane: string) => (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.show(pane as Scaffold.ScaffoldPane),
          pane,
        );
      const start = (page: Page, pane: string): Promise<number> =>
        page.evaluate((pane: string) => {
          const [transition] = (document.querySelector(`.mtrl-scaffold__pane--${pane}`) as HTMLElement).getAnimations();
          const first = (transition?.effect as KeyframeEffect | undefined)?.getKeyframes()[0];
          return parseFloat(String(first?.translate ?? "NaN"));
        }, pane);

      const mirrored = await open({ frame: 700 });
      await mirrored.page.evaluate(() => {
        (document.getElementById("wrap") as HTMLElement).dir = "rtl";
      });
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
      assert.equal(
        await narrow.page.evaluate(() => getComputedStyle(document.querySelector(".mtrl-scaffold__pane--detail") as HTMLElement).translate),
        "none",
        "it ends at rest",
      );
      await narrow.page.evaluate(() => {
        const scaffold = (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold;
        scaffold.dismiss();
        scaffold.show("detail");
      });
      await narrow.page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
      assert.deepEqual(
        await narrow.page.evaluate(() => (window as unknown as { scaffold: Scaffold.ScaffoldComponent }).scaffold.getVisible()),
        ["detail"],
        "interrupted, it ends on the pane asked for last",
      );
      await narrow.resize(900);
      assert.deepEqual(await running(narrow.page, "list"), [], "a pane shown by the width does not slide");
      await narrow.page.close();

      const reduced = await open({ frame: 700 }, { reducedMotion: "reduce" });
      await show(reduced.page, "detail");
      assert.deepEqual(await running(reduced.page, "detail"), [], "under reduced motion nothing moves");
      await reduced.page.close();

      const sliding = await open({ frame: 700 });
      await show(sliding.page, "detail");
      assert.equal((await sliding.read()).overflow, 0, "no overflow while the pane slides");
      await sliding.page.close();
      checked += 7;
    }
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    await browser.close();
  }
  console.log(`ok scaffold layout (${requested}): ${checked} checks`);
});
