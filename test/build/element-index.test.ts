// test/build/element-index.test.ts
//
// elementIndex maps each src/elements file and its tags to the component it
// wraps. The component comes from the create function the element spec uses,
// not from whichever component import happens to come first.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { componentFolders, elementComponentOf, elementIndex } from "../../scripts/ci-checks";

const components = await componentFolders();

const expectedByFile: Record<string, string> = {
  "src/elements/app-bar.ts": "top-app-bar",
  "src/elements/badge.ts": "badge",
  "src/elements/bottom-app-bar.ts": "bottom-app-bar",
  "src/elements/bottom-sheet.ts": "bottom-sheet",
  "src/elements/button-group.ts": "button-group",
  "src/elements/button.ts": "button",
  "src/elements/card.ts": "card",
  "src/elements/carousel.ts": "carousel",
  "src/elements/checkbox.ts": "checkbox",
  "src/elements/chips.ts": "chips",
  "src/elements/datepicker.ts": "datepicker",
  "src/elements/dialog.ts": "dialog",
  "src/elements/divider.ts": "divider",
  "src/elements/drawer.ts": "drawer",
  "src/elements/extended-fab.ts": "extended-fab",
  "src/elements/fab-menu.ts": "fab-menu",
  "src/elements/fab.ts": "fab",
  "src/elements/icon-button.ts": "icon-button",
  "src/elements/list.ts": "list",
  "src/elements/loading-indicator.ts": "loading-indicator",
  "src/elements/menu.ts": "menu",
  "src/elements/navigation-bar.ts": "navigation-bar",
  "src/elements/navigation-drawer.ts": "drawer",
  "src/elements/navigation-rail.ts": "navigation-rail",
  "src/elements/progress.ts": "progress",
  "src/elements/radios.ts": "radios",
  "src/elements/scroll-field.ts": "scroll-field",
  "src/elements/search.ts": "search",
  "src/elements/select.ts": "select",
  "src/elements/side-sheet.ts": "side-sheet",
  "src/elements/slider.ts": "slider",
  "src/elements/snackbar.ts": "snackbar",
  "src/elements/split-button.ts": "split-button",
  "src/elements/switch.ts": "switch",
  "src/elements/tabs.ts": "tabs",
  "src/elements/text-field-group.ts": "text-field",
  "src/elements/text-field.ts": "text-field",
  "src/elements/timepicker.ts": "timepicker",
  "src/elements/toolbar.ts": "toolbar",
  "src/elements/tooltip.ts": "tooltip",
  "src/elements/top-app-bar.ts": "top-app-bar",
};

const expectedByTag: Record<string, string> = {
  "m-app-bar": "top-app-bar",
  "m-badge": "badge",
  "m-bottom-app-bar": "bottom-app-bar",
  "m-bottom-sheet": "bottom-sheet",
  "m-button": "button",
  "m-button-group": "button-group",
  "m-button-group-item": "button-group",
  "m-card": "card",
  "m-carousel": "carousel",
  "m-carousel-item": "carousel",
  "m-checkbox": "checkbox",
  "m-chip": "chips",
  "m-chips": "chips",
  "m-datepicker": "datepicker",
  "m-dialog": "dialog",
  "m-divider": "divider",
  "m-drawer": "drawer",
  "m-drawer-item": "drawer",
  "m-extended-fab": "extended-fab",
  "m-fab": "fab",
  "m-fab-menu": "fab-menu",
  "m-fab-menu-item": "fab-menu",
  "m-icon-button": "icon-button",
  "m-list": "list",
  "m-list-item": "list",
  "m-loading-indicator": "loading-indicator",
  "m-menu": "menu",
  "m-menu-item": "menu",
  "m-navigation-bar": "navigation-bar",
  "m-navigation-bar-item": "navigation-bar",
  "m-navigation-drawer": "drawer",
  "m-navigation-drawer-item": "drawer",
  "m-navigation-rail": "navigation-rail",
  "m-navigation-rail-item": "navigation-rail",
  "m-progress": "progress",
  "m-radio": "radios",
  "m-radios": "radios",
  "m-scroll-field": "scroll-field",
  "m-search": "search",
  "m-search-suggestion": "search",
  "m-select": "select",
  "m-select-option": "select",
  "m-side-sheet": "side-sheet",
  "m-slider": "slider",
  "m-snackbar": "snackbar",
  "m-split-button": "split-button",
  "m-switch": "switch",
  "m-tab": "tabs",
  "m-tabs": "tabs",
  "m-text-field": "text-field",
  "m-text-field-group": "text-field",
  "m-timepicker": "timepicker",
  "m-toolbar": "toolbar",
  "m-tooltip": "tooltip",
  "m-top-app-bar": "top-app-bar",
};

test("keeps the element map for today's files and tags identical", async () => {
  const elements = await elementIndex(components);
  expect(Object.fromEntries([...elements.byFile].sort())).toEqual(expectedByFile);
  expect(Object.fromEntries([...elements.byTag].sort())).toEqual(expectedByTag);
});

test("swapping select.ts imports does not change the component it maps to", async () => {
  const swapImports = (source: string): string => {
    const lines = source.split("\n");
    const first = lines.findIndex(line => line.includes('from "../components/text-field/types"'));
    const create = lines.findIndex(line => line.includes('import createSelect from "../components/select"'));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(create).toBeGreaterThanOrEqual(0);
    const [moved] = lines.splice(first, 1);
    const at = lines.findIndex(line => line.includes('import createSelect from "../components/select"'));
    lines.splice(at, 0, moved!);
    return lines.join("\n");
  };
  const swapped = swapImports(readFileSync("src/elements/select.ts", "utf8"));
  // The first component import is now a type-only import from text-field.
  expect(/["']\.\.\/components\/([^/"']+)/.exec(swapped)?.[1]).toBe("text-field");
  const elements = await elementIndex(components, path =>
    path === "src/elements/select.ts" ? swapped : readFileSync(path, "utf8"));
  expect(elements.byFile.get("src/elements/select.ts")).toBe("select");
  expect(elements.byTag.get("m-select")).toBe("select");
  expect(elements.byTag.get("m-select-option")).toBe("select");
});

test("an ambiguous spec create function fails naming the candidates", async () => {
  const source = `
    import createAlpha from "../components/alpha";
    import createBeta from "../components/beta";
    const mysterySpec = {
      name: "mystery",
      create: (config) => {
        const alpha = createAlpha(config);
        return config.beta ? createBeta(config) : alpha;
      },
    };
    export const mysteryElement = defineElement(mysterySpec);
  `;
  await expect(elementComponentOf(
    "src/elements/mystery.ts",
    source,
    new Set([...components, "alpha", "beta"]),
  )).rejects.toThrow(/src\/elements\/mystery\.ts: ambiguous component: the spec create function uses "alpha", "beta"/);
});
