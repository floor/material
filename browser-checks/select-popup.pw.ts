// The select popup: surface, items, density, option height, arrow and flip.
//
// In Chromium and WebKit, for the factory and the <m-select> element:
//   - the default popup is the expressive surface: SurfaceContainerLow with
//     CornerLarge, and the expressive (vertical) items;
//   - `popupSurface: "baseline"` is M3's select token set: a SurfaceContainer
//     container at Level2 with CornerExtraSmall, full-width selected rows
//     painted SurfaceContainerHighest;
//   - a compact field opens a dense menu, and an explicit menu density wins;
//   - a press on an option shows the ripple, on either surface;
//   - an option is the same height inline and in the top layer;
//   - the trailing arrow is OnSurfaceVariant at rest and on focus (TextField's
//     rendering), and Error in error;
//   - near the bottom the popup flips above the field with the selected
//     option in view.
//
// Material source: https://m3.material.io/components/text-fields/specs and
// https://m3.material.io/components/menus/specs, read 2026-12-14; the Compose
// tokens MenuTokens.kt (baseline) and StandardMenuTokens.kt (expressive), and
// the select's own token set in conformance/spec-values.json.
//
//   bun run scripts/check-select-popup.ts
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import * as sass from "sass";
import { settle } from "../scripts/browser-settle";

import type { Browser, Page } from "./fixtures";
import { engines, test } from "./fixtures";

engines("chromium", "webkit");

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => sass.compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
let componentSheets: Record<string, string>;
let css: string;

let entry: string;
const stub = resolve(root, "src/select-popup-fixture.ts");
// The select loads its menu as its own chunk; the build keeps that graph.
let outDir: string;
let entryName: string;
let html: string;
let server: ReturnType<typeof Bun.serve>;
test.beforeAll(async () => {
componentSheets = {
  ripple: compile("utilities/ripple"),
  "text-field": compile("components/text-field"),
  menu: compile("components/menu"),
  select: compile("components/select"),
};
css = [compile("themes/baseline"), compile("base/reset"), ...Object.values(componentSheets)].join("\n");
entry = `
import { createSelect } from "./components/select/index.ts";
import { defineSelect } from "./elements/select.ts";
import { registerStyles } from "./elements/styles.ts";
registerStyles(${JSON.stringify(componentSheets)});
window.createSelect = createSelect;
defineSelect();
window.__ready = true;
`;
outDir = mkdtempSync(join(tmpdir(), "select-popup-"));
const bundle = await Bun.build({
  entrypoints: [stub],
  outdir: outDir,
  format: "esm",
  target: "browser",
  splitting: true,
  plugins: [{
    name: "select-popup-fixture",
    setup(plugin) {
      plugin.onResolve({ filter: /select-popup-fixture\.ts$/ }, () => ({ path: stub }));
      plugin.onLoad({ filter: /select-popup-fixture\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
entryName = bundle.outputs.map((output) => basename(output.path)).find((name) => name.startsWith("select-popup-fixture"))!;
assert.ok(entryName, "the build produced no entry chunk");

html = `<!doctype html><html data-theme="baseline"><head><style>${css}
body { margin: 0; padding: 24px; font-family: sans-serif; background: #fff; }
#mount { display: inline-block; }
</style></head><body><div id="mount"></div><script type="module" src="/${entryName}"></script></body></html>`;

server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/") return new Response(html, { headers: { "Content-Type": "text/html" } });
    const file = Bun.file(join(outDir, url.pathname));
    if (!url.pathname.includes("..") && await file.exists()) {
      return new Response(file, { headers: { "Content-Type": url.pathname.endsWith(".js") ? "text/javascript" : "application/octet-stream" } });
    }
    return new Response("not found", { status: 404 });
  },
});
});
test.afterAll(() => {
  server.stop(true);
  rmSync(outDir, { recursive: true, force: true });
});

const failures: string[] = [];
const note = (message: string): void => { failures.push(message); };
const near = (actual: number, expected: number, tolerance = 1): boolean => Math.abs(actual - expected) <= tolerance;

const read = (page: Page) => page.evaluate(() => {
  const host = document.querySelector<HTMLElement>("#mount > *")!;
  const scope: ParentNode = host.shadowRoot ?? document;
  const menu = scope.querySelector<HTMLElement>(".mtrl-select__menu");
  const list = scope.querySelector<HTMLElement>(".mtrl-select__menu .mtrl-menu__list");
  const items = [...(list?.children ?? [])].filter((el): el is HTMLElement => el.classList.contains("mtrl-menu__item"));
  const probe = (token: string): string => {
    const span = document.createElement("span");
    span.style.color = `var(--mtrl-sys-color-${token})`;
    document.body.append(span);
    const colour = getComputedStyle(span).color;
    span.remove();
    return colour;
  };
  const style = menu ? getComputedStyle(menu) : null;
  const field = scope.querySelector<HTMLElement>(".mtrl-text-field");
  const menuRect = menu?.getBoundingClientRect();
  const fieldRect = (field ?? host).getBoundingClientRect();
  return {
    open: !!menu,
    vertical: menu?.classList.contains("mtrl-menu--vertical") ?? false,
    background: style?.backgroundColor ?? "",
    radius: style?.borderTopLeftRadius ?? "",
    shadow: style?.boxShadow ?? "",
    density: menu?.getAttribute("density") ?? "",
    menuRect: menuRect ? { top: menuRect.top, bottom: menuRect.bottom, width: menuRect.width } : null,
    fieldRect: { top: fieldRect.top },
    items: items.map((item) => ({
      height: item.offsetHeight,
      width: item.getBoundingClientRect().width,
      radius: getComputedStyle(item).borderTopLeftRadius,
      background: getComputedStyle(item).backgroundColor,
      selected: item.classList.contains("mtrl-menu__item--selected"),
    })),
    tokens: {
      surfaceContainer: probe("surface-container"),
      surfaceContainerLow: probe("surface-container-low"),
      surfaceContainerHighest: probe("surface-container-highest"),
      onSurfaceVariant: probe("on-surface-variant"),
      primary: probe("primary"),
      error: probe("error"),
    },
  };
});

const arrowColour = (page: Page) => page.evaluate(() => {
  const host = document.querySelector<HTMLElement>("#mount > *")!;
  const arrow = (host.shadowRoot ?? document).querySelector<HTMLElement>(".mtrl-text-field__trailing-icon");
  return arrow ? getComputedStyle(arrow).color : "";
});

type Config = Record<string, unknown>;
type Path = "factory" | "element";

const mount = async (page: Page, path: Path, config: Config): Promise<void> => {
  await page.evaluate(({ path, config }) => {
    const host = document.getElementById("mount")!;
    host.replaceChildren();
    const options = (config.options as Array<{ id: string; text: string }> | undefined) ?? [{ id: "apple", text: "Apple" }, { id: "pear", text: "Pear" }, { id: "plum", text: "Plum" }];
    const value = (config.value as string | undefined) ?? "apple";
    if (path === "factory") {
      const create = Reflect.get(globalThis, "createSelect") as (c: Config) => { element: HTMLElement };
      const select = create({ label: "Fruit", value, ...config, options });
      host.append(select.element);
      Reflect.set(globalThis, "current", select);
      return;
    }
    const select = document.createElement("m-select");
    select.setAttribute("label", "Fruit");
    select.setAttribute("value", value);
    const attributeOf: Record<string, string> = { popupSurface: "popup-surface", menuDensity: "menu-density" };
    for (const [name, attribute] of Object.entries(config)) {
      // `layer` is the factory's option; the element opens in the top layer.
      if (name === "options" || name === "value" || name === "layer") continue;
      select.setAttribute(attributeOf[name] ?? name, String(attribute));
    }
    for (const option of options) {
      const item = document.createElement("m-select-option");
      item.setAttribute("value", option.id);
      item.textContent = option.text;
      select.append(item);
    }
    host.append(select);
  }, { path, config });
};

const open = async (page: Page): Promise<void> => {
  await page.locator("#mount > *").click();
  await page.locator(".mtrl-select__menu").first().waitFor({ state: "visible" });
  await settle(page, { target: "#mount > *" });
};

const close = async (page: Page): Promise<void> => {
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => {
    const host = document.querySelector<HTMLElement>("#mount > *");
    const scope: ParentNode = host?.shadowRoot ?? document;
    const menu = scope.querySelector<HTMLElement>(".mtrl-select__menu");
    return !menu || !menu.classList.contains("mtrl-menu--visible");
  });
};

const run = async (name: "chromium" | "webkit", launchBrowser: () => Promise<Browser>): Promise<void> => {
  const browser: Browser = await launchBrowser();
  try {
    for (const path of ["factory", "element"] as const) {
      let page = await browser.newPage({ viewport: { width: 900, height: 700 } });
      const fresh = async (config: Config, options: { marginTop?: number; viewport?: { width: number; height: number } } = {}) => {
        await page.close();
        page = await browser.newPage({ viewport: options.viewport ?? { width: 900, height: 700 } });
        await page.goto(server.url.href);
        await page.waitForFunction(() => Reflect.get(globalThis, "__ready") === true);
        if (options.marginTop !== undefined) {
          const marginTop = options.marginTop;
          await page.evaluate((marginTop) => { document.getElementById("mount")!.style.marginTop = `${marginTop}px`; }, marginTop);
        }
        await mount(page, path, config);
      };
      const tag = (what: string): string => `${name} ${path} ${what}`;

      // 1. The default popup: the expressive surface and items.
      await fresh({});
      await open(page);
      let r = await read(page);
      if (r.background !== r.tokens.surfaceContainerLow) note(`${tag("default")}: menu ${r.background}, expected SurfaceContainerLow ${r.tokens.surfaceContainerLow}`);
      if (r.radius !== "16px") note(`${tag("default")}: menu radius ${r.radius}, expected 16px`);
      if (!r.vertical) note(`${tag("default")}: items are not the expressive (vertical) variant`);
      console.log(`${tag("default")}: ${r.background} ${r.radius} vertical=${r.vertical}`);

      // 2. `popupSurface: "baseline"`: M3's select token set.
      await fresh({ popupSurface: "baseline" });
      await open(page);
      r = await read(page);
      if (r.background !== r.tokens.surfaceContainer) note(`${tag("baseline")}: menu ${r.background}, expected SurfaceContainer ${r.tokens.surfaceContainer}`);
      if (r.radius !== "4px") note(`${tag("baseline")}: menu radius ${r.radius}, expected 4px`);
      if (r.vertical) note(`${tag("baseline")}: items are still the expressive (vertical) variant`);
      if (r.shadow === "none") note(`${tag("baseline")}: menu carries no elevation`);
      const selectedItem = r.items.find((item) => item.selected);
      if (!selectedItem) note(`${tag("baseline")}: no item is selected`);
      else {
        if (selectedItem.background !== r.tokens.surfaceContainerHighest) note(`${tag("baseline")}: selected row ${selectedItem.background}, expected SurfaceContainerHighest ${r.tokens.surfaceContainerHighest}`);
        if (!near(selectedItem.width, r.menuRect?.width ?? 0)) note(`${tag("baseline")}: selected row ${selectedItem.width.toFixed(1)}px of a ${r.menuRect?.width.toFixed(1)}px menu, expected full width`);
        if (selectedItem.radius !== "0px") note(`${tag("baseline")}: selected row radius ${selectedItem.radius}, expected square`);
      }
      console.log(`${tag("baseline")}: ${r.background} ${r.radius} vertical=${r.vertical} selected=${selectedItem?.background ?? "none"} ${selectedItem?.width.toFixed(1)}px ${selectedItem?.radius}`);

      // 2b. A press shows the ripple on either surface, as on any menu item:
      // one wave, clipped to the item, in place of the static pressed layer.
      // The option is still chosen, and the field keeps the focus.
      for (const surface of ["expressive", "baseline"] as const) {
        await fresh({ popupSurface: surface });
        for (const [index, text] of [[1, "Pear"], [2, "Plum"]] as const) {
          await open(page);
          const option = page.locator("#mount .mtrl-menu__item").nth(index);
          await option.hover();
          await page.mouse.down();
          await settle(page, { target: "#mount > *" });
          const press = await option.evaluate((item) => {
            const wave = item.querySelector<HTMLElement>(".mtrl-ripple-wave");
            const clip = item.querySelector<HTMLElement>(".mtrl-ripple");
            const root = item.getRootNode() as Document | ShadowRoot;
            return {
              waves: item.querySelectorAll(".mtrl-ripple-wave").length,
              opacity: wave ? getComputedStyle(wave).opacity : "",
              clipped: !!clip && getComputedStyle(clip).overflow === "hidden" && clip.offsetWidth === item.clientWidth && clip.offsetHeight === item.clientHeight,
              radius: clip ? getComputedStyle(clip).borderRadius === getComputedStyle(item).borderRadius : false,
              layer: getComputedStyle(item, "::before").opacity,
              combobox: root.activeElement?.getAttribute("role") ?? "",
            };
          });
          await page.mouse.up();
          await page.waitForFunction((text) => {
            const host = document.querySelector<HTMLElement>("#mount > *")!;
            return (host.shadowRoot ?? host).querySelector("input")?.value === text;
          }, text, { timeout: 2000 }).catch(() => note(`${tag(`ripple ${surface} ${text}`)}: the pressed option was not chosen`));
          const expected = { waves: 1, opacity: "0.1", clipped: true, radius: true, combobox: "combobox" };
          for (const [key, value] of Object.entries(expected)) {
            const actual = press[key as keyof typeof expected];
            if (actual !== value) note(`${tag(`ripple ${surface} ${text}`)}: ${key} ${JSON.stringify(actual)}, expected ${JSON.stringify(value)}`);
          }
          console.log(`${tag(`ripple ${surface} ${text}`)}: ${JSON.stringify(press)}`);
          await page.waitForFunction(() => {
            const host = document.querySelector<HTMLElement>("#mount > *")!;
            return !(host.shadowRoot ?? document).querySelector(".mtrl-menu--visible");
          });
          await settle(page, { target: "#mount > *" });
        }
      }

      // 3. A compact field opens a dense menu; an explicit density wins.
      await fresh({ density: "compact" });
      await open(page);
      r = await read(page);
      if (r.density !== "-3") note(`${tag("compact")}: menu density ${JSON.stringify(r.density)}, expected the dense step -3`);
      if (r.items.some((item) => !near(item.height, 36))) note(`${tag("compact")}: rows ${JSON.stringify(r.items.map((item) => item.height))}, expected 36px`);
      console.log(`${tag("compact")}: density=${JSON.stringify(r.density)} rows=${JSON.stringify(r.items.map((item) => item.height))}`);

      await fresh({ density: "compact", menuDensity: 0 });
      await open(page);
      r = await read(page);
      if (r.density === "-3") note(`${tag("compact+menuDensity 0")}: the explicit menu density did not win (still dense)`);
      if (r.items.some((item) => !near(item.height, 48))) note(`${tag("compact+menuDensity 0")}: rows ${JSON.stringify(r.items.map((item) => item.height))}, expected 48px`);
      console.log(`${tag("compact+menuDensity 0")}: density=${JSON.stringify(r.density)} rows=${JSON.stringify(r.items.map((item) => item.height))}`);

      // 3b. The API's setDensity carries into the menu, and an explicit step wins.
      if (path === "factory") {
        await fresh({});
        await page.evaluate(() => (Reflect.get(globalThis, "current") as { setDensity?: (density: string) => void }).setDensity?.("compact"));
        await open(page);
        r = await read(page);
        if (r.density !== "-3") note(`${tag("setDensity compact")}: menu density ${JSON.stringify(r.density)}, expected -3`);
        console.log(`${tag("setDensity compact")}: density=${JSON.stringify(r.density)}`);

        await fresh({ menuDensity: -1 });
        await page.evaluate(() => (Reflect.get(globalThis, "current") as { setDensity?: (density: string) => void }).setDensity?.("compact"));
        await open(page);
        r = await read(page);
        if (r.density !== "-1") note(`${tag("setDensity compact, menuDensity -1")}: menu density ${JSON.stringify(r.density)}, expected -1`);
        console.log(`${tag("setDensity compact, menuDensity -1")}: density=${JSON.stringify(r.density)}`);
      }

      // 4. One option height inline and in the top layer.
      for (const layer of ["inline", "top"] as const) {
        await fresh(layer === "top" ? { layer: "top" } : {});
        await open(page);
        r = await read(page);
        const rows = r.items.map((item) => item.height);
        if (rows.some((height) => !near(height, 48))) note(`${tag(`option height ${layer}`)}: rows ${JSON.stringify(rows)}, expected 48px`);
        console.log(`${tag(`option height ${layer}`)}: rows=${JSON.stringify(rows)}`);
      }

      // 5. The arrow at rest (closed), on focus and in error.
      await fresh({});
      const rest = await arrowColour(page);
      await open(page);
      await page.evaluate(() => {
        const host = document.querySelector<HTMLElement>("#mount > *")!;
        (host.shadowRoot ?? host).querySelector<HTMLInputElement>("input")?.focus();
      });
      const focus = await settle(page, { target: "#mount > *", read: () => arrowColour(page) }) ?? await arrowColour(page);
      const tokens = (await read(page)).tokens;
      if (rest !== tokens.onSurfaceVariant) note(`${tag("arrow rest")}: ${rest}, expected OnSurfaceVariant ${tokens.onSurfaceVariant}`);
      if (focus !== tokens.onSurfaceVariant) note(`${tag("arrow focus")}: ${focus}, expected OnSurfaceVariant ${tokens.onSurfaceVariant}`);
      console.log(`${tag("arrow")}: rest=${rest} focus=${focus} (OnSurfaceVariant ${tokens.onSurfaceVariant})`);

      await fresh({ error: true });
      const errorRest = await arrowColour(page);
      await open(page);
      await page.evaluate(() => {
        const host = document.querySelector<HTMLElement>("#mount > *")!;
        (host.shadowRoot ?? host).querySelector<HTMLInputElement>("input")?.focus();
      });
      const errorFocus = await settle(page, { target: "#mount > *", read: () => arrowColour(page) }) ?? await arrowColour(page);
      if (errorRest !== tokens.error) note(`${tag("arrow error rest")}: ${errorRest}, expected Error ${tokens.error}`);
      if (errorFocus !== tokens.error) note(`${tag("arrow error focus")}: ${errorFocus}, expected Error ${tokens.error}`);
      console.log(`${tag("arrow error")}: rest=${errorRest} focus=${errorFocus} (Error ${tokens.error})`);

      // 6. Near the bottom the popup flips above with a long list, the
      // selected row — the last one — still in view (#485's case).
      const longOptions = Array.from({ length: 30 }, (_, index) => ({ id: `o${index}`, text: `Option ${index + 1}` }));
      await fresh({ options: longOptions, value: "o29" }, { marginTop: 260, viewport: { width: 900, height: 420 } });
      await open(page);
      r = await read(page);
      const visible = await page.evaluate(() => {
        const host = document.querySelector<HTMLElement>("#mount > *")!;
        const scope: ParentNode = host.shadowRoot ?? document;
        const list = scope.querySelector<HTMLElement>(".mtrl-select__menu .mtrl-menu__list");
        const selected = list?.querySelector<HTMLElement>(".mtrl-menu__item--selected");
        if (!list || !selected) return null;
        const listRect = list.getBoundingClientRect();
        const selectedRect = selected.getBoundingClientRect();
        return { listTop: listRect.top, listBottom: listRect.bottom, selectedTop: selectedRect.top, selectedBottom: selectedRect.bottom };
      });
      if (r.menuRect && r.menuRect.bottom > r.fieldRect.top + 1) note(`${tag("flip")}: menu bottom ${r.menuRect.bottom.toFixed(1)} is over the field top ${r.fieldRect.top.toFixed(1)}; expected above the field`);
      if (!visible) note(`${tag("flip")}: no selected row`);
      else if (visible.selectedTop < visible.listTop - 0.5 || visible.selectedBottom > visible.listBottom + 0.5) note(`${tag("flip")}: selected row ${JSON.stringify(visible)} is outside the visible list`);
      console.log(`${tag("flip")}: menu=${JSON.stringify(r.menuRect)} fieldTop=${r.fieldRect.top.toFixed(1)} selected=${JSON.stringify(visible)}`);

      // 7. Changing the variant after upgrade moves the popup default with the
      // field, by attribute and by property, unless popupSurface is explicit.
      if (path === "element") {
        await fresh({});
        await page.evaluate(() => document.querySelector("m-select")!.setAttribute("variant", "baseline"));
        await open(page);
        r = await read(page);
        if (r.background !== r.tokens.surfaceContainer) note(`${tag("variant attribute baseline")}: menu ${r.background}, expected SurfaceContainer ${r.tokens.surfaceContainer}`);
        if (r.radius !== "4px") note(`${tag("variant attribute baseline")}: menu radius ${r.radius}, expected 4px`);
        if (r.vertical) note(`${tag("variant attribute baseline")}: items are still the expressive (vertical) variant`);
        console.log(`${tag("variant attribute baseline")}: ${r.background} ${r.radius} vertical=${r.vertical}`);
        await close(page);

        await page.evaluate(() => {
          (document.querySelector("m-select") as HTMLElement & { variant: string }).variant = "filled";
        });
        await open(page);
        r = await read(page);
        if (r.background !== r.tokens.surfaceContainerLow) note(`${tag("variant property filled")}: menu ${r.background}, expected SurfaceContainerLow ${r.tokens.surfaceContainerLow}`);
        if (r.radius !== "16px") note(`${tag("variant property filled")}: menu radius ${r.radius}, expected 16px`);
        if (!r.vertical) note(`${tag("variant property filled")}: items are not the expressive (vertical) variant`);
        console.log(`${tag("variant property filled")}: ${r.background} ${r.radius} vertical=${r.vertical}`);
        await close(page);

        await page.evaluate(() => {
          (document.querySelector("m-select") as HTMLElement & { variant: string }).variant = "baseline";
        });
        await open(page);
        r = await read(page);
        if (r.background !== r.tokens.surfaceContainer) note(`${tag("variant property baseline")}: menu ${r.background}, expected SurfaceContainer ${r.tokens.surfaceContainer}`);
        if (r.radius !== "4px") note(`${tag("variant property baseline")}: menu radius ${r.radius}, expected 4px`);
        if (r.vertical) note(`${tag("variant property baseline")}: items are still the expressive (vertical) variant`);
        console.log(`${tag("variant property baseline")}: ${r.background} ${r.radius} vertical=${r.vertical}`);
        await close(page);

        await page.evaluate(() => document.querySelector("m-select")!.setAttribute("variant", "outlined"));
        await open(page);
        r = await read(page);
        if (r.background !== r.tokens.surfaceContainerLow) note(`${tag("variant attribute outlined")}: menu ${r.background}, expected SurfaceContainerLow ${r.tokens.surfaceContainerLow}`);
        if (r.radius !== "16px") note(`${tag("variant attribute outlined")}: menu radius ${r.radius}, expected 16px`);
        if (!r.vertical) note(`${tag("variant attribute outlined")}: items are not the expressive (vertical) variant`);
        console.log(`${tag("variant attribute outlined")}: ${r.background} ${r.radius} vertical=${r.vertical}`);

        await fresh({ variant: "baseline", popupSurface: "expressive" });
        await page.evaluate(() => document.querySelector("m-select")!.setAttribute("variant", "filled"));
        await open(page);
        r = await read(page);
        if (r.background !== r.tokens.surfaceContainerLow) note(`${tag("explicit popupSurface after variant change")}: menu ${r.background}, expected SurfaceContainerLow ${r.tokens.surfaceContainerLow}`);
        if (r.radius !== "16px") note(`${tag("explicit popupSurface after variant change")}: menu radius ${r.radius}, expected 16px`);
        if (!r.vertical) note(`${tag("explicit popupSurface after variant change")}: items are not the expressive (vertical) variant`);
        console.log(`${tag("explicit popupSurface after variant change")}: ${r.background} ${r.radius} vertical=${r.vertical}`);
      }

      await page.close();
    }
  } finally {
    await browser.close();
  }
};

test("select popup", async ({ launchBrowser, browserName }) => {
  failures.length = 0;
  await run(browserName as "chromium" | "webkit", launchBrowser);
if (failures.length > 0) {
  for (const failure of failures) console.error("FAIL:", failure);
  throw new Error(failures.join("\n"));
}
console.log("Select popup check passed in chromium and webkit (factory and element).");
});
