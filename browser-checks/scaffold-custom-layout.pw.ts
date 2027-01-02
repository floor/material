import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { defineLayout, type LayoutPaneAdapt, type LayoutPaneWidth } from "../src/components/scaffold";
import type { ScaffoldElement as ElementWithLayout } from "../src/components/scaffold/element";
import { renderScaffold } from "../src/components/scaffold/server";
import { registerStyles } from "../src/elements/styles";
import { engines, expect, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.use({ plainChromium: true, contextOptions: { reducedMotion: "reduce", viewport: { width: 1400, height: 900 } } });

declare global {
  interface Window {
    defineCustomScaffold: typeof import("../src/components/scaffold/element").defineScaffold;
    defineCustomLayout: typeof defineLayout;
    createCustomScaffold: typeof import("../src/components/scaffold").createScaffold;
  }
}

const root = resolve(import.meta.dir, "..");
type ScaffoldElement = ElementWithLayout<string>;
const pane = (name: string) => `<div slot="${name}"><input aria-label="${name}"><div style="height:900px"></div></div>`;
const pair = (width: LayoutPaneWidth, min = 620) => defineLayout({
  panes: [{ name: "detail", width }, { name: "constructor", width: "flex" }],
  home: "constructor",
  shows: { two: min },
});
const inboxLayout = defineLayout({
  panes: [{ name: "inbox", width: 216 }, { name: "message", width: "flex" }],
  shows: { two: 600 },
});
const inboxContent = pane("inbox") + pane("message");
const frame = (width: number, markup: string) => `<div class="frame" style="width:${width}px">${markup}</div>`;
const shell = (markup: string) => `<!doctype html><style>body{margin:0}.frame{height:320px}</style>${markup}`;
const settle = (page: Page) => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
const resize = async (page: Page, width: number) => {
  await page.locator(".frame").evaluateAll((frames: HTMLElement[], size) => {
    for (const element of frames) element.style.width = `${size}px`;
  }, width);
  await settle(page);
};

let css: string;
let js: string;
test.beforeAll(async () => {
  css = sass.compileString('@use "components/scaffold";', {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;
  registerStyles({ scaffold: css });
  const entry = resolve(root, "scaffold-custom-layout-entry.ts");
  const build = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "scaffold-custom-layout",
      setup(plugin) {
        plugin.onResolve({ filter: /scaffold-custom-layout-entry\.ts$/ }, () => ({ path: entry }));
        plugin.onLoad({ filter: /scaffold-custom-layout-entry\.ts$/ }, () => ({
          contents: `
import { createScaffold, defineLayout } from "./src/components/scaffold";
import { defineScaffold } from "./src/components/scaffold/element";
import { registerStyles } from "./src/elements/styles";
registerStyles({ scaffold: ${JSON.stringify(css)} });
Object.assign(window, { defineCustomScaffold: defineScaffold, defineCustomLayout: defineLayout, createCustomScaffold: createScaffold });`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(build.success, String(build.logs));
  js = await build.outputs[0]!.text();
});

test("custom scaffold first paint scopes matching slots by geometry", async ({ launchBrowser, page }) => {
  const markup = shell(frame(700, renderScaffold({ id: "compact-fixed", layout: pair(216), "pane-bars": "detail-top" },
    pane("detail") + pane("constructor") + '<div slot="detail-top" style="height:30px">bar</div>')) +
    frame(700, renderScaffold({ id: "wide-fixed", layout: pair(360) }, pane("detail") + pane("constructor"))));
  const browser = await launchBrowser();
  const scriptless = await browser.newPage({ javaScriptEnabled: false });
  await scriptless.setContent(markup);
  const measure = async (p: Page) => {
    const narrow = p.locator("#compact-fixed");
    const wide = p.locator("#wide-fixed");
    const widths = await Promise.all([
      narrow.locator('[slot="detail"]').boundingBox(), narrow.locator('[slot="constructor"]').boundingBox(),
      wide.locator('[slot="detail"]').boundingBox(), wide.locator('[slot="constructor"]').boundingBox(),
    ]);
    return widths.map(box => box?.width ?? null);
  };
  assert.deepEqual(await measure(scriptless), [216, 412, null, 652]);
  assert.equal((await scriptless.locator('#compact-fixed [slot="detail"]').boundingBox())?.y, 30);

  await page.setContent(markup);
  const host = page.locator("#compact-fixed");
  const before = await host.locator(".mtrl-scaffold__pane").first().elementHandle();
  const input = host.getByRole("textbox", { name: "detail" });
  await input.focus();
  await settle(page);
  await before!.evaluate(cell => { cell.scrollTop = 90; });
  await settle(page);
  const scroll = await before!.evaluate(cell => cell.scrollTop);
  assert.ok(scroll > 0, "the served cell scrolls before upgrade");
  await page.addScriptTag({ content: js });
  await page.evaluate(() => window.defineCustomScaffold());
  await settle(page);
  assert.deepEqual(await measure(page), await measure(scriptless));
  await expect(input).toBeFocused();
  assert.equal(await host.locator(".mtrl-scaffold__pane").first().evaluate((cell, previous) => cell === previous, before), true);
  assert.equal(await before!.evaluate(cell => cell.scrollTop), scroll);
  assert.deepEqual(await host.evaluate((node: ScaffoldElement) => ({
    selected: node.pane,
    sheets: node.shadowRoot!.adoptedStyleSheets.length,
    preset: node.shadowRoot!.querySelector(".mtrl-scaffold")?.getAttribute("data-layout"),
  })), { selected: "constructor", sheets: 0, preset: null });
});

test("hand-written scaffold markup has layout-specific pre-upgrade previews", async ({ page }) => {
  const markup = (id: string, layout: string, content: string, attrs = "") =>
    `<m-scaffold id="${id}" layout="${layout}" ${attrs}>${content}</m-scaffold>`;
  const supporting = pane("main") + pane("supporting");
  await page.setContent(shell([
    frame(900, markup("list", "list-detail", pane("list") + pane("detail"))),
    frame(900, markup("split", "split-pane", pane("primary") + pane("secondary"))),
    frame(900, markup("plain", "supporting-pane", supporting)),
    frame(900, markup("extra", "supporting-pane", supporting + pane("extra"), "extra-open")),
    frame(900, markup("bars", "supporting-pane", supporting + '<div slot="main-top">Toolbar</div>')),
    frame(500, markup("reflow", "supporting-pane", supporting, "reflow")),
  ].join("")));
  await page.addStyleTag({ content: css });

  const previews = await page.locator("m-scaffold").evaluateAll(hosts => hosts.map(host => {
    const [first, second] = Array.from(host.children).slice(0, 2).map(pane => pane.getBoundingClientRect());
    return {
      layout: host.id,
      display: getComputedStyle(host).display,
      sideBySide: first!.width > 0 && second!.width > 0 && first!.y === second!.y && first!.x !== second!.x,
    };
  }));
  assert.deepEqual(previews, [
    { layout: "list", display: "flex", sideBySide: true },
    { layout: "split", display: "flex", sideBySide: true },
    { layout: "plain", display: "inline", sideBySide: false },
    { layout: "extra", display: "flex", sideBySide: true },
    { layout: "bars", display: "grid", sideBySide: false },
    { layout: "reflow", display: "flex", sideBySide: false },
  ]);
});

test("custom scaffold matches fixed-pane presets at their boundaries", async ({ page }) => {
  const cases = [
    { layout: "list-detail", fixed: "list", flexible: "detail", leading: true },
    { layout: "supporting-pane", fixed: "supporting", flexible: "main", leading: true },
    { layout: "supporting-pane", fixed: "supporting", flexible: "main", leading: false },
  ] as const;
  await page.setContent(shell(cases.flatMap(({ layout, fixed, flexible, leading }, index) => {
    const fixedPane = { name: fixed, width: "fixed" } as const;
    const flexPane = { name: flexible, width: "flex" } as const;
    const custom = defineLayout({ panes: leading ? [fixedPane, flexPane] : [flexPane, fixedPane], home: flexible });
    const options = { pane: flexible, "supporting-position": leading ? "leading" as const : "trailing" as const };
    const content = pane(fixed) + pane(flexible);
    return [frame(839, renderScaffold({ ...options, layout, id: `preset-${index}` }, content)),
      frame(839, renderScaffold({ ...options, layout: custom, id: `custom-${index}` }, content))];
  }).join("")));
  await page.addScriptTag({ content: js });
  for (const upgraded of [false, true]) {
    if (upgraded) await page.evaluate(() => window.defineCustomScaffold());
    for (const width of [839, 840, 1199, 1200]) {
      await resize(page, width);
      for (const [index, { fixed, flexible }] of cases.entries()) {
        const dimensions = async (id: string) => {
          const element = page.locator(id);
          const frameBox = await element.boundingBox();
          return await Promise.all([fixed, flexible].map(async name => {
            const box = await element.locator(`[slot="${name}"]`).boundingBox();
            return box && { left: box.x - frameBox!.x, width: box.width };
          }));
        };
        const actual = await dimensions(`#custom-${index}`);
        const expected = await dimensions(`#preset-${index}`);
        assert.deepEqual(actual, expected, `case ${index} at ${width}px after upgrade ${upgraded}`);
      }
    }
  }
});

test("custom scaffold keeps matching cells when labels, home, and geometry change", async ({ page }) => {
  await page.setContent(shell(frame(900, renderScaffold({ layout: pair(216), resizable: true }, pane("detail") + pane("constructor") + pane("replacement")))));
  await page.addScriptTag({ content: js });
  await page.evaluate(() => window.defineCustomScaffold());
  const host = page.locator("m-scaffold");
  const input = host.getByRole("textbox", { name: "constructor" });
  await input.focus();
  const result = await host.evaluate((node: ScaffoldElement) => {
    const tree = node.shadowRoot!.querySelector(".mtrl-scaffold")!;
    const before = tree.querySelector<HTMLElement>('[data-scaffold-pane="constructor"]')!;
    const sheet = node.shadowRoot!.querySelector("style[data-scaffold-layout]");
    before.scrollTop = 70;
    const update = (fixed: number, name: string) => window.defineCustomLayout({
      panes: [{ name: "detail", width: fixed, label: "Instruments" }, { name, width: "flex", label: "Session" }],
      home: "detail", shows: { two: 620 },
    });
    node.layout = update(216, "constructor");
    const metadata = {
      sameSheet: node.shadowRoot!.querySelector("style[data-scaffold-layout]") === sheet,
      samePane: before === tree.querySelector('[data-scaffold-pane="constructor"]'),
      selected: node.pane,
      label: before.getAttribute("aria-label"),
      handle: tree.querySelector('[role="separator"]')?.getAttribute("aria-label"),
      focus: document.activeElement?.getAttribute("aria-label"),
      scroll: before.scrollTop,
    };
    const dismissed = node.dismiss() && node.pane === "detail";
    node.pane = "constructor";
    node.layout = update(228, "constructor");
    const geometry = { samePane: before === tree.querySelector('[data-scaffold-pane="constructor"]'), selected: node.pane };
    node.layout = update(228, "replacement");
    return { metadata, dismissed, geometry, replaced: !before.isConnected, selected: node.pane };
  });
  assert.deepEqual(result, {
    metadata: { sameSheet: true, samePane: true, selected: "constructor", label: "Session", handle: "Resize Instruments pane", focus: "constructor", scroll: 70 },
    dismissed: true, geometry: { samePane: true, selected: "constructor" }, replaced: true, selected: "detail",
  });
});

test("custom scaffold regression keeps a reused handle in sync when the fixed pane changes", async ({ page }) => {
  await page.setContent(shell(frame(900, renderScaffold({ layout: inboxLayout, resizable: true }, inboxContent))));
  await page.addScriptTag({ content: js });
  await page.evaluate(() => window.defineCustomScaffold());
  const host = page.locator("m-scaffold");
  const handle = host.getByRole("separator");
  await handle.press("Enter");
  assert.deepEqual(await host.evaluate((node: ScaffoldElement) => node.visible), ["message"]);
  const changed = await host.evaluate((node: ScaffoldElement) => {
    const root = node.shadowRoot!.querySelector(".mtrl-scaffold")!;
    node.layout = window.defineCustomLayout({
      panes: [{ name: "inbox", width: "flex" }, { name: "message", width: 216 }],
      shows: { two: 600 },
    });
    return { reused: root.isConnected, collapsed: root.hasAttribute("data-collapsed"), visible: node.visible };
  });
  assert.deepEqual(changed, { reused: true, collapsed: false, visible: ["inbox", "message"] });
  await expect(handle).toHaveAttribute("aria-valuenow", "216");
  await handle.press("Enter");
  assert.deepEqual(await host.evaluate((node: ScaffoldElement) => node.visible), ["inbox"]);
  await expect(handle).toHaveAttribute("aria-valuenow", "0");
});

test("custom scaffold regression restores collapse before reporting visibility on return to fit", async ({ page }) => {
  await page.setContent(shell(frame(640, renderScaffold({
    layout: inboxLayout, pane: "message", resizable: true, "pane-width": 0,
  }, inboxContent))));
  await page.addScriptTag({ content: js });
  await page.evaluate(() => window.defineCustomScaffold());
  await settle(page);
  const host = page.locator("m-scaffold");
  const reports = await host.evaluateHandle((node: ScaffoldElement) => {
    const changes: string[][] = [];
    node.addEventListener("panechange", event => {
      changes.push((event as CustomEvent<{ visible: string[] }>).detail.visible);
    });
    return changes;
  });
  for (const width of [640, 500, 640]) {
    await resize(page, width);
    assert.deepEqual(await host.evaluate((node: ScaffoldElement) => node.visible), ["message"], `visible at ${width}px`);
  }
  assert.deepEqual(await reports.jsonValue(), [], "an already collapsed pane must not appear in a report");
  await reports.dispose();
});

test("custom scaffold regression clamps the requested fixed track before upgrade", async ({ page }) => {
  await page.setContent(shell(frame(640, renderScaffold({
    layout: inboxLayout, resizable: true, "pane-width": 420,
  }, inboxContent))));
  const widths = () => page.locator("m-scaffold").evaluate(node =>
    Array.from(node.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane"), cell => cell.getBoundingClientRect().width));
  assert.deepEqual(await widths(), [248, 320], "server first paint leaves room for the flexible pane");
  await page.addScriptTag({ content: js });
  await page.evaluate(() => window.defineCustomScaffold());
  assert.deepEqual(await widths(), [248, 320], "upgrade preserves the server geometry");
});

test("custom scaffold regression keeps the selected pane across reconnect after a home update", async ({ page }) => {
  await page.setContent(shell(frame(500, renderScaffold({ layout: inboxLayout }, inboxContent))));
  await page.addScriptTag({ content: js });
  await page.evaluate(() => window.defineCustomScaffold());
  const actual = await page.locator("m-scaffold").evaluate((node: ScaffoldElement) => {
    const initial = { pane: node.pane, attribute: node.getAttribute("pane") };
    node.layout = window.defineCustomLayout({
      panes: [{ name: "inbox", width: 216 }, { name: "message", width: "flex" }],
      home: "message", shows: { two: 600 },
    });
    const updated = { pane: node.pane, attribute: node.getAttribute("pane") };
    const parent = node.parentElement!;
    node.remove();
    parent.append(node);
    return { initial, updated, reconnected: node.pane };
  });
  assert.deepEqual(actual, {
    initial: { pane: "inbox", attribute: null },
    updated: { pane: "inbox", attribute: "inbox" },
    reconnected: "inbox",
  });
});

test("custom scaffold ignores an authored extra slot in visibility, rulers, and events", async ({ page }) => {
  await page.setContent(shell(frame(1800, renderScaffold({
    layout: inboxLayout, pane: "message", "extra-open": true, "measure-rulers": true,
  }, inboxContent + pane("extra")))));
  await page.addScriptTag({ content: js });
  await page.evaluate(() => window.defineCustomScaffold());
  await settle(page);
  const host = page.locator("m-scaffold");
  const report = await host.evaluateHandle((node: ScaffoldElement) => {
    const changes: string[][] = [];
    node.addEventListener("panechange", event => {
      changes.push((event as CustomEvent<{ visible: string[] }>).detail.visible);
    });
    return changes;
  });
  for (const width of [1800, 500, 1800]) {
    await resize(page, width);
    assert.deepEqual(await host.evaluate((node: ScaffoldElement) => ({
      visible: node.visible,
      rulers: Object.keys(node.rulers.panes).sort(),
      extraSlot: Boolean(node.shadowRoot?.querySelector('slot[name="extra"]')),
    })), {
      visible: width < 600 ? ["message"] : ["inbox", "message"],
      rulers: ["inbox", "message"],
      extraSlot: false,
    });
  }
  assert.deepEqual(await report.jsonValue(), [["message"], ["inbox", "message"]]);
  await report.dispose();
});

test("custom scaffold reflows each pane according to its adapt value", async ({ page }) => {
  const cases = [["hide", "hide"], ["hide", "reflow"], ["reflow", "hide"], ["reflow", "reflow"], [undefined, undefined]] as const;
  await page.setContent(shell(cases.map(([first, second], index) => {
    const layout = defineLayout({ panes: [
      { name: "detail", width: 216, adapt: first }, { name: "constructor", width: "flex", adapt: second },
    ] });
    return frame(900, renderScaffold({ id: `case-${index}`, layout, reflow: index === cases.length - 1 }, pane("detail") + pane("constructor")));
  }).join("")));
  await page.addScriptTag({ content: js });
  await page.evaluate(() => window.defineCustomScaffold());
  await settle(page);
  await page.evaluate(() => {
    for (const host of document.querySelectorAll("m-scaffold")) {
      host.addEventListener("panechange", event => {
        const { visible } = (event as CustomEvent<{ visible: string[] }>).detail;
        host.setAttribute("data-shown-at-change", JSON.stringify(visible));
      });
    }
  });
  const names = ["detail", "constructor"] as const;
  for (const selection of names) {
    await page.locator("m-scaffold").evaluateAll((hosts: ScaffoldElement[], selected) => {
      for (const host of hosts) host.pane = selected;
    }, selection);
    for (const width of [900, 500, 900]) {
      await page.locator("m-scaffold").evaluateAll(hosts => {
        for (const host of hosts) host.removeAttribute("data-shown-at-change");
      });
      await resize(page, width);
      for (const [index, modes] of cases.entries()) {
        const host = page.locator(`#case-${index}`);
        const expected = names.filter((name, ordinal) => width === 900 || name === selection ||
          (modes[ordinal] as LayoutPaneAdapt | undefined) === "reflow" || index === cases.length - 1);
        const result = await host.evaluate((node: ScaffoldElement) => {
          const cells = Array.from(node.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane"));
          const [a, b] = cells.map(cell => cell.getBoundingClientRect());
          return { visible: node.visible, stacked: !!(a?.width && b?.width && a.left === b.left && a.bottom === b.top) };
        });
        assert.deepEqual(result, { visible: expected, stacked: width === 500 && expected.length === 2 }, `case ${index} at ${width}px with ${selection}`);
        if (width === 500) {
          assert.equal(await host.getAttribute("data-shown-at-change"), expected.length === 1 ? JSON.stringify(expected) : null);
        }
      }
    }
  }
  const hidden = page.locator("#case-1");
  const stacked = page.locator("#case-2");
  for (const host of [hidden, stacked]) await host.evaluate((node: ScaffoldElement) => { node.pane = "constructor"; });
  const fieldIn = (host: typeof hidden) => host.getByRole("textbox", { name: "detail" });
  await fieldIn(hidden).focus();
  await resize(page, 500);
  await expect(hidden.getByRole("group", { name: "Constructor" })).toBeFocused();
  await resize(page, 900);
  await fieldIn(stacked).focus();
  await resize(page, 500);
  await expect(fieldIn(stacked)).toBeFocused();
});

test("custom scaffold factory shares rules by geometry and chooses navigation before fit", async ({ page }) => {
  const nav = '<div slot="leading" style="width:96px">rail</div><div slot="bottom">bar</div>';
  const content = nav + pane("detail") + pane("constructor");
  const layout = pair(216, 600);
  const plain = await page.context().newPage();
  try {
    await plain.setContent(shell(frame(607, renderScaffold({ layout }, content))));
    await plain.addStyleTag({ content: css });
    await plain.addScriptTag({ content: js });
    await plain.evaluate(() => window.defineCustomScaffold());
    await settle(plain);
    assert.equal(await plain.evaluate(() => document.adoptedStyleSheets.length), 1, "without auto only the app-bar sheet is adopted");
  } finally {
    await plain.close();
  }
  await page.setContent(shell(frame(607, renderScaffold({ layout, navigation: "auto" }, content)) +
    '<div id="factory" style="height:320px;width:900px"></div>'));
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });
  await page.evaluate(() => window.defineCustomScaffold());
  await settle(page);
  const host = page.locator("m-scaffold");
  await expect(host.locator('[slot="leading"]')).toBeVisible();
  await expect(host.locator('[slot="bottom"]')).toBeHidden();
  assert.deepEqual(await host.evaluate((node: ScaffoldElement) => node.visible), ["constructor"]);
  await resize(page, 608);
  await expect(host.locator('[slot="leading"]')).toBeHidden();
  await expect(host.locator('[slot="bottom"]')).toBeVisible();
  assert.deepEqual(await host.evaluate((node: ScaffoldElement) => node.visible), ["detail", "constructor"]);
  const second = frame(608, renderScaffold({ layout, navigation: "auto" }, content));
  const before = await page.evaluate(() => document.adoptedStyleSheets.length);
  await page.evaluate(markup => document.body.insertAdjacentHTML("beforeend", markup), second);
  await settle(page);
  assert.equal(await page.evaluate(() => document.adoptedStyleSheets.length), before, "a second served scaffold shares the page sheets");
  await page.locator(".frame").last().evaluate(node => node.remove());
  const result = await page.evaluate(async () => {
    const build = (fixed: string, flexible: string, width: number) => {
      const box = document.createElement("div");
      document.querySelector("#factory")!.append(box);
      const layout = window.defineCustomLayout({ panes: [{ name: flexible, width: "flex" }, { name: fixed, width, label: fixed }] });
      const pane = (text: string) => {
        const el = document.createElement("div");
        el.textContent = text;
        return el;
      };
      return window.createCustomScaffold({
        container: box, layout, resizable: true,
        panes: Object.fromEntries([fixed, flexible].map(name => [name, pane(name)])),
      });
    };
    const one = build("constructor", "detail", 216);
    const two = build("more", "different", 216);
    const three = build("constructor", "detail", 228);
    const key = (node: HTMLElement) => node.getAttribute("data-scaffold-layout");
    const twoRules = document.adoptedStyleSheets.length;
    const shared = key(one.element) === key(two.element) && key(one.element) !== key(three.element);
    one.setPaneWidth(0);
    const collapsed = one.getVisible();
    one.setPaneWidth(null);
    const restored = one.getVisible();
    const paint = () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    const shadow = document.createElement("div");
    document.body.append(shadow);
    const scope = shadow.attachShadow({ mode: "open" });
    const base = document.querySelectorAll<HTMLStyleElement>("head > style");
    scope.append(base[base.length - 1]!.cloneNode(true));
    one.element.style.inlineSize = "400px";
    await paint();
    scope.append(one.element);
    await paint();
    const moved = { sheets: scope.adoptedStyleSheets.length, visible: one.getVisible() };
    one.destroy();
    const rulesWithTwo = document.adoptedStyleSheets.length;
    two.destroy();
    const rulesWithOne = document.adoptedStyleSheets.length;
    three.destroy();
    return { shared, collapsed, restored, moved, released: scope.adoptedStyleSheets.length, rules: [twoRules, rulesWithTwo, rulesWithOne, document.adoptedStyleSheets.length] };
  });
  assert.deepEqual(result, {
    shared: true, collapsed: ["detail"], restored: ["detail", "constructor"],
    // The app-bar and auto rail-pair sheets stay on the page as factory geometry is released.
    moved: { sheets: 1, visible: ["detail"] }, released: 0, rules: [4, 4, 3, 2],
  });
});
