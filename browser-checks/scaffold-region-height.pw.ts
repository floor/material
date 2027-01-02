// Browser check for scaffold leading/trailing region height:
// Verifies slotted elements in renderScaffold (<m-scaffold>) and factory
// components in createScaffold fill the region (both pre-upgrade SSR and
// upgraded), scroll when taller than the region, and leave modal drawers,
// detached side sheets, and non-scaffold rails untouched.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test } from "./fixtures";
import { renderScaffold } from "../src/components/scaffold/server";
import { preupgradeSheet, registerStyles } from "../src/elements/styles";

const root = resolve(".");

const compile = (entry: string): string =>
  sass.compileString(`@use "${entry}";`, {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

const ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';

let scaffoldCss = "";
let railCss = "";
let drawerCss = "";
let sideSheetCss = "";
let iconButtonCss = "";
let preupgradeCss = "";
let bundleJs = "";

engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  scaffoldCss = compile("components/scaffold");
  railCss = compile("components/navigation-rail");
  drawerCss = compile("components/drawer");
  sideSheetCss = compile("components/side-sheet");
  iconButtonCss = compile("components/icon-button");
  preupgradeCss = preupgradeSheet(
    compile("elements/navigation-rail") + compile("elements/navigation-drawer") + compile("elements/drawer"),
  );
  registerStyles({ scaffold: scaffoldCss });

  const built = await Bun.build({
    entrypoints: ["scaffold-region-height-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "scaffold-region-height-check",
        setup(plugin) {
          plugin.onResolve({ filter: /^scaffold-region-height-entry\.ts$/ }, () => ({
            path: resolve(root, "scaffold-region-height-entry.ts"),
          }));
          plugin.onLoad({ filter: /scaffold-region-height-entry\.ts$/ }, () => ({
            contents: `
import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
import { createScaffold } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/index.ts"))};
import { defineNavigationRail } from ${JSON.stringify(resolve(root, "src/elements/navigation-rail.ts"))};
import { defineNavigationDrawer } from ${JSON.stringify(resolve(root, "src/elements/navigation-drawer.ts"))};
import { defineDrawer } from ${JSON.stringify(resolve(root, "src/elements/drawer.ts"))};
import { defineSideSheet } from ${JSON.stringify(resolve(root, "src/elements/side-sheet.ts"))};
import createNavigationRail from ${JSON.stringify(resolve(root, "src/components/navigation-rail/index.ts"))};
import createDrawer from ${JSON.stringify(resolve(root, "src/components/drawer/index.ts"))};
import createSideSheet from ${JSON.stringify(resolve(root, "src/components/side-sheet/index.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};

registerStyles({
  scaffold: ${JSON.stringify(scaffoldCss)},
  "navigation-rail": ${JSON.stringify(railCss)},
  drawer: ${JSON.stringify(drawerCss)},
  "side-sheet": ${JSON.stringify(sideSheetCss)},
  "icon-button": ${JSON.stringify(iconButtonCss)},
});

defineScaffold();
defineNavigationRail();
defineNavigationDrawer();
defineDrawer();
defineSideSheet();

window.__api = { createScaffold, createNavigationRail, createDrawer, createSideSheet };
`,
            loader: "ts",
          }));
        },
      },
    ],
  });
  assert(built.success, String(built.logs));
  bundleJs = await built.outputs[0]!.text();
});

const railItemsMarkup = (count: number): string =>
  Array.from({ length: count }, (_, i) =>
    `<m-navigation-rail-item value="i${i}" label="Item ${i}" icon='${ICON}'${i === 0 ? " active" : ""}></m-navigation-rail-item>`
  ).join("");

const drawerItemsMarkup = (count: number): string =>
  Array.from({ length: count }, (_, i) =>
    `<m-navigation-drawer-item value="i${i}" label="Item ${i}" icon='${ICON}'${i === 0 ? " active" : ""}></m-navigation-drawer-item>`
  ).join("");

const legacyDrawerItemsMarkup = (count: number): string =>
  Array.from({ length: count }, (_, i) =>
    `<m-drawer-item value="i${i}" label="Item ${i}" icon='${ICON}'${i === 0 ? " active" : ""}></m-drawer-item>`
  ).join("");

const pageHtml = (width: number, height: number, body: string): string => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
html, body { margin: 0; padding: 0; height: 100%; }
#wrap { width: ${width}px; height: ${height}px; }
${preupgradeCss}
${scaffoldCss}
${railCss}
${drawerCss}
${sideSheetCss}
${iconButtonCss}
</style>
</head>
<body>
<div id="wrap">${body}</div>
</body>
</html>`;

test("scaffold leading and trailing regions fill height, scroll on overflow, and keep controls unchanged", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 1200 } });
  const page = await context.newPage();

  try {
    const measureElement = async (
      name: string,
      width: number,
      height: number,
      region: "leading" | "trailing",
      childMarkup: string,
      innerSelector: string,
      options: { sheetSelector?: string; upgrade?: boolean } = {},
    ) => {
      const scaffold = renderScaffold(
        { id: "s", layout: "single" },
        `${childMarkup}<div slot="main" style="height:2000px">Main content</div>`,
      );
      await page.setContent(pageHtml(width, height, scaffold), { waitUntil: "load" });
      if (options.upgrade !== false) {
        await page.addScriptTag({ content: bundleJs });
        await page.waitForTimeout(80);
      }
      const m = await page.evaluate(({ region, innerSelector, sheetSelector }) => {
        const s = document.getElementById("s")!;
        const regionEl = s.shadowRoot!.querySelector(`.mtrl-scaffold__${region}`) as HTMLElement;
        const host = s.querySelector(`[slot="${region}"]`) as HTMLElement;
        const inner = (host.shadowRoot?.querySelector(innerSelector) ?? host.querySelector(innerSelector) ?? host) as HTMLElement;
        const sheet = sheetSelector
          ? (host.shadowRoot?.querySelector(sheetSelector) ?? host.querySelector(sheetSelector)) as HTMLElement | null
          : null;
        return {
          regionH: Math.round(regionEl.getBoundingClientRect().height),
          hostH: Math.round(host.getBoundingClientRect().height),
          innerH: Math.round(inner.getBoundingClientRect().height),
          sheetH: sheet ? Math.round(sheet.getBoundingClientRect().height) : null,
          scrollH: Math.round(inner.scrollHeight),
          clientH: Math.round(inner.clientHeight),
        };
      }, { region, innerSelector, sheetSelector: options.sheetSelector });
      console.log(`${browserName} | ${name.padEnd(46)} | region=${m.regionH} host=${m.hostH} inner=${m.innerH} sheet=${m.sheetH ?? "-"} scroll=${m.scrollH}/${m.clientH}`);
      return m;
    };

    const measureFactory = async (
      name: string,
      width: number,
      height: number,
      region: "leading" | "trailing",
      kind: "rail-collapsed" | "rail-expanded" | "drawer-standard",
      innerSelector: string,
      sheetSelector?: string,
    ) => {
      await page.setContent(pageHtml(width, height, ""), { waitUntil: "load" });
      await page.addScriptTag({ content: bundleJs });
      await page.waitForTimeout(40);
      const m = await page.evaluate(({ region, kind, innerSelector, sheetSelector, icon }) => {
        const api = (window as unknown as {
          __api: {
            createScaffold: (cfg: Record<string, unknown>) => { element: HTMLElement };
            createNavigationRail: (cfg: Record<string, unknown>) => { element: HTMLElement };
            createDrawer: (cfg: Record<string, unknown>) => { element: HTMLElement };
          };
        }).__api;
        const items = [
          { id: "i0", label: "Item 0", icon, active: true },
          { id: "i1", label: "Item 1", icon },
          { id: "i2", label: "Item 2", icon },
        ];
        const child = kind === "drawer-standard"
          ? api.createDrawer({ variant: "standard", open: true, items }).element
          : api.createNavigationRail({ items, expanded: kind === "rail-expanded" }).element;
        const main = document.createElement("div");
        main.style.height = "2000px";
        main.textContent = "Main content";
        const scaffold = api.createScaffold({ layout: "single", [region]: child, panes: { main } });
        document.getElementById("wrap")!.appendChild(scaffold.element);
        const regionEl = scaffold.element.querySelector(`.mtrl-scaffold__${region}`) as HTMLElement;
        const inner = (child.matches(innerSelector) ? child : child.querySelector(innerSelector) ?? child) as HTMLElement;
        const sheet = sheetSelector ? child.querySelector(sheetSelector) as HTMLElement | null : null;
        return {
          regionH: Math.round(regionEl.getBoundingClientRect().height),
          hostH: Math.round(child.getBoundingClientRect().height),
          innerH: Math.round(inner.getBoundingClientRect().height),
          sheetH: sheet ? Math.round(sheet.getBoundingClientRect().height) : null,
        };
      }, { region, kind, innerSelector, sheetSelector, icon: ICON });
      console.log(`${browserName} | ${name.padEnd(46)} | region=${m.regionH} host=${m.hostH} inner=${m.innerH} sheet=${m.sheetH ?? "-"}`);
      return m;
    };

    // 1. Slotted elements in renderScaffold (<m-scaffold>), upgraded
    for (const region of ["leading", "trailing"] as const) {
      const collapsed = await measureElement(`el/${region}/rail-collapsed (744x1105)`, 744, 1105, region,
        `<m-navigation-rail slot="${region}">${railItemsMarkup(3)}</m-navigation-rail>`, ".mtrl-navigation-rail");
      assert.equal(collapsed.regionH, 1105);
      assert.equal(collapsed.hostH, 1105);
      assert.equal(collapsed.innerH, 1105);

      const expanded = await measureElement(`el/${region}/rail-expanded (744x1105)`, 744, 1105, region,
        `<m-navigation-rail slot="${region}" expanded>${railItemsMarkup(3)}</m-navigation-rail>`, ".mtrl-navigation-rail");
      assert.equal(expanded.regionH, 1105);
      assert.equal(expanded.hostH, 1105);
      assert.equal(expanded.innerH, 1105);

      const drawer = await measureElement(`el/${region}/drawer-standard (1200x768)`, 1200, 768, region,
        `<m-navigation-drawer slot="${region}" open>${drawerItemsMarkup(3)}</m-navigation-drawer>`,
        ".mtrl-drawer", { sheetSelector: ".mtrl-drawer__sheet" });
      assert.equal(drawer.regionH, 768);
      assert.equal(drawer.hostH, 768);
      assert.equal(drawer.innerH, 768);
      assert.equal(drawer.sheetH, 768);

      const legacyDrawer = await measureElement(`el/${region}/drawer-old-tag (1200x768)`, 1200, 768, region,
        `<m-drawer slot="${region}" open>${legacyDrawerItemsMarkup(3)}</m-drawer>`,
        ".mtrl-drawer", { sheetSelector: ".mtrl-drawer__sheet" });
      assert.equal(legacyDrawer.regionH, 768);
      assert.equal(legacyDrawer.hostH, 768);
      assert.equal(legacyDrawer.innerH, 768);
      assert.equal(legacyDrawer.sheetH, 768);
    }

    // 2. Pre-upgrade SSR (renderScaffold declarative shadow DOM, no JS)
    const preRail = await measureElement("ssr-preupgrade/leading/rail (744x1105)", 744, 1105, "leading",
      `<m-navigation-rail slot="leading">${railItemsMarkup(3)}</m-navigation-rail>`,
      "m-navigation-rail", { upgrade: false });
    assert.equal(preRail.regionH, 1105);
    assert.equal(preRail.hostH, 1105);

    const preDrawer = await measureElement("ssr-preupgrade/leading/drawer (1200x768)", 1200, 768, "leading",
      `<m-navigation-drawer slot="leading" open>${drawerItemsMarkup(3)}</m-navigation-drawer>`,
      "m-navigation-drawer", { upgrade: false });
    assert.equal(preDrawer.regionH, 768);
    assert.equal(preDrawer.hostH, 768);

    // 3. Factory components in createScaffold
    for (const region of ["leading", "trailing"] as const) {
      const fCollapsed = await measureFactory(`fac/${region}/rail-collapsed (744x1105)`, 744, 1105, region, "rail-collapsed", ".mtrl-navigation-rail");
      assert.equal(fCollapsed.innerH, 1105);
      const fExpanded = await measureFactory(`fac/${region}/rail-expanded (744x1105)`, 744, 1105, region, "rail-expanded", ".mtrl-navigation-rail");
      assert.equal(fExpanded.innerH, 1105);
      const fDrawer = await measureFactory(`fac/${region}/drawer-standard (1200x768)`, 1200, 768, region, "drawer-standard", ".mtrl-drawer", ".mtrl-drawer__sheet");
      assert.equal(fDrawer.innerH, 768);
      assert.equal(fDrawer.sheetH, 768);

      await page.setContent(pageHtml(1200, 768, ""), { waitUntil: "load" });
      await page.addScriptTag({ content: bundleJs });
      await page.waitForTimeout(40);
      const fOldTag = await page.evaluate(async ({ region, icon }) => {
        const api = (window as unknown as {
          __api: { createScaffold: (cfg: Record<string, unknown>) => { element: HTMLElement } };
        }).__api;
        const host = document.createElement("m-drawer");
        host.setAttribute("open", "");
        for (let i = 0; i < 3; i++) {
          const item = document.createElement("m-drawer-item");
          item.setAttribute("value", `i${i}`);
          item.setAttribute("label", `Item ${i}`);
          item.setAttribute("icon", icon);
          host.append(item);
        }
        const main = document.createElement("div");
        main.style.height = "2000px";
        main.textContent = "Main content";
        const scaffold = api.createScaffold({ layout: "single-pane", [region]: host, panes: { main } });
        document.getElementById("wrap")!.append(scaffold.element);
        await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
        const regionEl = scaffold.element.querySelector(`.mtrl-scaffold__${region}`) as HTMLElement;
        return {
          regionH: Math.round(regionEl.getBoundingClientRect().height),
          hostH: Math.round(host.getBoundingClientRect().height),
        };
      }, { region, icon: ICON });
      console.log(`${browserName} | fac/${region}/drawer-old-tag-element (1200x768) | region=${fOldTag.regionH} host=${fOldTag.hostH}`);
      assert.equal(fOldTag.regionH, 768);
      assert.equal(fOldTag.hostH, 768);
    }

    // 4. Overflow: 30-item rail stays 1105px and scrolls internally
    const overflow = await measureElement("el/leading/rail-overflow-30 (744x1105)", 744, 1105, "leading",
      `<m-navigation-rail slot="leading">${railItemsMarkup(30)}</m-navigation-rail>`, ".mtrl-navigation-rail");
    assert.equal(overflow.regionH, 1105);
    assert.equal(overflow.hostH, 1105);
    assert.equal(overflow.innerH, 1105);
    assert(overflow.scrollH > overflow.clientH, `30-item rail must scroll (scrollH=${overflow.scrollH}, clientH=${overflow.clientH})`);

    // 5. Control: modal drawer in leading is NOT stretched in-flow
    const modalDrawer = await measureElement("ctrl/leading/drawer-modal (1200x768)", 1200, 768, "leading",
      `<m-navigation-drawer slot="leading" modal open>${drawerItemsMarkup(3)}</m-navigation-drawer>`,
      ".mtrl-drawer", { sheetSelector: ".mtrl-drawer__sheet" });
    assert.equal(modalDrawer.hostH, 0, `modal drawer host must not stretch in-flow, got ${modalDrawer.hostH}`);

    const legacyModalDrawer = await measureElement("ctrl/leading/drawer-old-modal (1200x768)", 1200, 768, "leading",
      `<m-drawer slot="leading" modal open>${legacyDrawerItemsMarkup(3)}</m-drawer>`,
      ".mtrl-drawer", { sheetSelector: ".mtrl-drawer__sheet" });
    assert.equal(legacyModalDrawer.hostH, 0, `modal old-tag drawer host must not stretch in-flow, got ${legacyModalDrawer.hostH}`);

    // An author rule with higher specificity or inline style still wins over the fill.
    const userRule = await measureElement("ctrl/leading/drawer-old-user-rule (1200x768)", 1200, 768, "leading",
      `<style>#user { block-size: 300px; }</style><m-drawer id="user" slot="leading" open>${legacyDrawerItemsMarkup(3)}</m-drawer>`,
      ".mtrl-drawer");
    assert.equal(userRule.hostH, 300, `user rule on the old-tag drawer must win, got ${userRule.hostH}`);

    // 6. Control: detached side sheet in trailing keeps 16px vertical margins (not stretched)
    const detachedSheet = await measureElement("ctrl/trailing/side-sheet-detached (1200x768)", 1200, 768, "trailing",
      `<m-side-sheet slot="trailing" variant="standard" detached open headline="Inspector">Short note</m-side-sheet>`,
      ".mtrl-side-sheet", { sheetSelector: ".mtrl-side-sheet__container" });
    assert.equal(detachedSheet.sheetH, 1200 - 32, `detached side sheet must keep 16px top/bottom margins, got ${detachedSheet.sheetH}`);

    // 7. Control: rail in a fixed-height column under a 64px app bar with NO scaffold
    await page.setContent(pageHtml(800, 600, `
      <div id="col" style="display:flex;flex-direction:column;height:600px;width:800px;overflow:hidden">
        <div id="bar" style="height:64px;flex:0 0 64px">App bar</div>
        <m-navigation-rail id="standalone-rail">${railItemsMarkup(3)}</m-navigation-rail>
      </div>
    `), { waitUntil: "load" });
    await page.addScriptTag({ content: bundleJs });
    await page.waitForTimeout(80);
    const standalone = await page.evaluate(() => {
      const col = document.getElementById("col")!;
      const rail = document.getElementById("standalone-rail")!;
      const colRect = col.getBoundingClientRect();
      const railRect = rail.getBoundingClientRect();
      return {
        colBottom: Math.round(colRect.bottom),
        railBottom: Math.round(railRect.bottom),
        railH: Math.round(railRect.height),
      };
    });
    console.log(`${browserName} | ctrl/no-scaffold/column-under-bar (800x600)    | railH=${standalone.railH} railBottom=${standalone.railBottom} colBottom=${standalone.colBottom}`);
    assert(standalone.railBottom <= standalone.colBottom,
      `standalone rail under app bar must not overflow 600px column (railBottom=${standalone.railBottom}, colBottom=${standalone.colBottom})`);
  } finally {
    await context.close();
    await browser.close();
  }
});
