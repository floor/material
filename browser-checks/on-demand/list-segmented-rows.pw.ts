// Segmented list control heights and alignment as a function of row height.
//
// Converted from scripts/check-list-segmented-rows.ts: the project chooses the
// engine.
//
// Compose Material 3 at 08ec699d:
// ListTokens.kt:320–321,337–338,352–353 give the 56/72/88 dp floors.
// ListItem.kt:1306–1346,2087–2118 reduce the control's enforced minimum
// within either slot and add row padding to the tallest part.
// ListTokens.kt:278–279,340–341 and MeasurementTokens.kt:30–31 give 10 dp
// top and bottom padding. ListItem.kt:2027–2054,2135–2142 and
// ListItemDefaults.kt:1180–1188 center below 80 dp total, top-align at 80+.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";

import type createList from "../../src/components/list/list";
import type createCheckbox from "../../src/components/checkbox";
import type createSwitch from "../../src/components/switch";
import type { ListItem, ListSlot, ListVariant } from "../../src/components/list/types";
import type { ListElement } from "../../src/elements/list";
import { engines, test, type Browser, type BrowserContext } from "../fixtures";

const root = resolve(import.meta.dir, "../..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;
let sheets: { list: string; checkbox: string; switch: string; ripple: string };
let componentCss: string;
let css: string;
// Live factory controls injected into the list's shadow need their own CSS.
let shadowSheets: { list: string };
let js: string;

test.beforeAll(async () => {
  sheets = {
    list: compile("components/list"),
    checkbox: compile("components/checkbox"),
    switch: compile("components/switch"),
    ripple: compile("utilities/ripple"),
  };
  componentCss = Object.values(sheets).join("\n");
  css = [compile("themes/baseline"), componentCss].join("\n");
  shadowSheets = { list: componentCss };

  const bundle = await Bun.build({
    entrypoints: ["list-segmented-rows-entry.ts"],
    format: "iife",
    target: "browser",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^list-segmented-rows-entry\.ts$/ }, () => ({
          path: resolve(root, "list-segmented-rows-entry.ts"),
        }));
        build.onLoad({ filter: /list-segmented-rows-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: `
import createList from ${JSON.stringify(resolve(root, "src/components/list/list.ts"))};
import createCheckbox from ${JSON.stringify(resolve(root, "src/components/checkbox/index.ts"))};
import createSwitch from ${JSON.stringify(resolve(root, "src/components/switch/index.ts"))};
import { defineList } from ${JSON.stringify(resolve(root, "src/elements/list.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles(${JSON.stringify(shadowSheets)});
defineList();
Object.assign(window, { createList, createCheckbox, createSwitch });
`,
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

const positions = ["leading", "trailing"] as const;
const controls = ["checkbox", "switch"] as const;
const variants = ["standard", "segmented"] as const;
const surfaces = ["factory", "element"] as const;
type Surface = (typeof surfaces)[number];
type Direction = "ltr" | "rtl";
type Engine = "chromium" | "webkit";
type Reading = {
  id: string;
  height: number;
  target: number;
  hitsTarget: boolean;
  parts: Record<string, { top: number; height: number }>;
};

const measure = async (browser: BrowserContext, engine: Engine, dir: Direction) => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.setContent(`<!doctype html><html lang="en" dir="${dir}" data-theme="baseline"><body></body></html>`);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });
    const cases = await page.evaluate(async ({ positions, controls, variants, surfaces }) => {
      const probe = window as unknown as Window & {
        createList: typeof createList;
        createCheckbox: typeof createCheckbox;
        createSwitch: typeof createSwitch;
      };
      const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
      const control = (name: (typeof controls)[number]): ListSlot => ({
        type: "control",
        content: name === "checkbox" ? probe.createCheckbox({}) : probe.createSwitch({}),
      });
      const leadingBlock = (height: number): ListSlot => {
        const block = document.createElement("span");
        block.style.cssText = `display:block;width:24px;height:${height}px`;
        return { type: "custom", content: block };
      };
      const makeItems = (variant: ListVariant): ListItem[] => {
        const items: ListItem[] = [{ id: "plain", headline: "One line" }];
        for (const position of positions) {
          for (const name of controls) {
            items.push({ id: `${position}-${name}`, headline: "One line", [position]: control(name) });
          }
        }
        for (const name of controls) {
          items.push(
            { id: `two-${name}`, headline: "Two lines", supportingText: "Detail", trailing: control(name) },
            { id: `three-${name}`, headline: "Three lines", overline: "Category", supportingText: "Detail", trailing: control(name) },
          );
        }
        if (variant === "segmented") {
          for (const [id, height] of [["short", 20], ["below-breakpoint", 58], ["breakpoint", 60], ["tall", 80]] as const) {
            items.push({ id, headline: "One line", leading: leadingBlock(height), trailing: control("switch") });
          }
        }
        return items;
      };
      const mount = async (surface: Surface, variant: ListVariant, items: ListItem[]) => {
        if (surface === "factory") {
          const list = probe.createList({ variant, items });
          document.body.append(list.element);
          return list.element;
        }
        const host = document.createElement("m-list") as ListElement;
        host.setAttribute("variant", variant);
        for (const item of items) {
          const declaration = document.createElement("m-list-item");
          declaration.setAttribute("value", String(item.id));
          declaration.setAttribute("headline", item.headline!);
          if (item.overline) declaration.setAttribute("overline", item.overline);
          if (item.supportingText) declaration.setAttribute("supporting-text", item.supportingText);
          host.append(declaration);
        }
        document.body.append(host);
        await frame();
        const list = host.component;
        if (!list) throw new Error("m-list did not mount");
        // Declarations cannot pass live controls. Feed them through the
        // wrapped factory and let the element's renderer place each slot.
        const declared = list.getAllItems();
        for (const [index, item] of items.entries()) {
          declared[index]!.leading = item.leading;
          declared[index]!.trailing = item.trailing;
        }
        await list.refresh();
        return list.element;
      };
      const read = (list: HTMLElement, id: string): Reading => {
        const row = list.querySelector<HTMLElement>(`[data-id="${id}"]`);
        const action = row?.querySelector<HTMLElement>(".mtrl-list__action");
        if (!row || !action) throw new Error(`Missing row action for ${id}`);
        row.scrollIntoView({ block: "center" });
        const box = row.getBoundingClientRect();
        const parts: Reading["parts"] = {};
        for (const role of ["leading", "text", "trailing"]) {
          const part = row.querySelector(`.mtrl-list__${role}`);
          if (!part) continue;
          const partBox = part.getBoundingClientRect();
          parts[role] = { top: partBox.top - box.top, height: partBox.height };
        }
        const tree = row.getRootNode() as Document | ShadowRoot;
        const hitsTarget = [-23.5, 23.5].every((offset) => {
          const hit = tree.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2 + offset);
          return action.contains(hit);
        });
        return { id, height: box.height, target: action.getBoundingClientRect().height, hitsTarget, parts };
      };

      document.body.style.cssText = "margin:0;width:400px";
      const result = [];
      for (const surface of surfaces) {
        for (const variant of variants) {
          const items = makeItems(variant);
          const list = await mount(surface, variant, items);
          await document.fonts.ready;
          await frame();
          result.push({ surface, variant, rows: items.map((item) => read(list, String(item.id))) });
        }
      }
      return result;
    }, { positions, controls, variants, surfaces });
    assert.deepEqual(errors, [], `${engine} ${dir} raised a page error`);
    return cases.map((entry) => ({ engine, dir, ...entry }));
  } finally {
    await page.close();
  }
};

const options = { viewport: { width: 480, height: 640 }, reducedMotion: "reduce" as const };
const collect = async (context: BrowserContext, engine: Engine) => [
  ...await measure(context, engine, "ltr"),
  ...await measure(context, engine, "rtl"),
];

// The script ran Chromium, then WebKit.
engines("chromium", "webkit");

test("segmented list rows", async ({ launch, browserName }) => {
  const results = [];
  if (browserName === "chromium") {
    const chromium = await launch(options) as BrowserContext;
    results.push(...await collect(chromium, "chromium"));
  }
  if (browserName === "webkit") {
    const browser = await launch() as Browser;
    results.push(...await collect(await browser.newContext(options), "webkit"));
  }

  const failures: string[] = [];
  const near = (label: string, actual: number, expected: number): void => {
    if (Math.abs(actual - expected) > 0.25) failures.push(`${label}: expected ${expected}, got ${actual}`);
  };

  const heightTable = [];
  const alignmentTable = [];
  for (const { engine, dir, surface, variant, rows } of results) {
    const read = (id: string): Reading => {
      const row = rows.find((entry) => entry.id === id);
      assert(row, `Missing reading for ${id}`);
      return row;
    };
    const label = `${engine} ${dir} ${surface} ${variant}`;
    const lineHeight = variant === "segmented" ? 56 : 64;
    near(`${label} plain height`, read("plain").height, 56);
    for (const position of positions) {
      for (const name of controls) {
        const row = read(`${position}-${name}`);
        near(`${label} ${row.id} height`, row.height, lineHeight);
        if (row.target < 48 || !row.hitsTarget) failures.push(`${label} ${row.id}: expected a 48 px row target`);
      }
    }
    for (const name of controls) {
      near(`${label} two-${name} height`, read(`two-${name}`).height, 72);
      near(`${label} three-${name} height`, read(`three-${name}`).height, 88);
    }
    heightTable.push({
      engine, dir, surface, variant,
      "leading checkbox": read("leading-checkbox").height, "leading switch": read("leading-switch").height,
      "trailing checkbox": read("trailing-checkbox").height, "trailing switch": read("trailing-switch").height,
      "two-line checkbox/switch": `${read("two-checkbox").height}/${read("two-switch").height}`,
      "three-line checkbox/switch": `${read("three-checkbox").height}/${read("three-switch").height}`,
      expected: lineHeight,
    });

    if (variant !== "segmented") continue;
    for (const [id, expectedHeight, topAligned] of [
      ["short", 56, false], ["below-breakpoint", 78, false], ["breakpoint", 80, true], ["tall", 100, true],
    ] as const) {
      const row = read(id);
      // The short row can be centered even while the control height bug is present.
      if (id !== "short") near(`${label} ${id} height`, row.height, expectedHeight);
      for (const role of ["leading", "text", "trailing"]) {
        const part = row.parts[role];
        assert(part, `${label} ${id} missing ${role}`);
        const expectedTop = topAligned ? 10 : (row.height - part.height) / 2;
        near(`${label} ${id} ${role} top`, part.top, expectedTop);
      }
      alignmentTable.push({
        engine, dir, surface, row: id, height: row.height, leading: row.parts.leading!.top,
        text: row.parts.text!.top, trailing: row.parts.trailing!.top, expected: topAligned ? "10 px" : "centered",
      });
    }
  }
  console.table(heightTable);
  console.table(alignmentTable);
  assert.equal(failures.length, 0, `Segmented list row geometry: ${failures.length} failure(s)\n${failures.join("\n")}`);
  console.log("Segmented list row heights, touch targets and alignment passed.");
});
