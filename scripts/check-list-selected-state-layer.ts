#!/usr/bin/env bun
// The selected standard List item's state layers (#1777): the three pinned
// tokens md.comp.list.list-item.selected.{hover,focus,pressed}.state-layer.color
// specify OnSurface, but the selected override painted OnSecondaryContainer —
// light #1D192B instead of #1D1B20, dark #E8DEF8 instead of #E6E0E9. The check
// drives hover, keyboard focus and press on a selected row (both the
// action-layer rule and the listbox option rule) and reads the layer colour in
// Chromium and WebKit, while the selection fill, the content colour and the
// unselected rows keep their existing behaviour.
//
// Sources: conformance/m3-tokens-all-components-2026-12-08.json (read
// 2026-12-15) and https://m3.material.io/components/lists/specs (read
// 2026-12-15).
//
//   bun run scripts/check-list-selected-state-layer.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { launchChromium } from "./browser-profile";
import { webkit, type Browser, type BrowserContext } from "playwright";
import { compileString, Logger } from "sass";

const repoRoot = resolve(import.meta.dir, "..");
const css = compileString(`@use "themes/baseline"; @use "components/list";`, {
  loadPaths: [resolve(repoRoot, "src/styles")],
  style: "expanded",
  logger: Logger.silent,
}).css;

const bundle = await Bun.build({
  entrypoints: ["list-selected-state-layer-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^list-selected-state-layer-entry\.ts$/ }, () => ({
        path: "list-selected-state-layer-entry.ts",
        namespace: "list-selected-state-layer",
      }));
      build.onLoad({ filter: /.*/, namespace: "list-selected-state-layer" }, () => ({
        contents: `import createList from ${JSON.stringify(resolve(repoRoot, "src/components/list/list.ts"))};
import { withSingleSelectListbox } from ${JSON.stringify(resolve(repoRoot, "src/components/list/index.ts"))};
window.createList = createList;
window.withSingleSelectListbox = withSingleSelectListbox;`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12 2 4 20h16z"/></svg>';

const run = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  const page = await target.newPage();
  try {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>`);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });

    const theme = await page.evaluate((icon: string) => {
      const createList = (window as unknown as {
        createList: (config: object) => { element: HTMLElement };
      }).createList;
      const withSingleSelectListbox = (window as unknown as {
        withSingleSelectListbox: <T>(list: T) => T;
      }).withSingleSelectListbox;
      document.body.style.cssText = "margin:0;padding:16px";
      const slot = { type: "icon" as const, content: icon };
      const standard = createList({
        ariaLabel: "Standard",
        items: [
          { id: "sel", headline: "Selected", leading: slot, trailing: slot, selected: true },
          { id: "unsel", headline: "Unselected", leading: slot, trailing: slot },
        ],
      });
      standard.element.id = "standard";
      const box = withSingleSelectListbox(createList({
        ariaLabel: "Box",
        items: [
          { id: "opt", headline: "Option", selected: true },
          { id: "other", headline: "Other" },
        ],
      }));
      box.element.id = "listbox";
      document.body.append(standard.element, box.element);

      const resolveColour = (value: string): string => {
        const probe = document.createElement("div");
        probe.style.backgroundColor = value;
        document.body.append(probe);
        const resolved = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return resolved;
      };
      return {
        onSurface: resolveColour("var(--mtrl-sys-color-on-surface)"),
        onSecondaryContainer: resolveColour("var(--mtrl-sys-color-on-secondary-container)"),
        secondaryContainer: resolveColour("var(--mtrl-sys-color-secondary-container)"),
        surface: resolveColour("var(--mtrl-sys-color-surface)"),
      };
    }, ICON);

    const selectedRow = "#standard .mtrl-list__item--selected";
    const unselectedRow = "#standard .mtrl-list__item:not(.mtrl-list__item--selected)";
    const optionRow = "#listbox .mtrl-list__item--selected";

    const readRest = (row: string) => page.evaluate((target: string) => {
      const item = document.querySelector(target) as HTMLElement;
      const headline = item.querySelector<HTMLElement>(".mtrl-list__headline, .mtrl-list__text *");
      return {
        background: getComputedStyle(item).backgroundColor,
        headlineColor: headline ? getComputedStyle(headline).color : null,
      };
    }, row);

    const readLayer = (row: string, part: "action" | "row") => page.evaluate(([target, which]: [string, "action" | "row"]) => {
      const item = document.querySelector(target) as HTMLElement;
      const layer = which === "action" ? item.querySelector<HTMLElement>(".mtrl-list__action")! : item;
      const s = getComputedStyle(layer, "::before");
      return { background: s.backgroundColor, opacity: Number(s.opacity) };
    }, [row, part] as [string, "action" | "row"]);

    // Lets any running transition finish before a value is read.
    const settle = () => page.evaluate(() =>
      Promise.all(Array.from(document.querySelectorAll<HTMLElement>(".mtrl-list__item"))
        .flatMap(element => element.getAnimations({ subtree: true }).map(animation => animation.finished)))
        .then(() => new Promise(requestAnimationFrame)),
    );

    // Preserved behaviour: the selection fill and the content colour stay on
    // the secondary container pair, and the unselected row keeps the surface
    // fill with its own OnSurface layer.
    const selectedRest = await readRest(selectedRow);
    assert.equal(selectedRest.background, theme.secondaryContainer, `${engine}: the selected fill must stay secondary-container, got ${selectedRest.background}`);
    assert.equal(selectedRest.headlineColor, theme.onSecondaryContainer, `${engine}: the selected content colour must stay on-secondary-container, got ${selectedRest.headlineColor}`);
    const unselectedRest = await readRest(unselectedRow);
    assert.equal(unselectedRest.background, theme.surface, `${engine}: the unselected fill must stay surface, got ${unselectedRest.background}`);

    // Hover: the selected action layer paints OnSurface at 0.08.
    const hoverBox = await page.locator(selectedRow).boundingBox();
    assert(hoverBox, `${engine}: the selected row has no box to hover`);
    await page.mouse.move(hoverBox.x + hoverBox.width / 2, hoverBox.y + hoverBox.height / 2);
    await settle();
    assert.equal(await page.evaluate((r: string) => document.querySelector(r)!.matches(":hover"), selectedRow), true, `${engine}: the selected row should match :hover when read`);
    let layer = await readLayer(selectedRow, "action");
    assert.equal(layer.background, theme.onSurface, `${engine}: the selected hover state layer should be on-surface, got ${layer.background}`);
    assert.equal(layer.opacity, 0.08, `${engine}: the selected hover state layer opacity should be 0.08, got ${layer.opacity}`);

    // The unselected row's own layer keeps its existing OnSurface paint.
    const unselectedBox = await page.locator(unselectedRow).boundingBox();
    await page.mouse.move(unselectedBox!.x + unselectedBox!.width / 2, unselectedBox!.y + unselectedBox!.height / 2);
    await settle();
    layer = await readLayer(unselectedRow, "action");
    assert.equal(layer.background, theme.onSurface, `${engine}: the unselected hover state layer must stay on-surface, got ${layer.background}`);
    assert.equal(layer.opacity, 0.08, `${engine}: the unselected hover state layer opacity should be 0.08, got ${layer.opacity}`);
    await page.mouse.move(0, 0);
    await settle();

    // Keyboard focus on the selected row's own action: OnSurface at 0.10.
    // Focus travels by Tab so both engines treat it as keyboard focus.
    await page.mouse.move(0, 0);
    await settle();
    const actionSelector = `${selectedRow} > .mtrl-list__action`;
    let actionFocused = false;
    for (let tab = 0; tab < 8 && !actionFocused; tab++) {
      // WebKit on macOS skips buttons on a plain Tab, so later attempts take
      // the Alt+Tab fallback (scripts/check-list-drifts.ts does the same).
      await page.keyboard.press(engine === "webkit" && tab >= 4 ? "Alt+Tab" : "Tab");
      actionFocused = await page.evaluate((a: string) =>
        document.activeElement === document.querySelector(a) && document.activeElement!.matches(":focus-visible"), actionSelector);
    }
    assert(actionFocused, `${engine}: the selected action should take keyboard focus by Tab`);
    layer = await readLayer(selectedRow, "action");
    assert.equal(layer.background, theme.onSurface, `${engine}: the selected focus state layer should be on-surface, got ${layer.background}`);
    assert.equal(layer.opacity, 0.1, `${engine}: the selected focus state layer opacity should be 0.1, got ${layer.opacity}`);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());

    // Press: OnSurface at 0.10.
    await page.mouse.move(hoverBox.x + hoverBox.width / 2, hoverBox.y + hoverBox.height / 2);
    await page.mouse.down();
    await settle();
    assert.equal(await page.evaluate((r: string) => document.querySelector(`${r} > .mtrl-list__action`)!.matches(":active"), selectedRow), true, `${engine}: the selected action should match :active when read`);
    layer = await readLayer(selectedRow, "action");
    assert.equal(layer.background, theme.onSurface, `${engine}: the selected pressed state layer should be on-surface, got ${layer.background}`);
    assert.equal(layer.opacity, 0.1, `${engine}: the selected pressed state layer opacity should be 0.1, got ${layer.opacity}`);
    await page.mouse.up();
    await page.mouse.move(0, 0);
    await settle();

    // The listbox option rule paints the same three states on the row itself.
    const optionBox = await page.locator(optionRow).boundingBox();
    assert(optionBox, `${engine}: the selected option has no box`);
    await page.mouse.move(optionBox.x + optionBox.width / 2, optionBox.y + optionBox.height / 2);
    await settle();
    layer = await readLayer(optionRow, "row");
    assert.equal(layer.background, theme.onSurface, `${engine}: the selected option hover state layer should be on-surface, got ${layer.background}`);
    assert.equal(layer.opacity, 0.08, `${engine}: the selected option hover state layer opacity should be 0.08, got ${layer.opacity}`);
    // The hover rule outranks the focus rule, so the pointer leaves the row
    // before the focus layer is read. WebKit does not treat a programmatic
    // focus() as keyboard focus on the option row, so focus travels by Tab
    // until the row itself is active, which both engines count as keyboard.
    await page.mouse.move(0, 0);
    await settle();
    let optionFocused = false;
    for (let tab = 0; tab < 8 && !optionFocused; tab++) {
      // The same WebKit Alt+Tab fallback as the action loop above.
      await page.keyboard.press(engine === "webkit" && tab >= 4 ? "Alt+Tab" : "Tab");
      optionFocused = await page.evaluate((r: string) =>
        document.activeElement === document.querySelector(r) && document.activeElement!.matches(":focus-visible"), optionRow);
    }
    assert(optionFocused, `${engine}: the selected option should take keyboard focus by Tab`);
    await settle();
    layer = await readLayer(optionRow, "row");
    assert.equal(layer.background, theme.onSurface, `${engine}: the selected option focus state layer should be on-surface, got ${layer.background}`);
    assert.equal(layer.opacity, 0.1, `${engine}: the selected option focus state layer opacity should be 0.1, got ${layer.opacity}`);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.mouse.move(optionBox.x + optionBox.width / 2, optionBox.y + optionBox.height / 2);
    await page.mouse.down();
    await settle();
    layer = await readLayer(optionRow, "row");
    assert.equal(layer.background, theme.onSurface, `${engine}: the selected option pressed state layer should be on-surface, got ${layer.background}`);
    assert.equal(layer.opacity, 0.1, `${engine}: the selected option pressed state layer opacity should be 0.1, got ${layer.opacity}`);
    await page.mouse.up();
    await page.mouse.move(0, 0);

    assert.deepEqual(errors, [], `${engine}: unexpected page errors`);
  } finally {
    await page.close();
  }
};

const chromiumContext = await launchChromium({ headless: true });
try {
  await run(chromiumContext, "chromium");
} finally {
  await chromiumContext.close();
}

const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");
let webkitBrowser: Browser | null = null;
try {
  webkitBrowser = await webkit.launch({ headless: true });
} catch (error) {
  if (!skipMissingWebkit) throw error;
  console.log("list-selected-state-layer: WebKit not installed here, skipped by --skip-missing-webkit");
}
if (webkitBrowser) {
  try {
    await run(webkitBrowser, "webkit");
  } finally {
    await webkitBrowser.close();
  }
}

console.log("List selected state-layer check passed.");
