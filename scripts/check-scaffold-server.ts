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
import { preupgradeSheet, registerStyles } from "../src/elements/styles";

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
  // host's first light child puts the bar in flow; without it the row is 0.
  {
    const bar = `<m-app-bar slot="top" headline="Inbox"></m-app-bar>`;
    const row = async (withRule: boolean): Promise<{ row: number | null; listTop: number | null }> => {
      const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1400, height: 700 } });
      await page.setContent(shell(700, withRule ? renderScaffold({}, bar + BOTH) : `<m-scaffold>${scaffoldTemplate({})}${bar}${BOTH}</m-scaffold>`));
      const top = await page.locator(".mtrl-scaffold__top").first().boundingBox();
      const list = await page.locator("#list").first().boundingBox();
      const scaffold = await page.locator("m-scaffold").first().boundingBox();
      await page.close();
      return { row: tenths(top?.height) ?? 0, listTop: tenths((list?.y ?? 0) - (scaffold?.y ?? 0)) };
    };
    assert.deepEqual(await row(true), { row: 64, listTop: 64 }, "the bar is in the flow at first paint, from the entry's light-child rule");
    assert.deepEqual(await row(false), { row: 0, listTop: 0 }, "control: without the rule the row is 0");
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
  }
} finally {
  await browser.close();
}
console.log(`ok scaffold server (${requested}): ${checked} checks`);
