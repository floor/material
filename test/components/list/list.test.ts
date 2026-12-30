import { installGlobals } from "../../dom-globals";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createList, { renderListRow, withSingleSelectListbox } from "../../../src/components/list";
import { resolveListSelectionMode } from "../../../src/components/list/config";
import createSwitch from "../../../src/components/switch";
import { clearGlobalDefaults, setComponentDefaults } from "../../../src/core/config/global";
import { defineList, type ListElement } from "../../../src/elements/list";
import type { ListComponent, ListConfig, ListItem } from "../../../src/components/list/types";

let dom: JSDOM;
let lists: ListComponent<ListItem>[];
let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  restoreDOM = installGlobals({ window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement, Element: dom.window.Element, Node: dom.window.Node, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent, CustomEvent: dom.window.CustomEvent, MutationObserver: dom.window.MutationObserver, getComputedStyle: dom.window.getComputedStyle.bind(dom.window), requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0) }, () => dom.window.close());
  lists = [];
});
afterEach(() => {
  try {
    lists.forEach(list => list.destroy());
  } finally {
    restoreDOM?.();
  }
});
const mount = (items: ListItem[], config: Partial<ListConfig<ListItem>> = {}) => {
  const list = createList({ ...config, items }); lists.push(list); document.body.append(list.element); return list;
};
const row = (list: ListComponent<ListItem>, index = 0) => list.element.querySelectorAll<HTMLElement>(".mtrl-list__item")[index];
const action = (list: ListComponent<ListItem>, index = 0) => row(list, index).querySelector<HTMLButtonElement>(".mtrl-list__action")!;
const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';

/** Compare the whole row, ignoring only attribute order and per-instance IDs. */
const anatomyOf = (element: HTMLElement): string => {
  const copy = element.cloneNode(true) as HTMLElement;
  const nodes = [copy, ...copy.querySelectorAll("*")];
  const ids = new Map(nodes.filter(node => node.id).map((node, index) => [node.id, "local-" + index]));
  for (const node of nodes) {
    if (node.id) node.id = ids.get(node.id)!;
    for (const attribute of ["aria-labelledby", "aria-describedby"]) {
      const value = node.getAttribute(attribute);
      if (value) node.setAttribute(attribute, value.split(" ").map(id => ids.get(id) ?? id).join(" "));
    }
    const classes = node.getAttribute("class");
    if (classes) node.setAttribute("class", classes.split(/\s+/).sort().join(" "));
    const attributes = Array.from(node.attributes, ({ name, value }) => [name, value] as const)
      .sort(([a], [b]) => a.localeCompare(b));
    for (const [name] of attributes) node.removeAttribute(name);
    for (const [name, value] of attributes) node.setAttribute(name, value);
  }
  return copy.outerHTML;
};

describe("Material list anatomy", () => {
  test("one-, two- and three-line rows expose headline, overline and supporting text", () => {
    const list = mount([{ headline: "One" }, { headline: "Two", supportingText: "Detail" }, { headline: "Three", overline: "Category", supportingText: "Detail" }, { headline: "Wrap", supportingText: "Two lines of details", lines: 3 }]);
    expect(Array.from(list.element.querySelectorAll("[data-lines]"), el => el.getAttribute("data-lines"))).toEqual(["1", "2", "3", "3"]);
    expect(row(list, 2).querySelector(".mtrl-list__overline")?.textContent).toBe("Category");
    expect(row(list, 2).querySelector(".mtrl-list__headline")?.textContent).toBe("Three");
    expect(row(list, 2).querySelector(".mtrl-list__supporting")?.textContent).toBe("Detail");
    expect(row(list, 3).classList.contains("mtrl-list__item--three-line")).toBe(true);
  });
  test("labels and metadata are literal text; icon HTML uses the shared sink", () => {
    const list = mount([{ headline: "<b>Headline</b>", supportingText: "<i>Text</i>", leading: { type: "icon", content: icon }, trailing: { type: "text", content: "<b>5 min</b>" } }]);
    expect(row(list).querySelector("b, i")).toBeNull();
    expect(row(list).querySelector(".mtrl-list__leading svg")).not.toBeNull();
    expect(row(list).querySelector(".mtrl-list__trailing")?.textContent).toBe("<b>5 min</b>");
  });
  test.each([
    [{ type: "icon", content: icon }, ""],
    [{ type: "custom", content: "<span>12</span>" }, "12"],
  ] as const)("refresh replaces %p with literal text %p even when the text already matches", async (leading, value) => {
    const item: ListItem = { id: "row", headline: "One", leading };
    const list = mount([item]);
    const original = row(list);
    item.leading = { type: "text", content: value };
    await list.refresh();
    const fresh = mount([{ ...item }]);
    expect(row(list)).toBe(original);
    expect(anatomyOf(original)).toBe(anatomyOf(row(fresh)));
  });

  test("refresh keeps the selected action while clearing disabled and supporting state", async () => {
    const item: ListItem = { id: "row", headline: "Option", supportingText: "Detail", disabled: true };
    const list = mount([item], { initialSelection: ["row"] });
    const original = row(list);
    const button = action(list);
    item.disabled = false;
    delete item.supportingText;
    await list.refresh();
    const fresh = mount([{ ...item }], { initialSelection: ["row"] });
    expect(row(list)).toBe(original);
    expect(action(list)).toBe(button);
    expect(anatomyOf(original)).toBe(anatomyOf(row(fresh)));
    expect(button.getAttribute("aria-pressed")).toBe("true");
  });

  test("insertion and reorder leave the focused action and row anatomy intact", async () => {
    const items: ListItem[] = [
      { id: "a", headline: "One" }, { id: "b", headline: "Two" }, { id: "c", headline: "Three" },
    ];
    const list = mount(items);
    const original = row(list, 1);
    const button = action(list, 1);
    button.focus();
    let blurs = 0;
    button.addEventListener("blur", () => blurs++);
    const seen = list.getAllItems();
    seen.unshift({ id: "new", headline: "New" });
    await list.refresh();
    expect(row(list, 2)).toBe(original);
    expect(document.activeElement).toBe(button);
    seen.unshift(seen.pop()!);
    await list.refresh();
    const fresh = mount(seen.map(item => ({ ...item })));
    expect(row(list, 3)).toBe(original);
    expect(document.activeElement).toBe(button);
    expect(blurs).toBe(0);
    for (const i of seen.keys()) expect(anatomyOf(row(list, i))).toBe(anatomyOf(row(fresh, i)));
  });

  for (const type of ["avatar", "image", "video"] as const) test(`${type} has a dedicated leading slot`, () => {
    const list = mount([{ headline: type, leading: { type, content: '<img src="media.png" alt="">' } }]);
    expect(row(list).querySelector(`.mtrl-list__leading--${type} img`)).not.toBeNull();
  });
  test("subheaders and dividers have their own anatomy and cannot be selected", () => {
    const list = mount([{ kind: "subheader", headline: "People", id: "heading" }, { id: "ada", headline: "Ada" }, { kind: "divider", inset: true, id: "separator" }, { headline: "Grace" }]);
    expect(list.element.querySelector(".mtrl-list__subheader")?.textContent).toBe("People");
    expect(list.element.querySelector('[role="separator"]')?.classList.contains("mtrl-list__divider--inset")).toBe(true);
    expect(list.element.getAttribute("role")).toBeNull();
    const listRoles = list.element.querySelectorAll('[role="list"]');
    expect(listRoles).toHaveLength(1); // Content container directly owns the list role and rows.
    expect(listRoles[0]!.classList.contains("mtrl-list__content")).toBe(true);
    expect(list.element.querySelectorAll('[role="listitem"]')).toHaveLength(2);
    list.setSelection(["heading", "separator", "ada"]);
    expect(list.getSelectedItemIds()).toEqual(["ada"]);
  });
  test("a plain list owns its listitem children directly with no presentation wrapper (#1189)", () => {
    const list = mount([{ headline: "One" }, { headline: "Two" }, { headline: "Three" }], { ariaLabel: "Your lists", trackSelection: false });
    const roleList = list.element.querySelector('[role="list"]')!;
    expect(roleList).not.toBeNull();
    expect(roleList.getAttribute("aria-label")).toBe("Your lists");
    expect(Array.from(roleList.children, (child) => child.getAttribute("role"))).toEqual(["listitem", "listitem", "listitem"]);
  });
  test("owned classes use BEM and labels are unique across two lists", () => {
    const first = mount([{ headline: "First", supportingText: "Detail" }]);
    const second = mount([{ headline: "Second", supportingText: "Detail" }]);
    expect(action(first).getAttribute("aria-labelledby")).not.toBe(action(second).getAttribute("aria-labelledby"));
    for (const list of [first, second]) for (const attribute of ["aria-labelledby", "aria-describedby"]) {
      const id = action(list).getAttribute(attribute)!;
      expect(list.element.querySelector(`[id="${id}"]`)).not.toBeNull();
    }
    const custom = mount([{ headline: "Custom", leading: { type: "icon", content: icon } }], { class: "people-list" });
    expect(custom.element.querySelector(".mtrl-list__item .mtrl-list__headline")?.textContent).toBe("Custom");
    expect(custom.element.classList.contains("people-list")).toBe(true);
  });
  test("configuration is not mutated; zero and quoted IDs survive selection and scrolling", () => {
    const items = [{ id: 0, headline: "Zero" }, { id: 'a"b]', headline: "Quoted" }];
    const config = { items };
    const list = createList(config); lists.push(list); document.body.append(list.element);
    expect("renderItem" in config).toBe(false);
    list.selectItem(0).selectItem('a"b]');
    expect(list.getSelectedItems()).toEqual(items);
    expect(row(list).getAttribute("data-id")).toBe("0");
    let called = false; row(list, 1).scrollIntoView = () => { called = true; };
    list.scrollToItem('a"b]'); expect(called).toBe(true);
  });
  test("custom renderers retain their nodes and independent controls", () => {
    const control = document.createElement("button"); control.textContent = "More";
    let calls = 0; control.addEventListener("click", () => calls++);
    const list = mount([{ headline: "Custom" }], { renderItem: () => { const el = document.createElement("div"); el.append(control); return el; } });
    expect(row(list).contains(control)).toBe(true);
    control.click(); expect(calls).toBe(1); expect(list.getSelectedItems()).toEqual([]);
  });
  test("an interactive custom root is never wrapped inside another button", () => {
    const button = document.createElement("button"); button.textContent = "Custom action";
    const list = mount([{ headline: "Row" }], { renderItem: () => button });
    expect(row(list).contains(button)).toBe(true);
    expect(button.contains(action(list))).toBe(false);
    expect(action(list).contains(button)).toBe(false);
    button.click(); expect(list.getSelectedItemIds()).toEqual([]);
  });
  test("duplicate IDs are rejected without replacing an existing render", async () => {
    const items: ListItem[] = [{ id: "a", headline: "A" }];
    const list = mount(items); const original = row(list);
    items.push({ id: "a", headline: "Duplicate" });
    await expect(list.refresh()).rejects.toThrow("Duplicate list item ID: a");
    expect(row(list)).toBe(original);
  });
  test("refresh drops removed selections and keeps a focused row focused", async () => {
    const items: ListItem[] = [{ id: "a", headline: "A" }, { id: "b", headline: "B" }];
    const list = mount(items); list.selectItem("a"); action(list, 1).focus();
    items.shift(); await list.refresh();
    expect(list.getSelectedItemIds()).toEqual([]);
    expect(document.activeElement).toBe(action(list));
    expect(row(list).getAttribute("data-id")).toBe("b");
  });
  test("an empty item still has a named primary action", () => {
    const list = mount([{}]);
    expect(action(list).hasAttribute("aria-labelledby")).toBe(false);
    expect(action(list).getAttribute("aria-label")).toBe("Select item");
  });
  test("empty and non-selectable lists render without a redundant focus stop", () => {
    const empty = mount([]); expect(empty.element.textContent).toBe("No items");
    const list = mount([{ headline: "Static" }], { trackSelection: false });
    expect(list.element.hasAttribute("tabindex")).toBe(false);
    expect(row(list).querySelector("button")).toBeNull();
    row(list).click(); list.selectItem(0); expect(list.getSelectedItemIds()).toEqual([]);
  });
});

describe("trailing controls", () => {
  const switchIn = (list: ListComponent<ListItem>, index = 0) => row(list, index).querySelector<HTMLInputElement>('[data-list-control] input[role="switch"]')!;
  test("a component instance is unwrapped and an unnamed switch takes the row's name and description", () => {
    const list = mount([{ headline: "Wi-Fi", supportingText: "Connect automatically", trailing: { type: "control", content: createSwitch({}) } }]);
    const input = switchIn(list);
    expect(input).not.toBeNull();
    expect(row(list).textContent).not.toContain("[object Object]");
    expect(input.getAttribute("aria-labelledby")).toBe(row(list).querySelector(".mtrl-list__headline")?.id ?? "");
    expect(input.getAttribute("aria-describedby")).toBe(row(list).querySelector(".mtrl-list__supporting")?.id ?? "");
    const named = mount([{ headline: "Wi-Fi", trailing: { type: "control", content: createSwitch({ ariaLabel: "Wireless" }) } }]);
    const labelled = switchIn(named);
    expect(labelled.getAttribute("aria-label")).toBe("Wireless");
    expect(labelled.hasAttribute("aria-labelledby")).toBe(false);
  });
  test("a click on the row toggles the switch and the row follows the switch's state", () => {
    const list = mount([{ id: "wifi", headline: "Wi-Fi", trailing: { type: "control", content: createSwitch({}) } }]);
    const input = switchIn(list);
    row(list).click();
    expect(input.checked).toBe(true);
    expect(list.getSelectedItemIds()).toEqual(["wifi"]);
    expect(row(list).classList.contains("mtrl-list__item--selected")).toBe(true);
    expect(action(list).getAttribute("aria-pressed")).toBe("true");
    input.click();
    expect(input.checked).toBe(false);
    expect(list.getSelectedItemIds()).toEqual([]);
    expect(row(list).classList.contains("mtrl-list__item--selected")).toBe(false);
  });
});

describe("checkable element trailing controls", () => {
  const shadowControl = (kind: "m-checkbox" | "m-switch", options: { checked?: boolean; disabled?: boolean; ariaLabel?: string } = {}) => {
    const host = document.createElement(kind);
    host.setAttribute("slot", "trailing");
    if (options.ariaLabel) host.setAttribute("aria-label", options.ariaLabel);
    const shadow = host.attachShadow({ mode: "open" });
    const wrapper = document.createElement("div");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("role", kind === "m-switch" ? "switch" : "checkbox");
    if (options.ariaLabel) input.setAttribute("aria-label", options.ariaLabel);
    input.checked = !!options.checked;
    input.disabled = !!options.disabled;
    wrapper.append(input);
    shadow.append(wrapper);
    return { host, input };
  };

  test("a checkable element's shadow input is the row's control", () => {
    const box = shadowControl("m-checkbox", { checked: true });
    const toggle = shadowControl("m-switch");
    const list = mount([
      { id: "one", headline: "One", trailing: { type: "control", content: box.host } },
      { id: "two", headline: "Two", trailing: { type: "control", content: toggle.host } },
    ], { multiSelect: true });
    expect(list.getSelectedItemIds()).toEqual(["one"]);
    expect(action(list, 0).getAttribute("aria-pressed")).toBe("true");
    action(list, 1).click();
    expect(toggle.input.checked).toBe(true);
    expect(list.getSelectedItemIds()).toEqual(["one", "two"]);
    toggle.input.click();
    expect(toggle.input.checked).toBe(false);
    expect(list.getSelectedItemIds()).toEqual(["one"]);
    list.clearSelection();
    expect(box.input.checked).toBe(false);
  });

  test("a shadow control takes the headline name unless the page named it", async () => {
    const unnamed = shadowControl("m-checkbox");
    const named = shadowControl("m-switch", { ariaLabel: "Keep" });
    const list = mount([
      { id: "a", headline: "Mail", trailing: { type: "control", content: unnamed.host } },
      { id: "b", headline: "Wi-Fi", trailing: { type: "control", content: named.host } },
    ]);
    expect(unnamed.input.getAttribute("aria-label")).toBe("Mail");
    expect(named.input.getAttribute("aria-label")).toBe("Keep");
    list.getAllItems()[0]!.headline = "Letters";
    await list.refresh();
    expect(unnamed.input.getAttribute("aria-label")).toBe("Letters");
    expect(named.input.getAttribute("aria-label")).toBe("Keep");
  });

  test("a plain input in a shadow root is named by the row headline", async () => {
    const wrapper = document.createElement("div");
    const shadow = wrapper.attachShadow({ mode: "open" });
    const input = document.createElement("input");
    input.type = "checkbox";
    const list = createList({ items: [{ id: "a", headline: "Mail", trailing: { type: "control", content: input } }] });
    lists.push(list);
    shadow.append(list.element);
    const headlineId = () => row(list, 0).querySelector(".mtrl-list__headline")?.id;
    expect(input.getAttribute("aria-labelledby")).toBe(headlineId());
    expect(input.hasAttribute("aria-label")).toBe(false);
    list.getAllItems()[0]!.headline = "Letters";
    await list.refresh();
    expect(input.getAttribute("aria-labelledby")).toBe(headlineId());
    expect(input.hasAttribute("aria-label")).toBe(false);
  });

  test("a blank page name on the checkable element falls back to the headline", () => {
    const blank = shadowControl("m-switch");
    blank.host.setAttribute("aria-label", "   ");
    mount([{ id: "a", headline: "Wi-Fi", trailing: { type: "control", content: blank.host } }]);
    expect(blank.input.getAttribute("aria-label")).toBe("Wi-Fi");
  });

  test("a radio group's shadow input stays outside the row's control", () => {
    const host = document.createElement("m-radios");
    host.setAttribute("slot", "trailing");
    const shadow = host.attachShadow({ mode: "open" });
    const wrapper = document.createElement("div");
    const input = document.createElement("input");
    input.type = "radio";
    input.setAttribute("role", "radio");
    input.checked = true;
    wrapper.append(input);
    shadow.append(wrapper);
    const list = mount([{ id: "r", headline: "Row", trailing: { type: "control", content: host } }]);
    expect(list.getSelectedItemIds()).toEqual([]);
    expect(input.checked).toBe(true);
    expect(input.hasAttribute("aria-label")).toBe(false);
  });
});

describe("a row's trailing control and its selection", () => {
  test("a control created checked selects its row at start", () => {
    const on = createSwitch({ checked: true });
    const off = createSwitch({});
    const list = mount([
      { id: "on", headline: "On", trailing: { type: "control", content: on } },
      { id: "off", headline: "Off", trailing: { type: "control", content: off } },
    ], { multiSelect: true });
    expect(list.getSelectedItemIds()).toEqual(["on"]);
    expect(action(list, 0).getAttribute("aria-pressed")).toBe("true");
    expect(action(list, 1).getAttribute("aria-pressed")).toBe("false");
    expect(row(list, 0).classList.contains("mtrl-list__item--selected")).toBe(true);
    expect(row(list, 1).classList.contains("mtrl-list__item--selected")).toBe(false);
  });

  test("clearing the selection unchecks the controls, and a later click selects again", () => {
    const on = createSwitch({ checked: true });
    const list = mount([{ id: "on", headline: "On", trailing: { type: "control", content: on } }], { multiSelect: true });
    const input = row(list).querySelector<HTMLInputElement>("input")!;
    list.clearSelection();
    expect(list.getSelectedItemIds()).toEqual([]);
    expect(input.checked).toBe(false);
    expect(action(list).getAttribute("aria-pressed")).toBe("false");
    input.click();
    expect(list.getSelectedItemIds()).toEqual(["on"]);
    expect(input.checked).toBe(true);
    list.setSelection([]);
    expect(input.checked).toBe(false);
    expect(action(list).getAttribute("aria-pressed")).toBe("false");
  });

  test("the control's own classes follow a cleared selection", () => {
    const on = createSwitch({ checked: true });
    const list = mount([{ id: "on", headline: "On", trailing: { type: "control", content: on } }], { multiSelect: true });
    expect(on.element.classList.contains("mtrl-switch--checked")).toBe(true);
    list.clearSelection();
    expect(on.element.classList.contains("mtrl-switch--checked")).toBe(false);
    expect(row(list).querySelector<HTMLInputElement>("input")!.checked).toBe(false);
  });

  test("a radio group unchecks its sibling's row", () => {
    const radio = (name: string) => {
      const input = document.createElement("input"); input.type = "radio"; input.name = name; return input;
    };
    const a = radio("group"), b = radio("group");
    const list = mount([
      { id: "a", headline: "A", trailing: { type: "control", content: a } },
      { id: "b", headline: "B", trailing: { type: "control", content: b } },
    ], { multiSelect: true });
    a.click();
    expect(list.getSelectedItemIds()).toEqual(["a"]);
    b.click();
    expect(b.checked).toBe(true);
    expect(a.checked).toBe(false);
    expect(list.getSelectedItemIds()).toEqual(["b"]);
    expect(action(list, 0).getAttribute("aria-pressed")).toBe("false");
    expect(action(list, 1).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("real list selection and lifecycle", () => {
  test("selection is immediately reflected and refresh preserves it", async () => {
    const list = mount([{ id: "a", headline: "A", selected: true }, { id: "b", headline: "B" }]);
    expect(action(list).getAttribute("aria-pressed")).toBe("true");
    action(list, 1).click(); expect(list.getSelectedItemIds()).toEqual(["b"]);
    expect(action(list).getAttribute("aria-pressed")).toBe("false");
    await list.refresh(); expect(action(list, 1).getAttribute("aria-pressed")).toBe("true");
  });
  test("select events are cancellable, receive this final API, and off works", () => {
    const list = mount([{ id: "a", headline: "A" }]);
    let calls = 0;
    const handler = (event: { component: ListComponent<ListItem>; preventDefault(): void }) => { calls++; expect(event.component).toBe(list); event.preventDefault(); };
    list.on("select", handler); action(list).click(); expect(calls).toBe(1); expect(list.getSelectedItems()).toEqual([]);
    list.off("select", handler); action(list).click(); expect(list.getSelectedItemIds()).toEqual(["a"]);
  });
  test("a select event carries the row's own button, and element stays the row", () => {
    const list = mount([{ id: "a", headline: "A" }, { id: "b", headline: "B" }]);
    const events: { element: HTMLElement; action?: HTMLButtonElement }[] = [];
    list.on("select", event => events.push(event));
    action(list, 1).click(); action(list).click();
    expect(events).toHaveLength(2);
    expect(events[0].action === action(list, 1)).toBe(true);
    expect(events[1].action === action(list)).toBe(true);
    expect(events[0].element === row(list, 1)).toBe(true);
    expect(events[1].element === row(list)).toBe(true);
    expect(events[0].element === events[0].action).toBe(false);
  });
  test("multi-selection toggles independently; unknown IDs never create phantom selections", () => {
    const list = mount([{ id: "a", headline: "A" }, { id: "b", headline: "B" }], { multiSelect: true, initialSelection: ["missing"] });
    expect(list.getSelectedItemIds()).toEqual([]);
    action(list).click(); action(list, 1).click(); action(list).click(); expect(list.getSelectedItemIds()).toEqual(["b"]);
    list.selectItem("missing"); expect(list.getSelectedItemIds()).toEqual(["b"]);
  });
  test("disabled rows reject user activation but remain selectable by code", () => {
    const list = mount([{ id: "a", headline: "Disabled", disabled: true }]);
    expect(action(list).disabled).toBe(true);
    expect(row(list).hasAttribute("inert")).toBe(false);
    expect(row(list).getAttribute("aria-disabled")).toBe("true");
    row(list).click(); expect(list.getSelectedItems()).toEqual([]);
    list.selectItem("a"); expect(action(list).getAttribute("aria-pressed")).toBe("true");
  });
  test("slot controls keep their own listeners without selecting the row", async () => {
    const button = document.createElement("button"); button.textContent = "More";
    let calls = 0; button.addEventListener("click", () => calls++);
    const list = mount([{ headline: "Row", trailing: { type: "control", content: button } }]);
    expect(action(list).contains(button)).toBe(false);
    button.click(); await list.refresh(); button.click(); expect(calls).toBe(2); expect(list.getSelectedItems()).toEqual([]);
  });
  test("arrow and boundary navigation skips disabled rows and structural entries", () => {
    const list = mount([{ headline: "First" }, { kind: "divider" }, { headline: "Disabled", disabled: true }, { headline: "Last" }]);
    action(list).focus();
    action(list).dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(action(list, 2));
    action(list, 2).dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(action(list));
  });
  test("destroy releases retained row listeners and refresh cannot recreate destroyed content", async () => {
    const first = mount([{ headline: "First" }]); const second = mount([{ headline: "Second" }]);
    const retained = action(first); let calls = 0; first.on("select", () => calls++);
    first.destroy(); retained.click(); await first.refresh(); expect(calls).toBe(0); expect(first.element.querySelector(".mtrl-list__item")).toBeNull();
    action(second).click(); expect(second.getSelectedItemIds()).toEqual(["0"]);
  });
});

describe("single-select listbox mode", () => {
  const mountBox = (
    items: ListItem[],
    config: Partial<ListConfig<ListItem>> = {},
    options?: Parameters<typeof withSingleSelectListbox>[1],
  ) => {
    const list = withSingleSelectListbox(createList({ ...config, items }), options);
    lists.push(list); document.body.append(list.element); return list;
  };
  const options = (list: ListComponent<ListItem>) =>
    Array.from(list.element.querySelectorAll<HTMLElement>('[role="option"]'));
  const key = (target: Element, name: string) =>
    target.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
  const selectedStates = (list: ListComponent<ListItem>) =>
    options(list).map((option) => option.getAttribute("aria-selected"));
  /** A list whose enhancement must refuse; the base list is still cleaned up. */
  const refuses = (
    config: Partial<ListConfig<ListItem>>,
    options?: Parameters<typeof withSingleSelectListbox>[1],
  ) => {
    const base = createList({ items: [{ headline: "Row" }], ...config }); lists.push(base);
    return () => withSingleSelectListbox(base, options);
  };

  test("roles, the box's name, and initial aria-selected on every option", () => {
    const list = mountBox(
      [{ id: "luna", headline: "Luna" }, { id: "oberon", headline: "Oberon" }, { id: "titania", headline: "Titania" }],
      { initialSelection: ["oberon"], ariaLabel: "Ringtone" },
    );
    const listbox = list.element.querySelector('[role="listbox"]')!;
    expect(listbox).not.toBeNull();
    expect(listbox.classList.contains("mtrl-list__content")).toBe(true);
    expect(listbox.getAttribute("aria-label")).toBe("Ringtone");
    expect(Array.from(listbox.children, (child) => child.getAttribute("role"))).toEqual(["option", "option", "option"]);
    const opts = options(list);
    expect(opts).toHaveLength(3);
    expect(list.element.querySelectorAll("button.mtrl-list__action")).toHaveLength(0);
    expect(selectedStates(list)).toEqual(["false", "true", "false"]);
    for (const option of opts) expect(option.getAttribute("aria-pressed")).toBeNull();
  });

  test("the option is named by the headline and described by the supporting text", () => {
    const list = mountBox([{ id: "oberon", headline: "Oberon", supportingText: "Classic chime" }]);
    const [option] = options(list);
    const headline = option!.querySelector(".mtrl-list__headline")!;
    const supporting = option!.querySelector(".mtrl-list__supporting")!;
    expect(headline.textContent).toBe("Oberon");
    expect(option!.getAttribute("aria-labelledby")).toBe(headline.id);
    expect(option!.getAttribute("aria-describedby")).toBe(supporting.id);
  });

  test("refresh clears an option description when supporting text is removed", async () => {
    const item: ListItem = { id: "row", headline: "Oberon", supportingText: "Classic chime" };
    const list = mountBox([item]);
    const option = options(list)[0]!;
    option.focus();
    delete item.supportingText;
    await list.refresh();
    const fresh = mountBox([{ ...item }]);
    expect(options(list)[0]).toBe(option);
    expect(document.activeElement).toBe(option);
    expect(anatomyOf(option)).toBe(anatomyOf(options(fresh)[0]!));
  });

  test.each([true, false])("refresh replaces the option name when headline-only changes from %s", async (hasHeadline) => {
    const item: ListItem = { id: "row", headline: "Fallback", name: "Fallback" };
    const rendering = (element: HTMLElement, useHeadline: () => boolean) => () => {
      if (useHeadline()) {
        const headline = document.createElement("span");
        headline.className = "mtrl-list__headline";
        headline.id = "label";
        headline.textContent = "Visible headline";
        element.replaceChildren(headline);
      } else element.replaceChildren();
      return element;
    };
    let showHeadline = hasHeadline;
    const container = document.createElement("div");
    const list = mountBox([item], { renderItem: rendering(container, () => showHeadline) });
    showHeadline = !showHeadline;
    await list.refresh();
    const fresh = mountBox([{ ...item }], { renderItem: rendering(document.createElement("div"), () => showHeadline) });
    expect(options(list)[0]).toBe(container);
    expect(anatomyOf(container)).toBe(anatomyOf(options(fresh)[0]!));
  });

  test("refresh preserves a custom option's own description when the row description is removed", async () => {
    const item: ListItem = { id: "row", headline: "Oberon", supportingText: "Detail" };
    const customRow = () => {
      const element = document.createElement("div");
      element.setAttribute("aria-describedby", "app-note");
      return (item: ListItem) => {
        element.replaceChildren();
        if (item.supportingText) {
          const supporting = document.createElement("span");
          supporting.id = "row-note";
          supporting.className = "mtrl-list__supporting";
          supporting.textContent = item.supportingText;
          element.append(supporting);
        }
        return element;
      };
    };
    const list = mountBox([item], { renderItem: customRow() });
    const [option] = options(list);
    expect(option!.getAttribute("aria-describedby")).toBe("app-note row-note");
    delete item.supportingText;
    await list.refresh();
    const fresh = mountBox([{ ...item }], { renderItem: customRow() });
    expect(anatomyOf(option!)).toBe(anatomyOf(options(fresh)[0]!));
    expect(option!.getAttribute("aria-describedby")).toBe("app-note");
  });

  test("refresh uses the action's fallback name when the built-in headline becomes empty", async () => {
    const item: ListItem = { id: "row", headline: "Visible headline", supportingText: "Fallback" };
    const list = mountBox([item]);
    const [option] = options(list);
    item.headline = "";
    await list.refresh();
    const fresh = mountBox([{ ...item }]);
    expect(options(list)[0]).toBe(option);
    expect(anatomyOf(option!)).toBe(anatomyOf(options(fresh)[0]!));
    expect(option!.getAttribute("aria-label")).toBe("Fallback");
    expect(option!.hasAttribute("aria-labelledby")).toBe(false);

    item.headline = "Visible headline";
    await list.refresh();
    const named = mountBox([{ ...item }]);
    expect(anatomyOf(option!)).toBe(anatomyOf(options(named)[0]!));
    expect(option!.hasAttribute("aria-label")).toBe(false);
  });

  test("the radio is visual only, aria-hidden, and sits on the requested side", () => {
    const list = mountBox([{ headline: "Luna" }, { headline: "Oberon" }]);
    for (const option of options(list)) {
      const radio = option.querySelector(".mtrl-list__radio");
      expect(radio).not.toBeNull();
      expect(radio!.getAttribute("aria-hidden")).toBe("true");
      expect(option.querySelector("input")).toBeNull();
      expect(option.querySelector('[role="radio"]')).toBeNull();
      expect(option.firstElementChild).toBe(radio);
    }
    const trailing = mountBox([{ headline: "Luna" }], {}, { indicator: "trailing" });
    expect(options(trailing)[0]!.lastElementChild).toBe(options(trailing)[0]!.querySelector(".mtrl-list__radio"));
  });

  test("one tab stop: the selected option, else the first enabled one", () => {
    const plain = mountBox([{ headline: "Luna" }, { headline: "Oberon" }, { headline: "Titania" }]);
    expect(options(plain).map((option) => option.tabIndex)).toEqual([0, -1, -1]);
    const chosen = mountBox(
      [{ headline: "Luna" }, { headline: "Oberon" }, { headline: "Titania" }],
      { initialSelection: ["1"] },
    );
    expect(options(chosen).map((option) => option.tabIndex)).toEqual([-1, 0, -1]);
    const disabled = mountBox([{ headline: "Luna", disabled: true }, { headline: "Oberon" }]);
    expect(options(disabled).map((option) => option.tabIndex)).toEqual([-1, 0]);
  });

  test("arrows, Home and End move focus only; leaving the box restores the stop", () => {
    const list = mountBox(
      [{ id: "first", headline: "First" }, { kind: "divider" }, { id: "middle", headline: "Middle" },
        { id: "off", headline: "Disabled", disabled: true }, { id: "last", headline: "Last" }],
      { initialSelection: ["middle"] },
    );
    const events: unknown[] = [];
    list.on("select", (event) => { events.push(event); });
    const opts = options(list);
    const [first, middle, , last] = opts;
    expect(opts.map((option) => option.tabIndex)).toEqual([-1, 0, -1, -1]);

    first!.focus();
    key(first!, "ArrowDown");
    expect(document.activeElement).toBe(middle!);
    expect(middle!.tabIndex).toBe(0);
    key(middle!, "ArrowRight");
    expect(document.activeElement).toBe(last!);
    key(last!, "ArrowDown");
    expect(document.activeElement).toBe(first!);
    key(first!, "ArrowUp");
    expect(document.activeElement).toBe(last!);
    key(last!, "Home");
    expect(document.activeElement).toBe(first!);
    key(first!, "End");
    expect(document.activeElement).toBe(last!);

    expect(events).toHaveLength(0);
    expect(selectedStates(list)).toEqual(["false", "true", "false", "false"]);

    last!.dispatchEvent(new dom.window.FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }));
    expect(opts.map((option) => option.tabIndex)).toEqual([-1, 0, -1, -1]);
  });

  test("type-ahead searches by prefix and cycles a repeated letter", async () => {
    const list = mountBox([{ headline: "Apple" }, { headline: "Apricot" }, { headline: "Banana" }, { headline: "Blueberry" }]);
    const [apple, apricot, banana, blueberry] = options(list);
    apple!.focus();
    key(apple!, "a"); key(apple!, "p"); key(apple!, "r");
    expect(document.activeElement).toBe(apricot!);
    await new Promise((resolve) => setTimeout(resolve, 550));
    key(apricot!, "b");
    expect(document.activeElement).toBe(banana!);
    key(banana!, "b");
    expect(document.activeElement).toBe(blueberry!);
  });

  test("Space, Enter and click select; re-press keeps; select is cancellable", () => {
    const list = mountBox(
      [{ id: "luna", headline: "Luna" }, { id: "oberon", headline: "Oberon" }, { id: "titania", headline: "Titania" }],
      { initialSelection: ["oberon"] },
    );
    const events: Array<{ element: Element; action?: unknown }> = [];
    list.on("select", (event) => { events.push(event as unknown as { element: Element; action?: unknown }); });
    const [luna, oberon, titania] = options(list);

    titania!.focus();
    key(titania!, " ");
    expect(events).toHaveLength(1);
    expect(events[0]!.element).toBe(titania!);
    expect(events[0]!.action).toBeUndefined();
    expect(titania!.getAttribute("aria-selected")).toBe("true");
    expect(titania!.classList.contains("mtrl-list__item--selected")).toBe(true);
    expect(oberon!.getAttribute("aria-selected")).toBe("false");
    expect(oberon!.classList.contains("mtrl-list__item--selected")).toBe(false);
    expect(list.getSelectedItemIds()).toEqual(["titania"]);

    key(titania!, " ");
    expect(events).toHaveLength(1);
    expect(titania!.getAttribute("aria-selected")).toBe("true");
    expect(list.getSelectedItemIds()).toEqual(["titania"]);

    luna!.focus();
    key(luna!, "Enter");
    expect(events).toHaveLength(2);
    expect(list.getSelectedItemIds()).toEqual(["luna"]);

    titania!.click();
    expect(events).toHaveLength(3);
    expect(list.getSelectedItemIds()).toEqual(["titania"]);

    const guarded = mountBox([{ id: "a", headline: "A" }, { id: "b", headline: "B" }], { initialSelection: ["a"] });
    guarded.on("select", (event) => { event.preventDefault(); });
    const second = options(guarded)[1]!;
    second.click();
    expect(second.getAttribute("aria-selected")).toBe("false");
    expect(second.classList.contains("mtrl-list__item--selected")).toBe(false);
    expect(guarded.getSelectedItemIds()).toEqual(["a"]);
  });

  test("multiSelect, secondary controls, custom slots and interactive descendants are refused", () => {
    expect(refuses({ multiSelect: true })).toThrow(/multiSelect/);
    expect(refuses({ trackSelection: false })).toThrow(/trackSelection/);
    expect(refuses({ items: [{ headline: "Row", trailing: { type: "control", content: "<button>Edit</button>" } }] }))
      .toThrow(/secondary controls/);
    expect(refuses({ items: [{ headline: "Row", trailing: { type: "custom", content: "<button>Edit</button>" } }] }))
      .toThrow(/secondary controls/);
    expect(refuses({ renderItem: () => { const element = document.createElement("div"); element.innerHTML = "<button>Edit</button>"; return element; } }))
      .toThrow(/interactive/);
    expect(refuses({ items: [{ headline: "Row", leading: { type: "icon", content: icon } }] }))
      .toThrow(/indicator/);
  });
});

describe("a rebuilt row's control name", () => {
  test("a control the list named follows the new row's ids, and an app name stands", async () => {
    const toggle = createSwitch({});
    const named = createSwitch({ ariaLabel: "Background sync" });
    const list = mount([
      { id: "wifi", headline: "Wi-Fi", supportingText: "Connect automatically", trailing: { type: "control", content: toggle } },
      { id: "sync", headline: "Sync", supportingText: "Every hour", trailing: { type: "control", content: named } },
    ]);
    const control = row(list).querySelector<HTMLInputElement>("input")!;
    const removed = control.getAttribute("aria-labelledby");
    expect(document.getElementById(removed!)?.textContent).toBe("Wi-Fi");
    await list.refresh();
    const headline = row(list).querySelector(".mtrl-list__headline")!;
    const supporting = row(list).querySelector(".mtrl-list__supporting")!;
    expect(control.getAttribute("aria-labelledby")).toBe(headline.id);
    expect(control.getAttribute("aria-describedby")).toBe(supporting.id);
    expect(document.getElementById(headline.id)?.textContent).toBe("Wi-Fi");
    expect(document.getElementById(supporting.id)?.textContent).toBe("Connect automatically");
    const appNamed = row(list, 1).querySelector<HTMLInputElement>("input")!;
    expect(appNamed.getAttribute("aria-label")).toBe("Background sync");
    expect(appNamed.getAttribute("aria-labelledby")).toBe(null);
    expect(appNamed.getAttribute("aria-describedby")).toBe(null);
  });

  test("a control after a decorative sibling inherits the row's name", () => {
    const list = mount([{ id: "wifi", headline: "Wi-Fi", supportingText: "Connect automatically", trailing: { type: "control", content: '<span aria-hidden="true">*</span><input type="checkbox">' } }]);
    const control = row(list).querySelector<HTMLInputElement>("input")!;
    expect(control.getAttribute("aria-labelledby")).toBe(row(list).querySelector(".mtrl-list__headline")!.id);
    expect(control.getAttribute("aria-describedby")).toBe(row(list).querySelector(".mtrl-list__supporting")!.id);
    expect(row(list).querySelector('[aria-hidden="true"]')?.textContent).toBe("*");
  });

  test("a description the app supplied is not overwritten, before or after a rebuild", async () => {
    const note = document.createElement("p"); note.id = "app-note"; note.textContent = "From the app"; document.body.append(note);
    const input = document.createElement("input"); input.type = "checkbox"; input.setAttribute("aria-describedby", "app-note");
    const list = mount([{ id: "a", headline: "A", supportingText: "Row text", trailing: { type: "control", content: input } }]);
    expect(input.getAttribute("aria-labelledby")).toBe(row(list).querySelector(".mtrl-list__headline")!.id);
    expect(input.getAttribute("aria-describedby")).toBe("app-note");
    await list.refresh();
    expect(input.getAttribute("aria-describedby")).toBe("app-note");
  });

  test("a mixed reference keeps the app's token, in order, and re-points the list's", async () => {
    const toggle = createSwitch({});
    const list = mount([{ id: "wifi", headline: "Wi-Fi", supportingText: "Connect automatically", trailing: { type: "control", content: toggle } }]);
    const control = row(list).querySelector<HTMLInputElement>("input")!;
    const title = document.createElement("span"); title.id = "app-title"; title.textContent = "Settings"; document.body.append(title);
    control.setAttribute("aria-labelledby", `app-title ${control.getAttribute("aria-labelledby")}`);
    await list.refresh();
    const rebuilt = row(list).querySelector(".mtrl-list__headline")!.id;
    expect(control.getAttribute("aria-labelledby")).toBe(`app-title ${rebuilt}`);
  });

  test("tokens split on any whitespace, in both references", async () => {
    const toggle = createSwitch({});
    const list = mount([{ id: "wifi", headline: "Wi-Fi", supportingText: "Connect automatically", trailing: { type: "control", content: toggle } }]);
    const control = row(list).querySelector<HTMLInputElement>("input")!;
    const title = document.createElement("span"); title.id = "app-title"; document.body.append(title);
    const note = document.createElement("p"); note.id = "app-note"; document.body.append(note);
    control.setAttribute("aria-labelledby", `app-title\t${control.getAttribute("aria-labelledby")}`);
    control.setAttribute("aria-describedby", `app-note\t${control.getAttribute("aria-describedby")}`);
    await list.refresh();
    const rebuilt = row(list);
    expect(control.getAttribute("aria-labelledby")).toBe(`app-title ${rebuilt.querySelector(".mtrl-list__headline")!.id}`);
    expect(control.getAttribute("aria-describedby")).toBe(`app-note ${rebuilt.querySelector(".mtrl-list__supporting")!.id}`);
  });

  test("an app id that merely starts with the list class is not the list's", async () => {
    const title = document.createElement("span"); title.id = "mtrl-list-app-title"; title.textContent = "App"; document.body.append(title);
    const note = document.createElement("p"); note.id = "mtrl-list-app-note"; note.textContent = "Note"; document.body.append(note);
    const toggle = createSwitch({});
    const list = mount([{ id: "wifi", headline: "Wi-Fi", supportingText: "Connect automatically", trailing: { type: "control", content: toggle } }]);
    const control = row(list).querySelector<HTMLInputElement>("input")!;
    const stale = control.getAttribute("aria-labelledby")!;
    control.setAttribute("aria-labelledby", "mtrl-list-app-title");
    control.setAttribute("aria-describedby", "mtrl-list-app-note");
    await list.refresh();
    expect(control.getAttribute("aria-labelledby")).toBe("mtrl-list-app-title");
    expect(control.getAttribute("aria-describedby")).toBe("mtrl-list-app-note");
    // A mixed reference keeps the app token and re-points only the list's own.
    control.setAttribute("aria-labelledby", `mtrl-list-app-title ${stale}`);
    await list.refresh();
    expect(control.getAttribute("aria-labelledby")).toBe(`mtrl-list-app-title ${row(list).querySelector(".mtrl-list__headline")!.id}`);
  });

  test("an app-only label is untouched, whitespace and U+00A0 included", async () => {
    const toggle = createSwitch({});
    const list = mount([{ id: "wifi", headline: "Wi-Fi", supportingText: "Connect automatically", trailing: { type: "control", content: toggle } }]);
    const control = row(list).querySelector<HTMLInputElement>("input")!;
    // U+00A0 is legal inside an id: one token, not a separator.
    control.setAttribute("aria-labelledby", "app\u00A0title\tother");
    control.setAttribute("aria-describedby", "app\u00A0note");
    await list.refresh();
    expect(control.getAttribute("aria-labelledby")).toBe("app\u00A0title\tother");
    expect(control.getAttribute("aria-describedby")).toBe("app\u00A0note");
  });

  test("a mixed label splits on ASCII whitespace only", async () => {
    const toggle = createSwitch({});
    const list = mount([{ id: "wifi", headline: "Wi-Fi", supportingText: "Connect automatically", trailing: { type: "control", content: toggle } }]);
    const control = row(list).querySelector<HTMLInputElement>("input")!;
    control.setAttribute("aria-labelledby", `app\u00A0title\t${control.getAttribute("aria-labelledby")}`);
    await list.refresh();
    expect(control.getAttribute("aria-labelledby")).toBe(`app\u00A0title ${row(list).querySelector(".mtrl-list__headline")!.id}`);
  });
});

describe("a segmented list's row spacing", () => {
  test("the default adds no class: every row has the 10dp space", () => {
    const list = mount([{ headline: "One" }], { variant: "segmented" });
    expect(list.element.classList.contains("mtrl-list--row-spacing-lines")).toBe(false);
  });

  test("rowSpacing lines keeps the row's earlier space", () => {
    const list = mount([{ headline: "One" }], { variant: "segmented", rowSpacing: "lines" });
    expect(list.element.classList.contains("mtrl-list--row-spacing-lines")).toBe(true);
  });

  test("an unknown row spacing is the default", () => {
    const list = mount([{ headline: "One" }], { variant: "segmented", rowSpacing: "tight" as unknown as "lines" });
    expect(list.element.classList.contains("mtrl-list--row-spacing-lines")).toBe(false);
  });
});

describe("a segmented list's row tone", () => {
  test("the default tone adds no class: the rows are surface", () => {
    const list = mount([{ headline: "One" }], { variant: "segmented" });
    expect(list.element.classList.contains("mtrl-list--tone-surface-container")).toBe(false);
  });

  test("tone surface-container keeps the earlier row colour", () => {
    const list = mount([{ headline: "One" }], { variant: "segmented", tone: "surface-container" });
    expect(list.element.classList.contains("mtrl-list--tone-surface-container")).toBe(true);
  });

  test("an unknown tone is the default", () => {
    const list = mount([{ headline: "One" }], { variant: "segmented", tone: "warm" as unknown as "surface" });
    expect(list.element.classList.contains("mtrl-list--tone-surface-container")).toBe(false);
  });
});

describe("renderListRow", () => {
  test("uses the same direct children and slot classes as a static List", () => {
    const item: ListItem = {
      overline: "Today", headline: "<b>Notes</b>", supportingText: "Shared",
      leading: { type: "icon", content: icon }, trailing: { type: "text", content: "12" },
    };
    const expected = row(mount([item], { trackSelection: false }));
    const actual = renderListRow(item);
    // Each render allocates fresh label IDs.
    const anatomy = (host: HTMLElement) => host.innerHTML.replace(/mtrl-list-\d+-/g, "mtrl-list-");
    expect(anatomy(actual)).toBe(anatomy(expected));
    expect(actual.className).toBe(expected.className);
    expect(actual.dataset.lines).toBe("3");
    expect(actual.querySelector("b")).toBeNull();
    expect(actual.querySelector(".mtrl-list__headline")!.id).not.toBe(expected.querySelector(".mtrl-list__headline")!.id);
    expect(actual.querySelector("button")).toBeNull();
  });

  test("reuses the host without taking over layout, selection semantics or the row ID", () => {
    const host = document.createElement("div");
    host.setAttribute("role", "option");
    host.setAttribute("aria-selected", "true");
    host.dataset.id = "host-key";
    host.id = "option-5";
    host.className = "pooled";
    host.style.transform = "translateY(88px)";
    expect(renderListRow({ id: 1, text: "Old", disabled: true, selected: true, lines: 2 }, host)).toBe(host);
    expect(host.classList.contains("mtrl-list__item--selected")).toBe(true);
    expect(host.classList.contains("mtrl-list__item--disabled")).toBe(true);
    expect(host.getAttribute("aria-disabled")).toBe("true");
    renderListRow({ id: 2, text: "New" }, host);
    expect(host.textContent).toBe("New");
    expect(host.dataset.lines).toBe("1");
    expect(host.className).toBe("pooled mtrl-list__item--one-line mtrl-list__item");
    expect(host.hasAttribute("aria-disabled")).toBe(false);
    expect(host.getAttribute("role")).toBe("option");
    expect(host.getAttribute("aria-selected")).toBe("true");
    expect(host.id).toBe("option-5");
    expect(host.dataset.id).toBe("host-key");
    expect(host.style.transform).toBe("translateY(88px)");
  });

  test("replaces structural rows and reconnects a reused control to its new text", () => {
    const host = document.implementation.createHTMLDocument().createElement("div");
    const control = host.ownerDocument.createElement("input");
    control.type = "checkbox";
    const trailing: ListItem["trailing"] = { type: "control", content: control };
    renderListRow({ headline: "First", supportingText: "Note", trailing }, host);
    const first = control.getAttribute("aria-labelledby");
    expect(control.getAttribute("aria-describedby")).toBe(host.querySelector(".mtrl-list__supporting")!.id);
    renderListRow({ kind: "divider", inset: true }, host);
    expect(host.className).toBe("mtrl-list__divider mtrl-list__divider--inset");
    expect(host.hasAttribute("data-lines")).toBe(false);
    expect(host.childNodes.length).toBe(0);
    renderListRow({ kind: "subheader", text: "Group" }, host);
    expect(host.className).toBe("mtrl-list__subheader");
    expect(host.textContent).toBe("Group");
    renderListRow({ headline: "Second", trailing }, host);
    expect(host.classList.contains("mtrl-list__subheader")).toBe(false);
    expect(host.querySelector("[data-list-control] > input")).toBe(control);
    expect(control.getAttribute("aria-labelledby")).not.toBe(first);
    expect(control.getAttribute("aria-labelledby")).toBe(host.querySelector(".mtrl-list__headline")!.id);
    expect(control.hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("list action rows and selection option precedence", () => {
  test("selection: action renders full-row buttons without aria-pressed or tracking and emits select repeatedly", () => {
    const list = createList({
      selection: "action",
      trackSelection: true,
      multiSelect: true,
      initialSelection: ["share"],
      items: [
        { kind: "subheader", headline: "Actions" },
        { id: "share", headline: "Share", selected: true },
        { id: "link", headline: "Get link" },
        { kind: "divider" },
        { id: "archive", headline: "Archive", disabled: true },
        { id: "delete", headline: "Delete" },
      ],
    });
    const container = document.createElement("div");
    container.append(list.element);
    document.body.append(container);

    const rows = Array.from(list.element.querySelectorAll<HTMLElement>(".mtrl-list__item"));
    expect(rows.length).toBe(4);
    for (const row of rows) {
      const btn = row.querySelector<HTMLButtonElement>(".mtrl-list__action");
      expect(btn).not.toBeNull();
      expect(btn!.type).toBe("button");
      expect(btn!.hasAttribute("aria-pressed")).toBe(false);
      expect(btn!.hasAttribute("aria-selected")).toBe(false);
      expect(row.classList.contains("mtrl-list__item--selected")).toBe(false);
    }

    // Roving tabindex: first enabled row is 0, others -1
    const [shareBtn, linkBtn, archiveBtn, deleteBtn] = rows.map(r => r.querySelector<HTMLButtonElement>(".mtrl-list__action")!);
    expect(shareBtn.tabIndex).toBe(0);
    expect(linkBtn.tabIndex).toBe(-1);
    expect(archiveBtn.tabIndex).toBe(-1);
    expect(deleteBtn.tabIndex).toBe(-1);

    // Programmatic selection is ignored
    list.selectItem("share");
    list.setSelection(["share", "link"]);
    expect(list.getSelectedItemIds()).toEqual([]);
    expect(list.getSelectedItems()).toEqual([]);

    // Repeated clicks emit select without selecting
    const fired: string[] = [];
    list.on("select", (e) => fired.push(String(e.value)));
    shareBtn.click();
    shareBtn.click();
    linkBtn.click();
    deleteBtn.click();
    expect(fired).toEqual(["share", "share", "link", "delete"]);
    expect(list.getSelectedItemIds()).toEqual([]);
    expect(rows.some(r => r.classList.contains("mtrl-list__item--selected"))).toBe(false);

    // Wrapping arrows + Home/End skip disabled rows, dividers and headers; Escape bubbles unprevented
    shareBtn.focus();
    shareBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(deleteBtn);
    expect(deleteBtn.tabIndex).toBe(0);
    expect(shareBtn.tabIndex).toBe(-1);

    deleteBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(shareBtn);

    shareBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(linkBtn);

    linkBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(deleteBtn);

    deleteBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(linkBtn);

    linkBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(shareBtn);

    shareBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(deleteBtn);

    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    deleteBtn.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(false);

    // Refresh preserves action-row semantics and no tracking
    list.refresh();
    expect(list.getSelectedItemIds()).toEqual([]);
    expect(list.element.querySelectorAll(".mtrl-list__action[aria-pressed]").length).toBe(0);

    list.destroy();
    container.remove();
  });

  test("selection option wins over trackSelection and multiSelect for none, single, and multiple", () => {
    const items = [{ id: "a", headline: "A" }, { id: "b", headline: "B" }];

    const noneList = createList({ selection: "none", trackSelection: true, multiSelect: true, items });
    expect(noneList.element.querySelectorAll(".mtrl-list__action").length).toBe(0);
    noneList.destroy();

    const singleList = createList({ selection: "single", trackSelection: false, multiSelect: true, items });
    const [a1, b1] = Array.from(singleList.element.querySelectorAll<HTMLButtonElement>(".mtrl-list__action"));
    a1.click();
    b1.click();
    expect(singleList.getSelectedItemIds()).toEqual(["b"]);
    singleList.destroy();

    const multiList = createList({ selection: "multiple", trackSelection: false, multiSelect: false, items });
    const [a2, b2] = Array.from(multiList.element.querySelectorAll<HTMLButtonElement>(".mtrl-list__action"));
    a2.click();
    b2.click();
    expect(multiList.getSelectedItemIds()).toEqual(["a", "b"]);
    multiList.destroy();
  });

  test("selection precedence respects instance selection > instance booleans > default selection > default booleans", () => {
    const items = [{ id: "a", headline: "A" }, { id: "b", headline: "B" }];
    try {
      // 4. Default booleans when no default selection and no instance options
      setComponentDefaults("list", { trackSelection: false });
      expect(resolveListSelectionMode({})).toBe("none");
      clearGlobalDefaults();
      setComponentDefaults("list", { multiSelect: true });
      expect(resolveListSelectionMode({})).toBe("multiple");

      // 3. App default selection wins over default booleans
      clearGlobalDefaults();
      setComponentDefaults("list", { selection: "action", trackSelection: true, multiSelect: true });
      expect(resolveListSelectionMode({})).toBe("action");
      const fromDefault = createList({ items });
      const [da, db] = Array.from(fromDefault.element.querySelectorAll<HTMLButtonElement>(".mtrl-list__action"));
      expect(da.hasAttribute("aria-pressed")).toBe(false);
      da.click();
      expect(fromDefault.getSelectedItemIds()).toEqual([]);
      expect(db.tabIndex).toBe(-1);
      fromDefault.destroy();

      // 2. Instance booleans win over app default selection
      expect(resolveListSelectionMode({ trackSelection: false })).toBe("none");
      expect(resolveListSelectionMode({ multiSelect: true })).toBe("multiple");
      expect(resolveListSelectionMode({ trackSelection: true, multiSelect: false })).toBe("single");
      const instBool = createList({ trackSelection: true, multiSelect: false, items });
      const [ba] = Array.from(instBool.element.querySelectorAll<HTMLButtonElement>(".mtrl-list__action"));
      expect(ba.getAttribute("aria-pressed")).toBe("false");
      ba.click();
      expect(instBool.getSelectedItemIds()).toEqual(["a"]);
      instBool.destroy();

      // 1. Instance selection wins over instance booleans and app defaults
      expect(resolveListSelectionMode({ selection: "single", trackSelection: false, multiSelect: true })).toBe("single");
      expect(resolveListSelectionMode({ selection: "none", trackSelection: true, multiSelect: true })).toBe("none");
    } finally {
      clearGlobalDefaults();
    }
  });

  test("<m-list> without selection attribute follows setComponentDefaults('list', { selection: 'action' }) and explicit attribute overrides it", () => {
    const restoreCE = installGlobals({ customElements: dom.window.customElements });
    try {
      defineList();
      setComponentDefaults("list", { selection: "action" });

      const host = document.createElement("m-list") as ListElement;
      const itemA = document.createElement("m-list-item");
      itemA.setAttribute("value", "a");
      itemA.textContent = "Alpha";
      const itemB = document.createElement("m-list-item");
      itemB.setAttribute("value", "b");
      itemB.textContent = "Beta";
      host.append(itemA, itemB);
      document.body.append(host);

      const buttons = Array.from(host.shadowRoot!.querySelectorAll<HTMLButtonElement>(".mtrl-list__action"));
      expect(buttons.length).toBe(2);
      expect(buttons[0].hasAttribute("aria-pressed")).toBe(false);
      expect(buttons[0].tabIndex).toBe(0);
      expect(buttons[1].tabIndex).toBe(-1);

      const activates: string[] = [];
      let changes = 0;
      host.addEventListener("activate", (e) => activates.push((e as CustomEvent<{ value: string }>).detail.value));
      host.addEventListener("change", () => { changes++; });
      buttons[0].click();
      expect(activates).toEqual(["a"]);
      expect(changes).toBe(0);
      expect(host.value).toBeNull();
      expect(host.values).toEqual([]);
      host.remove();

      // Explicit attribute overrides the app default
      const explicit = document.createElement("m-list") as ListElement;
      explicit.setAttribute("selection", "single");
      const itemC = document.createElement("m-list-item");
      itemC.setAttribute("value", "c");
      itemC.textContent = "Gamma";
      explicit.append(itemC);
      document.body.append(explicit);
      const btnC = explicit.shadowRoot!.querySelector<HTMLButtonElement>(".mtrl-list__action")!;
      expect(btnC.getAttribute("aria-pressed")).toBe("false");
      btnC.click();
      expect(explicit.value).toBe("c");
      explicit.remove();
    } finally {
      clearGlobalDefaults();
      restoreCE();
    }
  });

  test("without selection, explicit multiSelect: false does not override app default trackSelection: false", () => {
    const items = [{ id: "a", headline: "A" }, { id: "b", headline: "B" }];
    try {
      setComponentDefaults("list", { trackSelection: false });
      expect(resolveListSelectionMode({ multiSelect: false })).toBe("none");
      expect(resolveListSelectionMode({ multiSelect: true })).toBe("none");
      const list = createList({ multiSelect: false, items });
      expect(list.element.querySelectorAll(".mtrl-list__action").length).toBe(0);
      list.destroy();
    } finally {
      clearGlobalDefaults();
    }
  });

  test("renderItem reusing the same element across refreshes keeps exactly one list-owned action button", () => {
    const reused = new Map<string, HTMLElement>();
    const selectedIds: string[] = [];
    const list = createList({
      selection: "action",
      items: [{ id: "one", headline: "One" }, { id: "two", headline: "Two" }],
      renderItem(item) {
        const key = String(item.id);
        let el = reused.get(key);
        if (!el) {
          el = document.createElement("div");
          const label = document.createElement("span");
          label.textContent = item.headline ?? "";
          el.append(label);
          reused.set(key, el);
        }
        return el;
      },
    });
    list.on("select", (e) => selectedIds.push(e.value));
    document.body.append(list.element);

    list.refresh();
    list.refresh();

    for (const rowEl of Array.from(list.element.querySelectorAll<HTMLElement>(".mtrl-list__item"))) {
      const buttons = rowEl.querySelectorAll<HTMLButtonElement>(".mtrl-list__action");
      expect(buttons.length).toBe(1);
    }
    list.element.querySelector<HTMLButtonElement>('[data-id="one"] .mtrl-list__action')!.click();
    expect(selectedIds).toEqual(["one"]);
    list.destroy();
  });

  test("renderItem returning a button uses it as the row action with type='button' and adds no second button", () => {
    const selectedIds: string[] = [];
    const list = createList({
      selection: "action",
      items: [{ id: "edit", headline: "Edit" }],
      renderItem(item) {
        const btn = document.createElement("button");
        btn.textContent = item.headline ?? "";
        return btn;
      },
    });
    list.on("select", (e) => selectedIds.push(e.value));
    document.body.append(list.element);

    const rowEl = list.element.querySelector<HTMLElement>('[data-id="edit"]')!;
    const buttons = rowEl.querySelectorAll<HTMLButtonElement>("button");
    expect(buttons.length).toBe(1);
    expect(buttons[0].classList.contains("mtrl-list__action")).toBe(true);
    expect(buttons[0].getAttribute("type")).toBe("button");
    buttons[0].click();
    expect(selectedIds).toEqual(["edit"]);
    list.destroy();
  });

  test("whitespace-only headline falls back to item value instead of naming the action with spaces", () => {
    const list = createList({
      selection: "action",
      items: [{ id: "fallback-id", headline: "   " }],
    });
    document.body.append(list.element);
    const btn = list.element.querySelector<HTMLButtonElement>('[data-id="fallback-id"] .mtrl-list__action')!;
    expect(btn.hasAttribute("aria-labelledby")).toBe(false);
    expect(btn.getAttribute("aria-label")).toBe("fallback-id");
    list.destroy();
  });
});

describe("renderItem rows keep ownership of what the list writes", () => {
  type Surface = "factory" | "element";
  type Spec = { id: string; headline?: string; supportingText?: string; disabled?: boolean };
  const withCustomList = async (
    surface: Surface,
    specs: Spec[],
    renderItem: NonNullable<ListConfig<ListItem>["renderItem"]>,
    run: (view: { root: ParentNode; items: ListItem[]; refresh: () => Promise<unknown> }) => Promise<void>,
    container?: HTMLElement,
  ) => {
    const restoreCE = installGlobals({ customElements: dom.window.customElements });
    try {
      const parent = container ?? document.body;
      if (surface === "factory") {
        const items: ListItem[] = specs.map((spec) => ({ ...spec }));
        const list = createList({ selection: "action", items, renderItem });
        lists.push(list);
        parent.append(list.element);
        if (!parent.isConnected) document.body.append(parent);
        await run({ root: list.element, items, refresh: () => list.refresh() });
      } else {
        defineList();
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
        parent.append(host);
        if (!parent.isConnected) document.body.append(parent);
        const component = host.component!;
        const items = component.getAllItems();
        await run({ root: host.shadowRoot!, items, refresh: () => component.refresh() });
        host.remove();
      }
      if (container) container.remove();
    } finally {
      clearGlobalDefaults();
      restoreCE();
    }
  };
  const actionIn = (root: ParentNode, id: string) =>
    root.querySelector<HTMLButtonElement>(`[data-id="${id}"] .mtrl-list__action`);

  const buttonTypeScenario = async (surface: Surface) => {
    const buttons = new Map<string, HTMLButtonElement>();
    const renderItem: NonNullable<ListConfig<ListItem>["renderItem"]> = (item) => {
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
    await withCustomList(surface, [
      { id: "submit", headline: "Send" },
      { id: "reset", headline: "Clear" },
      { id: "plain", headline: "Plain" },
    ], (item, index) => {
      const rendered = renderItem(item, index);
      if (String(item.id) === "plain") rendered.setAttribute("type", "");
      return rendered;
    }, async ({ root }) => {
      for (const id of ["submit", "reset", "plain"]) {
        const button = actionIn(root, id)!;
        expect(button.type, `${surface} ${id} button type`).toBe("button");
        button.click();
      }
      expect(submits, `${surface} submits`).toBe(0);
      expect(resets, `${surface} resets`).toBe(0);
      expect(input.value, `${surface} input unchanged`).toBe("edited");
    }, form);
  };

  const fallbackLabelScenario = async (surface: Surface) => {
    const button = document.createElement("button");
    const renderItem: NonNullable<ListConfig<ListItem>["renderItem"]> = () => button;
    await withCustomList(surface, [{ id: "pay", headline: "Pay invoice" }], renderItem, async ({ root, items, refresh }) => {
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
    });
  };

  const disabledScenario = async (surface: Surface) => {
    const rows = new Map<string, HTMLElement>();
    for (const id of ["own", "caller", "static"]) {
      const rowElement = document.createElement("div");
      rowElement.textContent = id;
      rows.set(id, rowElement);
    }
    rows.get("caller")!.setAttribute("aria-disabled", "false");
    rows.get("static")!.setAttribute("aria-disabled", "true");
    const renderItem: NonNullable<ListConfig<ListItem>["renderItem"]> = (item) => rows.get(String(item.id))!;
    await withCustomList(surface, [
      { id: "own", headline: "Own", disabled: true },
      { id: "caller", headline: "Caller", disabled: true },
      { id: "static", headline: "Static" },
    ], renderItem, async ({ items, refresh }) => {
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
  };

  const refsScenario = async (surface: Surface) => {
    const button = document.createElement("button");
    button.setAttribute("aria-describedby", "app-note");
    button.setAttribute("aria-labelledby", "app-title");
    const renderItem: NonNullable<ListConfig<ListItem>["renderItem"]> = () => button;
    await withCustomList(surface, [{ id: "row", headline: "Row", supportingText: "Detail" }], renderItem, async ({ root, refresh }) => {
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
  };

  test("factory: a caller's button always becomes type=button and cannot submit or reset a form", async () => {
    await buttonTypeScenario("factory");
  });

  test("factory: the list renews and removes its own fallback label and leaves a caller label alone", async () => {
    await fallbackLabelScenario("factory");
  });

  test("factory: the list clears only the aria-disabled it set on a kept row", async () => {
    await disabledScenario("factory");
  });

  test("factory: the list takes back only its own aria-describedby and aria-labelledby tokens", async () => {
    await refsScenario("factory");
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
    mount([{ id: "a", headline: "A" }, { id: "b", headline: "B" }, { id: "c", headline: "C" }], {
      selection: "action",
      renderItem: (item) => buttons.get(String(item.id))!,
    });

  test("factory: a disabled caller button gives the action tab stop to the next usable row", async () => {
    const buttons = threeButtons();
    buttons.get("a")!.disabled = true;
    const list = mountThree(buttons);
    const a = actionIn(list.element, "a")!;
    const b = actionIn(list.element, "b")!;
    expect(a.tabIndex).toBe(-1);
    expect(b.tabIndex).toBe(0);
    expect(actionIn(list.element, "c")!.tabIndex).toBe(-1);
    a.dispatchEvent(new Event("focusin", { bubbles: true }));
    expect(a.tabIndex).toBe(-1);
    expect(b.tabIndex).toBe(0);
  });

  test("factory: arrow keys, Home and End skip rows whose caller button is disabled", async () => {
    const buttons = threeButtons();
    const list = mountThree(buttons);
    const a = actionIn(list.element, "a")!;
    const b = actionIn(list.element, "b")!;
    const c = actionIn(list.element, "c")!;
    buttons.get("c")!.disabled = true;
    await list.refresh();
    a.focus();
    a.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(b);
    b.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(a);
    buttons.get("a")!.disabled = true;
    buttons.get("b")!.disabled = true;
    buttons.get("c")!.disabled = false;
    await list.refresh();
    buttons.get("a")!.disabled = false;
    buttons.get("b")!.disabled = true;
    await list.refresh();
    a.focus();
    a.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(c);
    c.focus();
    c.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(a);
  });

  test("factory: clicking the row wrapper does not activate a row whose caller button is disabled", async () => {
    const buttons = threeButtons();
    buttons.get("a")!.disabled = true;
    const list = mountThree(buttons);
    const selected: string[] = [];
    list.on("select", (event) => selected.push(String(event.value)));
    list.element.querySelector<HTMLElement>('[data-id="a"]')!.click();
    expect(selected).toEqual([]);
  });

  test("factory: a caller-disabled action button keeps its disabled state across refresh", async () => {
    const button = document.createElement("button");
    button.textContent = "Run";
    button.disabled = true;
    const renderItem: NonNullable<ListConfig<ListItem>["renderItem"]> = () => button;
    const list = mount([{ id: "run", headline: "Run" }], { selection: "action", renderItem });
    expect(button.disabled).toBe(true);
    list.getAllItems()[0]!.disabled = true;
    await list.refresh();
    expect(button.disabled).toBe(true);
    list.getAllItems()[0]!.disabled = false;
    await list.refresh();
    expect(button.disabled).toBe(true);
  });
});
