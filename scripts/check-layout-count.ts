#!/usr/bin/env bun
// Count Chromium timeline Layout events while 200 instances are created in
// one task. A count above a small constant is a finding: a component that
// lays the page out once per instance would land near 200. There is no frame
// step. Factory and element are separate tasks.
//
//   bun run scripts/check-layout-count.ts
//   bun run scripts/check-layout-count.ts --only=toolbar-exit,carousel,button
//   bun run scripts/check-layout-count.ts --plan
//
// Chromium only. The count is a devtools timeline event named Layout.
// Each instance is appended before the next is created, which is the mode CI
// runs. The window is the creation task plus the first frame after it,
// observer callbacks included, so a measure deferred to a frame or a
// ResizeObserver stays inside the count. A factory that reads scroll
// position at creation then lays out once per instance, as a page does.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { launchChromium } from "./browser-profile";
import { componentStyles } from "./style-manifest";

const COUNT = 200;
// One append of a fragment can lay the page out a handful of times.
// Once per instance is about 200, far above this.
const BUDGET = 4;

type Case = {
  id: string;
  factory?: string;
  /** Module under src, when the factory is not on the component barrel. */
  factoryFrom?: string;
  config?: Record<string, unknown>;
  special?: "menu" | "listbox";
  define?: string;
  /** Module under src. */
  file?: string;
  tag?: string;
  styles: string[];
  inner?: string;
  attrs?: Record<string, string>;
};

const icon = "<span></span>";
const destination = { id: "home", label: "Home", icon };
const destinations = [destination, { id: "search", label: "Search", icon }];
const segments = [
  { text: "Day", value: "day", selected: true },
  { text: "Week", value: "week" },
];

const cases: Case[] = [
  { id: "badge", factory: "createBadge", define: "defineBadge", file: "elements/badge.ts", tag: "m-badge", styles: ["badge"], inner: "1" },
  { id: "bottom-app-bar", factory: "createBottomAppBar", define: "defineBottomAppBar", file: "elements/bottom-app-bar.ts", tag: "m-bottom-app-bar", styles: ["bottom-app-bar"] },
  { id: "bottom-sheet", factory: "createBottomSheet", define: "defineBottomSheet", file: "elements/bottom-sheet.ts", tag: "m-bottom-sheet", styles: ["bottom-sheet"] },
  { id: "side-sheet", factory: "createSideSheet", define: "defineSideSheet", file: "elements/side-sheet.ts", tag: "m-side-sheet", styles: ["side-sheet"] },
  { id: "button", factory: "createButton", config: { text: "Save" }, define: "defineButton", file: "elements/button.ts", tag: "m-button", styles: ["button"], inner: "Save" },
  { id: "button-group", factory: "createButtonGroup", define: "defineButtonGroup", file: "elements/button-group.ts", tag: "m-button-group", styles: ["button-group"] },
  { id: "card", factory: "createCard", define: "defineCard", file: "elements/card.ts", tag: "m-card", styles: ["card"] },
  { id: "card-content", factory: "createCardContent", config: { text: "Body" }, styles: ["card"] },
  { id: "card-header", factory: "createCardHeader", config: { title: "Title" }, styles: ["card"] },
  { id: "card-actions", factory: "createCardActions", styles: ["card"] },
  { id: "card-media", factory: "createCardMedia", styles: ["card"] },
  { id: "carousel", factory: "createCarousel", config: { slides: [{ title: "One" }, { title: "Two" }] }, define: "defineCarousel", file: "elements/carousel.ts", tag: "m-carousel", styles: ["carousel"] },
  { id: "checkbox", factory: "createCheckbox", define: "defineCheckbox", file: "elements/checkbox.ts", tag: "m-checkbox", styles: ["checkbox"], inner: "Save" },
  { id: "chips", factory: "createChips", config: { chips: [{ label: "Save" }] }, define: "defineChips", file: "elements/chips.ts", tag: "m-chips", styles: ["chips"] },
  { id: "assist-chip", factory: "createAssistChip", config: { label: "Save" }, styles: ["chips"] },
  { id: "filter-chip", factory: "createFilterChip", config: { label: "Save" }, styles: ["chips"] },
  { id: "input-chip", factory: "createInputChip", config: { label: "Save" }, styles: ["chips"] },
  { id: "suggestion-chip", factory: "createSuggestionChip", config: { label: "Save" }, styles: ["chips"] },
  { id: "datepicker", factory: "createDatePicker", define: "defineDatepicker", file: "elements/datepicker.ts", tag: "m-datepicker", styles: ["datepicker"] },
  { id: "dialog", factory: "createDialog", define: "defineDialog", file: "elements/dialog.ts", tag: "m-dialog", styles: ["dialog"] },
  { id: "divider", factory: "createDivider", define: "defineDivider", file: "elements/divider.ts", tag: "m-divider", styles: ["divider"] },
  { id: "navigation-drawer", factory: "createDrawer", config: { items: [{ id: "home", label: "Home" }] }, define: "defineNavigationDrawer", file: "elements/navigation-drawer.ts", tag: "m-navigation-drawer", styles: ["drawer"] },
  { id: "drawer", define: "defineDrawer", file: "elements/drawer.ts", tag: "m-drawer", styles: ["drawer"] },
  { id: "fab", factory: "createFab", config: { icon, ariaLabel: "Edit" }, define: "defineFab", file: "elements/fab.ts", tag: "m-fab", styles: ["fab"] },
  { id: "fab-menu", factory: "createFabMenu", config: { icon, ariaLabel: "Actions", items: [{ id: "a", text: "Add" }, { id: "b", text: "Remove" }] }, define: "defineFabMenu", file: "elements/fab-menu.ts", tag: "m-fab-menu", styles: ["fab-menu"] },
  { id: "extended-fab", factory: "createExtendedFab", config: { text: "Save", icon }, define: "defineExtendedFab", file: "elements/extended-fab.ts", tag: "m-extended-fab", styles: ["extended-fab"], inner: "Save" },
  { id: "icon-button", factory: "createIconButton", config: { icon, ariaLabel: "Save" }, define: "defineIconButton", file: "elements/icon-button.ts", tag: "m-icon-button", styles: ["icon-button"] },
  { id: "list", factory: "createList", config: { items: [{ headline: "Home" }] }, define: "defineList", file: "elements/list.ts", tag: "m-list", styles: ["list"] },
  { id: "listbox", factory: "createListbox", factoryFrom: "components/listbox/listbox.ts", special: "listbox", styles: ["listbox"] },
  { id: "menu", factory: "createMenu", special: "menu", config: { items: [{ id: "a", text: "Save" }] }, define: "defineMenu", file: "elements/menu.ts", tag: "m-menu", styles: ["menu"] },
  { id: "navigation-bar", factory: "createNavigationBar", config: { items: destinations }, define: "defineNavigationBar", file: "elements/navigation-bar.ts", tag: "m-navigation-bar", styles: ["navigation-bar"] },
  { id: "navigation-rail", factory: "createNavigationRail", config: { items: destinations }, define: "defineNavigationRail", file: "elements/navigation-rail.ts", tag: "m-navigation-rail", styles: ["navigation-rail"] },
  { id: "progress", factory: "createProgress", define: "defineProgress", file: "elements/progress.ts", tag: "m-progress", styles: ["progress"] },
  { id: "loading-indicator", factory: "createLoadingIndicator", define: "defineLoadingIndicator", file: "elements/loading-indicator.ts", tag: "m-loading-indicator", styles: ["loading-indicator"] },
  { id: "split-button", factory: "createSplitButton", config: { text: "Save" }, define: "defineSplitButton", file: "elements/split-button.ts", tag: "m-split-button", styles: ["split-button"], inner: "Save" },
  { id: "radios", factory: "createRadios", config: { name: "group", options: [{ value: "a", label: "A" }] }, define: "defineRadios", file: "elements/radios.ts", tag: "m-radios", styles: ["radios"] },
  { id: "scaffold", define: "defineScaffold", file: "components/scaffold/element.ts", tag: "m-scaffold", styles: ["scaffold"] },
  { id: "search", factory: "createSearch", define: "defineSearch", file: "elements/search.ts", tag: "m-search", styles: ["search"] },
  { id: "segmented-button", factory: "createSegmentedButton", factoryFrom: "components/segmented-button/segmented-button.ts", config: { segments }, define: "defineSegmentedButton", file: "components/segmented-button/element.ts", tag: "m-segmented-button", styles: ["segmented-button"] },
  { id: "select", factory: "createSelect", config: { label: "Choice", options: [{ id: "a", text: "A" }] }, define: "defineSelect", file: "elements/select.ts", tag: "m-select", styles: ["select"] },
  { id: "slider", factory: "createSlider", define: "defineSlider", file: "elements/slider.ts", tag: "m-slider", styles: ["slider"] },
  { id: "snackbar", factory: "createSnackbar", config: { message: "Saved" }, define: "defineSnackbar", file: "elements/snackbar.ts", tag: "m-snackbar", styles: ["snackbar"], inner: "Saved" },
  { id: "switch", factory: "createSwitch", define: "defineSwitch", file: "elements/switch.ts", tag: "m-switch", styles: ["switch"], inner: "Save" },
  { id: "tabs", factory: "createTabs", config: { tabs: [{ text: "Home" }, { text: "Search" }] }, define: "defineTabs", file: "elements/tabs.ts", tag: "m-tabs", styles: ["tabs"] },
  { id: "tab", factory: "createTab", config: { text: "Home" }, styles: ["tabs"] },
  { id: "text-field", factory: "createTextField", config: { label: "Name" }, define: "defineTextField", file: "elements/text-field.ts", tag: "m-text-field", styles: ["text-field"] },
  { id: "timepicker", factory: "createTimePicker", define: "defineTimepicker", file: "elements/timepicker.ts", tag: "m-timepicker", styles: ["timepicker"] },
  { id: "toolbar", factory: "createToolbar", define: "defineToolbar", file: "elements/toolbar.ts", tag: "m-toolbar", styles: ["toolbar"] },
  { id: "toolbar-exit", factory: "createToolbar", config: { scrollBehavior: "exit" }, define: "defineToolbar", file: "elements/toolbar.ts", tag: "m-toolbar", styles: ["toolbar"], attrs: { "scroll-behavior": "exit" } },
  { id: "toolbar-collapse", factory: "createToolbar", config: { scrollBehavior: "collapse" }, define: "defineToolbar", file: "elements/toolbar.ts", tag: "m-toolbar", styles: ["toolbar"], attrs: { "scroll-behavior": "collapse" } },
  { id: "app-bar", factory: "createTopAppBar", config: { title: "Title" }, define: "defineAppBar", file: "elements/app-bar.ts", tag: "m-app-bar", styles: ["top-app-bar"] },
  { id: "top-app-bar", define: "defineTopAppBar", file: "elements/top-app-bar.ts", tag: "m-top-app-bar", styles: ["top-app-bar"] },
  { id: "tooltip", factory: "createTooltip", config: { text: "Save" }, define: "defineTooltip", file: "elements/tooltip.ts", tag: "m-tooltip", styles: ["tooltip"], inner: "Save" },
];

const onlyArg = process.argv.find((arg) => arg.startsWith("--only="));
const only = onlyArg ? new Set(onlyArg.slice("--only=".length).split(",").filter(Boolean)) : null;
// CI appends each instance before the next is created. A fragment appended
// after the loop hides a scroll read that happens at creation.
const interleaved = true;
// Creation still lays the page out once per instance. Nothing else is excluded.
const EXCLUSIONS: readonly { id: string; path: "factory" | "element"; issue: "#997" | "#1098" | "#1103" }[] = [
  { id: "toolbar-exit", path: "factory", issue: "#997" },
  { id: "toolbar-collapse", path: "factory", issue: "#997" },
  { id: "toolbar-exit", path: "element", issue: "#997" },
  { id: "toolbar-collapse", path: "element", issue: "#997" },
  { id: "progress", path: "factory", issue: "#1098" },
  { id: "progress", path: "element", issue: "#1098" },
  { id: "carousel", path: "factory", issue: "#1103" },
];
const exclusionFor = (id: string, path: string) =>
  EXCLUSIONS.find((row) => row.id === id && row.path === path);
if (only) {
  const known = new Set(cases.map((entry) => entry.id));
  const unknown = [...only].filter((id) => !known.has(id));
  if (unknown.length) {
    console.error(`unknown case ${unknown.join(", ")}`);
    process.exit(2);
  }
}
const selected = cases.filter((entry) => !only || only.has(entry.id));

const rowsOf = (entry: Case): string[] => {
  const rows: string[] = [];
  if (entry.factory) rows.push("factory");
  if (entry.define) rows.push("element");
  return rows;
};

if (process.argv.includes("--plan")) {
  console.log(`count ${COUNT} budget ${BUDGET}`);
  for (const entry of selected) for (const path of rowsOf(entry)) console.log(`${entry.id} ${path}`);
  process.exit(0);
}

const repoRoot = resolve(import.meta.dir, "..");
const stylesRoot = resolve(repoRoot, "src/styles");

const closure = (names: string[]): string[] => {
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (name: string): void => {
    if (seen.has(name)) return;
    seen.add(name);
    const deps = componentStyles[name]?.dependencies ?? [];
    for (const dep of deps) visit(dep);
    out.push(name);
  };
  for (const name of names) visit(name);
  return out;
};

const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [stylesRoot],
    style: "expanded",
    logger: Logger.silent,
  }).css;

const styleNames = closure(selected.flatMap((entry) => entry.styles));
const css: Record<string, string> = {};
for (const name of styleNames) {
  const source = componentStyles[name]?.source;
  if (!source) throw new Error(`no stylesheet for ${name}`);
  css[name] = compile(source);
}
const themeCss = compile("themes/baseline");

const barrel = [...new Set(selected.flatMap((entry) => entry.factory && !entry.factoryFrom ? [entry.factory] : []))];
const extraFactories = new Map<string, string>();
for (const entry of selected) {
  if (entry.factory && entry.factoryFrom) extraFactories.set(entry.factory, entry.factoryFrom);
}
const defines = new Map<string, string>();
for (const entry of selected) {
  if (entry.define && entry.file) defines.set(entry.define, entry.file);
}

const pageCases = selected.map((entry) => ({
  id: entry.id,
  factory: entry.factory ?? null,
  config: entry.config ?? null,
  special: entry.special ?? null,
  define: entry.define ?? null,
  tag: entry.tag ?? null,
  inner: entry.inner ?? "",
  attrs: entry.attrs ?? null,
}));

const entrySource = `
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
import { ${barrel.join(", ")} } from ${JSON.stringify(resolve(repoRoot, "src/components/index.ts"))};
${[...extraFactories].map(([name, file]) => name === "createListbox"
  ? `import { ${name} } from ${JSON.stringify(resolve(repoRoot, "src", file))};`
  : `import ${name} from ${JSON.stringify(resolve(repoRoot, "src", file))};`).join("\n")}
${[...defines].map(([name, file]) => `import { ${name} } from ${JSON.stringify(resolve(repoRoot, "src", file))};`).join("\n")}

registerStyles(${JSON.stringify(css)});
${[...defines].map(([name]) => `${name}();`).join("\n")}

const factories = { ${[...barrel, ...extraFactories.keys()].join(", ")} };
const cases = ${JSON.stringify(pageCases)};
const COUNT = ${COUNT};

window.__last = [];
window.__clear = () => {
  for (const item of window.__last) {
    if (item.destroy) item.destroy();
    else if (item.lifecycle && item.lifecycle.destroy) item.lifecycle.destroy();
  }
  window.__last = [];
  document.body.replaceChildren();
};
window.__count = (id, path, interleaved) => {
  const entry = cases.find((item) => item.id === id);
  if (!entry) throw new Error("unknown case " + id);
  const fragment = document.createDocumentFragment();
  const made = [];
  const add = (node) => { if (interleaved) document.body.append(node); else fragment.append(node); };
  for (let i = 0; i < COUNT; i++) {
    if (path === "factory") {
      const factory = factories[entry.factory];
      if (!factory) throw new Error("no factory " + entry.factory);
      let result;
      if (entry.special === "menu") {
        const opener = document.createElement("button");
        opener.type = "button";
        opener.textContent = "Open";
        add(opener);
        result = factory(Object.assign({}, entry.config, { opener: opener }));
      } else if (entry.special === "listbox") {
        const control = document.createElement("div");
        document.body.append(control);
        result = factory({ control: control, ariaLabel: "Field", options: [{ id: "a", text: "A" }] });
      } else {
        result = factory(entry.config || {});
      }
      if (result instanceof HTMLElement) add(result);
      else if (result && result.element) {
        add(result.element);
        made.push(result);
      } else throw new Error(entry.factory + " returned no element");
    } else {
      const el = document.createElement(entry.tag);
      if (entry.inner) el.textContent = entry.inner;
      const attrs = entry.attrs || {};
      for (const key of Object.keys(attrs)) el.setAttribute(key, attrs[key]);
      add(el);
    }
  }
  if (!interleaved) document.body.append(fragment);
  window.__last = made;
  if (document.body.childElementCount < COUNT) {
    throw new Error("rendered " + document.body.childElementCount + " of " + COUNT);
  }
};
`;

const bundle = await Bun.build({
  entrypoints: ["layout-count-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^layout-count-entry\.ts$/ }, () => ({
        path: resolve(repoRoot, "layout-count-entry.ts"),
      }));
      build.onLoad({ filter: /layout-count-entry\.ts$/ }, () => ({
        loader: "ts",
        contents: entrySource,
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();
if (process.argv.includes("--bundle-only")) {
  console.log(`layout count bundle ${js.length} bytes`);
  process.exit(0);
}

type TraceEvent = { name?: string };
const browser = await launchChromium({ headless: true, viewport: { width: 1280, height: 900 } });
const page = await browser.newPage();
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.setContent("<!doctype html><html><head></head><body></body></html>");
await page.addStyleTag({ content: `${themeCss}\n${Object.values(css).join("\n")}` });
await page.addScriptTag({ content: js });

const layoutsDuring = async (id: string, path: string): Promise<number> => {
  const client = await page.context().newCDPSession(page);
  const events: TraceEvent[] = [];
  const done = new Promise<void>((resolveDone) => client.once("Tracing.tracingComplete", () => resolveDone()));
  client.on("Tracing.dataCollected", (payload: { value?: TraceEvent[] }) => {
    for (const event of payload.value ?? []) events.push(event);
  });
  await client.send("Tracing.start", {
    traceConfig: { includedCategories: ["disabled-by-default-devtools.timeline", "devtools.timeline"] },
  });
  let thrown: unknown = null;
  try {
    await page.evaluate(`window.__count(${JSON.stringify(id)}, ${JSON.stringify(path)}, ${interleaved ? "true" : "false"})`);
    // The first frame after creation, so observer callbacks scheduled by
    // the create are inside the same trace.
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
  } catch (error) {
    thrown = error;
  }
  await client.send("Tracing.end");
  await done;
  await client.detach();
  if (thrown) throw thrown;
  return events.filter((event) => event.name === "Layout").length;
};

const findings: string[] = [];
const mode = "interleaved, each instance appended before the next is created";
const traceWindow = "creation task plus the first frame after it, observer callbacks included";
console.log(`count ${COUNT} budget ${BUDGET} ${mode}; ${traceWindow}`);
try {
  for (const entry of selected) {
    for (const path of rowsOf(entry)) {
      await page.evaluate("window.__clear()");
      errors.length = 0;
      let layouts = -1;
      let failed = "";
      try {
        layouts = await layoutsDuring(entry.id, path);
      } catch (error) {
        failed = error instanceof Error ? error.message.split("\n")[0] : String(error);
      }
      if (!failed && errors.length) failed = errors[0] ?? "page error";
      const over = failed !== "" || layouts > BUDGET;
      const detail = failed || String(layouts);
      const excluded = exclusionFor(entry.id, path);
      if (excluded && !failed && layouts <= BUDGET) {
        console.log(`${entry.id} ${path} ${detail} ${mode} remove the exclusion`);
        findings.push(`${entry.id} ${path} remove the exclusion`);
      } else if (excluded && !failed) {
        console.log(`${entry.id} ${path} ${detail} ${mode} excluded ${excluded.issue}`);
      } else {
        console.log(`${entry.id} ${path} ${detail} ${mode}${over ? " finding" : " ok"}`);
        if (over) findings.push(`${entry.id} ${path} ${detail}`);
      }
    }
  }
} finally {
  await browser.close();
}

if (findings.length) {
  console.log(`Layout count check failed: ${findings.length} finding${findings.length === 1 ? "" : "s"}, budget ${BUDGET}, count ${COUNT}.`);
  process.exit(1);
}
console.log("Layout count check passed.");
