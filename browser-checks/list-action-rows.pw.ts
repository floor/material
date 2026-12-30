/**
 * List action rows (`<m-list selection="action">` and `createList({ selection: "action" })`):
 * full-row `<button type="button">` with no selection tracking, no `aria-pressed` or
 * `aria-selected`, native click/Enter/Space activation emitting `activate` once with no
 * `change`, roving Tab entry/exit, wrapping ArrowDown/Right/Up/Left + Home/End skipping
 * disabled rows, dividers and subheaders, Escape left to the host, refresh preservation,
 * and passive `selection="none"` unchanged.
 *
 * Sources (read 2026-12-25):
 * - https://m3.material.io/components/lists/guidelines#3e45f939-457a-44a8-8551-a2354c521d26
 * - https://m3.material.io/components/lists/accessibility#c768c609-fb85-4ba2-a2ac-6834e8191573
 * - https://m3.material.io/components/bottom-sheets/guidelines#0e62ebac-0092-46dd-9e2e-061dd3850ac3
 * - https://www.w3.org/WAI/ARIA/apg/patterns/button/
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.use({ hasTouch: true });

type Surface = "factory" | "element";

interface ActionWindow extends Window {
  mountActionList(surface: Surface): void;
  mountLiveSwitchElement(): void;
  setElementSelection(mode: string): void;
  readElementValue(): { value: string | null; values: string[] };
  mountNoneList(surface: Surface): void;
  triggerProgrammatic(surface: Surface): { value: string | null; values: string[] };
  refreshList(surface: Surface): void;
  readEvents(): { activates: string[]; changes: number; escapes: number };
  clearEvents(): void;
}

const root = resolve(import.meta.dir, "..");
const compile = (source: string) =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(root, "src/styles")] }).css;

const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="4"/></svg>';

let css = "";
let js = "";

test.beforeAll(async () => {
  const listCss = compile("components/list");
  css = compile("themes/baseline") + listCss;
  const entry = "list-action-rows-entry.ts";
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "list-action-rows-fixture",
      setup(build) {
        build.onResolve({ filter: /^list-action-rows-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        build.onLoad({ filter: /list-action-rows-entry\.ts$/ }, () => ({
          contents: `
            import createList from "./src/components/list";
            import { defineList } from "./src/elements/list";
            import { registerStyles } from "./src/elements/styles";
            import type { ListComponent, ListItem } from "./src/components/list/types";
            import type { ListElement } from "./src/elements/list";

            registerStyles({ list: ${JSON.stringify(listCss)} });
            defineList();

            const ICON = ${JSON.stringify(ICON)};
            let factoryList: ListComponent<ListItem> | null = null;
            let elementList: ListElement | null = null;
            let activates: string[] = [];
            let changes = 0;
            let escapes = 0;

            const makeItems = (): ListItem[] => [
              { kind: "subheader", headline: "Actions" },
              { id: "share", headline: "Share", leading: { type: "icon", content: ICON }, selected: true },
              { id: "link", headline: "Get link", leading: { type: "icon", content: ICON } },
              { kind: "divider" },
              { id: "archive", headline: "Archive", leading: { type: "icon", content: ICON }, disabled: true },
              { id: "delete", headline: "Delete", leading: { type: "icon", content: ICON } },
            ];

            const mountHost = (node: HTMLElement) => {
              const shell = document.createElement("div");
              shell.id = "shell";
              shell.addEventListener("keydown", (event) => {
                if (event.key === "Escape" && !event.defaultPrevented) escapes++;
              });
              const before = document.createElement("button");
              before.id = "before";
              before.type = "button";
              before.tabIndex = 0;
              before.textContent = "Before";
              const after = document.createElement("button");
              after.id = "after";
              after.type = "button";
              after.tabIndex = 0;
              after.textContent = "After";
              node.id = "fixture";
              shell.append(before, node, after);
              document.body.replaceChildren(shell);
            };

            (window as unknown as Record<string, unknown>).mountActionList = (surface: string) => {
              activates = [];
              changes = 0;
              escapes = 0;
              factoryList?.destroy();
              factoryList = null;
              elementList = null;
              if (surface === "factory") {
                factoryList = createList({
                  selection: "action",
                  initialSelection: ["share"],
                  items: makeItems(),
                });
                factoryList.on("select", (e) => { activates.push(String(e.value)); });
                mountHost(factoryList.element);
              } else {
                const el = document.createElement("m-list") as ListElement;
                el.setAttribute("selection", "action");
                el.setAttribute("value", "share");
                for (const item of makeItems()) {
                  const child = document.createElement("m-list-item");
                  if ("kind" in item && item.kind) {
                    child.setAttribute("kind", item.kind);
                    if (item.headline) child.textContent = item.headline;
                  } else {
                    child.setAttribute("value", String(item.id));
                    child.setAttribute("leading-icon", ICON);
                    if (item.disabled) child.setAttribute("disabled", "");
                    if (item.selected) child.setAttribute("selected", "");
                    child.textContent = String(item.headline);
                  }
                  el.append(child);
                }
                el.addEventListener("activate", (e) => {
                  activates.push((e as CustomEvent<{ value: string }>).detail.value);
                });
                el.addEventListener("change", () => { changes++; });
                elementList = el;
                mountHost(el);
              }
            };

            (window as unknown as Record<string, unknown>).mountLiveSwitchElement = () => {
              activates = [];
              changes = 0;
              escapes = 0;
              factoryList?.destroy();
              factoryList = null;
              const el = document.createElement("m-list") as ListElement;
              el.setAttribute("selection", "single");
              for (const [id, headline] of [["share", "Share"], ["link", "Get link"], ["delete", "Delete"]]) {
                const child = document.createElement("m-list-item");
                child.setAttribute("value", id);
                child.textContent = headline;
                el.append(child);
              }
              el.addEventListener("activate", (e) => {
                activates.push((e as CustomEvent<{ value: string }>).detail.value);
              });
              el.addEventListener("change", () => { changes++; });
              elementList = el;
              mountHost(el);
            };

            (window as unknown as Record<string, unknown>).setElementSelection = (mode: string) => {
              elementList?.setAttribute("selection", mode);
            };

            (window as unknown as Record<string, unknown>).readElementValue = () => ({
              value: elementList?.value ?? null,
              values: elementList?.values ?? [],
            });

            (window as unknown as Record<string, unknown>).mountNoneList = (surface: string) => {
              activates = [];
              changes = 0;
              escapes = 0;
              factoryList?.destroy();
              factoryList = null;
              elementList = null;
              if (surface === "factory") {
                factoryList = createList({
                  selection: "none",
                  items: [
                    { id: "share", headline: "Share" },
                    { id: "delete", headline: "Delete" },
                  ],
                });
                factoryList.on("select", (e) => { activates.push(String(e.value)); });
                mountHost(factoryList.element);
              } else {
                const el = document.createElement("m-list") as ListElement;
                el.setAttribute("selection", "none");
                for (const [id, headline] of [["share", "Share"], ["delete", "Delete"]]) {
                  const child = document.createElement("m-list-item");
                  child.setAttribute("value", id);
                  child.textContent = headline;
                  el.append(child);
                }
                el.addEventListener("activate", (e) => {
                  activates.push((e as CustomEvent<{ value: string }>).detail.value);
                });
                el.addEventListener("change", () => { changes++; });
                elementList = el;
                mountHost(el);
              }
            };

            (window as unknown as Record<string, unknown>).triggerProgrammatic = (surface: string) => {
              if (surface === "factory" && factoryList) {
                factoryList.selectItem("share");
                factoryList.setSelection(["share", "link"]);
                const ids = factoryList.getSelectedItemIds();
                return { value: ids[0] ?? null, values: ids };
              }
              if (surface === "element" && elementList) {
                elementList.value = "share";
                elementList.values = ["share", "link"];
                return { value: elementList.value, values: elementList.values };
              }
              return { value: null, values: [] };
            };

            (window as unknown as Record<string, unknown>).refreshList = (surface: string) => {
              if (surface === "factory" && factoryList) {
                factoryList.refresh();
              } else if (surface === "element" && elementList) {
                const child = document.createElement("m-list-item");
                child.setAttribute("value", "copy");
                child.setAttribute("selected", "");
                child.textContent = "Copy";
                elementList.append(child);
              }
            };

            (window as unknown as Record<string, unknown>).readEvents = () => ({
              activates: [...activates],
              changes,
              escapes,
            });
            (window as unknown as Record<string, unknown>).clearEvents = () => {
              activates = [];
              changes = 0;
              escapes = 0;
            };
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

async function inspectMarkup(page: Page) {
  return page.evaluate(() => {
    const host = document.getElementById("fixture")!;
    const root = host.shadowRoot ?? host;
    const listRole = root.querySelector('[role="list"]')?.getAttribute("role") ?? null;
    const menuRoles = root.querySelectorAll('[role="menu"], [role="menuitem"]').length;
    const items = [...root.querySelectorAll<HTMLElement>(".mtrl-list__item")];
    return {
      listRole,
      menuRoles,
      rows: items.map((row) => {
        const buttons = [...row.querySelectorAll<HTMLButtonElement>(".mtrl-list__action")];
        const btn = buttons[0] ?? null;
        const labelledBy = btn?.getAttribute("aria-labelledby");
        const name = labelledBy
          ? labelledBy.split(/\s+/).map((ref) => root.querySelector(`#${CSS.escape(ref)}`)?.textContent ?? "").join(" ").trim()
          : (btn?.getAttribute("aria-label") ?? btn?.textContent ?? "").trim();
        const icons = [...row.querySelectorAll(".mtrl-list__leading--icon, .mtrl-list__trailing--icon")];
        return {
          id: row.dataset.id,
          role: row.getAttribute("role"),
          selected: row.classList.contains("mtrl-list__item--selected"),
          actionCount: buttons.length,
          hasButton: !!btn,
          buttonType: btn?.type ?? null,
          disabled: btn?.disabled ?? null,
          tabIndex: btn?.tabIndex ?? null,
          ariaPressed: btn?.getAttribute("aria-pressed") ?? null,
          ariaSelected: btn?.getAttribute("aria-selected") ?? row.getAttribute("aria-selected") ?? null,
          name,
          hasName: name.length > 0,
          iconsDecorative: icons.every((el) => el.getAttribute("aria-hidden") === "true" || el.querySelector("svg")?.getAttribute("aria-hidden") === "true"),
        };
      }),
    };
  });
}

async function focusedRowId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const host = document.getElementById("fixture")!;
    const active = host.shadowRoot?.activeElement ?? document.activeElement;
    if (!active) return null;
    if (active.id) return `#${active.id}`;
    return (active.closest(".mtrl-list__item") as HTMLElement | null)?.dataset.id ?? null;
  });
}

async function checkSurface(page: Page, surface: Surface) {
  await page.evaluate((s) => (window as unknown as ActionWindow).mountActionList(s), surface);
  await page.locator('#fixture [data-id="share"] .mtrl-list__action').waitFor();

  // 1. Markup & ARIA: list, listitem, full-row <button type="button">, no aria-pressed/aria-selected/menu roles, no initial selection.
  const initial = await inspectMarkup(page);
  assert.equal(initial.listRole, "list", `${surface}: container must have role="list"`);
  assert.equal(initial.menuRoles, 0, `${surface}: must not use menu/menuitem roles`);
  assert.equal(initial.rows.length, 4, `${surface}: expected 4 data rows`);
  const expectedNames: Record<string, string> = {
    share: "Share",
    link: "Get link",
    archive: "Archive",
    delete: "Delete",
  };
  for (const row of initial.rows) {
    assert.equal(row.role, "listitem", `${surface}/${row.id}: role="listitem"`);
    assert.equal(row.selected, false, `${surface}/${row.id}: must not be selected`);
    assert.equal(row.actionCount, 1, `${surface}/${row.id}: exactly one action button per row`);
    assert.equal(row.hasButton, true, `${surface}/${row.id}: must have full-row button`);
    assert.equal(row.buttonType, "button", `${surface}/${row.id}: button type="button"`);
    assert.equal(row.ariaPressed, null, `${surface}/${row.id}: must not set aria-pressed`);
    assert.equal(row.ariaSelected, null, `${surface}/${row.id}: must not set aria-selected`);
    assert.equal(row.name, expectedNames[row.id!], `${surface}/${row.id}: real accessible name`);
    assert.equal(row.iconsDecorative, true, `${surface}/${row.id}: icons must be decorative`);
  }
  assert.equal(initial.rows.find((r) => r.id === "archive")?.disabled, true, `${surface}: archive must be disabled`);

  // 2. Programmatic selection ignored: value stays null, values stays [].
  const prog = await page.evaluate((s) => (window as unknown as ActionWindow).triggerProgrammatic(s), surface);
  assert.equal(prog.value, null, `${surface}: value must stay null`);
  assert.deepEqual(prog.values, [], `${surface}: values must stay []`);

  // 3. Keyboard: Tab enters at first enabled row and leaves on next Tab; arrows wrap, Home/End work, skip disabled/divider/header; Enter & Space activate once; Escape bubbles.
  await page.locator("#before").focus();
  await page.keyboard.press("Tab");
  assert.equal(await focusedRowId(page), "share", `${surface}: Tab enters first enabled row`);
  await page.keyboard.press("Tab");
  assert.equal(await focusedRowId(page), "#after", `${surface}: Tab leaves list to next control`);

  // Re-enter and test Down/Right/Up/Left wrap + Home/End + Enter/Space + Escape.
  await page.locator("#before").focus();
  await page.keyboard.press("Tab");
  assert.equal(await focusedRowId(page), "share");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focusedRowId(page), "link", `${surface}: ArrowDown moves to link`);
  await page.keyboard.press("ArrowRight");
  assert.equal(await focusedRowId(page), "delete", `${surface}: ArrowRight skips divider and disabled archive`);
  await page.keyboard.press("ArrowDown");
  assert.equal(await focusedRowId(page), "share", `${surface}: ArrowDown wraps to first enabled row`);
  await page.keyboard.press("ArrowUp");
  assert.equal(await focusedRowId(page), "delete", `${surface}: ArrowUp wraps to last enabled row`);
  await page.keyboard.press("ArrowLeft");
  assert.equal(await focusedRowId(page), "link", `${surface}: ArrowLeft skips disabled archive and divider`);
  await page.keyboard.press("Home");
  assert.equal(await focusedRowId(page), "share", `${surface}: Home jumps to first enabled row`);
  await page.keyboard.press("End");
  assert.equal(await focusedRowId(page), "delete", `${surface}: End jumps to last enabled row`);

  // Enter and Space emit activate once each, zero change.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");

  let events = await page.evaluate(() => (window as unknown as ActionWindow).readEvents());
  assert.deepEqual(events.activates, ["delete", "share"], `${surface}: Enter and Space activate once each`);
  assert.equal(events.changes, 0, `${surface}: keyboard produces zero change events`);
  assert.equal(events.escapes, 1, `${surface}: Escape must bubble unprevented to sheet`);

  // 4. Repeated Share, Get link, Delete clicks and real touch tap emit activate once each, zero change, no selected class.
  await page.evaluate(() => (window as unknown as ActionWindow).clearEvents());
  await page.locator('#fixture [data-id="share"] .mtrl-list__action').click();
  await page.locator('#fixture [data-id="share"] .mtrl-list__action').click();
  await page.locator('#fixture [data-id="link"] .mtrl-list__action').tap();
  await page.locator('#fixture [data-id="delete"] .mtrl-list__action').click();
  // Disabled row cannot be clicked.
  await page.locator('#fixture [data-id="archive"] .mtrl-list__action').click({ force: true });

  events = await page.evaluate(() => (window as unknown as ActionWindow).readEvents());
  assert.deepEqual(events.activates, ["share", "share", "link", "delete"], `${surface}: repeated clicks and tap`);
  assert.equal(events.changes, 0, `${surface}: zero change events`);
  const afterClicks = await inspectMarkup(page);
  assert.equal(afterClicks.rows.some((r) => r.selected), false, `${surface}: no selected class after clicks`);
  assert.equal(afterClicks.rows.some((r) => r.ariaPressed !== null), false, `${surface}: no aria-pressed after clicks`);

  // 5. Refresh / rerender keeps action-row behaviour and ignores selected items.
  await page.evaluate(() => (window as unknown as ActionWindow).clearEvents());
  await page.evaluate((s) => (window as unknown as ActionWindow).refreshList(s), surface);
  await page.locator('#fixture [data-id="share"] .mtrl-list__action').waitFor();
  const afterRefresh = await inspectMarkup(page);
  assert.equal(afterRefresh.rows.some((r) => r.selected), false, `${surface}: no selected row after refresh`);
  assert.equal(afterRefresh.rows.some((r) => r.ariaPressed !== null), false, `${surface}: no aria-pressed after refresh`);
  for (const row of afterRefresh.rows) {
    assert.equal(row.actionCount, 1, `${surface}/${row.id}: exactly one action button after refresh`);
    assert.ok(row.name.length > 0, `${surface}/${row.id}: real accessible name after refresh`);
  }
  await page.locator('#fixture [data-id="share"] .mtrl-list__action').click();
  events = await page.evaluate(() => (window as unknown as ActionWindow).readEvents());
  assert.deepEqual(events.activates, ["share"], `${surface}: click works after refresh`);
  assert.equal(events.changes, 0, `${surface}: zero change after refresh`);

  // 6. Passive selection="none" remains unchanged (no action buttons, no activation).
  await page.evaluate((s) => (window as unknown as ActionWindow).mountNoneList(s), surface);
  await page.locator('#fixture [data-id="share"]').waitFor();
  const noneMarkup = await inspectMarkup(page);
  assert.equal(noneMarkup.rows.every((r) => !r.hasButton), true, `${surface}: selection=none must have no action buttons`);
  await page.locator('#fixture [data-id="share"]').click();
  events = await page.evaluate(() => (window as unknown as ActionWindow).readEvents());
  assert.deepEqual(events.activates, [], `${surface}: selection=none must not activate`);
  assert.equal(events.changes, 0, `${surface}: selection=none must not emit change`);
}

test("list action rows", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 360, height: 420 });
  await page.setContent('<!doctype html><html data-theme="baseline"><body></body></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });

  await checkSurface(page, "factory");
  await checkSurface(page, "element");

  // 7. Live selection switch on <m-list>: single (with selected row) -> action -> single (no leftover selection, no double events).
  await page.evaluate(() => (window as unknown as ActionWindow).mountLiveSwitchElement());
  await page.locator('#fixture [data-id="share"] .mtrl-list__action').waitFor();
  await page.locator('#fixture [data-id="share"] .mtrl-list__action').click();
  let val = await page.evaluate(() => (window as unknown as ActionWindow).readElementValue());
  assert.equal(val.value, "share", "live-switch: share selected before switch");
  assert.deepEqual(val.values, ["share"], "live-switch: values before switch");

  await page.evaluate(() => {
    const w = window as unknown as ActionWindow;
    w.clearEvents();
    w.setElementSelection("action");
  });
  await page.locator('#fixture [data-id="share"] .mtrl-list__action').waitFor();
  val = await page.evaluate(() => (window as unknown as ActionWindow).readElementValue());
  assert.equal(val.value, null, "live-switch: no leftover value after switching to action");
  assert.deepEqual(val.values, [], "live-switch: no leftover values after switching to action");
  const inAction = await inspectMarkup(page);
  assert.equal(inAction.rows.some((r) => r.selected), false, "live-switch: no leftover selected class in action");
  assert.equal(inAction.rows.some((r) => r.ariaPressed !== null), false, "live-switch: no aria-pressed in action");

  await page.locator('#fixture [data-id="share"] .mtrl-list__action').click();
  await page.locator('#fixture [data-id="link"] .mtrl-list__action').tap();
  let switchEvents = await page.evaluate(() => (window as unknown as ActionWindow).readEvents());
  assert.deepEqual(switchEvents.activates, ["share", "link"], "live-switch: activate fires once per press in action");
  assert.equal(switchEvents.changes, 0, "live-switch: zero change events in action");

  await page.evaluate(() => {
    const w = window as unknown as ActionWindow;
    w.clearEvents();
    w.setElementSelection("single");
  });
  await page.locator('#fixture [data-id="delete"] .mtrl-list__action').waitFor();
  const backSingle = await inspectMarkup(page);
  assert.equal(backSingle.rows.every((r) => r.ariaPressed === "false"), true, "live-switch: aria-pressed restored in single");
  await page.locator('#fixture [data-id="delete"] .mtrl-list__action').click();
  switchEvents = await page.evaluate(() => (window as unknown as ActionWindow).readEvents());
  assert.deepEqual(switchEvents.activates, ["delete"], "live-switch: activate fires once after switching back to single");
  assert.equal(switchEvents.changes, 1, "live-switch: change fires once after switching back to single");
  val = await page.evaluate(() => (window as unknown as ActionWindow).readElementValue());
  assert.equal(val.value, "delete", "live-switch: delete selected after switching back to single");
  assert.deepEqual(val.values, ["delete"], "live-switch: values after switching back to single");

  assert.deepEqual(errors, [], `unexpected page errors: ${errors.join("; ")}`);
});
