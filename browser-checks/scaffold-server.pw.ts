// The scaffold's server entry: the element's markup written in strings, with no
// DOM, no registry and no factory run.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test, type Page } from "./fixtures";
import { scaffoldTree, type ScaffoldElement } from "../src/components/scaffold/element";
import { renderScaffold, scaffoldTemplate } from "../src/components/scaffold/server";
import { preupgradeSheet, registerStyles, retagPreupgrade } from "../src/elements/styles";
import { pruneStyles } from "../src/ssr/prune-styles";

const root = resolve(".");
// removed: assert(requested in engines, `Unknown engine: ${requested}`);

const compile = (entry: string): string =>
  sass.compileString(`@use "${entry}";`, {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

/** A pane the app gives: a field and enough under it to scroll. */
const pane = (slot: string): string =>
  `<div slot="${slot}" id="${slot}"><input id="${slot}-in"><div style="height:2000px"></div></div>`;
const BOTH = pane("list") + pane("detail");
const tenths = (value: number | null | undefined): number | null =>
  value === null || value === undefined ? null : Math.round(value * 10) / 10;

let css = "";
let preupgrade = "";
let js = "";

/** A page holding the entry's markup, no script. */
const shell = (width: number, markup: string): string =>
  `<!doctype html><html><head><style>body{margin:0}#wrap{height:400px;width:${width}px}</style>${preupgrade}</head><body><div id="wrap">${markup}</div></body></html>`;

engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  css = compile("components/scaffold");
  preupgrade = `<style>${preupgradeSheet(compile("elements/app-bar"))}</style>`;
  registerStyles({ scaffold: css });

  const element = await Bun.build({
    entrypoints: ["scaffold-server-element-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "scaffold-server-check",
        setup(plugin) {
          plugin.onResolve({ filter: /^scaffold-server-element-entry\.ts$/ }, () => ({
            path: resolve(root, "scaffold-server-element-entry.ts"),
          }));
          plugin.onLoad({ filter: /scaffold-server-element-entry\.ts$/ }, () => ({
            contents: `import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
import { createScaffold } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/index.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles({ scaffold: ${JSON.stringify(css)} });
window.defineScaffold = defineScaffold;
window.createScaffold = createScaffold;
`,
            loader: "ts",
          }));
        },
      },
    ],
  });
  assert(element.success, String(element.logs));
  js = await element.outputs[0]!.text();
});

test("scaffold server", async ({ launchBrowser, browserName: requested }) => {
  const browser = await launchBrowser();
  let checked = 0;

  try {
    const widths = async (page: Page, ids: string[]): Promise<Record<string, number | null>> => {
      const result: Record<string, number | null> = {};
      for (const id of ids) result[id] = tenths((await page.locator(`#${id}`).first().boundingBox())?.width);
      return result;
    };

    const card = renderScaffold(
      {
        id: "card",
        layout: "supporting-pane",
        "two-pane-min-width": 560,
        "fixed-pane-width": 216,
        style: "--mtrl-scaffold-margin-leading:0px;--mtrl-scaffold-margin-trailing:0px",
      },
      pane("main") + pane("supporting"),
    );
    for (const [width, expected] of [
      [559, { main: 559, supporting: null }],
      [560, { main: 320, supporting: 216 }],
    ] as const) {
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
      assert.equal(await host.evaluate((node) => node.shadowRoot!.adoptedStyleSheets.length), 0, "the server sheet is kept without a duplicate");
      await host.evaluate((node: ScaffoldElement) => {
        node.fixedPaneWidth = 217;
      });
      assert.deepEqual(await widths(page, ["main", "supporting"]), { main: 560, supporting: null });
      await host.evaluate((node: ScaffoldElement) => {
        node.fixedPaneWidth = 216;
      });
      assert.equal(
        await host.evaluate((node) => node.shadowRoot!.adoptedStyleSheets.length),
        0,
        "returning to the served tuple releases the constructed sheet",
      );
      await first?.dispose();
      await page.close();
      checked++;
    }

    // CSP can keep the served <style> node but refuse to give it a stylesheet.
    {
      const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
      const headers = { "Content-Security-Policy": "style-src 'self'" };
      const strict = renderScaffold(
        {
          id: "card",
          layout: "supporting-pane",
          "two-pane-min-width": 560,
          "fixed-pane-width": 216,
        },
        pane("main") + pane("supporting"),
      );
      await page.route("http://scaffold-csp.local/**", (route) => {
        const name = new URL(route.request().url()).pathname;
        if (name === "/app.js") return route.fulfill({ contentType: "text/javascript", headers, body: js });
        if (name === "/frame.css")
          return route.fulfill({
            contentType: "text/css",
            headers,
            body: "body{margin:0}#card{width:560px;height:400px;--mtrl-scaffold-margin-leading:0px;--mtrl-scaffold-margin-trailing:0px}",
          });
        return route.fulfill({
          contentType: "text/html",
          headers,
          body: `<!doctype html><link rel="stylesheet" href="/frame.css">${strict}<script src="/app.js"></script>`,
        });
      });
      await page.goto("http://scaffold-csp.local/");
      const card = page.locator("#card");
      const served = card.locator("style[data-scaffold-widths]");
      assert.equal(await served.evaluate((node) => (node as HTMLStyleElement).sheet), null, "the policy blocks the served geometry sheet");
      await page.evaluate(() => (window as unknown as { defineScaffold: () => string }).defineScaffold());
      assert.deepEqual(
        await widths(page, ["main", "supporting"]),
        { main: 320, supporting: 216 },
        "upgrade supplies scaffold styles after the CSP refusal",
      );
      assert.equal(
        await card.evaluate((node) => node.shadowRoot!.adoptedStyleSheets.length),
        3,
        "both base sheets and the width sheet are adopted",
      );
      await page.close();
      checked++;
    }

    // Case 48: the entry's markup with script blocked, each width in a fresh page
    for (const [width, selected, expected] of [
      [500, "", { list: 468, detail: null }],
      [700, "", { list: 652, detail: null }],
      [900, "", { list: 360, detail: 468 }],
      [1300, "", { list: 412, detail: 816 }],
      [500, "detail", { list: null, detail: 468 }],
    ] as Array<[number, string, Record<string, number | null>]>) {
      const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1400, height: 700 } });
      await page.setContent(shell(width, renderScaffold(selected ? { pane: selected } : {}, BOTH)));
      assert.deepEqual(
        await widths(page, ["list", "detail"]),
        expected,
        `${width}px, pane="${selected || "list"}": the panes the stylesheet's table puts; no script`,
      );
      for (const [region, axis] of [
        ["leading", "width"],
        ["trailing", "width"],
        ["top", "height"],
        ["bottom", "height"],
      ] as Array<[string, "width" | "height"]>) {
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
      assert.notDeepEqual(
        await widths(page, ["list", "detail"]),
        { list: 360, detail: 468 },
        "mutation: the tree without its stylesheet does not lay the page out",
      );
      await page.close();
      checked++;
    }
    // An app bar in `top`, script blocked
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
      assert.deepEqual(
        await page(preupgrade, renderScaffold({}, bar + BOTH)),
        { row: 64, listTop: 64 },
        "the bar is in the flow at first paint, from the entry's light-child rule",
      );
      assert.deepEqual(
        await page(preupgrade, `<m-scaffold>${scaffoldTemplate({})}${bar}${BOTH}</m-scaffold>`),
        { row: 0, listTop: 0 },
        "control: without the rule the row is 0",
      );
      assert.deepEqual(
        await page(preupgrade, renderScaffold({}, wrapped + BOTH)),
        { row: 64, listTop: 64 },
        "the wrapped bar, as React, Solid and Svelte write it",
      );
      assert.deepEqual(
        await page(preupgrade, `<m-scaffold>${scaffoldTemplate({})}${wrapped}${BOTH}</m-scaffold>`),
        { row: 0, listTop: 0 },
        "control: the wrapped bar without the rule is 0",
      );
      const inRoot = (withRule: boolean): string =>
        `<x-app><template shadowrootmode="open"><style>${preupgradeSheet(compile("elements/app-bar"))}</style>${withRule ? renderScaffold({}, bar + BOTH) : `<m-scaffold>${scaffoldTemplate({})}${bar}${BOTH}</m-scaffold>`}</template></x-app>`;
      assert.deepEqual(await page("", inRoot(true)), { row: 64, listTop: 64 }, "in an app's own root the style child reaches that root");
      assert.deepEqual(await page("", inRoot(false)), { row: 0, listTop: 0 }, "control: the root without the rule");
      const prefixedHead = `<style>${preupgradeSheet(retagPreupgrade(compile("elements/app-bar"), "x"), ["x"])}</style>`;
      const prefixed = renderScaffold({}, `<x-app-bar slot="top"></x-app-bar>` + BOTH, { prefix: "x" });
      assert.deepEqual(await page(prefixedHead, prefixed, "x-scaffold"), { row: 64, listTop: 64 }, "another prefix's page rule reaches its own bar");
      assert.deepEqual(
        await page(prefixedHead, `<x-scaffold>${scaffoldTemplate({}, { prefix: "x" })}<x-app-bar slot="top"></x-app-bar>${BOTH}</x-scaffold>`, "x-scaffold"),
        { row: 0, listTop: 0 },
        "control: another prefix without the rule is 0",
      );
      checked += 8;
    }
    // The stylesheet is written unpruned, and the element keeps it
    {
      const children = `<div slot="feed">Feed</div><div slot="list" id="list">List</div><article slot="detail" id="detail">Detail</article>`;
      const serve = async (markup: string): Promise<{ afterLayout: string[]; afterShow: string[] }> => {
        const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
        await page.setContent(shell(500, markup));
        await page.addScriptTag({ content: js });
        await page.evaluate(() => {
          (window as unknown as { defineScaffold: () => string }).defineScaffold();
        });
        await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
        const read = (): Promise<string[]> =>
          page.evaluate(() => (document.getElementById("s") as unknown as ScaffoldElement).visible);
        await page.evaluate(() => {
          (document.getElementById("s") as unknown as { layout: string }).layout = "list-detail";
        });
        await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
        const afterLayout = await read();
        await page.evaluate(() => {
          (document.getElementById("s") as unknown as { show: (pane: string) => boolean }).show("detail");
        });
        await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
        const afterShow = await read();
        await page.close();
        return { afterLayout, afterShow };
      };
      assert.deepEqual(
        await serve(renderScaffold({ layout: "feed", id: "s" }, children)),
        { afterLayout: ["list"], afterShow: ["detail"] },
        "unpruned: the layout change keeps its rules, the list then the detail",
      );
      const feedClasses = new Set(
        [...scaffoldTree({ layout: "feed" }).matchAll(/class="([^"]+)"/g)].flatMap((match) => match[1]!.split(/\s+/)),
      );
      const pruned = pruneStyles(css, feedClasses);
      registerStyles({ scaffold: pruned });
      let controlMarkup: string;
      try {
        controlMarkup = renderScaffold({ layout: "feed", id: "s" }, children);
      } finally {
        registerStyles({ scaffold: css });
      }
      const control = await serve(controlMarkup);
      assert.notDeepEqual(
        control,
        { afterLayout: ["list"], afterShow: ["detail"] },
        "control: a sheet pruned for the feed tree loses the list-detail rules",
      );
      checked += 2;
    }
    // No delegated focus on the entry's root
    {
      const press = async (delegates: boolean): Promise<{ document: string; shadow: string }> => {
        const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
        const markup = renderScaffold({}, BOTH);
        await page.setContent(
          shell(
            700,
            delegates
              ? markup.replace('<template shadowrootmode="open">', '<template shadowrootmode="open" shadowrootdelegatesfocus="">')
              : markup,
          ),
        );
        const box = (await page.locator("m-scaffold").first().boundingBox())!;
        await page.mouse.click(box.x + 8, box.y + 8);
        const reading = await page.evaluate(() => {
          const host = document.querySelector("m-scaffold") as HTMLElement;
          const shadow = host.shadowRoot?.activeElement as HTMLElement | null;
          return {
            document: (document.activeElement as HTMLElement)?.id || document.activeElement?.tagName || "none",
            shadow: shadow ? [...shadow.classList].join(" ") : "none",
          };
        });
        await page.close();
        return reading;
      };
      assert.deepEqual(await press(false), { document: "BODY", shadow: "none" }, "a press in the margin focuses nothing");
      assert.deepEqual(
        await press(true),
        { document: "M-SCAFFOLD", shadow: "mtrl-scaffold__pane mtrl-scaffold__pane--list" },
        "mutation: with delegated focus the host and the first pane's container are focused",
      );
      checked += 2;
    }
    // A declarative template among the children or the trusted children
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
        const markup =
          where === "children" ? renderScaffold({}, injected + BOTH) : renderScaffold({}, BOTH, { trustedChildren: injected });
        assert.deepEqual(
          await rootOf(markup),
          { entry: true, injected: false },
          `${where}: the entry's tree is the root and the injected template is never attached`,
        );
        checked++;
      }
      const served = renderScaffold({}, BOTH);
      const mutation = served.replace('<template shadowrootmode="open">', injected + '<template shadowrootmode="open">');
      assert.deepEqual(
        await rootOf(mutation),
        { entry: false, injected: true },
        "mutation: a template ahead of the entry's own takes the root",
      );
      checked++;
    }

    // Case 51: the entry's markup, defined late
    {
      const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
      const warnings: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "warning") warnings.push(message.text());
      });
      await page.setContent(shell(900, renderScaffold({ id: "s" }, BOTH)));
      const before = await page.evaluate(() => {
        const host = document.getElementById("s") as HTMLElement & { pane?: string };
        const cell = host.shadowRoot!.querySelector(".mtrl-scaffold__pane--list") as HTMLElement;
        const field = document.getElementById("list-in") as HTMLInputElement;
        field.focus({ preventScroll: true });
        field.value = "typed";
        cell.scrollTop = 300;
        host.pane = "detail";
        (window as unknown as { cells: Element[] }).cells = [
          ...host.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane, .mtrl-scaffold__state, slot"),
        ];
        return { scroll: Math.round(cell.scrollTop), active: document.activeElement?.id };
      });
      assert.deepEqual(
        before,
        { scroll: 300, active: "list-in" },
        "before the script: the entry's tree lays out, the pane scrolls, the field has the value and the focus",
      );
      await page.addScriptTag({ content: js });
      await page.evaluate(() => {
        (window as unknown as { defineScaffold: () => string }).defineScaffold();
      });
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const after = await page.evaluate(() => {
        const host = document.getElementById("s") as ScaffoldElement & { shadowRoot: ShadowRoot };
        const cells = [...host.shadowRoot.querySelectorAll(".mtrl-scaffold__pane, .mtrl-scaffold__state, slot")];
        const kept = (window as unknown as { cells: Element[] }).cells;
        const cell = host.shadowRoot.querySelector(".mtrl-scaffold__pane--list") as HTMLElement;
        const copies = [...document.querySelectorAll("style")].filter((style) =>
          style.textContent?.includes(`${host.localName}>`),
        ).length;
        return {
          pane: host.pane,
          paneAttribute: host.getAttribute("pane"),
          visible: host.visible,
          scroll: Math.round(cell.scrollTop),
          active: document.activeElement?.id,
          value: (document.getElementById("list-in") as HTMLInputElement).value,
          same: cells.length === kept.length && cells.every((node, index) => node === kept[index]),
          copies,
          adopted: [...document.adoptedStyleSheets].filter((sheet) =>
            [...sheet.cssRules].some((rule) => rule.cssText.includes("position: static")),
          ).length,
          assigned: [...host.shadowRoot.querySelectorAll("slot")].filter((slot) => slot.assignedNodes().length > 0).length,
        };
      });
      assert.deepEqual(
        {
          pane: after.pane,
          paneAttribute: after.paneAttribute,
          visible: after.visible,
          scroll: after.scroll,
          active: after.active,
          value: after.value,
          same: after.same,
          assigned: after.assigned,
        },
        {
          pane: "detail",
          paneAttribute: "detail",
          visible: ["list", "detail"],
          scroll: 300,
          active: "list-in",
          value: "typed",
          same: true,
          assigned: 2,
        },
        "defined later: the property, the scroll, the focus and the value stay, the cells and slots are the same nodes",
      );
      assert.deepEqual(
        [after.copies, after.adopted],
        [1, 1],
        "the page rule stays two copies after the upgrade: the entry's style child and the element's adopted one",
      );
      const again = await page.evaluate(() => {
        const host = document.getElementById("s") as ScaffoldElement;
        const parent = host.parentNode as Node;
        const events: string[] = [];
        document.addEventListener("panerequest", (event) => events.push(`panerequest:${(event as CustomEvent).detail.pane}`), {
          once: true,
        });
        document.addEventListener("panechange", (event) => events.push(`panechange:${(event as CustomEvent).detail.pane}`), {
          once: true,
        });
        host.remove();
        parent.appendChild(host);
        host.show("list");
        return events;
      });
      assert.deepEqual(again, ["panerequest:list", "panechange:list"], "reconnected: one observer and one set of listeners — one request, one report");
      assert.deepEqual(warnings, [], "nothing warned");
      await page.close();
      checked += 3;

      const panePage = await browser.newPage({ viewport: { width: 1400, height: 800 }, javaScriptEnabled: false });
      panePage.setDefaultTimeout(10_000);
      await panePage.setContent(`<!doctype html><html><head><style>${css}</style></head><body style="margin:0"></body></html>`);
      const variants: Array<{ label: string; attr: string; twoPaneAt: number[] }> = [
        { label: "default", attr: "", twoPaneAt: [840, 1200] },
        { label: "min700", attr: 'two-pane-min-width="700"', twoPaneAt: [840, 1200] },
        { label: "min900", attr: 'two-pane-min-width="900"', twoPaneAt: [840, 1200] },
      ];
      for (const variant of variants) {
        for (const width of [600, 839, 840, 1200]) {
          const shown = await panePage.evaluate(
            ({ width, attr }) => {
              document.body.innerHTML = `<div style="width:${width}px"><m-scaffold layout="list-detail" ${attr}><div slot="list">List</div><div slot="detail">Detail</div></m-scaffold></div>`;
              const list = getComputedStyle(document.querySelector("[slot=list]")!).display !== "none";
              const detail = getComputedStyle(document.querySelector("[slot=detail]")!).display !== "none";
              return { list, detail };
            },
            { width, attr: variant.attr },
          );
          assert.deepEqual(shown, { list: true, detail: variant.twoPaneAt.includes(width) }, `${requested} pre-upgrade ${variant.label} at ${width}px`);
        }
      }
      await panePage.close();
      checked += 1;
    }
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    await browser.close();
  }
  console.log(`ok scaffold server (${requested}): ${checked} checks`);
});

test("linked scaffolds match inline layout before upgrade", async ({ page }) => {
  const layout = '{"panes":[{"name":"inbox","width":216},{"name":"message","width":"flex"}]}';
  const attributes = { layout, style: "width:900px;height:200px" };
  const children = '<div slot="inbox">Inbox</div><div slot="message">Message</div>';
  let generated = "";
  const linked = renderScaffold({ ...attributes, id: "linked" }, children, {
    styles: "link", cssBase: "/css", stylesheetUrl: css => { generated = css; return "/layout.css"; },
  });
  const packedScaffold = await Bun.file("dist/elements/css/scaffold.css").text();
  const inline = (() => {
    registerStyles({ scaffold: packedScaffold });
    try { return renderScaffold({ ...attributes, id: "inline" }, children); }
    finally { registerStyles({ scaffold: css }); }
  })();
  const sheets = ["/css/hosts/scaffold.css", "/css/scaffold-page.css", "/css/scaffold.css", "/layout.css"];
  const requested = new Set<string>();
  await page.route("http://scaffold-styles.local/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (sheets.includes(path)) {
      requested.add(path);
      if (path === "/layout.css") return route.fulfill({ body: generated, contentType: "text/css" });
      return route.fulfill({ path: `dist/elements${path}`, contentType: "text/css" });
    }
    return route.fulfill({ contentType: "text/html", body: `<!doctype html>${inline}${linked}` });
  });
  await page.goto("http://scaffold-styles.local/");
  const read = () => page.evaluate(() => ["inline", "linked"].map(id => {
    const root = document.getElementById(id)!.shadowRoot!;
    const selectors = [".mtrl-scaffold", '[data-scaffold-pane="inbox"]', '[data-scaffold-pane="message"]'];
    const origin = root.host.getBoundingClientRect();
    return selectors.map(selector => {
      const { x, y, width, height } = root.querySelector(selector)!.getBoundingClientRect();
      return [x - origin.x, y - origin.y, width, height];
    });
  }));
  assert.equal(await page.evaluate(() => !!customElements.get("m-scaffold")), false);
  assert.deepEqual([...requested].sort(), sheets);
  const [beforeInline, beforeLinked] = await read();
  assert.equal(beforeInline![1]![2], 216);
  assert.deepEqual(beforeLinked, beforeInline);
  await page.addScriptTag({ content: js });
  await page.evaluate(() => (window as unknown as { defineScaffold(): void }).defineScaffold());
  const [afterInline, afterLinked] = await read();
  assert.deepEqual(afterLinked, afterInline);
});

test("linked list-detail with the document scaffold sheet matches inline before upgrade", async ({ page }) => {
  const children = '<div slot="list">List</div><div slot="detail">Detail</div>';
  const custom = { layout: "list-detail", "fixed-pane-width": 248, style: "width:870px;height:210px" };
  const stock = { layout: "list-detail", style: "width:870px;height:210px" };
  const generated = new Map<string, string>();
  let seq = 0;
  const linked = (id: string, attributes: Record<string, unknown>) =>
    renderScaffold({ ...attributes, id }, children, {
      styles: "link",
      cssBase: "/css",
      stylesheetUrl: (css, scope) => {
        const path = `/generated-${scope}-${++seq}.css`;
        generated.set(path, css);
        return path;
      },
    });
  const inline = (id: string, attributes: Record<string, unknown>) => renderScaffold({ ...attributes, id }, children);
  const markup = [
    inline("custom-inline", custom),
    inline("stock-inline", stock),
    linked("custom-linked", custom),
    linked("stock-linked", stock),
  ].join("");
  const staticSheets = new Set(["/css/hosts/scaffold.css", "/css/scaffold-page.css", "/css/scaffold.css"]);
  await page.route("http://scaffold-doc-sheet.local/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/styles/scaffold.css") return route.fulfill({ path: "dist/styles/scaffold.css", contentType: "text/css" });
    if (staticSheets.has(path)) return route.fulfill({ path: `dist/elements${path}`, contentType: "text/css" });
    if (generated.has(path)) return route.fulfill({ body: generated.get(path)!, contentType: "text/css" });
    return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head><link rel="stylesheet" href="/styles/scaffold.css"><style>body{margin:0}</style></head><body>${markup}</body></html>`,
    });
  });
  await page.goto("http://scaffold-doc-sheet.local/");
  const widths = () => page.evaluate(() => ["custom-inline", "custom-linked", "stock-inline", "stock-linked"].map(id => {
    const root = document.getElementById(id)!.shadowRoot!;
    return ["list", "detail"].map(slot => Math.round(root.querySelector(`.mtrl-scaffold__pane--${slot}`)!.getBoundingClientRect().width));
  }));
  const [customInline, customLinked, stockInline, stockLinked] = await widths();
  assert.deepEqual(customInline, [248, 550], "inline custom widths before upgrade");
  assert.deepEqual(stockInline, [360, 438], "inline stock widths before upgrade");
  assert.deepEqual(customLinked, customInline, "linked custom widths match inline with the document sheet loaded");
  assert.deepEqual(stockLinked, stockInline, "linked stock widths match inline with the document sheet loaded");
});

const bleedContents = `
  <img id="photo" class="mtrl-bleed" alt="" width="1800" height="40"
    src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">
  <input id="search" aria-label="Search" style="inline-size:100%;min-inline-size:0;box-sizing:border-box">
  <div class="mtrl-bleed-layout"><div id="nested" class="mtrl-bleed"></div></div>
`;
const bleedPage = (markup: string) => `<!doctype html>
  <link rel="stylesheet" href="/styles/scaffold.css">
  <style>body{margin:0}#wrap{height:260px}</style>
  <div id="wrap" style="width:360px">${markup}</div>
`;

const bleedGeometry = (page: Page) => page.evaluate(() => {
  const host = document.getElementById("bleed")!;
  const scope = host.shadowRoot ?? host;
  const pane = scope.querySelector(".mtrl-scaffold__pane") ?? document.getElementById("content")!;
  const rail = scope.querySelector(".mtrl-scaffold__top-rail > slot") as HTMLSlotElement | null;
  const area = scope.querySelector(".mtrl-scaffold__area")?.getBoundingClientRect();
  const hostRect = host.getBoundingClientRect();
  const photo = document.getElementById("photo")!.getBoundingClientRect();
  const search = document.getElementById("search")!.getBoundingClientRect();
  const nested = document.getElementById("nested")!.getBoundingClientRect();
  const toolbar = rail?.assignedElements()[0]?.getBoundingClientRect();
  return {
    photoInsets: [photo.left - hostRect.left, hostRect.right - photo.right],
    searchInsets: [search.left - photo.left, photo.right - search.right],
    nestedInsets: [nested.left - search.left, search.right - nested.right],
    toolbarInsets: area && toolbar ? [toolbar.left - area.left, area.right - toolbar.right] : null,
    overflow: pane.scrollWidth > pane.clientWidth || host.scrollWidth > host.clientWidth,
  };
});

for (const mode of ["preview", "inline", "link"] as const) {
  test(`scaffold bleed keeps full-width and inset content together in ${mode} mode`, async ({ page }) => {
    const layout = mode === "inline" ? "feed" : "single-pane";
    const children = `
      <div slot="top-rail" style="block-size:24px">Toolbar</div>
      <div id="content" slot="${layout === "feed" ? "feed" : "main"}" class="mtrl-bleed-layout">${bleedContents}</div>
    `;
    const style = "--mtrl-scaffold-safe-area-left:12px;--mtrl-scaffold-safe-area-right:20px";
    const attributes = { id: "bleed", layout, class: "mtrl-scaffold--bleed", "safe-areas": true, style };
    const html = (() => {
      if (mode === "preview") return `<m-scaffold id="bleed" class="mtrl-scaffold--bleed" layout="${layout}" safe-areas style="${style}">${children}</m-scaffold>`;
      return renderScaffold(attributes, children, mode === "link" ? { styles: "link", cssBase: "/elements/css" } : {});
    })();
    const origin = "https://scaffold-bleed.test/";
    await page.route(`${origin}**`, route => {
      const request = new URL(route.request().url()).pathname;
      if (request.endsWith(".css")) return route.fulfill({ path: `dist${request}`, contentType: "text/css" });
      return route.fulfill({ body: bleedPage(html), contentType: "text/html" });
    });
    await page.setViewportSize({ width: 1400, height: 600 });
    await page.goto(origin);

    const check = async (afterUpgrade: boolean) => {
      for (const [width, margin] of [[360, 16], [960, 24]] as const) {
        await page.locator("#wrap").evaluate((frame, width) => { frame.style.width = `${width}px`; }, width);
        const geometry = await bleedGeometry(page);
        assert.deepEqual(geometry.photoInsets, [12, 20], `safe-area insets at ${width}px`);
        assert.deepEqual(geometry.searchInsets, [margin, margin]);
        assert.deepEqual(geometry.nestedInsets, [0, 0]);
        assert.equal(geometry.overflow, false);
        if (afterUpgrade || mode !== "preview") assert.deepEqual(geometry.toolbarInsets, [margin, margin]);
      }
    };
    await check(false);
    await page.addScriptTag({ content: js });
    await page.evaluate(() => (window as unknown as { defineScaffold(): void }).defineScaffold());
    await check(true);
    await page.locator("#bleed").evaluate((host: HTMLElement) => {
      host.dir = "rtl";
      host.style.setProperty("--mtrl-scaffold-margin-leading", "28px");
      host.style.setProperty("--mtrl-scaffold-margin-trailing", "20px");
    });
    assert.deepEqual((await bleedGeometry(page)).searchInsets, [20, 28]);
  });
}

test("scaffold bleed scopes the factory opt-in to a single frame and pane", async ({ page }) => {
  await page.setContent(`<!doctype html><style>${css}</style><div id="wrap" style="width:960px;height:260px"></div>`);
  await page.addScriptTag({ content: js });
  const geometry = await page.evaluate(markup => {
    const createScaffold = (window as unknown as { createScaffold: typeof import("../src/components/scaffold").createScaffold }).createScaffold;
    const container = document.getElementById("wrap")!;
    const pane = document.createElement("section");
    pane.className = "mtrl-bleed-layout";
    pane.innerHTML = markup;
    const single = createScaffold({ layout: "single-pane", container, panes: { main: pane } });
    const width = (node: Element) => node.getBoundingClientRect().width;
    const photo = pane.querySelector("#photo")!;
    const inset = width(photo);
    single.element.classList.add("mtrl-scaffold--bleed");
    const expanded = width(photo);
    const search = width(pane.querySelector("#search")!);
    const frame = width(container);

    const innerMount = document.createElement("div");
    innerMount.className = "mtrl-bleed";
    innerMount.style.blockSize = "100px";
    pane.append(innerMount);
    const innerPane = document.createElement("div");
    innerPane.className = "mtrl-bleed-layout";
    const innerControl = document.createElement("div");
    innerPane.append(innerControl);
    const inner = createScaffold({ layout: "single-pane", container: innerMount, panes: { main: innerPane } });
    const nestedInset = width(innerPane) - width(innerControl);
    inner.destroy();
    innerMount.remove();
    single.destroy();

    const pair = createScaffold({ layout: "list-detail", container, panes: { list: document.createElement("div"), detail: pane } });
    const detailBefore = width(photo);
    pair.element.classList.add("mtrl-scaffold--bleed");
    const detailAfter = width(photo);
    const scroll = pane.scrollWidth > pane.clientWidth;
    pair.destroy();
    return { inset, expanded, search, frame, nestedInset, detailBefore, detailAfter, scroll };
  }, bleedContents);
  assert.equal(geometry.expanded, geometry.frame);
  assert.equal(geometry.search, geometry.inset);
  assert.equal(geometry.expanded - geometry.inset, 48);
  assert.equal(geometry.nestedInset, 0);
  assert.equal(geometry.detailAfter, geometry.detailBefore);
  assert.equal(geometry.scroll, false);
});

test("linked scaffold rules keep first paint under style-src self", async ({ page }) => {
  const layout = '{"panes":[{"name":"inbox","width":260},{"name":"message","width":"flex"}]}';
  const children = '<m-app-bar slot="inbox-top"></m-app-bar><div slot="inbox">Inbox</div><div slot="message">Message</div>';
  const generated = new Map<string, string>();
  const markup = renderScaffold({ id: "card", layout, "pane-bars": "inbox-top" }, children, {
    styles: "link", cssBase: "/css",
    stylesheetUrl(css, scope) {
      const path = `/generated-${scope}.css`;
      generated.set(path, css);
      return path;
    },
  });
  assert.doesNotMatch(markup, /<style\b|\sstyle=/i);
  const headers = { "Content-Security-Policy": "style-src 'self'" };
  await page.route("http://scaffold-styles.local/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/css/")) return route.fulfill({ path: `dist/elements${path}`, contentType: "text/css" });
    if (path === "/frame.css") return route.fulfill({
      body: "body{margin:0}#card{width:1280px;height:400px}m-app-bar{position:fixed}", contentType: "text/css",
    });
    if (generated.has(path)) return route.fulfill({ body: generated.get(path)!, contentType: "text/css" });
    return route.fulfill({ contentType: "text/html", headers, body: `<!doctype html><link rel="stylesheet" href="/frame.css">${markup}` });
  });
  await page.goto("http://scaffold-styles.local/");
  const read = () => page.evaluate(() => {
    const host = document.getElementById("card")!;
    const panes = [...host.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane")];
    return { position: getComputedStyle(host.querySelector("m-app-bar")!).position, widths: panes.map(pane => pane.getBoundingClientRect().width) };
  });
  assert.deepEqual(await read(), { position: "static", widths: [260, 948] });
  await page.addScriptTag({ content: js });
  await page.evaluate(() => (window as unknown as { defineScaffold(): void }).defineScaffold());
  assert.deepEqual(await read(), { position: "static", widths: [260, 948] });
});

for (const direction of ["ltr", "rtl"] as const) {
  test(`server-rendered nested split panes stay equal through upgrade (${direction})`, async ({ page }) => {
    const panes = '<div slot="primary">Primary</div><div slot="secondary">Secondary</div>';
    const layout = JSON.stringify({ panes: [{ name: "inbox", width: 216 }, { name: "message", width: "flex" }] });
    const fixtures = [false, true].flatMap(resizable => {
      const standalone = `standalone-${resizable}`;
      const nested = `nested-${resizable}`;
      const detail = `detail-${resizable}`;
      return [
        { id: standalone, expected: [900, 414, 24, 414], markup: renderScaffold({
          id: standalone, layout: "split-pane", resizable, style: "width:900px;height:200px",
        }, panes) },
        { id: nested, expected: [900, 438, 24, 438], markup: renderScaffold({ layout, style: "width:1188px;height:200px" },
          '<div slot="inbox">Inbox</div>' + renderScaffold({ id: nested, slot: "message", layout: "split-pane", resizable }, panes)) },
        { id: detail, expected: [848, 412, 24, 412], markup: renderScaffold({ layout: "list-detail", style: "width:1332px;height:200px" },
          '<div slot="list">List</div>' + renderScaffold({ id: detail, slot: "detail", layout: "split-pane", resizable }, panes)) },
      ];
    });
    const markup = fixtures.map(fixture => fixture.markup).join("");
    const ids = fixtures.map(fixture => fixture.id);
    await page.setContent(`<!doctype html><html dir="${direction}"><body style="margin:0">${markup}</body></html>`);
    const read = () => page.evaluate(ids => Object.fromEntries(ids.map(id => {
      const host = document.getElementById(id)!;
      const pane = (name: string) => host.shadowRoot!.querySelector(`.mtrl-scaffold__pane--${name}`)!.getBoundingClientRect();
      const primary = pane("primary");
      const secondary = pane("secondary");
      const gap = getComputedStyle(host).direction === "rtl"
        ? primary.left - secondary.right
        : secondary.left - primary.right;
      return [id, [host.getBoundingClientRect().width, primary.width, gap, secondary.width]];
    })), ids);
    const before = await read();
    await page.addScriptTag({ content: js });
    await page.evaluate(() => (window as unknown as { defineScaffold(): void }).defineScaffold());
    await page.waitForFunction(ids => ids.every(id => {
      const frame = document.getElementById(id)!.shadowRoot!.querySelector<HTMLElement>(".mtrl-scaffold")!;
      return frame.style.getPropertyValue("--mtrl-scaffold-split-secondary") !== "";
    }), ids);
    const after = await read();
    const equalPanes = Object.fromEntries(fixtures.map(({ id, expected }) => [id, expected]));
    assert.deepEqual({ before, after }, { before: equalPanes, after: equalPanes });
  });
}

test("custom scaffold pairs paint at the preset boundaries and adopt the served cells", async ({ page }) => {
  const layouts = [
    { preset: "list-detail", names: ["list", "detail"], fixed: 0 },
    { preset: "supporting-pane", names: ["main", "supporting"], fixed: 1 },
  ] as const;
  const markup = layouts.flatMap(({ preset, names, fixed }) => {
    const layout = JSON.stringify({ panes: names.map((name, i) => ({ name, width: i === fixed ? "fixed" : "flex" })) });
    return [preset, layout].map(value => renderScaffold({ layout: value, resizable: true },
      names.map(name => `<input slot="${name}">`).join("")));
  });
  const pair = (width: number) => JSON.stringify({
    panes: [{ name: "detail", width }, { name: "results", width: "flex", label: "Messages" }],
    shows: { two: "medium" }, home: "results",
  });
  for (const width of [240, 280]) {
    markup.push(renderScaffold({ layout: pair(width), "pane-bars": "detail-top results-bottom", resizable: true },
      '<div slot="detail-top" style="height:25px"></div><input slot="detail"><input slot="results"><div slot="results-bottom" style="height:30px"></div>'));
  }
  await page.setContent(`<!doctype html><style>body{margin:0}m-scaffold{height:240px}</style>${markup.join("")}`);
  const sample = () => page.evaluate(() => {
    const hosts = Array.from(document.querySelectorAll<ScaffoldElement>("m-scaffold"));
    const cells = (host: ScaffoldElement) => Array.from(host.shadowRoot!.querySelectorAll<HTMLElement>(".mtrl-scaffold__pane"));
    const rects = (host: ScaffoldElement) => cells(host).map(cell => {
      const r = cell.getBoundingClientRect();
      return r.width ? [r.x, r.y - host.getBoundingClientRect().y, r.width, r.height] : [0, 0, 0, 0];
    });
    const results = [];
    for (const width of [500, 631, 632, 671, 672, 839, 840, 1199, 1200, 1599, 1600]) {
      document.body.style.width = width + "px";
      const boxes = hosts.map(rects);
      for (let i = 0; i < 4; i += 2) {
        if (JSON.stringify(boxes[i]) !== JSON.stringify(boxes[i + 1])) {
          throw new Error(`preset ${i} at ${width}px: ${JSON.stringify(boxes.slice(i, i + 2))}`);
        }
      }
      for (const [i, fixed] of [240, 280].entries()) {
        const [left, right] = boxes[i + 4]!;
        const fits = width >= fixed + 392;
        if (left![2] !== (fits ? fixed : 0) || right![2] !== width - (width < 600 ? 32 : 48) - (fits ? fixed + 24 : 0)
          || (fits && left![1] !== 25) || right![3] !== 210) {
          throw new Error(`custom ${fixed} at ${width}px: ${JSON.stringify(boxes[i + 4])}`);
        }
      }
      if (customElements.get("m-scaffold")) {
        for (const host of hosts) {
          const shown = cells(host).filter(cell => cell.getClientRects().length).map(cell => cell.querySelector("slot")!.name);
          if (shown.join() !== host.visible.join()) throw new Error(`visible: ${host.visible} vs ${shown}`);
        }
      }
      results.push(boxes);
    }
    return results;
  });
  const before = await sample();
  const saved = await page.evaluateHandle(() => Array.from(document.querySelectorAll("m-scaffold"),
    host => Array.from(host.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane,slot"))));
  await page.addScriptTag({ content: js });
  await page.evaluate(() => (window as unknown as { defineScaffold(): void }).defineScaffold());
  assert.deepEqual(await sample(), before);
  assert.ok(await page.evaluate(rows => rows.every(group => group.every(cell => cell.isConnected)), saved));
  await saved.dispose();
});
