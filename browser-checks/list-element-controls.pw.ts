// browser-checks/list-element-controls.pw.ts
//
// In multiple selection, a list row's trailing <m-checkbox> or <m-switch> (#2288): the row's
// selection and the element's shadow input are one control. Starting
// selection, a press on the row, a press on the control, the accessible name
// from the headline, a page name that stays, disabled controls and rows, a
// refreshed row, and elements defined after the list behave as the factory
// control does. Every press reaches the app as exactly one change event.
// <m-radios> stays a group of its own and its row behaviour does not change.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { engines, expect, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

type Kind = "m-checkbox" | "m-switch";
type Mode = "none" | "single" | "multiple";
type Surface = "factory" | "element";

interface RowSpec {
  id: string;
  headline: string;
  checked?: boolean;
  disabled?: boolean;
  rowDisabled?: boolean;
  pageName?: string;
}

interface ControlState {
  id: string;
  selected: boolean;
  pressed: string | null;
  checked: boolean | null;
  disabled: boolean | null;
  rowDisabled: string | null;
}

interface ListState {
  values: string[];
  rows: ControlState[];
}

type FixtureApi = {
  mountPair(kind: Kind, mode: Mode, rows: RowSpec[]): Promise<void>;
  snapshot(surface: Surface): ListState;
  clickRow(surface: Surface, index: number): void;
  clickControl(surface: Surface, index: number): void;
  refresh(surface: Surface): Promise<void>;
  settle(): Promise<void>;
  mountLate(kind: Kind, rows: RowSpec[]): Promise<void>;
  countChanges(surface: Surface, action: { target: "row" | "control"; index: number }): Promise<number>;
  mountRadios(): Promise<void>;
  radiosState(): Promise<{ values: string[]; radio: string | null; checked: string[] }>;
};

type FixtureWindow = Window & {
  __lc: FixtureApi;
  createList: typeof import("../src/components/list/list").default;
  createCheckbox: typeof import("../src/components/checkbox/checkbox").default;
  createSwitch: typeof import("../src/components/switch/switch").default;
  defineList: typeof import("../src/elements/list").defineList;
  defineCheckbox: typeof import("../src/elements/checkbox").defineCheckbox;
  defineSwitch: typeof import("../src/elements/switch").defineSwitch;
  defineRadios: typeof import("../src/elements/radios").defineRadios;
};

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: Logger.silent }).css;

let js: string;
let theme: string;

test.beforeAll(async () => {
  theme = compile("themes/baseline");
  const sheets = {
    list: compile("components/list"),
    checkbox: compile("components/checkbox"),
    switch: compile("components/switch"),
    radios: compile("components/radios"),
    ripple: compile("utilities/ripple"),
  };
  const virtualEntry = "list-element-controls-entry.ts";
  const bundle = await Bun.build({
    entrypoints: [virtualEntry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "list-element-controls-fixture",
      setup(build) {
        build.onResolve({ filter: /^list-element-controls-entry\.ts$/ }, () => ({ path: virtualEntry, namespace: "list-element-controls" }));
        build.onLoad({ filter: /.*/, namespace: "list-element-controls" }, () => ({
          contents: `
            import createList from ${JSON.stringify(resolve(root, "src/components/list/list.ts"))};
            import createCheckbox from ${JSON.stringify(resolve(root, "src/components/checkbox/checkbox.ts"))};
            import createSwitch from ${JSON.stringify(resolve(root, "src/components/switch/switch.ts"))};
            import { defineList } from ${JSON.stringify(resolve(root, "src/elements/list.ts"))};
            import { defineCheckbox } from ${JSON.stringify(resolve(root, "src/elements/checkbox.ts"))};
            import { defineSwitch } from ${JSON.stringify(resolve(root, "src/elements/switch.ts"))};
            import { defineRadios } from ${JSON.stringify(resolve(root, "src/elements/radios.ts"))};
            import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
            registerStyles(${JSON.stringify(sheets)});
            Object.assign(window, { createList, createCheckbox, createSwitch, defineList, defineCheckbox, defineSwitch, defineRadios });
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

const installHelpers = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const w = window as unknown as FixtureWindow;
    const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const rowsOf = (rootNode: ParentNode): HTMLElement[] => Array.from(rootNode.querySelectorAll<HTMLElement>(".mtrl-list__item"));
    const controlInput = (row: HTMLElement, surface: Surface): HTMLInputElement | null => {
      if (surface === "factory") return row.querySelector<HTMLInputElement>("[data-list-control] input");
      const host = row.querySelector<HTMLElement>(".mtrl-list__trailing m-checkbox, .mtrl-list__trailing m-switch");
      return host?.shadowRoot?.querySelector<HTMLInputElement>("input") ?? null;
    };
    const roots = (surface: Surface): {
      listRoot: ParentNode;
      host?: HTMLElement & { component: { refresh: () => unknown }; values: string[] };
      api?: { getSelectedItemIds: () => string[]; refresh: () => unknown };
    } => {
      const elementHost = document.querySelector<HTMLElement & { component: { refresh: () => unknown }; values: string[] }>("#element m-list");
      const factoryList = (w as unknown as { __factoryList?: { element: HTMLElement; getSelectedItemIds: () => string[]; refresh: () => unknown } }).__factoryList;
      if (surface === "factory") {
        if (!factoryList) throw new Error("missing factory list");
        return { listRoot: factoryList.element, api: factoryList };
      }
      if (!elementHost?.shadowRoot) throw new Error("missing element list");
      return { listRoot: elementHost.shadowRoot, host: elementHost };
    };
    const snapshot = (surface: Surface): ListState => {
      const { listRoot, host, api } = roots(surface);
      const values = surface === "factory" ? api!.getSelectedItemIds() : host!.values;
      return {
        values: [...values].sort(),
        rows: rowsOf(listRoot).map((row) => {
          const input = controlInput(row, surface);
          return {
            id: row.dataset.id ?? "",
            selected: row.classList.contains("mtrl-list__item--selected"),
            pressed: row.querySelector(".mtrl-list__action")?.getAttribute("aria-pressed") ?? null,
            checked: input ? input.checked : null,
            disabled: input ? input.disabled : null,
            rowDisabled: row.getAttribute("aria-disabled"),
          };
        }),
      };
    };
    const mountPair = async (kind: Kind, mode: Mode, rows: RowSpec[]) => {
      const factory = document.querySelector<HTMLElement>("#factory")!;
      const element = document.querySelector<HTMLElement>("#element")!;
      factory.replaceChildren();
      element.replaceChildren();
      const factoryItems = rows.map((row) => {
        const config: Record<string, unknown> = { checked: !!row.checked, disabled: !!row.disabled };
        if (row.pageName) config.ariaLabel = row.pageName;
        const control = kind === "m-checkbox" ? w.createCheckbox(config) : w.createSwitch(config);
        return {
          id: row.id,
          headline: row.headline,
          disabled: !!row.rowDisabled,
          trailing: { type: "control" as const, content: control },
        };
      });
      const list = w.createList({ ariaLabel: `Factory ${kind} ${mode}`, trackSelection: mode !== "none", multiSelect: mode === "multiple", items: factoryItems });
      factory.append(list.element);
      (w as unknown as { __factoryList?: unknown }).__factoryList = list;

      const host = document.createElement("m-list") as HTMLElement & { values: string[]; component: { refresh: () => unknown } };
      host.setAttribute("selection", mode);
      host.setAttribute("aria-label", `Element ${kind} ${mode}`);
      for (const row of rows) {
        const item = document.createElement("m-list-item");
        item.setAttribute("value", row.id);
        item.setAttribute("headline", row.headline);
        if (row.rowDisabled) item.setAttribute("disabled", "");
        const control = document.createElement(kind);
        control.setAttribute("slot", "trailing");
        if (row.checked) control.setAttribute("checked", "");
        if (row.disabled) control.setAttribute("disabled", "");
        if (row.pageName) control.setAttribute("aria-label", row.pageName);
        item.append(control);
        host.append(item);
      }
      element.append(host);
      await settle();
    };
    const clickRow = (surface: Surface, index: number) => {
      const { listRoot } = roots(surface);
      const action = rowsOf(listRoot)[index]?.querySelector<HTMLElement>(".mtrl-list__action");
      if (!action) throw new Error(`${surface}: no row action ${index}`);
      action.click();
    };
    const clickControl = (surface: Surface, index: number) => {
      const { listRoot } = roots(surface);
      const row = rowsOf(listRoot)[index];
      const input = row ? controlInput(row, surface) : null;
      if (!input) throw new Error(`${surface}: no control on row ${index}`);
      input.click();
    };
    const refresh = async (surface: Surface) => {
      const { api, host } = roots(surface);
      if (surface === "factory") await api!.refresh();
      else await host!.component.refresh();
      await settle();
    };
    const mountLate = async (kind: Kind, rows: RowSpec[]) => {
      const container = document.querySelector<HTMLElement>("#late")!;
      const host = document.createElement("m-list") as HTMLElement & { values: string[]; component: { refresh: () => unknown } };
      host.id = `late-list-${kind}`;
      host.setAttribute("selection", "multiple");
      host.setAttribute("aria-label", `Late ${kind}`);
      for (const row of rows) {
        const item = document.createElement("m-list-item");
        item.setAttribute("value", row.id);
        item.setAttribute("headline", row.headline);
        const control = document.createElement(kind);
        control.setAttribute("slot", "trailing");
        if (row.checked) control.setAttribute("checked", "");
        if (row.pageName) control.setAttribute("aria-label", row.pageName);
        item.append(control);
        host.append(item);
      }
      container.append(host);
      await settle();
    };
    const countChanges = async (surface: Surface, action: { target: "row" | "control"; index: number }): Promise<number> => {
      let count = 0;
      const onChange = () => { count += 1; };
      document.addEventListener("change", onChange);
      try {
        if (action.target === "row") clickRow(surface, action.index);
        else clickControl(surface, action.index);
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        await settle();
      } finally {
        document.removeEventListener("change", onChange);
      }
      return count;
    };
    const mountRadios = async () => {
      w.defineList();
      w.defineRadios();
      const container = document.querySelector<HTMLElement>("#radios")!;
      container.replaceChildren();
      const host = document.createElement("m-list") as HTMLElement & { values: string[]; component: { refresh: () => unknown } };
      host.id = "radios-list";
      host.setAttribute("selection", "multiple");
      host.setAttribute("aria-label", "Radio list");
      const item = document.createElement("m-list-item");
      item.setAttribute("value", "row");
      item.setAttribute("headline", "Row with radios");
      const group = document.createElement("m-radios") as HTMLElement & { value: string | null };
      group.setAttribute("slot", "trailing");
      group.setAttribute("aria-label", "Group name");
      group.innerHTML = '<m-radio value="x">Option X</m-radio><m-radio value="y">Option Y</m-radio>';
      item.append(group);
      host.append(item);
      container.append(host);
      await settle();
    };
    const radiosState = async () => {
      const host = document.querySelector<HTMLElement & { values: string[] }>("#radios-list")!;
      const rootNode = host.shadowRoot!;
      const group = rootNode.querySelector<HTMLElement & { value: string | null }>("m-radios")!;
      const inputs = Array.from(group.shadowRoot?.querySelectorAll<HTMLInputElement>("input[type=radio]") ?? []);
      return {
        values: [...host.values],
        radio: group.value,
        checked: inputs.filter((input) => input.checked).map((input) => input.value),
      };
    };
    w.__lc = { mountPair, snapshot, clickRow, clickControl, refresh, settle, mountLate, countChanges, mountRadios, radiosState };
  });
};

const openPage = async (page: Page): Promise<void> => {
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0;padding:16px"><div id="factory"></div><div id="element"></div><div id="late"></div><div id="radios"></div></body></html>');
  await page.addStyleTag({ content: theme });
  await page.addScriptTag({ content: js });
  await installHelpers(page);
};

const matrixRows: RowSpec[] = [
  { id: "a", headline: "Row A", checked: true },
  { id: "b", headline: "Row B" },
  { id: "c", headline: "Row C", disabled: true },
  { id: "d", headline: "Row D", rowDisabled: true },
];

const expectedNames = (kind: Kind, rows: RowSpec[]): { role: "checkbox" | "switch"; name: string }[] =>
  rows.map((row) => ({ role: kind === "m-checkbox" ? "checkbox" : "switch", name: row.pageName ?? row.headline }));

// #2318. Only multiple selection binds a checkable element to its row.
// Listen outside both shadow roots so a swallowed or extra change is visible.
const independentRows: RowSpec[] = [
  { id: "a", headline: "A", checked: true },
  { id: "b", headline: "B" },
  { id: "c", headline: "C", checked: true },
];

for (const mode of ["none", "single"] as const) {
  for (const late of [false, true]) {
    test(`independent trailing elements with selection=${mode} (${late ? "late" : "early"} upgrade)`, async ({ page }) => {
      await openPage(page);
      for (const kind of ["m-switch", "m-checkbox"] as const) {
        const states = await page.evaluate(async ({ mode, late, kind, rows }) => {
          const w = window as unknown as FixtureWindow;
          const api = w.__lc;
          w.defineList();
          const define = kind === "m-switch" ? w.defineSwitch : w.defineCheckbox;
          const container = document.querySelector<HTMLElement>("#element")!;
          let changes = 0;
          container.onchange = () => { changes++; };
          if (!late) define();
          await api.mountPair(kind, mode, rows);
          if (late) {
            define();
            await api.settle();
          }
          const host = container.querySelector<HTMLElement & { value: string | null }>("m-list")!;
          const read = () => [host.value, api.snapshot("element").rows.map(row => row.checked), changes];
          const initial = read();
          if (mode === "single") api.clickRow("element", 1);
          else host.shadowRoot!.querySelectorAll<HTMLElement>(".mtrl-list__headline")[1]!.click();
          await api.settle();
          const row = read();
          host.value = null;
          const cleared = read();
          api.clickControl("element", 1);
          await api.settle();
          const toggled = read();
          await api.refresh("element");
          const refreshed = read();
          host.value = "a";
          const assigned = read();
          host.querySelector("m-list-item")!.setAttribute("headline", "New A");
          await api.settle();
          const headline = host.shadowRoot!.querySelector(".mtrl-list__headline")!.textContent;
          return { initial, row, cleared, toggled, refreshed, assigned, renamed: read(), headline };
        }, { kind, mode, late, rows: independentRows });
        const single = mode === "single";
        const start = [true, false, true];
        const on = [true, true, true];
        const count = single ? 1 : 0;
        expect.soft(states, kind).toEqual({
          headline: "New A",
          initial: [null, start, 0],
          row: [single ? "b" : null, start, count],
          cleared: [null, start, count],
          toggled: [null, on, count + 1],
          refreshed: [null, on, count + 1],
          assigned: [single ? "a" : null, on, count + 1],
          renamed: [single ? "a" : null, on, count + 1],
        });
      }
    });
  }
}

test("independent native and factory controls when selection is off", async ({ page }) => {
  await openPage(page);
  const states = await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    const native = document.createElement("input");
    native.type = "checkbox";
    native.checked = true;
    const toggle = w.createSwitch({ checked: true });
    const input = toggle.element.querySelector("input")!;
    let changes = 0;
    for (const control of [native, input]) control.addEventListener("change", () => { changes++; });
    const list = w.createList({
      trackSelection: false,
      items: [
        { id: "a", headline: "A", trailing: { type: "control", content: native } },
        { id: "b", headline: "B", trailing: { type: "control", content: toggle } },
      ],
    });
    document.querySelector("#factory")!.append(list.element);
    const read = () => [native.checked, input.checked, changes, list.getSelectedItemIds()];
    const initial = read();
    native.click();
    await list.refresh();
    const refreshed = read();
    list.setSelection(["a"]);
    list.clearSelection();
    return { initial, refreshed, cleared: read() };
  });
  expect(states).toEqual({
    initial: [true, true, 0, []],
    refreshed: [false, true, 1, []],
    cleared: [false, true, 1, []],
  });
});

test("factory controls follow selection and multiple selection also joins checkable elements", async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    const w = window as unknown as FixtureWindow;
    w.defineList();
    w.defineCheckbox();
    w.defineSwitch();
  });
  const failures: string[] = [];
  for (const kind of ["m-checkbox", "m-switch"] as const) {
    for (const mode of ["single", "multiple"] as const) {
      await page.evaluate(({ kind, mode, rows }) => (window as unknown as FixtureWindow).__lc.mountPair(kind, mode, rows), { kind, mode, rows: matrixRows });
      const initialFactory = await page.evaluate(() => (window as unknown as FixtureWindow).__lc.snapshot("factory"));
      const label = `${kind} ${mode}`;
      if (mode === "single") {
        expect(initialFactory.values, label).toEqual(["a"]);
        const states = await page.evaluate(async () => {
          const api = (window as unknown as FixtureWindow).__lc;
          const read = () => api.snapshot("factory");
          api.clickRow("factory", 1);
          await api.refresh("factory");
          const row = read();
          api.clickControl("factory", 1);
          return { row, control: read() };
        });
        expect(states.row.values, label).toEqual(["b"]);
        expect(states.row.rows.map(row => row.checked), label).toEqual([false, true, false, false]);
        expect(states.control.values, label).toEqual([]);
        continue;
      }
      const initialElement = await page.evaluate(() => (window as unknown as FixtureWindow).__lc.snapshot("element"));
      try {
        expect(initialElement, `${label}: starting selection`).toEqual(initialFactory);
        expect(initialElement.values, `${label}: starting selection values`).toEqual(["a"]);
        expect(initialElement.rows[0], `${label}: checked row starts selected`).toMatchObject({ selected: true, pressed: "true", checked: true });
      } catch (error) {
        failures.push(`${label} initial: ${error instanceof Error ? error.message : String(error)}`);
      }
      const assertParity = async (step: string, action: () => Promise<void>) => {
        const before = await page.evaluate(() => (window as unknown as FixtureWindow).__lc.snapshot("element"));
        await action();
        const factory = await page.evaluate(() => (window as unknown as FixtureWindow).__lc.snapshot("factory"));
        const element = await page.evaluate(() => (window as unknown as FixtureWindow).__lc.snapshot("element"));
        try {
          expect(element, `${label} ${step}`).toEqual(factory);
        } catch (error) {
          failures.push(`${label} ${step}: ${error instanceof Error ? error.message : String(error)}`);
        }
        return { before, element };
      };
      await assertParity("press row b", async () => {
        await page.evaluate(async () => { (window as unknown as FixtureWindow).__lc.clickRow("factory", 1); (window as unknown as FixtureWindow).__lc.clickRow("element", 1); await (window as unknown as FixtureWindow).__lc.settle(); });
      });
      await assertParity("press control b", async () => {
        await page.evaluate(async () => { (window as unknown as FixtureWindow).__lc.clickControl("factory", 1); (window as unknown as FixtureWindow).__lc.clickControl("element", 1); await (window as unknown as FixtureWindow).__lc.settle(); });
      });
      await assertParity("press row a", async () => {
        await page.evaluate(async () => { (window as unknown as FixtureWindow).__lc.clickRow("factory", 0); (window as unknown as FixtureWindow).__lc.clickRow("element", 0); await (window as unknown as FixtureWindow).__lc.settle(); });
      });
      await assertParity("press control a", async () => {
        await page.evaluate(async () => { (window as unknown as FixtureWindow).__lc.clickControl("factory", 0); (window as unknown as FixtureWindow).__lc.clickControl("element", 0); await (window as unknown as FixtureWindow).__lc.settle(); });
      });
      await assertParity("press disabled control row", async () => {
        await page.evaluate(async () => { (window as unknown as FixtureWindow).__lc.clickRow("factory", 2); (window as unknown as FixtureWindow).__lc.clickRow("element", 2); await (window as unknown as FixtureWindow).__lc.settle(); });
      });
      await assertParity("press disabled control", async () => {
        await page.evaluate(async () => { (window as unknown as FixtureWindow).__lc.clickControl("factory", 2); (window as unknown as FixtureWindow).__lc.clickControl("element", 2); await (window as unknown as FixtureWindow).__lc.settle(); });
      });
      await assertParity("press disabled row", async () => {
        await page.evaluate(async () => { (window as unknown as FixtureWindow).__lc.clickRow("factory", 3); (window as unknown as FixtureWindow).__lc.clickRow("element", 3); await (window as unknown as FixtureWindow).__lc.settle(); });
      });
      await assertParity("press disabled row control", async () => {
        await page.evaluate(async () => { (window as unknown as FixtureWindow).__lc.clickControl("factory", 3); (window as unknown as FixtureWindow).__lc.clickControl("element", 3); await (window as unknown as FixtureWindow).__lc.settle(); });
      });
      const beforeRefresh = await page.evaluate(() => (window as unknown as FixtureWindow).__lc.snapshot("element"));
      const refreshed = await assertParity("refresh row", async () => {
        await page.evaluate(async () => { await (window as unknown as FixtureWindow).__lc.refresh("factory"); await (window as unknown as FixtureWindow).__lc.refresh("element"); });
      });
      expect(refreshed.element, `${label}: refresh keeps state`).toEqual(beforeRefresh);
      await assertParity("press row b after refresh", async () => {
        await page.evaluate(async () => { (window as unknown as FixtureWindow).__lc.clickRow("factory", 1); (window as unknown as FixtureWindow).__lc.clickRow("element", 1); await (window as unknown as FixtureWindow).__lc.settle(); });
      });
      for (const { role, name } of expectedNames(kind, matrixRows)) {
        const factoryCount = await page.locator("#factory").getByRole(role, { name, exact: true }).count();
        const elementCount = await page.locator("#element").getByRole(role, { name, exact: true }).count();
        try {
          expect(factoryCount, `${label}: factory name ${name}`).toBe(1);
          expect(elementCount, `${label}: element name ${name}`).toBe(1);
        } catch (error) {
          failures.push(`${label} name ${name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      for (const action of [{ target: "row" as const, index: 1 }, { target: "control" as const, index: 1 }]) {
        const count = await page.evaluate(({ action }) => (window as unknown as FixtureWindow).__lc.countChanges("element", action), { action });
        try {
          expect(count, `${label}: ${action.target} press change events`).toBe(1);
        } catch (error) {
          failures.push(`${label} events ${action.target}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }
  assert.equal(failures.length, 0, `List element controls failures:\n${failures.join("\n")}`);
  console.log("list element controls: factory parity, names, refresh and change events match.");
});

test("list element controls keep a name set by the page", async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    const w = window as unknown as FixtureWindow;
    w.defineList();
    w.defineCheckbox();
    w.defineSwitch();
  });
  const rows: RowSpec[] = [
    { id: "a", headline: "Row A", pageName: "Keep checkbox" },
    { id: "b", headline: "Row B", pageName: "Keep switch" },
  ];
  for (const kind of ["m-checkbox", "m-switch"] as const) {
    await page.evaluate(({ kind, rows }) => (window as unknown as FixtureWindow).__lc.mountPair(kind, "multiple", rows), { kind, rows });
    const role = kind === "m-checkbox" ? "checkbox" : "switch";
    const pageName = rows[0]!.pageName!;
    expect(await page.locator("#element").getByRole(role, { name: pageName, exact: true }).count(), `${kind}: page name stays`).toBe(1);
    await page.evaluate(async () => { (window as unknown as FixtureWindow).__lc.clickRow("element", 0); await (window as unknown as FixtureWindow).__lc.settle(); });
    await page.evaluate(async () => { await (window as unknown as FixtureWindow).__lc.refresh("element"); });
    expect(await page.locator("#element").getByRole(role, { name: pageName, exact: true }).count(), `${kind}: page name stays after refresh`).toBe(1);
    if (kind === "m-switch") {
      await page.evaluate(async () => {
        const host = document.querySelector<HTMLElement>("#element m-list")!.shadowRoot!.querySelector<HTMLElement>(".mtrl-list__trailing m-switch")!;
        host.setAttribute("aria-label", "Renamed by page");
        await (window as unknown as FixtureWindow).__lc.settle();
        await (window as unknown as FixtureWindow).__lc.refresh("element");
      });
      expect(await page.locator("#element").getByRole(role, { name: "Renamed by page", exact: true }).count(), "switch: a page name set later stays").toBe(1);
      await page.evaluate(async () => {
        const host = document.querySelector<HTMLElement>("#element m-list")!.shadowRoot!.querySelector<HTMLElement>(".mtrl-list__trailing m-switch")!;
        host.setAttribute("aria-label", "   ");
        await (window as unknown as FixtureWindow).__lc.settle();
        await (window as unknown as FixtureWindow).__lc.refresh("element");
      });
      expect(await page.locator("#element").getByRole(role, { name: rows[0]!.headline, exact: true }).count(), "switch: a blank page name falls back to the headline").toBe(1);
    }
  }
});

test("elements defined after the list connect when they upgrade", async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    const w = window as unknown as FixtureWindow;
    w.defineList();
  });
  const failures: string[] = [];
  await page.evaluate(() => (window as unknown as FixtureWindow).__lc.mountLate("m-checkbox", [{ id: "a", headline: "Late A", checked: true }, { id: "b", headline: "Late B" }]));
  await page.evaluate(() => (window as unknown as FixtureWindow).__lc.mountLate("m-switch", [{ id: "a", headline: "Late C", checked: true }, { id: "b", headline: "Late D" }]));
  // Both hosts exist undefined inside their rows before the definitions arrive.
  const before = await page.evaluate(() => ({
    lists: document.querySelectorAll("m-list").length,
    shadowRoots: Array.from(document.querySelectorAll("m-checkbox, m-switch")).map((node) => !!node.shadowRoot),
  }));
  expect(before.lists).toBeGreaterThanOrEqual(2);
  expect(before.shadowRoots.every((defined) => !defined), "controls start undefined").toBe(true);
  await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    w.defineCheckbox();
    w.defineSwitch();
    await w.__lc.settle();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await w.__lc.settle();
  });
  const state = await page.evaluate(() => {
    return Array.from(document.querySelectorAll<HTMLElement & { values: string[] }>("#late m-list"), (host) => ({
      values: [...host.values],
      rows: Array.from(host.shadowRoot!.querySelectorAll<HTMLElement>(".mtrl-list__item"), (row) => {
        const hostControl = row.querySelector<HTMLElement>(".mtrl-list__trailing m-checkbox, .mtrl-list__trailing m-switch");
        const input = hostControl?.shadowRoot?.querySelector<HTMLInputElement>("input");
        return {
          id: row.dataset.id,
          selected: row.classList.contains("mtrl-list__item--selected"),
          pressed: row.querySelector(".mtrl-list__action")?.getAttribute("aria-pressed") ?? null,
          checked: input?.checked ?? null,
        };
      }),
    }));
  });
  for (const [index, list] of state.entries()) {
    try {
      expect(list.values, `late list ${index}: starting selection`).toEqual(["a"]);
      expect(list.rows[0], `late list ${index}: checked row`).toMatchObject({ selected: true, pressed: "true", checked: true });
      expect(list.rows[1], `late list ${index}: unchecked row`).toMatchObject({ selected: false, pressed: "false", checked: false });
    } catch (error) {
      failures.push(`${index === 0 ? "checkbox" : "switch"} late: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const name of ["Late A", "Late B", "Late C", "Late D"]) {
    const role = name === "Late A" || name === "Late B" ? "checkbox" : "switch";
    try {
      expect(await page.locator("#late").getByRole(role, { name, exact: true }).count(), `late name ${name}`).toBe(1);
    } catch (error) {
      failures.push(`late name ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const lateEventCount = await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    const host = document.querySelector<HTMLElement & { shadowRoot: ShadowRoot }>("#late-list-m-checkbox")!;
    let count = 0;
    const listener = () => { count += 1; };
    document.addEventListener("change", listener);
    try {
      host.shadowRoot.querySelector<HTMLElement>(".mtrl-list__item .mtrl-list__action")!.click();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      await w.__lc.settle();
    } finally {
      document.removeEventListener("change", listener);
    }
    return count;
  });
  try {
    expect(lateEventCount, "late control row press change events").toBe(1);
  } catch (error) {
    failures.push(`late event: ${error instanceof Error ? error.message : String(error)}`);
  }
  assert.equal(failures.length, 0, `Late-defined list element control failures:\n${failures.join("\n")}`);
  console.log("list element controls: elements defined after the list connect and are named.");
});

for (const mode of ["single", "multiple"] as const) {
  test(`stopped trailing clicks leave later ${mode} row presses independent`, async ({ page }) => {
    await openPage(page);
    for (const stop of ["stopPropagation", "stopImmediatePropagation"] as const) {
      const states = await page.evaluate(async ({ mode, stop }) => {
        const w = window as unknown as FixtureWindow;
        w.defineList();
        const host = document.createElement("m-list") as HTMLElement & { values: string[] };
        host.setAttribute("selection", mode);
        host.innerHTML = `
          <m-list-item value="a" headline="A"><button slot="trailing">More</button></m-list-item>
          <m-list-item value="b" headline="B"></m-list-item>
          <m-list-item value="c" headline="C"></m-list-item>`;
        const button = host.querySelector("button")!;
        button.addEventListener("click", event => event[stop]());
        document.querySelector("#element")!.replaceChildren(host);
        await w.__lc.settle();
        const events: string[] = [];
        host.addEventListener("activate", event => events.push("activate " + (event as CustomEvent).detail.value));
        host.addEventListener("change", event => events.push("change " + (event as CustomEvent).detail.values.join(",")));
        const read = () => ({ values: [...host.values], events: events.splice(0) });
        // No intervening frame or microtask. Only a genuinely nested click
        // belongs to the preceding press.
        button.click();
        const stopped = read();
        w.__lc.clickRow("element", 1);
        const first = read();
        w.__lc.clickRow("element", 2);
        return { stopped, first, second: read() };
      }, { mode, stop });
      const values = mode === "multiple" ? ["b", "c"] : ["c"];
      expect.soft(states, stop).toEqual({
        stopped: { values: [], events: [] },
        first: { values: ["b"], events: ["activate b", "change b"] },
        second: { values, events: ["activate c", "change " + values.join(",")] },
      });
    }
  });
}

test("page receives a factory control change in either slot and one list change for a joined element", async ({ page }) => {
  await openPage(page);
  const changes = await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    w.defineSwitch();
    w.defineList();
    const seen: string[] = [];
    document.addEventListener("change", event => seen.push((event.composedPath()[0] as Element).localName));
    const factory: string[][] = [];
    for (const multiSelect of [false, true]) {
      for (const slot of ["leading", "trailing"] as const) {
        const control = document.createElement("m-switch");
        const list = w.createList({
          multiSelect,
          items: [{ id: "a", headline: "A", [slot]: { type: "control", content: control } }],
        });
        document.querySelector("#factory")!.replaceChildren(list.element);
        await w.__lc.settle();
        control.shadowRoot!.querySelector("input")!.click();
        await w.__lc.settle();
        factory.push(seen.splice(0));
        list.destroy();
      }
    }
    await w.__lc.mountPair("m-switch", "multiple", [{ id: "a", headline: "A" }]);
    w.__lc.clickRow("element", 0);
    await w.__lc.settle();
    const row = seen.splice(0);
    w.__lc.clickControl("element", 0);
    await w.__lc.settle();
    return { factory, row, direct: seen };
  });
  expect(changes).toEqual({
    factory: [["m-switch"], ["m-switch"], ["m-switch"], ["m-switch"]],
    row: ["m-list"],
    direct: ["m-list"],
  });
});

test("factory without selection leaves late checkable elements alone", async ({ page }) => {
  await openPage(page);
  const states = await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    let changes = 0;
    document.addEventListener("change", () => { changes++; });
    const controls = [document.createElement("m-switch"), document.createElement("m-checkbox")];
    controls[0]!.setAttribute("checked", "");
    const list = w.createList({
      trackSelection: false,
      items: controls.map((content, i) => ({
        id: String(i), headline: String(i), trailing: { type: "control" as const, content },
      })),
    });
    document.querySelector("#factory")!.append(list.element);
    await w.__lc.settle();
    w.defineSwitch();
    w.defineCheckbox();
    await w.__lc.settle();
    const read = () => controls.map(control => control.shadowRoot!.querySelector("input")!.checked);
    const initial = read();
    list.setSelection(["1"]);
    await list.refresh();
    return { initial, refreshed: read(), changes };
  });
  expect(states).toEqual({ initial: [true, false], refreshed: [true, false], changes: 0 });
});

test("a row with m-radios keeps its current behaviour", async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => (window as unknown as FixtureWindow).__lc.mountRadios());
  const initial = await page.evaluate(() => (window as unknown as FixtureWindow).__lc.radiosState());
  expect(initial).toEqual({ values: [], radio: null, checked: [] });
  expect(await page.locator("#radios").getByRole("radiogroup", { name: "Group name", exact: true }).count()).toBe(1);
  await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    const host = document.querySelector<HTMLElement & { shadowRoot: ShadowRoot }>("#radios-list")!;
    host.shadowRoot.querySelector<HTMLElement>(".mtrl-list__action")!.click();
    await w.__lc.settle();
  });
  const afterRow = await page.evaluate(() => (window as unknown as FixtureWindow).__lc.radiosState());
  expect(afterRow, "row press selects the row and leaves the radio group alone").toEqual({ values: ["row"], radio: null, checked: [] });
  await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    const host = document.querySelector<HTMLElement & { shadowRoot: ShadowRoot }>("#radios-list")!;
    const group = host.shadowRoot.querySelector<HTMLElement>("m-radios")!;
    group.shadowRoot!.querySelector<HTMLInputElement>('input[type=radio][value="y"]')!.click();
    await w.__lc.settle();
  });
  const afterRadio = await page.evaluate(() => (window as unknown as FixtureWindow).__lc.radiosState());
  expect(afterRadio, "radio press moves the group and leaves the row selection alone").toEqual({ values: ["row"], radio: "y", checked: ["y"] });
  console.log("list element controls: m-radios row behaviour is unchanged.");
});

test("a plain trailing input keeps the headline as its name in both forms", async ({ page }) => {
  await openPage(page);
  await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    w.defineList();
    const container = document.querySelector<HTMLElement>("#element")!;
    container.replaceChildren();
    const host = document.createElement("m-list");
    host.id = "plain-list";
    host.setAttribute("aria-label", "Plain element list");
    const item = document.createElement("m-list-item");
    item.setAttribute("value", "p");
    item.setAttribute("headline", "Plain row");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("slot", "trailing");
    item.append(input);
    host.append(item);
    const second = document.createElement("m-list-item");
    second.setAttribute("value", "q");
    second.setAttribute("headline", "Second row");
    host.append(second);
    container.append(host);
    await w.__lc.settle();
  });
  await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    const container = document.querySelector<HTMLElement>("#factory")!;
    container.replaceChildren();
    const input = document.createElement("input");
    input.type = "checkbox";
    const list = w.createList({
      ariaLabel: "Plain factory list",
      items: [
        { id: "p", headline: "Plain row", trailing: { type: "control", content: input } },
        { id: "q", headline: "Second row" },
      ],
    });
    container.append(list.element);
    await w.__lc.settle();
  });
  const checkNames = async (stage: string) => {
    expect(await page.locator("#factory").getByRole("checkbox", { name: "Plain row", exact: true }).count(), `factory plain input name ${stage}`).toBe(1);
    expect(await page.locator("#element").getByRole("checkbox", { name: "Plain row", exact: true }).count(), `element plain input name ${stage}`).toBe(1);
    const elementName = await page.evaluate(() => {
      const host = document.querySelector<HTMLElement & { shadowRoot: ShadowRoot }>("#plain-list")!;
      const input = host.shadowRoot.querySelector<HTMLInputElement>(".mtrl-list__trailing input[type=checkbox]")!;
      const row = host.shadowRoot.querySelector<HTMLElement>(".mtrl-list__item")!;
      return { labelledby: input.getAttribute("aria-labelledby"), ariaLabel: input.getAttribute("aria-label"), headlineId: row.querySelector(".mtrl-list__headline")?.id ?? null };
    });
    expect(elementName.headlineId, `element headline id ${stage}`).not.toBeNull();
    expect(elementName, `element plain input takes the row headline id ${stage}`).toEqual({ labelledby: elementName.headlineId, ariaLabel: null, headlineId: elementName.headlineId });
  };
  await checkNames("after mount");
  await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    const factory = (w as unknown as { __factoryList?: { refresh: () => unknown } }).__factoryList;
    await factory?.refresh();
    const host = document.querySelector<HTMLElement & { component: { refresh: () => unknown } }>("#plain-list")!;
    await host.component.refresh();
    await w.__lc.settle();
  });
  await checkNames("after refresh");
  // A new plain input in the same row's reused trailing box, as after a
  // re-render or a bound item's control changing.
  await page.evaluate(async () => {
    const w = window as unknown as FixtureWindow;
    const host = document.querySelector<HTMLElement & { component: { refresh: () => unknown } }>("#plain-list")!;
    const old = host.querySelector('m-list-item[value="p"]')!;
    const replacement = document.createElement("m-list-item");
    replacement.setAttribute("value", "p");
    replacement.setAttribute("headline", "Plain row");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("slot", "trailing");
    replacement.append(input);
    old.replaceWith(replacement);
    await host.component.refresh();
    await w.__lc.settle();
  });
  await checkNames("after a new control");
  console.log("list element controls: a plain trailing input is named by its row headline.");
});
