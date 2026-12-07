// The scaffold's server entry: the element's markup written in strings, with no
// DOM, no registry and no factory run. The spec's cases 48, 49 and 51, over
// that markup and not over a tree the check writes by hand:
//
//   48  the element as the entry renders it, script blocked, at 500, 700, 900
//       and 1300 px: the panes where the stylesheet's table puts them; an
//       empty region takes no space; pane="detail" at 500 px shows the detail;
//       an app bar in `top` is in the flow at first paint, from the page rule
//       the entry writes as the host's first light child (the row is 0 without
//       it); a press in the frame's margin focuses nothing (with delegated
//       focus it focuses the first pane — the mutation).
//   49  the package part (scripts/check-scaffold-server-package.ts): the
//       default server entry still rejects the scaffold's tag and carries none
//       of it, and the scaffold's own entry registers its stylesheet itself.
//   51  a late upgrade of the entry's markup keeps a pane's scroll, a field's
//       focus and typed value, and a live property set before definition; the
//       cells and slots are the same nodes; reconnected, one request and one
//       report; the entry's page rule and the element's adopted copy stay two.
//
//   bun run scripts/check-scaffold-server.ts                    the package check, then the three engines
//   bun run scripts/check-scaffold-server.ts --engine=firefox   one engine (chromium, firefox or webkit)
//
// Every expected width is arithmetic from the documented values, as in
// scripts/check-scaffold.ts: margins 16px under 600px and 24px from 600px, a
// 24px gap, a fixed pane of 360px from 840px and 412px from 1200px, and a
// flexible pane that keeps 320px or is not shown.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Browser, type Page } from "playwright";
import * as sass from "sass";
import { scaffoldTree, type ScaffoldElement } from "../src/components/scaffold/element";
import { renderScaffold, scaffoldTemplate } from "../src/components/scaffold/server";
import { preupgradeSheet, registerStyles, retagPreupgrade } from "../src/elements/styles";
import { pruneStyles } from "../src/ssr/prune-styles";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const named = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1];
if (!named) {
  const runs = [
    ["scripts/check-scaffold-server-package.ts"],
    ...Object.keys(engines).map((engine) => ["scripts/check-scaffold-server.ts", `--engine=${engine}`]),
  ];
  for (const args of runs) {
    const run = Bun.spawnSync(["bun", "run", ...args], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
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
// The app bar's pre-upgrade box, as a server page links it beside the entry's
// markup. The scaffold has no pre-upgrade partial of its own (its box is the
// declarative root's `:host`), so only the bar's rules are needed here.
const preupgrade = `<style>${preupgradeSheet(compile("elements/app-bar"))}</style>`;
// The renderer reads the registry, as importing `material/elements/css/scaffold` fills it.
registerStyles({ scaffold: css });

const element = await Bun.build({
  entrypoints: ["scaffold-server-element-entry.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "scaffold-server-check",
    setup(plugin) {
      plugin.onResolve({ filter: /^scaffold-server-element-entry\.ts$/ }, () => ({ path: resolve(root, "scaffold-server-element-entry.ts") }));
      plugin.onLoad({ filter: /scaffold-server-element-entry\.ts$/ }, () => ({
        contents: `import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles({ scaffold: ${JSON.stringify(css)} });
window.defineScaffold = defineScaffold;
`,
        loader: "ts",
      }));
    },
  }],
});
assert(element.success, String(element.logs));
const js = await element.outputs[0]!.text();

/** A pane the app gives: a field and enough under it to scroll. */
const pane = (slot: string): string => `<div slot="${slot}" id="${slot}"><input id="${slot}-in"><div style="height:2000px"></div></div>`;
const BOTH = pane("list") + pane("detail");

const browser: Browser = await engines[requested as keyof typeof engines].launch({ headless: true });
let checked = 0;
const tenths = (value: number | null | undefined): number | null => value === null || value === undefined ? null : Math.round(value * 10) / 10;
/** A page holding the entry's markup, no script. */
const shell = (width: number, markup: string): string =>
  `<!doctype html><html><head><style>body{margin:0}#wrap{height:400px;width:${width}px}</style>${preupgrade}</head><body><div id="wrap">${markup}</div></body></html>`;

try {
  const widths = async (page: Page, ids: string[]): Promise<Record<string, number | null>> => {
    const result: Record<string, number | null> = {};
    for (const id of ids) result[id] = tenths((await page.locator(`#${id}`).first().boundingBox())?.width);
    return result;
  };

  const card = renderScaffold({
    id: "card", layout: "supporting-pane", "two-pane-min-width": 560, "fixed-pane-width": 216,
    style: "--mtrl-scaffold-margin-leading:0px;--mtrl-scaffold-margin-trailing:0px",
  }, pane("main") + pane("supporting"));
  for (const [width, expected] of [[559, { main: 559, supporting: null }], [560, { main: 320, supporting: 216 }]] as const) {
    const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 900, height: 700 } });
    await page.setContent(shell(width, card));
    assert.deepEqual(await widths(page, ["main", "supporting"]), expected, "the served card lays out without script");
    if (width === 559) assert.equal(await page.getByRole("group", { name: "Supporting" }).count(), 0, "the hidden pane is excluded");
    await page.close();
    checked++;
  }
  {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    await page.setContent(shell(560, card));
    const host = page.locator("#card");
    const cells = host.locator(".mtrl-scaffold__pane");
    const first = await cells.first().elementHandle();
    const before = await widths(page, ["main", "supporting"]);
    await page.addScriptTag({ content: js });
    await page.evaluate(() => (window as unknown as { defineScaffold: () => string }).defineScaffold());
    assert.equal(await cells.first().evaluate((node, previous) => node === previous, first), true);
    assert.deepEqual(await widths(page, ["main", "supporting"]), before);
    assert.equal(await host.evaluate(node => node.shadowRoot!.adoptedStyleSheets.length), 0, "the server sheet is kept without a duplicate");
    await host.evaluate((node: ScaffoldElement) => { node.fixedPaneWidth = 217; });
    assert.deepEqual(await widths(page, ["main", "supporting"]), { main: 560, supporting: null });
    await host.evaluate((node: ScaffoldElement) => { node.fixedPaneWidth = 216; });
    assert.equal(await host.evaluate(node => node.shadowRoot!.adoptedStyleSheets.length), 0, "returning to the served tuple releases the constructed sheet");
    await first?.dispose();
    await page.close();
    checked++;
  }

  // CSP can keep the served <style> node but refuse to give it a stylesheet.
  {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    const headers = { "Content-Security-Policy": "style-src 'self'" };
    const strict = renderScaffold({
      id: "card", layout: "supporting-pane", "two-pane-min-width": 560, "fixed-pane-width": 216,
    }, pane("main") + pane("supporting"));
    await page.route("http://scaffold-csp.local/**", route => {
      const name = new URL(route.request().url()).pathname;
      if (name === "/app.js") return route.fulfill({ contentType: "text/javascript", headers, body: js });
      if (name === "/frame.css") return route.fulfill({
        contentType: "text/css", headers,
        body: "body{margin:0}#card{width:560px;height:400px;--mtrl-scaffold-margin-leading:0px;--mtrl-scaffold-margin-trailing:0px}",
      });
      return route.fulfill({ contentType: "text/html", headers, body: `<!doctype html><link rel="stylesheet" href="/frame.css">${strict}<script src="/app.js"></script>` });
    });
    await page.goto("http://scaffold-csp.local/");
    const card = page.locator("#card");
    const served = card.locator("style[data-scaffold-widths]");
    assert.equal(await served.evaluate(node => (node as HTMLStyleElement).sheet), null, "the policy blocks the served geometry sheet");
    await page.evaluate(() => (window as unknown as { defineScaffold: () => string }).defineScaffold());
    assert.deepEqual(await widths(page, ["main", "supporting"]), { main: 320, supporting: 216 }, "upgrade supplies scaffold styles after the CSP refusal");
    assert.equal(await card.evaluate(node => node.shadowRoot!.adoptedStyleSheets.length), 3, "both base sheets and the width sheet are adopted");
    await page.close();
    checked++;
  }

  // Case 48: the entry's markup with script blocked, each width in a fresh page
  // (a layout right only after a resize must not pass a cold load).
  for (const [width, selected, expected] of [
    [500, "", { list: 468, detail: null }],
    [700, "", { list: 652, detail: null }],
    [900, "", { list: 360, detail: 468 }],
    [1300, "", { list: 412, detail: 816 }],
    [500, "detail", { list: null, detail: 468 }],
  ] as Array<[number, string, Record<string, number | null>]>) {
    const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1400, height: 700 } });
    await page.setContent(shell(width, renderScaffold(selected ? { pane: selected } : {}, BOTH)));
    assert.deepEqual(await widths(page, ["list", "detail"]), expected, `${width}px, pane="${selected || "list"}": the panes the stylesheet's table puts; no script`);
    for (const [region, axis] of [["leading", "width"], ["trailing", "width"], ["top", "height"], ["bottom", "height"]] as Array<[string, "width" | "height"]>) {
      const box = await page.locator(`.mtrl-scaffold__${region}`).first().boundingBox();
      assert.equal(tenths(box?.[axis]) ?? 0, 0, `${width}px: an empty ${region} region takes no space`);
    }
    await page.close();
    checked++;
  }
  // The stylesheet is inlined by the entry: without it the two panes cannot sit
  // at 360 and 516, so the case bites (spec 48's mutation).
  {
    const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1400, height: 700 } });
    const bare = `<m-scaffold><template shadowrootmode="open">${scaffoldTree()}</template>${BOTH}</m-scaffold>`;
    await page.setContent(shell(900, bare));
    assert.notDeepEqual(await widths(page, ["list", "detail"]), { list: 360, detail: 468 }, "mutation: the tree without its stylesheet does not lay the page out");
    await page.close();
    checked++;
  }
  // An app bar in `top`, script blocked: the page rule the entry writes as the
  // host's first light child puts the bar in flow, in the document and in an
  // app element's declarative root, with the bar slotted directly or in the
  // wrapper React, Solid and Svelte write, and under another prefix. Without it
  // the row is 0.
  {
    const bar = `<m-app-bar slot="top" headline="Inbox"></m-app-bar>`;
    const wrapped = `<span slot="top" style="display:contents">${bar}</span>`;
    const page = async (head: string, markup: string, tag = "m-scaffold"): Promise<{ row: number | null; listTop: number | null }> => {
      const tab = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1400, height: 700 } });
      await tab.setContent(`<!doctype html><html><head><style>body{margin:0}#wrap{height:400px;width:700px}</style>${head}</head><body><div id="wrap">${markup}</div></body></html>`);
      const top = await tab.locator(".mtrl-scaffold__top").first().boundingBox();
      const list = await tab.locator("#list").first().boundingBox();
      const scaffold = await tab.locator(tag).first().boundingBox();
      await tab.close();
      return { row: tenths(top?.height) ?? 0, listTop: tenths((list?.y ?? 0) - (scaffold?.y ?? 0)) };
    };
    assert.deepEqual(await page(preupgrade, renderScaffold({}, bar + BOTH)), { row: 64, listTop: 64 }, "the bar is in the flow at first paint, from the entry's light-child rule");
    assert.deepEqual(await page(preupgrade, `<m-scaffold>${scaffoldTemplate({})}${bar}${BOTH}</m-scaffold>`), { row: 0, listTop: 0 }, "control: without the rule the row is 0");
    assert.deepEqual(await page(preupgrade, renderScaffold({}, wrapped + BOTH)), { row: 64, listTop: 64 }, "the wrapped bar, as React, Solid and Svelte write it");
    assert.deepEqual(await page(preupgrade, `<m-scaffold>${scaffoldTemplate({})}${wrapped}${BOTH}</m-scaffold>`), { row: 0, listTop: 0 }, "control: the wrapped bar without the rule is 0");
    // An app element's declarative root: the library's pre-upgrade sheet in that
    // root, the page rule only as the scaffold's light style child.
    const inRoot = (withRule: boolean): string =>
      `<x-app><template shadowrootmode="open"><style>${preupgradeSheet(compile("elements/app-bar"))}</style>${withRule ? renderScaffold({}, bar + BOTH) : `<m-scaffold>${scaffoldTemplate({})}${bar}${BOTH}</m-scaffold>`}</template></x-app>`;
    assert.deepEqual(await page("", inRoot(true)), { row: 64, listTop: 64 }, "in an app's own root the style child reaches that root");
    assert.deepEqual(await page("", inRoot(false)), { row: 0, listTop: 0 }, "control: the root without the rule");
    // Another prefix: x-scaffold and x-app-bar, the pre-upgrade sheet retagged.
    const prefixedHead = `<style>${preupgradeSheet(retagPreupgrade(compile("elements/app-bar"), "x"), ["x"])}</style>`;
    const prefixed = renderScaffold({}, `<x-app-bar slot="top"></x-app-bar>` + BOTH, { prefix: "x" });
    assert.deepEqual(await page(prefixedHead, prefixed, "x-scaffold"), { row: 64, listTop: 64 }, "another prefix's page rule reaches its own bar");
    assert.deepEqual(await page(prefixedHead, `<x-scaffold>${scaffoldTemplate({}, { prefix: "x" })}<x-app-bar slot="top"></x-app-bar>${BOTH}</x-scaffold>`, "x-scaffold"), { row: 0, listTop: 0 }, "control: another prefix without the rule is 0");
    checked += 8;
  }
  // The stylesheet is written unpruned, and the element keeps it: a pruned sheet
  // would lose the other layouts' rules when the layout changes at runtime. Both
  // pages are the entry's own markup, so a prune inside the root is this case.
  // The control registers a sheet pruned for the feed tree around that same
  // call and restores the real one after, even when the call throws. The
  // unpruned page shows the list, then the detail after show(); the pruned one
  // does not.
  {
    const children = `<div slot="feed">Feed</div><div slot="list" id="list">List</div><article slot="detail" id="detail">Detail</article>`;
    const serve = async (markup: string): Promise<{ afterLayout: string[]; afterShow: string[] }> => {
      const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
      await page.setContent(shell(500, markup));
      await page.addScriptTag({ content: js });
      await page.evaluate(() => { (window as unknown as { defineScaffold: () => string }).defineScaffold(); });
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const read = (): Promise<string[]> => page.evaluate(() => (document.getElementById("s") as unknown as ScaffoldElement).visible);
      await page.evaluate(() => { (document.getElementById("s") as unknown as { layout: string }).layout = "list-detail"; });
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const afterLayout = await read();
      await page.evaluate(() => { (document.getElementById("s") as unknown as { show: (pane: string) => boolean }).show("detail"); });
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const afterShow = await read();
      await page.close();
      return { afterLayout, afterShow };
    };
    assert.deepEqual(await serve(renderScaffold({ layout: "feed", id: "s" }, children)), { afterLayout: ["list"], afterShow: ["detail"] }, "unpruned: the layout change keeps its rules, the list then the detail");
    const feedClasses = new Set([...scaffoldTree({ layout: "feed" }).matchAll(/class="([^"]+)"/g)].flatMap((match) => match[1]!.split(/\s+/)));
    const pruned = pruneStyles(css, feedClasses);
    registerStyles({ scaffold: pruned });
    let controlMarkup: string;
    try {
      controlMarkup = renderScaffold({ layout: "feed", id: "s" }, children);
    } finally {
      registerStyles({ scaffold: css });
    }
    const control = await serve(controlMarkup);
    assert.notDeepEqual(control, { afterLayout: ["list"], afterShow: ["detail"] }, "control: a sheet pruned for the feed tree loses the list-detail rules");
    checked += 2;
  }
  // No delegated focus on the entry's root: a press in the frame's margin
  // focuses nothing; the mutation (the attribute on the template) focuses the
  // host and the first pane.
  {
    const press = async (delegates: boolean): Promise<{ document: string; shadow: string }> => {
      const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
      const markup = renderScaffold({}, BOTH);
      await page.setContent(shell(700, delegates ? markup.replace("<template shadowrootmode=\"open\">", "<template shadowrootmode=\"open\" shadowrootdelegatesfocus=\"\">") : markup));
      const box = (await page.locator("m-scaffold").first().boundingBox())!;
      await page.mouse.click(box.x + 8, box.y + 8);
      const reading = await page.evaluate(() => {
        const host = document.querySelector("m-scaffold") as HTMLElement;
        const shadow = host.shadowRoot?.activeElement as HTMLElement | null;
        return { document: (document.activeElement as HTMLElement)?.id || document.activeElement?.tagName || "none", shadow: shadow ? [...shadow.classList].join(" ") : "none" };
      });
      await page.close();
      return reading;
    };
    assert.deepEqual(await press(false), { document: "BODY", shadow: "none" }, "a press in the margin focuses nothing");
    assert.deepEqual(await press(true), { document: "M-SCAFFOLD", shadow: "mtrl-scaffold__pane mtrl-scaffold__pane--list" }, "mutation: with delegated focus the host and the first pane's container are focused");
    checked += 2;
  }
  // A declarative template among the children or the trusted children never
  // becomes the host's root: the entry's own template is written first and the
  // parser attaches that one. The mutation puts the injected template first
  // and the injected root takes over, so the case bites.
  {
    const injected = '<template shadowrootmode="open"><div id="injected">Injected</div><style>#injected{color:red}</style></template>';
    const rootOf = async (markup: string): Promise<{ entry: boolean; injected: boolean }> => {
      const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
      await page.setContent(shell(700, markup));
      const reading = await page.evaluate(() => {
        const host = document.querySelector("m-scaffold") as HTMLElement;
        const root = host.shadowRoot;
        return { entry: !!root?.querySelector(".mtrl-scaffold"), injected: !!root?.querySelector("#injected") };
      });
      await page.close();
      return reading;
    };
    for (const where of ["children", "trustedChildren"] as const) {
      const markup = where === "children"
        ? renderScaffold({}, injected + BOTH)
        : renderScaffold({}, BOTH, { trustedChildren: injected });
      assert.deepEqual(await rootOf(markup), { entry: true, injected: false }, `${where}: the entry's tree is the root and the injected template is never attached`);
      checked++;
    }
    const served = renderScaffold({}, BOTH);
    const mutation = served.replace('<template shadowrootmode="open">', injected + '<template shadowrootmode="open">');
    assert.deepEqual(await rootOf(mutation), { entry: false, injected: true }, "mutation: a template ahead of the entry's own takes the root");
    checked++;
  }

  // Case 51: the entry's markup, defined late. A pane scrolled, a field focused
  // with a value typed, and a live property set before the script: the cells
  // and slots are the same nodes afterwards, with the scroll, the focus, the
  // value and the property; nothing is reported; the page rule and the adopted
  // copy stay two. At 900 px both panes show, so the list keeps its focus.
  {
    const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
    const warnings: string[] = [];
    page.on("console", (message) => { if (message.type() === "warning") warnings.push(message.text()); });
    await page.setContent(shell(900, renderScaffold({ id: "s" }, BOTH)));
    const before = await page.evaluate(() => {
      const host = document.getElementById("s") as HTMLElement & { pane?: string };
      const cell = host.shadowRoot!.querySelector(".mtrl-scaffold__pane--list") as HTMLElement;
      const field = document.getElementById("list-in") as HTMLInputElement;
      // Focus first, without scrolling the cell to reveal the field.
      field.focus({ preventScroll: true });
      field.value = "typed";
      cell.scrollTop = 300;
      host.pane = "detail";
      (window as unknown as { cells: Element[] }).cells = [...host.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane, .mtrl-scaffold__state, slot")];
      return { scroll: Math.round(cell.scrollTop), active: document.activeElement?.id };
    });
    assert.deepEqual(before, { scroll: 300, active: "list-in" }, "before the script: the entry's tree lays out, the pane scrolls, the field has the value and the focus");
    await page.addScriptTag({ content: js });
    await page.evaluate(() => { (window as unknown as { defineScaffold: () => string }).defineScaffold(); });
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const after = await page.evaluate(() => {
      const host = document.getElementById("s") as ScaffoldElement & { shadowRoot: ShadowRoot };
      const cells = [...host.shadowRoot.querySelectorAll(".mtrl-scaffold__pane, .mtrl-scaffold__state, slot")];
      const kept = (window as unknown as { cells: Element[] }).cells;
      const cell = host.shadowRoot.querySelector(".mtrl-scaffold__pane--list") as HTMLElement;
      const copies = [...document.querySelectorAll("style")].filter((style) => style.textContent?.includes(`${host.localName}>`)).length;
      return {
        pane: host.pane, paneAttribute: host.getAttribute("pane"), visible: host.visible,
        scroll: Math.round(cell.scrollTop), active: document.activeElement?.id,
        value: (document.getElementById("list-in") as HTMLInputElement).value,
        same: cells.length === kept.length && cells.every((node, index) => node === kept[index]),
        copies,
        adopted: [...document.adoptedStyleSheets].filter((sheet) => [...sheet.cssRules].some((rule) => rule.cssText.includes("position: static"))).length,
        assigned: [...host.shadowRoot.querySelectorAll("slot")].filter((slot) => slot.assignedNodes().length > 0).length,
      };
    });
    assert.deepEqual(
      { pane: after.pane, paneAttribute: after.paneAttribute, visible: after.visible, scroll: after.scroll, active: after.active, value: after.value, same: after.same, assigned: after.assigned },
      { pane: "detail", paneAttribute: "detail", visible: ["list", "detail"], scroll: 300, active: "list-in", value: "typed", same: true, assigned: 2 },
      "defined later: the property, the scroll, the focus and the value stay, the cells and slots are the same nodes",
    );
    assert.deepEqual([after.copies, after.adopted], [1, 1], "the page rule stays two copies after the upgrade: the entry's style child and the element's adopted one");
    const again = await page.evaluate(() => {
      const host = document.getElementById("s") as ScaffoldElement;
      const parent = host.parentNode as Node;
      const events: string[] = [];
      document.addEventListener("panerequest", (event) => events.push(`panerequest:${(event as CustomEvent).detail.pane}`), { once: true });
      document.addEventListener("panechange", (event) => events.push(`panechange:${(event as CustomEvent).detail.pane}`), { once: true });
      host.remove();
      parent.appendChild(host);
      host.show("list");
      return events;
    });
    assert.deepEqual(again, ["panerequest:list", "panechange:list"], "reconnected: one observer and one set of listeners — one request, one report");
    assert.deepEqual(warnings, [], "nothing warned");
    await page.close();
    checked += 3;

    // Pre-upgrade pane visibility table at 600, 839, 840 and 1200 px:
    // Chromium and WebKit honour custom two-pane-min-width via CSS if();
    // Firefox lacks if() and matches the 840 px literal fallback.
    const panePage = await browser.newPage({ viewport: { width: 1400, height: 800 }, javaScriptEnabled: false });
    panePage.setDefaultTimeout(10_000);
    await panePage.setContent(`<!doctype html><html><head><style>${css}</style></head><body style="margin:0"></body></html>`);
    const variants: Array<{ label: string; attr: string; twoPaneAt: number[] }> = [
      { label: "default", attr: "", twoPaneAt: [840, 1200] },
      { label: "min700", attr: 'two-pane-min-width="700"', twoPaneAt: name === "firefox" ? [840, 1200] : [839, 840, 1200] },
      { label: "min900", attr: 'two-pane-min-width="900"', twoPaneAt: name === "firefox" ? [840, 1200] : [1200] },
    ];
    for (const variant of variants) {
      for (const width of [600, 839, 840, 1200]) {
        const shown = await panePage.evaluate(({ width, attr }) => {
          document.body.innerHTML = `<div style="width:${width}px"><m-scaffold layout="list-detail" ${attr}><div slot="list">List</div><div slot="detail">Detail</div></m-scaffold></div>`;
          const list = getComputedStyle(document.querySelector("[slot=list]")!).display !== "none";
          const detail = getComputedStyle(document.querySelector("[slot=detail]")!).display !== "none";
          return { list, detail };
        }, { width, attr: variant.attr });
        assert.deepEqual(
          shown,
          { list: true, detail: variant.twoPaneAt.includes(width) },
          `${name} pre-upgrade ${variant.label} at ${width}px`,
        );
      }
    }
    await panePage.close();
    checked += 1;
  }
} finally {
  await browser.close();
}
console.log(`ok scaffold server (${requested}): ${checked} checks`);
