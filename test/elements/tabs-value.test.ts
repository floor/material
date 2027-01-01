import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createDeclarationClass, createElementClass } from "../../src/elements/define";
import { tabDeclaration, tabsElement, type TabsElement } from "../../src/elements/tabs";
import { registerStyles } from "../../src/elements/styles";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent,
  MutationObserver: dom.window.MutationObserver,
  customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  ResizeObserver: ResizeObserverStub,
};
const previous = new Map<string, PropertyDescriptor | undefined>();

const TABS_TAG = "test-tabs";
const TAB_TAG = "test-tab";

const createTabsHost = (value: string | null, values: string[] = ["a", "b", "c"]): TabsElement => {
  const host = document.createElement(TABS_TAG) as TabsElement;
  if (value !== null) host.setAttribute("value", value);
  for (const v of values) {
    const tab = document.createElement(TAB_TAG);
    tab.setAttribute("value", v);
    tab.textContent = `Tab ${v}`;
    host.append(tab);
  }
  document.body.append(host);
  return host;
};

const tablistOf = (host: TabsElement): Element => {
  const list = host.shadowRoot?.querySelector('[role="tablist"]');
  if (!list) throw new Error("Expected the tab bar");
  return list;
};
const tabsOf = (host: TabsElement): HTMLElement[] =>
  Array.from(host.shadowRoot?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
const selected = (host: TabsElement): (string | null)[] =>
  tabsOf(host).map((tab) => tab.getAttribute("aria-selected"));
const stops = (host: TabsElement): (string | null)[] =>
  tabsOf(host).map((tab) => tab.getAttribute("tabindex"));
const changesOf = (host: TabsElement): string[] => {
  const changes: string[] = [];
  host.addEventListener("change", (event) => changes.push((event as CustomEvent<{ value: string }>).detail.value));
  return changes;
};

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({ ripple: "", badge: "", progress: "", button: "", tabs: "" });
  dom.window.customElements.define(TAB_TAG, createDeclarationClass(tabDeclaration.attributes));
  dom.window.customElements.define(TABS_TAG, createElementClass(tabsElement.spec));
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete (globalThis as Record<string, unknown>)[key];
  }
  dom.window.close();
});

afterEach(() => {
  dom.window.document.body.replaceChildren();
});

describe("<m-tabs> value attribute (#2395)", () => {
  test("an initial value selects the declared tab", () => {
    const host = createTabsHost("b");
    expect(tabsOf(host).map((tab) => tab.getAttribute("data-value"))).toEqual(["a", "b", "c"]);
    expect(selected(host)).toEqual(["false", "true", "false"]);
    expect(stops(host)).toEqual(["-1", "0", "-1"]);
    expect(host.value).toBe("b");
  });

  test("changing value moves the selection in place without a change event", () => {
    const host = createTabsHost("a");
    const list = tablistOf(host);
    const tabs = tabsOf(host);
    const changes = changesOf(host);

    host.setAttribute("value", "b");
    expect(tablistOf(host)).toBe(list);
    expect(tabsOf(host)).toEqual(tabs);
    expect(selected(host)).toEqual(["false", "true", "false"]);
    expect(stops(host)).toEqual(["-1", "0", "-1"]);
    expect(host.value).toBe("b");
    expect(changes).toEqual([]);

    host.setAttribute("value", "c");
    expect(tablistOf(host)).toBe(list);
    expect(tabsOf(host)).toEqual(tabs);
    expect(selected(host)).toEqual(["false", "false", "true"]);
    expect(stops(host)).toEqual(["-1", "-1", "0"]);
    expect(host.value).toBe("c");
    expect(changes).toEqual([]);
  });

  test("a tab appended during a value-attribute slide retargets the indicator without snapping", async () => {
    const host = createTabsHost("a");
    const component = host.component!;
    const active = component.getTabs()[1]!;
    const moves: boolean[] = [];
    // JSDOM has no layout. Record the observer's motion requests and supply
    // the changed offset a fixed row gets when another tab joins it.
    component.getIndicator!().moveToTab = (tab, immediate = false) => {
      if (tab === active) moves.push(immediate);
    };
    host.setAttribute("value", "b");
    await Promise.resolve();
    expect(moves).toContain(false);
    expect(moves).not.toContain(true);
    moves.length = 0;

    Object.defineProperty(active.element, "offsetLeft", { value: 80 });
    const added = document.createElement(TAB_TAG);
    added.setAttribute("value", "d");
    added.textContent = "Tab d";
    host.append(added);
    await Promise.resolve();
    await Promise.resolve();
    expect(host.component).toBe(component);
    expect(host.value).toBe("b");
    expect(tabsOf(host)).toHaveLength(4);
    expect(moves).toContain(false);
    expect(moves).not.toContain(true);
  });

  test("removing value keeps the selection and the tab bar in place", () => {
    const host = createTabsHost("a");
    const list = tablistOf(host);
    const tabs = tabsOf(host);
    const changes = changesOf(host);

    host.setAttribute("value", "b");
    host.removeAttribute("value");
    expect(tablistOf(host)).toBe(list);
    expect(tabsOf(host)).toEqual(tabs);
    expect(selected(host)).toEqual(["false", "true", "false"]);
    expect(stops(host)).toEqual(["-1", "0", "-1"]);
    expect(host.value).toBe("b");
    expect(changes).toEqual([]);
  });

  test("click and keyboard interaction keep working while the live selection stays dirty", () => {
    const host = createTabsHost("a");
    const list = tablistOf(host);
    const tabs = tabsOf(host);
    const changes = changesOf(host);

    tabs[1]!.click();
    expect(host.value).toBe("b");
    expect(selected(host)).toEqual(["false", "true", "false"]);
    expect(stops(host)).toEqual(["-1", "0", "-1"]);
    expect(changes).toEqual(["b"]);

    tabs[1]!.focus();
    const arrow = new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    tabs[1]!.dispatchEvent(arrow);
    expect(arrow.defaultPrevented).toBe(true);
    expect(host.shadowRoot!.activeElement).toBe(tabs[2]);
    expect(host.value).toBe("b");
    expect(changes).toEqual(["b"]);

    tabs[2]!.click();
    expect(host.value).toBe("c");
    expect(selected(host)).toEqual(["false", "false", "true"]);
    expect(changes).toEqual(["b", "c"]);

    host.setAttribute("value", "a");
    expect(tablistOf(host)).toBe(list);
    expect(tabsOf(host)).toEqual(tabs);
    expect(host.value).toBe("c");
    expect(selected(host)).toEqual(["false", "false", "true"]);
    expect(changes).toEqual(["b", "c"]);
  });

  test("selects a tab appended just before its value is set", async () => {
    const host = createTabsHost("a");
    const changes = changesOf(host);
    const tab = document.createElement(TAB_TAG);
    tab.setAttribute("value", "d");
    tab.textContent = "Tab d";
    host.append(tab);

    host.setAttribute("value", "d");
    expect(host.value).toBe("d");
    expect(tabsOf(host).map((item) => item.getAttribute("data-value"))).toEqual(["a", "b", "c", "d"]);
    expect(selected(host)).toEqual(["false", "false", "false", "true"]);
    expect(stops(host)).toEqual(["-1", "-1", "-1", "0"]);
    expect(changes).toEqual([]);

    await Promise.resolve();
    expect(host.value).toBe("d");
    expect(selected(host)).toEqual(["false", "false", "false", "true"]);
    expect(changes).toEqual([]);
  });

  test("selects a tab added after the value that names it", async () => {
    const host = createTabsHost("a");
    const changes = changesOf(host);
    host.setAttribute("value", "d");
    const tab = document.createElement(TAB_TAG);
    tab.setAttribute("value", "d");
    tab.textContent = "Tab d";
    host.append(tab);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(tabsOf(host).map((item) => item.getAttribute("data-value"))).toEqual(["a", "b", "c", "d"]);
    expect(host.value).toBe("d");
    expect(selected(host)).toEqual(["false", "false", "false", "true"]);
    expect(stops(host)).toEqual(["-1", "-1", "-1", "0"]);
    expect(changes).toEqual([]);
  });

  test("keeps the user's selection when the tab named by value is added later", async () => {
    const host = createTabsHost("a");
    host.setAttribute("value", "d");
    tabsOf(host)[1]!.click();
    const changes = changesOf(host);
    const tab = document.createElement(TAB_TAG);
    tab.setAttribute("value", "d");
    tab.textContent = "Tab d";
    host.append(tab);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(tabsOf(host)).toHaveLength(4);
    expect(host.value).toBe("b");
    expect(selected(host)).toEqual(["false", "true", "false", "false"]);
    expect(changes).toEqual([]);
  });

  test.each(["one", "two"])("does not revive the default after replacing a component-selected tab in %s update(s)", async updates => {
    const host = createTabsHost("d", ["a", "b"]);
    host.component!.setActiveTab("b");
    expect(host.value).toBe("b");
    expect(selected(host)).toEqual(["false", "true"]);
    const replacement = document.createElement(TAB_TAG);
    replacement.setAttribute("value", "d");
    replacement.textContent = "Tab d";
    host.lastElementChild!.remove();
    if (updates === "two") {
      await Promise.resolve();
      expect(host.value).toBeNull();
    }
    host.append(replacement);
    await Promise.resolve();
    expect(tabsOf(host).map(tab => tab.getAttribute("data-value"))).toEqual(["a", "d"]);
    expect(host.value).toBeNull();
    expect(selected(host)).toEqual(["false", "false"]);
  });

  test.each(["a", "b", "missing"])("a component selection of %s wins over the next attribute and rebuild", value => {
    const host = createTabsHost("a");
    const changes = changesOf(host);
    const component = host.component!;
    component.getTabs()[1]!.disable();
    expect(component.setActiveTab(value)).toBe(component);
    expect(host.dirty).toBe(true);
    host.setAttribute("value", "c");
    const expected = value === "missing" ? null : value;
    expect(host.value).toBe(expected);
    host.setAttribute("scrollable", "false");
    expect(host.component).not.toBe(component);
    expect(host.value).toBe(expected);
    host.value = "c";
    expect(host.value).toBe("c");
    expect(changes).toEqual([]);
  });

  test.each(["component", "click", "property"])("reconnecting after a %s selection reads the default again", async source => {
    const host = createTabsHost("a");
    if (source === "component") host.component!.setActiveTab("b");
    else if (source === "click") tabsOf(host)[1]!.click();
    else host.value = "b";
    expect(host.value).toBe("b");
    host.remove();
    await Promise.resolve();
    expect(host.component).toBeNull();
    expect(host.value).toBeUndefined();
    document.body.append(host);
    expect(host.value).toBe("a");
    expect(selected(host)).toEqual(["true", "false", "false"]);
  });

  test("a rebuild keeps a cleared selection even with a matching default", () => {
    const host = createTabsHost("a");
    const component = host.component!;
    component.setActiveTab("missing");
    expect(host.value).toBeNull();
    host.setAttribute("scrollable", "false");
    expect(host.component).not.toBe(component);
    expect(host.value).toBeNull();
    expect(selected(host)).toEqual(["false", "false", "false"]);
  });

  test("a tab object counts as a selection and teardown restores the method", () => {
    const host = createTabsHost("a");
    const component = host.component!;
    const setActiveTab = component.setActiveTab;
    expect(component.setActiveTab(component.getTabs()[1]!)).toBe(component);
    host.setAttribute("value", "c");
    expect(host.value).toBe("b");
    host.setAttribute("scrollable", "false");
    expect(component.setActiveTab).not.toBe(setActiveTab);
  });

  test("keeps a tab selected through the component when the tab named by value is added later", async () => {
    const host = createTabsHost("a");
    host.setAttribute("value", "d");
    host.component!.setActiveTab("b");
    const tab = document.createElement(TAB_TAG);
    tab.setAttribute("value", "d");
    tab.textContent = "Tab d";
    host.append(tab);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(tabsOf(host)).toHaveLength(4);
    expect(host.value).toBe("b");
    expect(selected(host)).toEqual(["false", "true", "false", "false"]);
  });
});
