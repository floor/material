// test/elements/list-renderer.test.ts
//
// <m-list> custom renderer rows: the renderer must own only the button type,
// fallback label, aria-disabled state and ARIA id references it writes onto a
// caller's elements, and take back only those when the item changes.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../dom-globals";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import { defineList, type ListElement } from "../../src/elements/list";
import type { ListConfig, ListItem } from "../../src/components/list/types";

let dom: JSDOM;
let restore: () => void;

beforeAll(() => {
  dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  const w = dom.window;
  restore = installGlobals({
    window: w,
    document: w.document,
    customElements: w.customElements,
    HTMLElement: w.HTMLElement,
    HTMLInputElement: w.HTMLInputElement,
    Element: w.Element,
    Node: w.Node,
    Event: w.Event,
    MouseEvent: w.MouseEvent,
    KeyboardEvent: w.KeyboardEvent,
    CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0),
  });
  defineList();
});

afterEach(() => {
  document.body.replaceChildren();
  clearGlobalDefaults();
});

afterAll(() => {
  restore();
  dom.window.close();
});

type RenderItem = NonNullable<ListConfig<ListItem>["renderItem"]>;
type Spec = { id: string; headline?: string; supportingText?: string; disabled?: boolean };

const mount = (specs: Spec[], renderItem: RenderItem) => {
  setComponentDefaults("list", { renderItem });
  const host = document.createElement("m-list") as ListElement;
  host.setAttribute("selection", "action");
  for (const spec of specs) {
    const child = document.createElement("m-list-item");
    child.setAttribute("value", spec.id);
    if (spec.disabled) child.setAttribute("disabled", "");
    child.textContent = spec.headline ?? "";
    host.append(child);
  }
  document.body.append(host);
  const component = host.component!;
  return {
    root: host.shadowRoot!,
    items: component.getAllItems(),
    refresh: () => component.refresh(),
    host,
  };
};
const actionIn = (root: ParentNode, id: string) =>
  root.querySelector<HTMLButtonElement>(`[data-id="${id}"] .mtrl-list__action`);

describe("<m-list> renderItem rows", () => {
  test("a caller's button always becomes type=button and cannot submit or reset a form", async () => {
    const buttons = new Map<string, HTMLButtonElement>();
    const renderItem: RenderItem = (item) => {
      let button = buttons.get(String(item.id));
      if (!button) {
        button = document.createElement("button");
        button.textContent = String(item.headline ?? "");
        button.setAttribute("type", String(item.id));
        buttons.set(String(item.id), button);
      }
      return button;
    };
    const form = document.createElement("form");
    const input = document.createElement("input");
    input.setAttribute("value", "original");
    input.value = "edited";
    form.append(input);
    let submits = 0;
    let resets = 0;
    form.addEventListener("submit", (event) => { submits++; event.preventDefault(); });
    form.addEventListener("reset", (event) => { resets++; event.preventDefault(); });
    document.body.append(form);
    const { root, host } = mount([
      { id: "submit", headline: "Send" },
      { id: "reset", headline: "Clear" },
      { id: "plain", headline: "Plain" },
    ], (item) => {
      const button = renderItem(item, 0);
      if (String(item.id) === "plain") button.setAttribute("type", "");
      return button;
    });
    form.append(host);
    for (const id of ["submit", "reset", "plain"]) {
      const button = actionIn(root, id)!;
      expect(button.type, `${id} button type`).toBe("button");
      button.click();
    }
    expect(submits).toBe(0);
    expect(resets).toBe(0);
    expect(input.value).toBe("edited");
  });

  test("the list renews and removes its own fallback label and leaves a caller label alone", async () => {
    const button = document.createElement("button");
    const renderItem: RenderItem = () => button;
    const { root, items, refresh, host } = mount([{ id: "pay", headline: "Pay invoice" }], renderItem);
    const action = actionIn(root, "pay")!;
    expect(action).toBe(button);
    expect(action.getAttribute("aria-label")).toBe("Pay invoice");
    items[0]!.headline = "Cancel payment";
    await refresh();
    expect(action.getAttribute("aria-label")).toBe("Cancel payment");
    button.textContent = "Pay now";
    await refresh();
    expect(action.hasAttribute("aria-label")).toBe(false);
    button.textContent = "";
    await refresh();
    expect(action.getAttribute("aria-label")).toBe("Cancel payment");
    button.setAttribute("aria-label", "Caller label");
    items[0]!.headline = "Pay invoice";
    await refresh();
    expect(action.getAttribute("aria-label")).toBe("Caller label");
    button.textContent = "Real text";
    await refresh();
    expect(action.getAttribute("aria-label")).toBe("Caller label");
    host.remove();
  });

  test("the list clears only the aria-disabled it set on a kept row", async () => {
    const rows = new Map<string, HTMLElement>();
    for (const id of ["own", "caller", "static"]) {
      const rowElement = document.createElement("div");
      rowElement.textContent = id;
      rows.set(id, rowElement);
    }
    rows.get("caller")!.setAttribute("aria-disabled", "false");
    rows.get("static")!.setAttribute("aria-disabled", "true");
    const renderItem: RenderItem = (item) => rows.get(String(item.id))!;
    const { items, refresh } = mount([
      { id: "own", headline: "Own", disabled: true },
      { id: "caller", headline: "Caller", disabled: true },
      { id: "static", headline: "Static" },
    ], renderItem);
    expect(rows.get("own")!.getAttribute("aria-disabled")).toBe("true");
    expect(rows.get("caller")!.getAttribute("aria-disabled")).toBe("true");
    expect(rows.get("static")!.getAttribute("aria-disabled")).toBe("true");
    items[0]!.disabled = false;
    items[1]!.disabled = false;
    await refresh();
    expect(rows.get("own")!.hasAttribute("aria-disabled")).toBe(false);
    expect(rows.get("caller")!.getAttribute("aria-disabled")).toBe("false");
    expect(rows.get("static")!.getAttribute("aria-disabled")).toBe("true");
  });

  test("the list takes back only its own aria-describedby and aria-labelledby tokens", async () => {
    const button = document.createElement("button");
    button.setAttribute("aria-describedby", "app-note");
    button.setAttribute("aria-labelledby", "app-title");
    const renderItem: RenderItem = () => button;
    const { root, refresh } = mount([{ id: "row", headline: "Row", supportingText: "Detail" }], renderItem);
    const note = document.createElement("span");
    note.className = "mtrl-list__supporting";
    note.id = "row-note";
    note.textContent = "Detail";
    const headline = document.createElement("span");
    headline.className = "mtrl-list__headline";
    headline.id = "row-headline";
    headline.textContent = "Row";
    button.replaceChildren(headline, note);
    await refresh();
    const action = actionIn(root, "row")!;
    expect(action.getAttribute("aria-describedby")).toBe("app-note row-note");
    expect(action.getAttribute("aria-labelledby")).toBe("app-title row-headline");
    button.replaceChildren();
    await refresh();
    expect(action.getAttribute("aria-describedby")).toBe("app-note");
    expect(action.getAttribute("aria-labelledby")).toBe("app-title");
  });
  test("a caller-disabled action button keeps its disabled state across refresh", async () => {
    const button = document.createElement("button");
    button.textContent = "Run";
    button.disabled = true;
    const renderItem: RenderItem = () => button;
    const { items, refresh, host } = mount([{ id: "run", headline: "Run" }], renderItem);
    expect(button.disabled).toBe(true);
    items[0]!.disabled = true;
    await refresh();
    expect(button.disabled).toBe(true);
    items[0]!.disabled = false;
    await refresh();
    expect(button.disabled).toBe(true);
    host.remove();
  });

  const threeButtons = () => {
    const buttons = new Map<string, HTMLButtonElement>();
    for (const id of ["a", "b", "c"]) {
      const button = document.createElement("button");
      button.textContent = id.toUpperCase();
      buttons.set(id, button);
    }
    return buttons;
  };
  const mountThree = (buttons: Map<string, HTMLButtonElement>) =>
    mount([{ id: "a", headline: "A" }, { id: "b", headline: "B" }, { id: "c", headline: "C" }],
      (item) => buttons.get(String(item.id))!);

  test("a disabled caller button gives the action tab stop to the next usable row", async () => {
    const buttons = threeButtons();
    buttons.get("a")!.disabled = true;
    const { root, host } = mountThree(buttons);
    const a = actionIn(root, "a")!;
    const b = actionIn(root, "b")!;
    expect(a.tabIndex).toBe(-1);
    expect(b.tabIndex).toBe(0);
    expect(actionIn(root, "c")!.tabIndex).toBe(-1);
    a.dispatchEvent(new Event("focusin", { bubbles: true }));
    expect(a.tabIndex).toBe(-1);
    expect(b.tabIndex).toBe(0);
    host.remove();
  });

  test("arrow keys, Home and End skip rows whose caller button is disabled", async () => {
    const buttons = threeButtons();
    const { root, refresh, host } = mountThree(buttons);
    const a = actionIn(root, "a")!;
    const b = actionIn(root, "b")!;
    const c = actionIn(root, "c")!;
    buttons.get("c")!.disabled = true;
    await refresh();
    a.focus();
    a.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    expect(root.activeElement).toBe(b);
    b.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    expect(root.activeElement).toBe(a);
    buttons.get("a")!.disabled = false;
    buttons.get("b")!.disabled = true;
    buttons.get("c")!.disabled = false;
    await refresh();
    a.focus();
    a.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    expect(root.activeElement).toBe(c);
    c.focus();
    c.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    expect(root.activeElement).toBe(a);
    host.remove();
  });

  test("clicking the row wrapper does not activate a row whose caller button is disabled", async () => {
    const buttons = threeButtons();
    buttons.get("a")!.disabled = true;
    const { root, host } = mountThree(buttons);
    const activated: string[] = [];
    host.addEventListener("activate", (event) => activated.push((event as CustomEvent<{ value: string }>).detail.value));
    root.querySelector<HTMLElement>('[data-id="a"]')!.click();
    expect(activated).toEqual([]);
    host.remove();
  });

});
