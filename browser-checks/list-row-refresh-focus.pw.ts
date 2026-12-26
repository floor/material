import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import type { ListComponent, ListItem } from "../src/components/list/types";
import type { MenuComponent } from "../src/components/menu/types";
import { engines, expect, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

type Fixture = Window & {
  createList: typeof import("../src/components/list").default;
  createMenu: typeof import("../src/components/menu").default;
};

const root = resolve(import.meta.dir, "..");
let js: string;
let css: string;

test.beforeAll(async () => {
  const sheets = Object.fromEntries([
    ["list", "components/list"],
    ["icon-button", "components/icon-button"],
    ["ripple", "utilities/ripple"],
    ["menu", "components/menu"],
  ].map(([name, path]) => [name, compileString('@use "' + path + '";', {
    loadPaths: [resolve(root, "src/styles")], logger: Logger.silent,
  }).css]));
  css = sheets.list! + sheets.menu!;
  const entry = resolve(root, "list-row-refresh-focus-entry.ts");
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "list-row-refresh-focus-fixture",
      setup(build) {
        build.onResolve({ filter: /list-row-refresh-focus-entry\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /list-row-refresh-focus-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: [
            'import createList from "./src/components/list";',
            'import createMenu from "./src/components/menu";',
            'import { defineList } from "./src/elements/list";',
            'import { defineIconButton } from "./src/elements/icon-button";',
            'import { registerStyles } from "./src/elements/styles";',
            "registerStyles(" + JSON.stringify(sheets) + ");",
            "defineList(); defineIconButton(); Object.assign(window, { createList, createMenu });",
          ].join("\n"),
        }));
      },
    }],
  });
  expect(bundle.success, String(bundle.logs)).toBe(true);
  js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

const cases = [
  "own text", "other text", "other removal", "leading control", "open menu", "selection", "caret", "scroll position",
  "insert before", "move around", "track selection",
] as const;

for (const scenario of cases) {
  test("list refresh retains " + scenario, async ({ page, browserName }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setContent('<!doctype html><style>#scroller{width:360px;height:176px;overflow:auto;overflow-anchor:none}</style><div id="scroller"></div>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });
    const read = await page.evaluate(async (scenario) => {
      const fixture = window as unknown as Fixture;
      const scroller = document.querySelector<HTMLElement>("#scroller")!;
      const settle = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const input = scenario === "selection" || scenario === "caret" ? document.createElement("input") : null;
      if (input) input.value = "Editable draft";
      const control = input ?? document.createElement(scenario === "open menu" || scenario === "leading control" ? "button" : "m-icon-button");
      control.setAttribute("aria-label", "Row control");
      control.slot = "trailing";
      let scope: ParentNode;
      let update: () => void | Promise<void>;
      const remove = scenario === "other removal" || scenario === "scroll position";
      const own = scenario === "own text" || scenario === "selection" || scenario === "open menu" || scenario === "leading control";
      const changed = own ? 0 : 1;

      if (scenario === "leading control") {
        const items: ListItem[] = [
          { id: "0", headline: "First", supportingText: "Before", leading: { type: "control", content: control } },
          { id: "1", headline: "Second", supportingText: "Before" },
        ];
        const list: ListComponent<ListItem> = fixture.createList({ items, trackSelection: false });
        scroller.append(list.element);
        scope = list.element;
        update = async () => {
          list.getAllItems()[0]!.supportingText = "After";
          await list.refresh();
        };
      } else {
        const host = document.createElement("m-list");
        host.setAttribute("selection", scenario === "track selection" ? "single" : "none");
        const items = Array.from({ length: scenario === "scroll position" ? 14 : 3 }, (_, i) => {
          const item = document.createElement("m-list-item");
          item.setAttribute("value", String(i));
          item.setAttribute("headline", "Row " + i);
          item.setAttribute("supporting-text", "Before");
          host.append(item);
          return item;
        });
        items[0]!.append(control);
        scroller.append(host);
        scope = host.shadowRoot!;
        update = () => {
          if (remove) items[scenario === "scroll position" ? 12 : 1]!.remove();
          else if (scenario === "insert before") {
            const item = document.createElement("m-list-item");
            item.setAttribute("value", "new");
            item.setAttribute("headline", "New");
            host.prepend(item);
          } else if (scenario === "move around") {
            host.append(items[0]!);
            host.prepend(items[2]!);
          } else items[changed]!.setAttribute("supporting-text", "After");
        };
      }
      await settle();
      const row = scope.querySelector('[data-id="0"]')!;
      if (!row?.contains(control)) throw new Error("Control did not render inside its row");
      const focus = control.shadowRoot?.querySelector<HTMLElement>("button") ?? control;
      const deepFocus = () => {
        let focused = document.activeElement;
        while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
        return focused;
      };
      focus.focus({ preventScroll: true });
      if (deepFocus() !== focus) throw new Error("Fixture control did not receive focus");
      if (input) input.setSelectionRange(2, scenario === "caret" ? 2 : 5, scenario === "caret" ? "none" : "backward");
      const selection = () => input && [input.selectionStart, input.selectionEnd, input.selectionDirection];
      const beforeSelection = selection();

      let menu: MenuComponent | undefined;
      if (scenario === "open menu") {
        menu = fixture.createMenu({ opener: control, items: [{ id: "one", text: "One" }] });
        menu.open(undefined, "keyboard");
        await settle();
        if (!menu.isOpen()) throw new Error("Fixture menu did not open");
      }
      if (scenario === "scroll position") scroller.scrollTop = 320;
      const scrollTop = scroller.scrollTop;
      if (scenario === "scroll position" && scrollTop !== 320) throw new Error("Fixture did not scroll");
      const events: string[] = [];
      for (const event of ["blur", "focus"]) focus.addEventListener(event, () => events.push(event));
      let detached = false;
      const observer = new MutationObserver(records => {
        detached ||= records.some(record => [...record.removedNodes].some(node => node === control || node === row || node.contains(control)));
      });
      observer.observe(scope, { childList: true, subtree: true });

      await update();
      await settle();
      observer.disconnect();
      const changedRow = scope.querySelector('[data-id="' + (scenario === "scroll position" ? 12 : changed) + '"]');
      const order = Array.from(scope.querySelectorAll<HTMLElement>(".mtrl-list__item"), element => element.dataset.id).join(",");
      const result = {
        changed: scenario === "insert before" ? order === "new,0,1,2"
          : scenario === "move around" ? order === "2,1,0"
          : remove ? changedRow === null : changedRow?.querySelector(".mtrl-list__supporting")?.textContent === "After",
        controlPreserved: rootControl() === control,
        rowPreserved: scope.querySelector('[data-id="0"]') === row,
        detached,
        focused: menu ? menu.isOpen() && menu.getOpener() === control && !!menu.element?.isConnected : deepFocus() === focus,
        events,
        selectionPreserved: JSON.stringify(selection()) === JSON.stringify(beforeSelection),
        scrollPreserved: scroller.scrollTop === scrollTop,
        active: deepFocus()?.localName ?? null,
      };
      menu?.destroy();
      return result;

      function rootControl(): Element | null | undefined {
        const position = scenario === "leading control" ? "leading" : "trailing";
        return scope.querySelector('[data-id="0"] .mtrl-list__' + position)?.firstElementChild;
      }
    }, scenario);
    console.log(browserName + " " + scenario + " " + JSON.stringify(read));
    expect(read).toMatchObject({
      changed: true, controlPreserved: true, rowPreserved: true, detached: false,
      focused: true, events: [], selectionPreserved: true, scrollPreserved: true,
    });
  });
}
