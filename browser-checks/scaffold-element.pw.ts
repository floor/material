// `<m-scaffold>` in a real browser: the element made by script, and the element
// defined over a tree the server wrote. What it must show is what the factory's
// check shows (scripts/check-scaffold.ts): the same stylesheet and the same
// controller do the work. This check is about what only the element has: its
// attributes and properties, its events on the host, its slots, and above all
// that it keeps the nodes it finds.
//
//   bun run scripts/check-scaffold-element.ts [--engine=chromium|firefox|webkit]
//
// The server's markup is made here from `scaffoldTree`, the function a server
// renderer calls, inside a declarative shadow root with the stylesheet inline.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { PANES, SUPPORTING_POSITIONS } from "../src/components/scaffold/controller";
import { SCAFFOLD_HOST_STYLES, scaffoldSpec, scaffoldTree, type ScaffoldElement, type ScaffoldTreeOptions } from "../src/components/scaffold/element";

import type { Page } from "./fixtures";
import { engines, test } from "./fixtures";

// No package.json line runs the script itself; scaffold:check runs it in
// each engine (scripts/check-scaffold.ts, --engine=chromium|firefox|webkit).
engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
// removed: assert(requested in engines, `Unknown engine: ${requested}`);

const compile = (entry: string): string => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
let css: string;
// The real app bar element, for the top region: its own sheet and the shared ripple sheet.
let barStyles: { ripple: string; "top-app-bar": string };
let js: string;
test.beforeAll(async () => {
css = compile("components/scaffold");
barStyles = { ripple: compile("utilities/ripple"), "top-app-bar": compile("components/top-app-bar") };
const build = await Bun.build({
  entrypoints: ["scaffold-element-entry.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "scaffold-element-check",
    setup(plugin) {
      plugin.onResolve({ filter: /^scaffold-element-entry\.ts$/ }, () => ({ path: resolve(root, "scaffold-element-entry.ts") }));
      plugin.onLoad({ filter: /scaffold-element-entry\.ts$/ }, () => ({
        contents: `import { defineScaffold, scaffoldSpec } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
import { describe, writeDefaults, writeLive } from ${JSON.stringify(resolve(root, "src/elements/adapter.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
import { defineAppBar } from ${JSON.stringify(resolve(root, "src/elements/app-bar.ts"))};
registerStyles({ scaffold: ${JSON.stringify(css)}, ...${JSON.stringify(barStyles)} });
window.defineScaffold = defineScaffold;
window.defineAppBar = defineAppBar;
window.scaffoldAdapter = { described: describe(scaffoldSpec), writeDefaults, writeLive };
`,
        loader: "ts",
      }));
    },
  }],
});
assert(build.success, String(build.logs));
js = await build.outputs[0]!.text();
});

// A pane the app gives: a field, and enough under it to scroll.
const pane = (slot: string): string => `<div slot="${slot}" id="${slot}"><input id="${slot}-in"><div style="height:2000px"></div></div>`;
const BOTH = pane("list") + pane("detail");
/** The element as an app writes it. */
const written = (attributes: string, light: string): string => `<m-scaffold id="s" ${attributes}>${light}</m-scaffold>`;
/** The element as a server writes it: the same, with its tree and stylesheet in a declarative root. */
const served = (attributes: string, light: string, tree: ScaffoldTreeOptions = {}): string =>
  `<m-scaffold id="s" ${attributes}><template shadowrootmode="open"><style>${SCAFFOLD_HOST_STYLES}${css}</style>${scaffoldTree(tree)}</template>${light}</m-scaffold>`;

type Reading = {
  size: string; sizeAttribute: string | null; pane: string; paneAttribute: string | null; visible: string[];
  widths: Record<string, number | null>; focus: string | null;
};

test("scaffold element", async ({ launchBrowser, browserName: requested }) => {
const browser = await launchBrowser();
let checked = 0;
try {
  // `first`: the element is defined, then the markup arrives (made by script).
  // `later`: the markup is parsed, declarative root included, and define() is the test's to call.
  const open = async (markup: string, width: number, when: "first" | "later" = "first", development = false) => {
    const page = await browser.newPage({ viewport: { width: 1800, height: 700 } });
    const warnings: string[] = [];
    page.on("console", (message) => { if (message.type() === "warning") warnings.push(message.text()); });
    const shell = (inner: string): string =>
      `<!doctype html><html><head><style>body{margin:0}#wrap{height:300px;width:${width}px}</style></head><body><input id="outside"><div id="wrap">${inner}</div></body></html>`;
    await page.setContent(shell(when === "later" ? markup : ""));
    // What a bundler's development mode gives the library: without it nothing warns.
    if (development) await page.evaluate(() => { (window as unknown as { process: unknown }).process = { env: { NODE_ENV: "development" } }; });
    await page.addScriptTag({ content: js });
    await page.evaluate(() => {
      const log: string[] = [];
      const host = (): HTMLElement | null => document.getElementById("s");
      document.addEventListener("panerequest", (event) => {
        const { pane, from } = (event as CustomEvent).detail;
        log.push(`panerequest:${pane}:${from}`);
      });
      // What the host says at the moment each report is heard.
      document.addEventListener("panechange", (event) => {
        const { pane, visible } = (event as CustomEvent).detail;
        log.push(`panechange:${pane}:${visible.join("+")} [pane=${host()?.getAttribute("pane")}]`);
      });
      document.addEventListener("sizechange", (event) => {
        log.push(`sizechange:${(event as CustomEvent).detail.size} [size=${host()?.getAttribute("size")}]`);
      });
      Object.assign(window, { log });
    });
    const settle = (): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const define = async (): Promise<void> => {
      await page.evaluate(() => { (window as unknown as { defineScaffold: () => string }).defineScaffold(); });
      await settle();
    };
    if (when === "first") {
      await page.evaluate(() => { (window as unknown as { defineScaffold: () => string }).defineScaffold(); });
      await page.evaluate((markup: string) => { (document.getElementById("wrap") as HTMLElement).innerHTML = markup; }, markup);
    }
    await settle();
    const read = (): Promise<Reading> => page.evaluate(() => {
      const host = document.getElementById("s") as ScaffoldElement;
      const width = (id: string): number | null => {
        const node = document.getElementById(id);
        return node && node.getClientRects().length > 0 ? Math.round(node.getBoundingClientRect().width * 10) / 10 : null;
      };
      const active = host.shadowRoot?.activeElement ?? document.activeElement;
      return {
        size: host.size, sizeAttribute: host.getAttribute("size"), pane: host.pane, paneAttribute: host.getAttribute("pane"), visible: host.visible,
        widths: Object.fromEntries(["list", "detail", "main", "supporting", "feed"].filter((id) => document.getElementById(id)).map((id) => [id, width(id)])),
        focus: active?.getAttribute("aria-label") || active?.id || null,
      };
    });
    const log = (): Promise<string[]> => page.evaluate(() => (window as unknown as { log: string[] }).log.splice(0));
    const resize = async (next: number): Promise<void> => {
      await page.evaluate((next: number) => { (document.getElementById("wrap") as HTMLElement).style.width = `${next}px`; }, next);
      await settle();
    };
    const host = <T>(run: (host: ScaffoldElement) => T): Promise<T> => page.evaluate(`(${run.toString()})(document.getElementById("s"))`) as Promise<T>;
    return { page, read, log, resize, settle, define, host, warnings };
  };
  const cells = (page: Page): Promise<void> => page.evaluate(() => {
    const host = document.getElementById("s") as HTMLElement;
    (window as unknown as { cells: Element[] }).cells = [...host.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane, .mtrl-scaffold, .mtrl-scaffold__state")];
  });
  const sameCells = (page: Page): Promise<boolean> => page.evaluate(() => {
    const host = document.getElementById("s") as HTMLElement;
    const now = [...host.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane, .mtrl-scaffold, .mtrl-scaffold__state")];
    const kept = (window as unknown as { cells: Element[] }).cells;
    // The same nodes, in whatever order: a change of side moves one of them.
    return kept.length === now.length && kept.every((node) => now.includes(node));
  });

  // Made by script: the layout at each size class is the factory's, through the slots.
  for (const [width, size, visible, list, detail] of [
    [500, "compact", ["list"], 468, null], [700, "medium", ["list"], 652, null],
    [900, "expanded", ["list", "detail"], 360, 468], [1300, "large", ["list", "detail"], 412, 816],
  ] as const) {
    const made = await open(written("", BOTH), width);
    const reading = await made.read();
    assert.deepEqual([reading.size, reading.visible, reading.widths], [size, visible, { list, detail }], `made by script at ${width}px`);
    assert.equal(reading.sizeAttribute, size, `at ${width}px the host says its size, and no listener was told`);
    assert.deepEqual(await made.log(), [], `at ${width}px nothing is reported at the first layout`);
    await made.page.close();
    checked += 3;
  }

  // Optional geometry installs after the base sheet, and the same cells keep their width and identity.
  {
    const compact = await open(written('layout="supporting-pane" two-pane-min-width="560" fixed-pane-width="216" style="--mtrl-scaffold-margin-leading:0px;--mtrl-scaffold-margin-trailing:0px"', pane("main") + pane("supporting")), 560);
    assert.deepEqual((await compact.read()).widths, { main: 320, supporting: 216 });
    await cells(compact.page);
    await compact.host(host => { host.supportingPosition = "leading"; });
    assert.deepEqual((await compact.read()).visible, ["supporting", "main"]);
    assert.deepEqual((await compact.read()).widths, { main: 320, supporting: 216 }, "the width follows the pane when it moves");
    assert.equal(await sameCells(compact.page), true);
    await compact.page.locator("#supporting-in").focus();
    await compact.host(host => { host.fixedPaneWidth = 217; });
    await compact.settle();
    assert.deepEqual((await compact.read()).visible, ["main"]);
    assert.equal((await compact.read()).focus, "Main", "focus moves out of the pane hidden by fit");
    assert.equal(await compact.host(host => host.shadowRoot!.querySelectorAll("style[data-scaffold-widths]").length), 0);
    assert.equal(await compact.host(host => host.shadowRoot!.adoptedStyleSheets.length), 3, "the geometry follows the two base sheets");
    await compact.host(host => {
      host.fixedPaneWidth = undefined;
      host.twoPaneMinWidth = undefined;
    });
    assert.equal(await compact.host(host => host.shadowRoot!.adoptedStyleSheets.length), 2, "clearing the last option releases the sheet");
    await compact.page.close();
    checked++;
  }
  {
    const changed = await open(written('layout="supporting-pane" two-pane-min-width="560" fixed-pane-width="216" style="--mtrl-scaffold-margin-leading:0px;--mtrl-scaffold-margin-trailing:0px"', pane("main") + pane("supporting") + BOTH), 560);
    await changed.host(host => { host.layout = "list-detail"; });
    assert.deepEqual((await changed.read()).visible, ["list", "detail"]);
    const { list, detail } = (await changed.read()).widths;
    assert.deepEqual({ list, detail }, { list: 216, detail: 320 }, "a changed layout keeps the width on the fixed track");
    await changed.page.close();
    checked++;
  }
  {
    const single = await open(written('layout="single-pane" two-pane-min-width="560" fixed-pane-width="216" main-label="Settings"', pane("main")), 1300);
    await single.host(host => { host.removeAttribute("main-label"); });
    const name = await single.host(host => {
      const cell = host.shadowRoot!.querySelector(".mtrl-scaffold__pane--main")!;
      return [cell.getAttribute("role"), cell.getAttribute("aria-label"), host.shadowRoot!.adoptedStyleSheets.length];
    });
    assert.deepEqual(name, [null, null, 2], "removing the single pane's name clears the group and there is no geometry sheet");
    await single.resize(560);
    assert.deepEqual((await single.read()).visible, ["main"]);
    assert.deepEqual(await single.log(), ["sizechange:compact [size=compact]"], "a single pane never reports a fit change");
    await single.page.close();
    checked++;
  }

  {
    const invalid = await open(written('two-pane-min-width="10001" fixed-pane-width="216.5"', BOTH), 900, "first", true);
    assert.deepEqual((await invalid.read()).widths, { list: 360, detail: 468 }, "invalid element attributes leave stock geometry");
    await invalid.host(host => {
      host.twoPaneMinWidth = 900;
      host.fixedPaneWidth = 300;
    });
    assert.deepEqual((await invalid.read()).widths, { list: 300, detail: 528 }, "valid properties activate the override");
    await invalid.host(host => {
      host.twoPaneMinWidth = 0;
      host.fixedPaneWidth = 300.5;
    });
    assert.deepEqual((await invalid.read()).widths, { list: 360, detail: 468 }, "invalid element properties restore stock geometry");
    assert.deepEqual(invalid.warnings.map(text => text.includes("Scaffold") && text.includes("whole pixels")), [true], "invalid widths warn once per element");
    await invalid.page.close();
    checked++;
  }

  // The element follows the attributes its spec gives the adapters, under the spec's name.
  {
    const named = await open(written("", BOTH), 500);
    const followed = await named.page.evaluate(() => (customElements.get("m-scaffold") as unknown as { observedAttributes: string[] }).observedAttributes);
    assert.deepEqual([followed, "m-scaffold"], [Object.keys(scaffoldSpec.attributes), `m-${scaffoldSpec.name}`], "the attributes the element follows are the spec's");
    await named.page.close();
    checked += 1;
  }

  // The pane the markup names is the one shown; the three layouts.
  {
    const named = await open(written('pane="detail"', BOTH), 500);
    assert.deepEqual([(await named.read()).visible, (await named.read()).pane], [["detail"], "detail"], "pane=detail in the markup shows the detail");
    await named.page.close();
    const supporting = await open(written('layout="supporting-pane"', pane("main") + pane("supporting")), 900);
    assert.deepEqual((await supporting.read()).widths, { main: 468, supporting: 360 }, "supporting-pane: main flexible, supporting 360px");
    await supporting.page.close();
    const feed = await open(written('layout="feed"', pane("feed")), 900);
    assert.deepEqual([(await feed.read()).visible, (await feed.read()).widths], [["feed"], { feed: 852 }], "feed: one pane across the frame");
    await feed.page.close();
    checked += 3;
  }

  // A request: asked on the host, then the host says the new pane, then the report.
  {
    const asked = await open(written("", BOTH), 500);
    assert.equal(await asked.host((host) => host.show("detail")), true, "an accepted request answers true");
    assert.deepEqual(await asked.log(), ["panerequest:detail:list", "panechange:detail:detail [pane=detail]"], "request, then the attribute, then the report");
    assert.deepEqual([(await asked.read()).visible, (await asked.read()).focus], [["detail"], null], "the detail is shown; focus was not in a pane and is not moved");
    assert.equal(await asked.host((host) => host.dismiss()), true, "dismiss() asks for the first pane");
    assert.deepEqual(await asked.log(), ["panerequest:list:detail", "panechange:list:list [pane=list]"], "and reports it");
    await asked.page.close();

    // Refused: nothing changes and nothing else is said.
    const refused = await open(written("", BOTH), 500);
    await refused.page.evaluate(() => document.addEventListener("panerequest", (event) => event.preventDefault()));
    assert.equal(await refused.host((host) => host.show("detail")), false, "a refused request answers false");
    assert.deepEqual([await refused.log(), (await refused.read()).visible, (await refused.read()).paneAttribute], [["panerequest:detail:list"], ["list"], null], "refused: one request, the list still shown, no attribute written");
    await refused.page.close();

    // A pane with nothing in its slot cannot be shown.
    const empty = await open(written("", pane("list")), 500);
    assert.equal(await empty.host((host) => host.show("detail")), false, "an empty pane is not shown");
    assert.deepEqual(await empty.log(), [], "and nobody is asked");
    await empty.page.close();
    checked += 9;
  }

  // The app writes the pane: by attribute and by property, silently; and the pattern where
  // the app owns the pane (it refuses the request and writes the value itself).
  {
    const set = await open(written("", BOTH), 500);
    await set.host((host) => host.setAttribute("pane", "detail"));
    await set.settle();
    assert.deepEqual([await set.log(), (await set.read()).visible, (await set.read()).pane], [[], ["detail"], "detail"], "the attribute written: shown, nothing reported");
    await set.host((host) => { host.pane = "list"; });
    await set.settle();
    assert.deepEqual([await set.log(), (await set.read()).visible, (await set.read()).paneAttribute], [[], ["list"], "list"], "the property written: shown, reflected, nothing reported");
    await set.host((host) => host.removeAttribute("pane"));
    await set.settle();
    assert.deepEqual([(await set.read()).visible, (await set.read()).paneAttribute, await set.log()], [["list"], null, []], "the attribute removed: the layout's first pane, no attribute written back, nothing reported");
    await set.page.close();

    const owned = await open(written('pane="list"', BOTH), 500);
    const values = await owned.page.evaluate(async () => {
      const host = document.getElementById("s") as ScaffoldElement;
      const took: Array<string | null> = [];
      new MutationObserver((records) => { for (const record of records) took.push(record.oldValue, host.getAttribute("pane")); })
        .observe(host, { attributes: true, attributeFilter: ["pane"], attributeOldValue: true });
      host.addEventListener("panerequest", (event) => {
        event.preventDefault();
        host.pane = (event as CustomEvent).detail.pane;
      });
      const answer = host.show("detail");
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return { answer, took, visible: host.visible };
    });
    assert.deepEqual(values, { answer: false, took: ["list", "detail"], visible: ["detail"] }, "the app owns the pane: list, then detail, and nothing between");
    assert.deepEqual(await owned.log(), ["panerequest:detail:list"], "one request and no report: the app made the change");
    await owned.page.close();
    checked += 5;
  }

  // The width: the host says the size before the report is heard; the fit alone changes
  // the panes with no size report.
  {
    const sized = await open(written("", BOTH), 900);
    await sized.resize(700);
    assert.deepEqual(await sized.log(), ["sizechange:medium [size=medium]", "panechange:list:list [pane=null]"], "narrower: the size on the host, then its report, then the panes");
    await sized.resize(900);
    assert.deepEqual(await sized.log(), ["sizechange:expanded [size=expanded]", "panechange:list:list+detail [pane=null]"], "wider again");
    await sized.page.close();
    checked += 2;
  }

  // A property set before the element is defined is not lost, and does not shadow the accessor.
  {
    const early = await open(written("", BOTH), 500, "later");
    await early.host((host) => { host.pane = "detail"; });
    await early.define();
    assert.deepEqual([(await early.read()).visible, (await early.read()).paneAttribute], [["detail"], "detail"], "a pane set before definition is applied");
    assert.equal(await early.host((host) => Object.hasOwn(host, "pane")), false, "and the accessor is the element's again");
    await early.page.close();
    checked += 2;
  }

  // Upgrade replays a supporting position assigned before definition.
  {
    const early = await open(written('layout="supporting-pane"', pane("main") + pane("supporting")), 900, "later");
    await early.host((host) => { host.supportingPosition = "leading"; });
    await early.define();
    const side = await early.host((host) => ({
      attribute: host.getAttribute("supporting-position"),
      tree: host.shadowRoot!.querySelector(".mtrl-scaffold")?.getAttribute("data-supporting"),
      shadowsAccessor: Object.hasOwn(host, "supportingPosition"),
    }));
    assert.deepEqual(side, { attribute: "leading", tree: "leading", shadowsAccessor: false }, "supportingPosition set before definition reaches the tree");
    await early.page.close();
    checked++;
  }

  // The supporting side, the labels and the layout, changed on the host.
  {
    const sided = await open(written('layout="supporting-pane"', pane("main") + pane("supporting")), 900);
    await cells(sided.page);
    await sided.host((host) => { host.supportingPosition = "leading"; });
    await sided.settle();
    const first = await sided.page.evaluate(() => (document.getElementById("supporting") as HTMLElement).getBoundingClientRect().left < (document.getElementById("main") as HTMLElement).getBoundingClientRect().left);
    assert.deepEqual([first, (await sided.read()).visible, await sameCells(sided.page)], [true, ["supporting", "main"], true], "supporting=leading: first on screen, the same cells");
    await sided.page.close();

    const labelled = await open(written('detail-label="Détail"', BOTH), 500);
    const label = (): Promise<Array<string | null>> => labelled.host((host) => ["list", "detail"].map((name) => host.shadowRoot!.querySelector(`.mtrl-scaffold__pane--${name}`)!.getAttribute("aria-label")));
    assert.deepEqual(await label(), ["List", "Détail"], "a pane is named by its attribute, or in English");
    await labelled.host((host) => { host.setAttribute("list-label", "Liste"); host.removeAttribute("detail-label"); });
    assert.deepEqual(await label(), ["Liste", "Detail"], "and renamed when the attribute changes");
    await labelled.page.close();

    // A name with the characters that end an attribute or open a tag is a name, not markup.
    const odd = 'a"b<c&d';
    const quoted = await open(`<m-scaffold id="s" list-label="${odd.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}">${BOTH}</m-scaffold>`, 500);
    const tree = await quoted.host((host) => ({
      label: host.shadowRoot!.querySelector(".mtrl-scaffold__pane--list")!.getAttribute("aria-label"),
      cells: host.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane").length,
      stray: host.shadowRoot!.querySelectorAll("c, [b]").length,
    }));
    assert.deepEqual(tree, { label: odd, cells: 2, stray: 0 }, "a label with a quote, an angle bracket and an ampersand is written as text");
    await quoted.page.close();
    checked += 1;

    // The same name in the tree a server writes, before any script: it is one attribute's text.
    const attribute = odd.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    const fromServer = await open(served(`list-label="${attribute}"`, BOTH, { labels: { list: odd } }), 500, "later");
    const parsed = await fromServer.host((host) => ({
      label: host.shadowRoot!.querySelector(".mtrl-scaffold__pane--list")!.getAttribute("aria-label"),
      cells: host.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane").length,
      stray: host.shadowRoot!.querySelectorAll("c, [b]").length,
    }));
    assert.deepEqual(parsed, { label: odd, cells: 2, stray: 0 }, "the same label in the server's tree is one attribute's text");
    await fromServer.page.close();
    checked += 1;

    const relaid = await open(written("", BOTH + pane("feed")), 900);
    await relaid.host((host) => { host.layout = "feed"; });
    await relaid.settle();
    assert.deepEqual([(await relaid.read()).visible, (await relaid.read()).widths], [["feed"], { list: null, detail: null, feed: 852 }], "the layout changed: the feed's tree, the other panes not rendered");
    await relaid.page.close();
    checked += 4;
  }

  // Focus: in a field of a slotted pane, the pane hidden by a request and by the width.
  {
    const focused = await open(written("", BOTH), 500);
    await focused.page.evaluate(() => (document.getElementById("list-in") as HTMLElement).focus());
    await focused.host((host) => host.show("detail"));
    await focused.settle();
    assert.equal((await focused.read()).focus, "Detail", "by a request: focus goes to the detail's container");
    await focused.page.close();
    const narrowed = await open(written("", BOTH), 900);
    await narrowed.page.evaluate(() => (document.getElementById("detail-in") as HTMLElement).focus());
    await narrowed.resize(700);
    assert.equal((await narrowed.read()).focus, "List", "by the width: focus goes to the pane shown");
    await narrowed.page.evaluate(() => (document.getElementById("outside") as HTMLElement).focus());
    await narrowed.resize(900);
    await narrowed.resize(700);
    assert.equal(await narrowed.page.evaluate(() => document.activeElement?.id), "outside", "focus outside the scaffold is not touched");
    await narrowed.page.close();
    checked += 3;
  }

  // Taken out of the page and put back: the same tree, wired again, and one report per change.
  {
    const moved = await open(written("", BOTH), 500);
    await cells(moved.page);
    const away = await moved.page.evaluate(() => {
      const host = document.getElementById("s") as ScaffoldElement;
      const parent = host.parentNode as Node;
      host.remove();
      // Out of the page it holds nothing: no request is accepted, no pane is shown.
      const out = { accepted: host.show("detail"), visible: host.visible, size: host.size };
      parent.appendChild(host);
      return out;
    });
    assert.deepEqual(away, { accepted: false, visible: [], size: "compact" }, "out of the page the element is unwired");
    await moved.settle();
    await moved.log();
    assert.equal(await sameCells(moved.page), true, "reconnected: the tree is the same nodes");
    await moved.host((host) => host.show("detail"));
    assert.deepEqual(await moved.log(), ["panerequest:detail:list", "panechange:detail:detail [pane=detail]"], "reconnected: one request and one report");
    await moved.page.close();
    checked += 3;
  }

  // The server's tree, defined later. A pane scrolled, a field focused in it, and a property
  // set, all before the script: the cells are the same nodes afterwards, with the scroll, the
  // focus and the value; nothing is reported.
  {
    const late = await open(served("", BOTH), 500, "later");
    const before = await late.page.evaluate(() => {
      const host = document.getElementById("s") as HTMLElement;
      const cell = host.shadowRoot?.querySelector(".mtrl-scaffold__pane--list") as HTMLElement | null;
      if (!cell) return null;
      (document.getElementById("list-in") as HTMLInputElement).value = "typed";
      cell.scrollTop = 300;
      return { scroll: Math.round(cell.scrollTop), list: Math.round((document.getElementById("list") as HTMLElement).getBoundingClientRect().width), detail: (document.getElementById("detail") as HTMLElement).getClientRects().length };
    });
    assert.deepEqual(before, { scroll: 300, list: 468, detail: 0 }, "before the script: the server's tree lays the panes out and the list scrolls");
    await cells(late.page);
    await late.page.evaluate(() => (document.getElementById("list-in") as HTMLElement).focus({ preventScroll: true }));
    await late.page.evaluate(() => { ((document.getElementById("s") as HTMLElement).shadowRoot!.querySelector(".mtrl-scaffold__pane--list") as HTMLElement).scrollTop = 300; });
    await late.define();
    const after = await late.page.evaluate(() => {
      const host = document.getElementById("s") as ScaffoldElement;
      const cell = host.shadowRoot!.querySelector(".mtrl-scaffold__pane--list") as HTMLElement;
      return { scroll: Math.round(cell.scrollTop), active: document.activeElement?.id, value: (document.getElementById("list-in") as HTMLInputElement).value, styles: host.shadowRoot!.querySelectorAll("style").length, adopted: host.shadowRoot!.adoptedStyleSheets.length };
    });
    assert.equal(await sameCells(late.page), true, "defined later: the cells, the root and the observed node are the same nodes");
    assert.deepEqual(after, { scroll: 300, active: "list-in", value: "typed", styles: 1, adopted: 0 }, "defined later: the scroll, the focus and the typed text stay, and the server's stylesheet is the only one");
    assert.deepEqual([await late.log(), (await late.read()).sizeAttribute, (await late.read()).visible], [[], "compact", ["list"]], "defined later: nothing reported, the size said on the host");
    assert.equal(await late.host((host) => host.show("detail")), true, "and it works: a request is accepted");
    await late.page.close();

    // The server wrote the detail as selected: it is shown before the script, and the same after.
    const selected = await open(served('pane="detail"', BOTH, { pane: "detail" }), 500, "later");
    const shown = (): Promise<number[]> => selected.page.evaluate(() => ["list", "detail"].map((id) => (document.getElementById(id) as HTMLElement).getClientRects().length));
    assert.deepEqual(await shown(), [0, 1], "pane=detail from the server: the detail is shown before the script");
    await selected.define();
    assert.deepEqual([await shown(), (await selected.read()).pane, await selected.log()], [[0, 1], "detail", []], "and after it, with nothing reported");
    await selected.page.close();
    checked += 7;
  }

  // The fit at its threshold, from the server's markup, on a cold load: a leading region
  // that leaves the pane area at the threshold shows two panes; 4px and 8px under it show
  // one. This pins the arithmetic before and after the script. It is not a control for the
  // margins being outside the fit's container: the stylesheet with the margins as that
  // container's own padding passes these rows in the three engines.
  // At 900px the fixed pane is 360px and the threshold 704px; at 1300px it is 412px and 756px.
  for (const [frame, region, expected] of [
    [900, 148, ["list", "detail"]], [900, 152, ["list"]], [900, 156, ["list"]],
    [1300, 496, ["list", "detail"]], [1300, 500, ["list"]], [1300, 504, ["list"]],
  ] as const) {
    const edge = await open(served("", BOTH + `<div slot="leading" style="width:${region}px;height:100%"></div>`), frame, "later");
    const visible = await edge.page.evaluate(() => ["list", "detail"].filter((id) => (document.getElementById(id) as HTMLElement).getClientRects().length > 0));
    assert.deepEqual(visible, expected, `from the server at ${frame}px with a ${region}px region (pane area ${frame - region - 48}px)`);
    await edge.define();
    assert.deepEqual((await edge.read()).visible, expected, `and the same after the script, at ${frame}px with a ${region}px region`);
    await edge.page.close();
    checked += 2;
  }

  // The host says the pane and the size when they are committed: before focus moves, and
  // apart from any report. A report carries what was sampled; it never writes on the host.
  {
    // A size listener selects another pane: the selection made last is the one that stays.
    for (const how of ["writes the property", "calls show()"] as const) {
      const later = await open(written("", BOTH), 900);
      await later.page.evaluate((how: string) => {
        const host = document.getElementById("s") as ScaffoldElement;
        host.addEventListener("sizechange", () => {
          if (how === "calls show()") host.show("detail");
          else host.pane = "detail";
        }, { once: true });
      }, how);
      await later.resize(700);
      const reading = await later.read();
      assert.deepEqual([reading.pane, reading.paneAttribute, reading.visible], ["detail", "detail", ["detail"]], `a size listener ${how}: the newer selection stays, on the host and on screen`);
      await later.page.close();
      checked += 1;
    }

    // Focus is handed to the pane shown after the host says what is true.
    const handed = await open(written('pane="list"', BOTH), 500);
    const atRequest = await handed.page.evaluate(async () => {
      const host = document.getElementById("s") as ScaffoldElement;
      const seen: string[] = [];
      host.shadowRoot!.querySelector(".mtrl-scaffold__pane--detail")!.addEventListener("focus", () => seen.push(`${host.pane}/${host.getAttribute("pane")}`));
      (document.getElementById("list-in") as HTMLElement).focus();
      host.show("detail");
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return seen;
    });
    assert.deepEqual(atRequest, ["detail/detail"], "when focus reaches the detail after a request, the property and the attribute both say detail");
    await handed.page.close();
    const narrowed = await open(written("", BOTH), 900);
    await narrowed.page.evaluate(() => {
      const host = document.getElementById("s") as ScaffoldElement;
      (window as unknown as { seen: string[] }).seen = [];
      host.shadowRoot!.querySelector(".mtrl-scaffold__pane--list")!.addEventListener("focus", () => (window as unknown as { seen: string[] }).seen.push(`${host.size}/${host.getAttribute("size")}`));
      (document.getElementById("detail-in") as HTMLElement).focus();
    });
    await narrowed.resize(700);
    assert.deepEqual(await narrowed.page.evaluate(() => (window as unknown as { seen: string[] }).seen), ["medium/medium"], "when focus reaches the list after the frame narrowed, the property and the attribute both say medium");
    await narrowed.page.close();

    // First wired while not rendered, then shown: the host says the size of its first layout, and nobody is told.
    const hidden = await open("", 900);
    await hidden.page.evaluate((markup: string) => {
      const wrap = document.getElementById("wrap") as HTMLElement;
      wrap.style.display = "none";
      wrap.innerHTML = markup;
    }, written("", BOTH));
    await hidden.settle();
    await hidden.page.evaluate(() => { (document.getElementById("wrap") as HTMLElement).style.display = ""; });
    await hidden.settle();
    const shown = await hidden.read();
    assert.deepEqual([shown.size, shown.sizeAttribute, shown.visible, await hidden.log()], ["expanded", "expanded", ["list", "detail"], []], "wired while hidden, then shown: the size on the host is the first layout's, and nothing is reported");
    await hidden.page.close();
    checked += 3;
  }

  // The server's tree is kept when a label or the side changed between the server and the
  // script: the label in force is applied, and the cell is moved as it is at runtime.
  {
    const relabelled = await open(served('list-label="Original"', BOTH, { labels: { list: "Original" } }), 500, "later");
    await cells(relabelled.page);
    await relabelled.host((host) => host.setAttribute("list-label", "Updated"));
    await relabelled.define();
    const label = await relabelled.host((host) => host.shadowRoot!.querySelector(".mtrl-scaffold__pane--list")!.getAttribute("aria-label"));
    assert.deepEqual([label, await sameCells(relabelled.page)], ["Updated", true], "a label changed before definition: the kept cell takes the name in force");
    await relabelled.page.close();

    const light = pane("main") + pane("supporting");
    const turned = await open(served('layout="supporting-pane"', light, { layout: "supporting-pane" }), 900, "later");
    await cells(turned.page);
    await turned.page.evaluate(() => {
      const host = document.getElementById("s") as HTMLElement;
      (window as unknown as { slots: HTMLSlotElement[] }).slots = [...host.shadowRoot!.querySelectorAll("slot")];
      (host.shadowRoot!.querySelector(".mtrl-scaffold__pane--supporting") as HTMLElement).scrollTop = 300;
      (host.shadowRoot!.querySelector(".mtrl-scaffold__pane--main") as HTMLElement).scrollTop = 300;
      host.setAttribute("supporting-position", "leading");
    });
    await turned.define();
    const after = await turned.page.evaluate(() => {
      const host = document.getElementById("s") as ScaffoldElement;
      const cell = (name: string): HTMLElement => host.shadowRoot!.querySelector(`.mtrl-scaffold__pane--${name}`) as HTMLElement;
      const slots = [...host.shadowRoot!.querySelectorAll("slot")];
      return {
        first: cell("supporting").getBoundingClientRect().left < cell("main").getBoundingClientRect().left,
        slots: (window as unknown as { slots: HTMLSlotElement[] }).slots.every((slot) => slots.includes(slot)),
        scroll: [Math.round(cell("main").scrollTop), Math.round(cell("supporting").scrollTop)],
        visible: host.visible,
      };
    });
    assert.deepEqual([after, await sameCells(turned.page)], [{ first: true, slots: true, scroll: [300, 300], visible: ["supporting", "main"] }, true], "the side changed before definition: the server's cells and slots are kept and moved, with their scroll");
    await turned.page.close();
    checked += 2;
  }

  // Moved into another document (a same-origin frame): it is wired there, styled there, and
  // the page rule is adopted there. A tree made by script, and one the server wrote.
  for (const [how, markup, when] of [["made by script", written("", BOTH), "first"], ["from the server", served("", BOTH), "later"]] as const) {
    const moved = await open(markup, 900, when);
    if (when === "later") await moved.define();
    const there = await moved.page.evaluate(async () => {
      const host = document.getElementById("s") as ScaffoldElement;
      const frame = document.createElement("iframe");
      frame.style.cssText = "width:900px;height:300px;border:0";
      document.body.append(frame);
      const other = frame.contentDocument as Document;
      other.body.style.cssText = "margin:0;height:300px";
      let thrown = "";
      try {
        other.body.append(host);
      } catch (error) {
        thrown = String(error);
      }
      await new Promise((done) => (frame.contentWindow as Window).requestAnimationFrame(() => (frame.contentWindow as Window).requestAnimationFrame(done)));
      const list = other.getElementById("list") as HTMLElement;
      const detail = other.getElementById("detail") as HTMLElement;
      return {
        thrown,
        widths: [Math.round(list.getBoundingClientRect().width), Math.round(detail.getBoundingClientRect().width)],
        visible: host.visible,
        accepted: host.show("detail"),
        rule: other.adoptedStyleSheets.length,
      };
    });
    assert.deepEqual(there, { thrown: "", widths: [360, 468], visible: ["list", "detail"], accepted: true, rule: 1 }, `${how}, moved into another document: laid out, wired, the page rule adopted there`);
    assert.equal(await moved.page.evaluate(() => { const host = (document.querySelector("iframe") as HTMLIFrameElement).contentDocument!.getElementById("s") as ScaffoldElement; host.setAttribute("pane", "detail"); return host.pane; }), "detail", `${how}, in the other document: it answers a written pane`);
    await moved.page.close();
    checked += 2;
  }

  // A document that refuses adopted stylesheets still gets the page rule as scoped text.
  {
    const refused = await open(written("", BOTH), 900);
    const errors: string[] = [];
    refused.page.on("pageerror", (error) => errors.push(error.message));
    const there = await refused.page.evaluate(async () => {
      const host = document.getElementById("s") as ScaffoldElement;
      const frame = document.createElement("iframe");
      frame.style.cssText = "width:900px;height:300px;border:0";
      document.body.append(frame);
      const other = frame.contentDocument as Document;
      other.body.style.cssText = "margin:0;height:300px";
      Object.defineProperty(other, "adoptedStyleSheets", { get: () => [], set: () => { throw new Error("refused"); } });
      other.body.append(host);
      host.remove();
      other.body.append(host);
      await new Promise((done) => (frame.contentWindow as Window).requestAnimationFrame(() => (frame.contentWindow as Window).requestAnimationFrame(done)));
      return { visible: host.visible, accepted: host.show("detail"), pane: host.pane, styles: other.head.querySelectorAll("style").length };
    });
    assert.deepEqual(there, { visible: ["list", "detail"], accepted: true, pane: "detail", styles: 1 }, "where the page rule cannot be adopted, the element is still wired and installs the rule as text");
    assert.deepEqual(errors, [], "a refused page sheet reaches no page error handler");
    await refused.page.close();
    checked += 1;
  }

  // A silent write during focus wins. An accepted request reports its committed
  // selection once, even if the listener has already removed the selection.
  for (const writer of ["attribute", "property", "request"] as const) {
    const opened = await open(written("", BOTH), 500);
    const outcome = await opened.page.evaluate((writer) => {
      const host = document.getElementById("s") as ScaffoldElement;
      const pane = () => [host.pane, host.getAttribute("pane"), host.visible];
      (document.getElementById("list-in") as HTMLElement).focus();
      let atFocus: ReturnType<typeof pane> | undefined;
      host.shadowRoot!.querySelector(".mtrl-scaffold__pane--detail")!.addEventListener("focus", () => {
        atFocus = pane();
        host.removeAttribute("pane");
      }, { once: true });
      let accepted: boolean | null = null;
      if (writer === "attribute") host.setAttribute("pane", "detail");
      else if (writer === "property") host.pane = "detail";
      else accepted = host.show("detail");
      return { atFocus, after: pane(), accepted };
    }, writer);
    assert.deepEqual(outcome, { atFocus: ["detail", "detail", ["detail"]], after: ["list", null, ["list"]], accepted: writer === "request" ? true : null }, writer);
    assert.deepEqual(await opened.log(), writer === "request" ? [
      "panerequest:detail:list", "panechange:detail:detail [pane=null]",
    ] : [], writer);
    await opened.page.close();
    checked++;
  }

  for (const prevent of [false, true]) {
    const opened = await open(written("", BOTH), 500);
    const outcome = await opened.page.evaluate((prevent) => {
      const host = document.getElementById("s") as ScaffoldElement;
      let before: string | undefined;
      host.addEventListener("panerequest", (event) => {
        before = host.pane;
        if (prevent) event.preventDefault();
        host.pane = "detail";
      }, { once: true });
      return [host.show("detail"), before, host.pane, host.getAttribute("pane")];
    }, prevent);
    assert.deepEqual(outcome, [false, "list", "detail", "detail"], "a listener's silent selection fulfills a pending request");
    assert.deepEqual(await opened.log(), ["panerequest:detail:list"]);
    await opened.page.close();
    checked++;
  }

  // The subclass runs before the base reaction. Its same-value write and
  // later invalid value, removal, and matching write all run in one task.
  for (const writeAgain of [false, true]) {
    const opened = await open("", 500);
    const outcome = await opened.page.evaluate(({ markup, writeAgain }) => {
      type BaseConstructor = { new(): ScaffoldElement & { attributeChangedCallback(name: string, old: string | null, value: string | null): void } };
      const Base = customElements.get("m-scaffold") as BaseConstructor;
      let first = true;
      const writes: [string | null, string | null][] = [];
      customElements.define("x-scaffold", class extends Base {
        override attributeChangedCallback(name: string, old: string | null, value: string | null) {
          if (name === "pane") writes.push([old, value]);
          if (first && name === "pane" && value === "detail") {
            first = false;
            this.setAttribute("pane", value);
            this.setAttribute("pane", "unknown");
            this.removeAttribute("pane");
            if (writeAgain) this.setAttribute("pane", "detail");
          }
          super.attributeChangedCallback(name, old, value);
        }
      });
      document.getElementById("wrap")!.innerHTML = markup.replaceAll("m-scaffold", "x-scaffold");
      const host = document.getElementById("s") as ScaffoldElement;
      return { accepted: host.show("detail"), pane: host.pane, attr: host.getAttribute("pane"), writes };
    }, { markup: written("", BOTH), writeAgain });
    assert.deepEqual(outcome, {
      accepted: true, pane: writeAgain ? "detail" : "list", attr: writeAgain ? "detail" : null,
      writes: [[null, "detail"], ["detail", "detail"], ["detail", "unknown"], ["unknown", "detail"], ["detail", null], ...(writeAgain ? [[null, "detail"]] : [])],
    }, "the tagged correction stays inside its call and never swallows the later authored write");
    assert.deepEqual(await opened.log(), ["panerequest:detail:list", `panechange:detail:detail [pane=${outcome.attr}]`]);
    await opened.page.close();
    checked++;
  }

  // Width reports still describe both observed fits when a size reaction
  // changes the frame and asks for a pane before the observer can report.
  for (const first of ["size", "pane"] as const) {
    const opened = await open("", 900);
    await opened.page.evaluate(({ markup, first }) => {
      type BaseConstructor = { new(): ScaffoldElement & { attributeChangedCallback(name: string, old: string | null, value: string | null): void }; observedAttributes: string[] };
      const Base = customElements.get("m-scaffold") as BaseConstructor;
      const wrap = document.getElementById("wrap") as HTMLElement;
      customElements.define("x-scaffold", class extends Base {
        static override observedAttributes = [...Base.observedAttributes, "size"];
        override attributeChangedCallback(name: string, old: string | null, value: string | null) {
          if (first === "size" && name === "size" && value === "medium") {
            wrap.style.width = "900px";
            this.show("detail");
          }
          if (first === "pane" && name === "pane" && value === "detail") wrap.style.width = "700px";
          super.attributeChangedCallback(name, old, value);
        }
      });
      wrap.innerHTML = markup.replaceAll("m-scaffold", "x-scaffold");
    }, { markup: written("", BOTH), first });
    await opened.settle();
    if (first === "size") await opened.resize(700);
    else await opened.host((host) => host.show("detail"));
    await opened.settle();
    assert.deepEqual(await opened.log(), first === "size" ? [
      "panerequest:detail:list", "panechange:detail:list+detail [pane=detail]",
      "sizechange:medium [size=medium]", "panechange:list:list [pane=detail]",
      "sizechange:expanded [size=expanded]", "panechange:detail:list+detail [pane=detail]",
    ] : [
      "panerequest:detail:list", "panechange:detail:list+detail [pane=detail]",
      "sizechange:medium [size=medium]", "panechange:detail:detail [pane=detail]",
    ], first);
    await opened.page.close();
    checked++;
  }

  {
    const opened = await open(served('pane="detail"', BOTH, { pane: "detail" }), 500, "later");
    await cells(opened.page);
    await opened.host((host) => { host.pane = "list"; });
    await opened.define();
    assert.deepEqual([(await opened.read()).pane, (await opened.read()).paneAttribute, await sameCells(opened.page)], ["list", "list", true], "an own property wins without rebuilding the server's cells");
    assert.deepEqual(await opened.log(), []);
    await opened.page.close();
    checked++;
  }

  {
    const opened = await open(written("", BOTH), 500);
    const outcome = await opened.page.evaluate(async () => {
      const host = document.getElementById("s") as ScaffoldElement;
      const adapter = (window as unknown as {
        scaffoldAdapter: { described: ReturnType<typeof import("../src/elements/adapter").describe>; writeDefaults: typeof import("../src/elements/adapter").writeDefaults; writeLive: typeof import("../src/elements/adapter").writeLive };
      }).scaffoldAdapter;
      const mutations = new MutationObserver(() => {});
      mutations.observe(host, { attributes: true, attributeFilter: ["pane"], attributeOldValue: true });
      adapter.writeDefaults(host, adapter.described, () => undefined);
      adapter.writeLive(host, adapter.described, (prop) => prop === "pane" ? "list" : undefined);
      host.pane = "list";
      const before = [host.getAttribute("pane"), mutations.takeRecords().length];
      host.addEventListener("panechange", () => {
        const current = host.pane;
        host.pane = current;
        queueMicrotask(() => { host.pane = current; });
      }, { once: true });
      host.show("detail");
      adapter.writeDefaults(host, adapter.described, (prop) => prop === "defaultPane" ? "detail" : undefined);
      const writes = mutations.takeRecords().map(record => record.oldValue);
      await Promise.resolve();
      const after = [host.pane, host.getAttribute("pane"), writes, mutations.takeRecords().length];
      mutations.disconnect();
      return { before, after };
    });
    assert.deepEqual(outcome, { before: [null, 0], after: ["detail", "detail", [null], 0] }, "adapter write-back and a same-value property assignment leave no extra mutation");
    assert.deepEqual(await opened.log(), ["panerequest:detail:list", "panechange:detail:detail [pane=detail]"]);
    await opened.page.close();
    checked++;
  }

  {
    const opened = await open(written('layout="supporting-pane"', pane("main") + pane("supporting")), 900);
    const outcome = await opened.page.evaluate(() => {
      const host = document.getElementById("s") as ScaffoldElement;
      host.remove();
      host.supportingPosition = "leading";
      const written = host.supportingPosition;
      host.removeAttribute("supporting-position");
      const removed = host.supportingPosition;
      host.supportingPosition = "leading";
      document.getElementById("wrap")!.append(host);
      return [written, removed, host.supportingPosition, host.visible];
    });
    assert.deepEqual(outcome, ["leading", "trailing", "leading", ["supporting", "main"]], "detached side follows the attribute, and reconnect applies that side");
    assert.deepEqual(await opened.log(), []);
    await opened.page.close();
    checked++;
  }

  {
    const opened = await open("", 500);
    const errors: string[] = [];
    opened.page.on("pageerror", (error) => errors.push(error.message));
    const outcome = await opened.page.evaluate((markup) => {
      const holder = document.createElement("div");
      holder.innerHTML = markup;
      const host = holder.firstElementChild as ScaffoldElement;
      Object.defineProperty(host.shadowRoot, "adoptedStyleSheets", { get: () => { throw Error("refused shadow sheet"); } });
      document.getElementById("wrap")!.append(host);
      return [host.show("detail"), host.visible, host.shadowRoot!.querySelectorAll("style").length];
    }, written("", BOTH));
    assert.deepEqual(outcome, [true, ["detail"], 1], "a refused shadow sheet falls back to text before the first request");
    assert.deepEqual(errors, []);
    await opened.page.close();
    checked++;
  }

  {
    const linked = await open(written("", BOTH), 900, "later");
    const stylesheet = "https://scaffold.test/pending.css";
    let release = () => {};
    const pending = new Promise<void>(resolve => { release = resolve; });
    try {
      await linked.page.route(stylesheet, async route => {
        await pending;
        await route.fulfill({ contentType: "text/css", body: SCAFFOLD_HOST_STYLES + css });
      });
      const requested = linked.page.waitForRequest(stylesheet);
      await linked.page.evaluate(href => {
        const host = document.getElementById("s")!;
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        host.attachShadow({ mode: "open" }).append(link);
      }, stylesheet);
      await requested;
      await linked.page.evaluate(() => (window as unknown as { defineScaffold: () => string }).defineScaffold());
      const before = await linked.host(host => {
        const root = host.shadowRoot!;
        return [root.querySelector("link")!.sheet === null, root.adoptedStyleSheets.length];
      });
      assert.deepEqual(before, [true, 0], "a pending link keeps zero adopted base sheets");
      release();
      await linked.page.waitForFunction(() => document.getElementById("s")!.shadowRoot!.querySelector("link")!.sheet !== null);
      assert.deepEqual((await linked.read()).widths, { list: 360, detail: 468 }, "the linked stylesheet lays out the panes when it loads");
    } finally {
      release();
      await linked.page.close();
    }
    checked++;
  }

  // A value that is not a pane of the layout is corrected on the host to the pane in force,
  // by attribute and by property; out of the page the property does not echo it; and a
  // changed layout leaves the host saying the new layout's pane.
  {
    const odd = await open(written('pane="detail"', BOTH + pane("feed")), 500);
    await odd.host((host) => { host.pane = "unknown" as never; });
    assert.deepEqual([(await odd.read()).pane, (await odd.read()).paneAttribute, (await odd.read()).visible], ["detail", "detail", ["detail"]], "a property that is not a pane: the host still says the pane in force");
    await odd.host((host) => host.setAttribute("pane", "nope"));
    assert.deepEqual([(await odd.read()).pane, (await odd.read()).paneAttribute], ["detail", "detail"], "an attribute that is not a pane: corrected to the pane in force");
    const away = await odd.page.evaluate(() => {
      const host = document.getElementById("s") as ScaffoldElement;
      const parent = host.parentNode as Node;
      host.remove();
      host.setAttribute("pane", "nope");
      const said = host.pane;
      host.setAttribute("pane", "detail");
      parent.appendChild(host);
      return said;
    });
    assert.equal(away, "list", "out of the page, a value that is not a pane is read as the layout's first pane");
    await odd.host((host) => { host.layout = "feed"; });
    await odd.settle();
    assert.deepEqual([(await odd.read()).pane, (await odd.read()).paneAttribute, (await odd.read()).visible], ["feed", "feed", ["feed"]], "the layout changed: the host says the new layout's pane");
    await odd.page.close();
    const wrong = await open(written('pane="unknown"', BOTH), 900);
    await wrong.resize(700);
    assert.deepEqual([(await wrong.read()).paneAttribute, await wrong.log()], ["list", ["sizechange:medium [size=medium]", "panechange:list:list [pane=list]"]], "a pane that is not one in the markup is corrected when the element is wired, not at a later report");
    await wrong.page.close();
    checked += 5;
  }

  // The supporting side as it is written reaches the controller in supporting-pane only:
  // a side that is not one is said in development; a side on another layout is not a fault.
  {
    const said = (warnings: string[]): number => warnings.filter((text) => /Scaffold/.test(text) && /side/.test(text)).length;
    const centred = await open(written('layout="supporting-pane"', pane("main") + pane("supporting")), 900, "first", true);
    await centred.host((host) => { host.supportingPosition = "center" as never; });
    assert.deepEqual([said(centred.warnings), (await centred.read()).visible], [1, ["main", "supporting"]], "supporting=center: said once, the side in force unchanged");
    await centred.page.close();
    const early = await open(written("", BOTH), 900, "first", true);
    await early.host((host) => { host.supportingPosition = "leading"; });
    assert.equal(said(early.warnings), 0, "a side written on list-detail is not a fault");
    await early.page.close();
    checked += 2;
  }

  // The scaffold's root does not delegate focus. A press in the frame's margin, beside the
  // panes, focuses nothing: with delegated focus the first pane's container would take it.
  // A press on a pane's own empty space focuses that pane's container, which shows no ring
  // and scrolls nothing.
  for (const [how, markup, when] of [["made by script", written("", `<div slot="list" id="list" style="height:100%"></div>` + pane("detail")), "first"], ["from the server", served("", `<div slot="list" id="list" style="height:100%"></div>` + pane("detail")), "later"]] as const) {
    const pressed = await open(markup, 900, when);
    if (when === "later") await pressed.define();
    const where = await pressed.page.evaluate(() => (document.getElementById("s") as HTMLElement).getBoundingClientRect().top);
    await pressed.page.mouse.click(10, where + 150);
    const margin = await pressed.page.evaluate(() => {
      const host = document.getElementById("s") as HTMLElement;
      return { delegates: host.shadowRoot!.delegatesFocus, active: document.activeElement === document.body, inside: host.shadowRoot!.activeElement === null };
    });
    assert.deepEqual(margin, { delegates: false, active: true, inside: true }, `${how}: a press in the margin focuses nothing`);
    await pressed.page.mouse.click(150, where + 150);
    const inPane = await pressed.page.evaluate(() => {
      const cell = (document.getElementById("s") as HTMLElement).shadowRoot!.activeElement as HTMLElement | null;
      return { on: cell?.getAttribute("aria-label") ?? null, ring: cell ? getComputedStyle(cell).outlineStyle : null, scrolled: cell ? Math.round(cell.scrollTop) : null };
    });
    assert.deepEqual(inPane, { on: "List", ring: "none", scrolled: 0 }, `${how}: a press on a pane's empty space focuses its container, with no ring and no scroll`);
    await pressed.page.close();
    checked += 2;
  }

  // The development warning reaches the element's slots: a slotted region that leaves the
  // panes under 320px is said once; a region that leaves them room is not.
  {
    const region = (width: number): string => `<div slot="leading" style="width:${width}px;height:100%"></div>`;
    const narrow = await open(written("", BOTH + region(400)), 700, "first", true);
    assert.deepEqual(narrow.warnings.map((text) => /Scaffold/.test(text) && /320px/.test(text)), [true], "a slotted 400px region at 700px: one warning that names the 320px");
    await narrow.page.close();
    const roomy = await open(written("", BOTH + region(200)), 700, "first", true);
    assert.deepEqual(roomy.warnings, [], "a slotted 200px region at 700px: nothing said");
    await roomy.page.close();
    checked += 2;
  }

  // A scaffold in a pane of another: each answers to its own frame and its own state.
  {
    const inner = `<div slot="detail" id="detail"><div style="width:400px;height:100%"><m-scaffold id="inner"><div slot="list" id="inner-list"></div><div slot="detail" id="inner-detail"></div></m-scaffold></div></div>`;
    const nested = await open(written('pane="detail"', pane("list") + inner), 900);
    const reading = await nested.page.evaluate(() => {
      const outer = document.getElementById("s") as ScaffoldElement;
      const within = document.getElementById("inner") as ScaffoldElement;
      const rendered = (id: string): boolean => (document.getElementById(id) as HTMLElement).getClientRects().length > 0;
      return { outer: [outer.size, outer.pane, outer.visible.join("+")], inner: [within.size, within.pane, within.visible.join("+")], rendered: [rendered("inner-list"), rendered("inner-detail")] };
    });
    assert.deepEqual(reading, { outer: ["expanded", "detail", "list+detail"], inner: ["compact", "list", "list"], rendered: [true, false] }, "nested: the inner element's class is its own frame's and its selection its own");
    await nested.page.close();
    checked += 1;
  }

  // An app bar in the top region is in the flow: the row is the bar's height and the panes
  // start under it. Slotted directly and inside one wrapper, as an adapter writes it; a bar
  // nested in a pane is left alone; in an app's own shadow root; with another tag prefix.
  {
    const bar = (prefix = "m"): string => `<${prefix}-app-bar slot="top" headline="Inbox" id="bar"></${prefix}-app-bar>`;
    const measure = (page: Page): Promise<{ row: number; pane: number; position: string; inner: string | null }> => page.evaluate(() => {
      const find = (id: string): HTMLElement | null => {
        const app = document.getElementById("app");
        return (app?.shadowRoot ?? (window as unknown as { appRoot?: ShadowRoot }).appRoot ?? document).getElementById(id) as HTMLElement | null;
      };
      const host = find("s") as HTMLElement;
      const part = (element: HTMLElement | null): string | null =>
        element?.shadowRoot ? getComputedStyle(element.shadowRoot.querySelector("[part~='top-app-bar']") as HTMLElement).position : null;
      const top = host.shadowRoot!.querySelector(".mtrl-scaffold__top") as HTMLElement;
      return {
        row: Math.round(top.getBoundingClientRect().height),
        pane: Math.round((find("list") as HTMLElement).getBoundingClientRect().top - host.getBoundingClientRect().top),
        position: part(find("bar")) as string,
        inner: part(find("inner-bar")),
      };
    });
    const withBar = async (markup: string, bars: string[] = ["m"]) => {
      const opened = await open("", 900);
      await opened.page.evaluate(({ markup, bars }: { markup: string; bars: string[] }) => {
        const w = window as unknown as { defineScaffold: (o?: object) => string; defineAppBar: (o?: object) => string };
        for (const prefix of bars) { w.defineAppBar({ prefix }); w.defineScaffold({ prefix }); }
        (document.getElementById("wrap") as HTMLElement).innerHTML = markup;
      }, { markup, bars });
      await opened.settle();
      return opened;
    };

    const direct = await withBar(written("", bar() + BOTH));
    assert.deepEqual(await measure(direct.page), { row: 64, pane: 64, position: "relative", inner: null }, "an app bar slotted in top: a 64px row, the panes under it");
    await direct.page.close();

    const wrapped = await withBar(written("", `<span slot="top" style="display:contents"><m-app-bar headline="Inbox" id="bar"></m-app-bar></span>` + BOTH));
    assert.deepEqual(await measure(wrapped.page), { row: 64, pane: 64, position: "relative", inner: null }, "the bar inside one wrapper, as an adapter writes it");
    await wrapped.page.close();

    // A bar inside a pane is the app's own business: it keeps the position it had.
    const lone = await withBar(`<div style="position:relative;height:100px"><m-app-bar headline="Alone" id="bar"></m-app-bar></div>`.replace("</div>", `</div>${written("", BOTH)}`));
    const alone = (await measure(lone.page)).position;
    await lone.page.close();
    assert.notEqual(alone, "static", "control: outside a scaffold the bar is not in the flow");
    const inside = await withBar(written("", bar() + `<div slot="list" id="list"><m-app-bar headline="Nested" id="inner-bar"></m-app-bar></div>` + pane("detail")));
    assert.deepEqual([(await measure(inside.page)).position, (await measure(inside.page)).inner], ["relative", alone], "a bar inside a pane keeps the position it has outside a scaffold");
    await inside.page.close();

    // A bar inside the slotted bar is not the one the rule is for.
    const within = await withBar(written("", `<m-app-bar slot="top" headline="Inbox" id="bar"><m-app-bar slot="trailing" headline="In" id="inner-bar"></m-app-bar></m-app-bar>` + BOTH));
    assert.deepEqual([(await measure(within.page)).position, (await measure(within.page)).inner], ["relative", alone], "a bar nested in the slotted bar keeps the position it has outside a scaffold");
    await within.page.close();
    checked += 1;

    // In a shadow root the app owns, the rule is adopted into that root.
    const owned = await open("", 900);
    await owned.page.evaluate(({ markup }: { markup: string }) => {
      const w = window as unknown as { defineScaffold: () => string; defineAppBar: () => string; appRoot: ShadowRoot };
      w.defineAppBar();
      w.defineScaffold();
      const app = document.createElement("div");
      app.style.cssText = "display:block;height:100%";
      (document.getElementById("wrap") as HTMLElement).append(app);
      w.appRoot = app.attachShadow({ mode: "closed" });
      w.appRoot.innerHTML = markup;
    }, { markup: written("", bar() + BOTH) });
    await owned.settle();
    assert.deepEqual(await measure(owned.page), { row: 64, pane: 64, position: "relative", inner: null }, "in an app's own shadow root, closed: the rule is adopted there");
    assert.equal(await owned.page.evaluate(() => document.adoptedStyleSheets.length), 0, "and not into the document, where no scaffold stands");
    await owned.page.close();

    // Another tag prefix: the rule names that prefix's tags.
    const prefixed = await withBar(`<x-scaffold id="s">${bar("x")}${BOTH}</x-scaffold>`, ["x"]);
    assert.deepEqual(await measure(prefixed.page), { row: 64, pane: 64, position: "relative", inner: null }, "with the tag prefix x: x-scaffold and x-app-bar");
    await prefixed.page.close();
    checked += 7;
  }

  // Every layout, both positions and every pane, from the panes and positions
  // the scaffold exports, with a label that needs escaping. The tree the
  // element built serialises to the server string. Both writers take
  // ScaffoldTreeOptions. One attribute changed in either writer's result fails
  // the comparison. This file is what `scaffold:check` runs.
  {
    const raw = "a\"b<c&d\r";
    const changed = (markup: string): string => markup.replace('role="group"', 'role="region"');
    let drifted = false;
    for (const layout of Object.keys(PANES) as (keyof typeof PANES)[]) {
      for (const side of SUPPORTING_POSITIONS) {
        for (const pane of PANES[layout]) {
          const names = PANES[layout];
          const labels = Object.fromEntries(names.map((name) => [name, raw]));
          const options: ScaffoldTreeOptions = { layout, supportingPosition: side, pane, labels };
          const expected = scaffoldTree(options);
          const page = await browser.newPage();
          await page.setContent("<!doctype html><body></body>");
          await page.addScriptTag({ content: js });
          const actual = await page.evaluate(({ layout, side, pane, raw, names }) => {
            (window as unknown as { defineScaffold: () => string }).defineScaffold();
            const host = document.createElement("m-scaffold");
            host.setAttribute("layout", layout);
            host.setAttribute("supporting-position", side);
            host.setAttribute("pane", pane);
            for (const name of names) host.setAttribute(`${name}-label`, raw);
            document.body.append(host);
            const escapeText = (text: string): string => text.replace(/[&<"\r]/g, (c) => `&#${c.charCodeAt(0)};`);
            const write = (node: Element): string => {
              const attrs = [...node.attributes].map((attribute) => ` ${attribute.name}="${escapeText(attribute.value)}"`).join("");
              return `<${node.localName}${attrs}>${[...node.children].map((child) => write(child)).join("")}</${node.localName}>`;
            };
            return write(host.shadowRoot!.querySelector(".mtrl-scaffold")!);
          }, { layout, side, pane, raw, names: [...names] });
          assert.equal(actual, expected, `${layout}, ${side}, pane ${pane}: the element tree is the server string`);
          if (!drifted) {
            assert.notEqual(changed(expected), actual, "one attribute changed in the string writer is not the element tree");
            assert.notEqual(changed(actual), expected, "one attribute changed in the element tree is not the server string");
            drifted = true;
            checked += 2;
          }
          await page.close();
          checked++;
        }
      }
    }
  }

  // A served tree with one attribute wrong is kept as it is. Nothing at run
  // time would show that drift: the panes still show. The parity test is what
  // compares the two writers, so it is not redundant.
  {
    const tree = scaffoldTree({ layout: "list-detail", pane: "list" }).replace('role="group"', 'role="region"');
    const markup = `<m-scaffold id="s" layout="list-detail"><template shadowrootmode="open"><style>${SCAFFOLD_HOST_STYLES}${css}</style>${tree}</template>${BOTH}</m-scaffold>`;
    const kept = await open(markup, 900, "later");
    await kept.page.evaluate(() => {
      (window as unknown as { root: Element | null }).root = document.getElementById("s")!.shadowRoot!.querySelector(".mtrl-scaffold");
    });
    await kept.define();
    const outcome = await kept.page.evaluate(() => {
      const root = document.getElementById("s")!.shadowRoot!.querySelector(".mtrl-scaffold");
      const roles = [...(root?.querySelectorAll(".mtrl-scaffold__pane") ?? [])].map((node) => node.getAttribute("role"));
      return { kept: root !== null && root === (window as unknown as { root: Element | null }).root, roles };
    });
    assert.deepEqual(outcome, { kept: true, roles: ["region", "group"] }, "a served tree with one attribute wrong is kept as it is");
    assert.deepEqual((await kept.read()).visible, ["list", "detail"], "and the panes still show, so nothing at run time shows the drift");
    await kept.page.close();
    checked += 2;
  }

  // The header, not a meta tag. A client-created scaffold builds, a layout
  // change builds the other tree, and a served scaffold keeps its root. The
  // control is a string assigned to a template: where the header is enforced,
  // that assignment throws.
  {
    const csp = { "Content-Security-Policy": "require-trusted-types-for 'script'" };
    const page = await browser.newPage();
    await page.route("http://scaffold.local/**", async (route) => {
      const url = route.request().url();
      if (url.endsWith("/app.js")) await route.fulfill({ contentType: "text/javascript", headers: csp, body: js });
      else await route.fulfill({
        contentType: "text/html",
        headers: csp,
        body: `<!doctype html><body>${served("", "")}<div id="made"></div><script src="/app.js"></script><script>
const host = document.getElementById("s");
const before = host.shadowRoot.querySelector(".mtrl-scaffold");
const probe = document.createElement("template");
let probeError = null;
try { probe.innerHTML = "<div></div>"; } catch (caught) { probeError = caught instanceof Error ? caught.name : "thrown"; }
window.defineScaffold();
const after = host.shadowRoot.querySelector(".mtrl-scaffold");
let built;
try {
  const made = document.createElement("m-scaffold");
  document.getElementById("made").append(made);
  const first = made.shadowRoot.querySelector(".mtrl-scaffold").getAttribute("data-layout");
  made.setAttribute("layout", "feed");
  const next = made.shadowRoot.querySelector(".mtrl-scaffold");
  built = { error: null, first, next: next.getAttribute("data-layout"), feed: !!next.querySelector(".mtrl-scaffold__pane--feed") };
} catch (caught) { built = { error: caught instanceof Error ? caught.name : "thrown" }; }
window.result = { kept: before === after, probeError, built };
</script></body>`,
      });
    });
    await page.goto("http://scaffold.local/");
    const state = await page.evaluate(() => (window as unknown as { result: { kept: boolean; probeError: string | null; built: { error: string | null; first?: string; next?: string; feed?: boolean } } }).result);
    console.log(`  ${requested}: require-trusted-types-for ${state.probeError ? `enforced (${state.probeError})` : "not enforced"}`);
    assert.equal(state.built.error, null, "a client-created scaffold builds");
    assert.equal(state.built.first, "list-detail", "the first tree is list-detail");
    assert.deepEqual([state.built.next, state.built.feed], ["feed", true], "a layout change builds the other tree");
    assert.equal(state.kept, true, "a served scaffold keeps its root");
    await page.close();
    checked += 4;
  }

  console.log(`ok scaffold element (${requested}): ${checked} checks`);
} finally {
  await browser.close();
}
});
