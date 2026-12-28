// Slotted automatic overflow for <m-toolbar> in JSDOM: parked attributes,
// pinned controls, name sources, slot changes and no-auto-overflow in place.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { buttonElement } from "../../src/elements/button";
import { iconButtonElement } from "../../src/elements/icon-button";
import { toolbarElement } from "../../src/elements/toolbar";
import { createElementClass, type ElementComponent, type ElementSpec } from "../../src/elements/define";
import { registerDeferredStyle, registerStyles } from "../../src/elements/styles";
import createToolbar from "../../src/components/toolbar";
import describeRow, { watch as watchSlotted } from "../../src/components/toolbar/slotted";
import type { ToolbarConfig } from "../../src/components/toolbar/types";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

class FakeResizeObserver {
  targets = new Set<Element>();
  constructor(readonly callback: ResizeObserverCallback) {
    observers.push(this);
  }
  observe(target: Element): void { this.targets.add(target); }
  unobserve(target: Element): void { this.targets.delete(target); }
  disconnect(): void { this.targets.clear(); }
}
let observers: FakeResizeObserver[] = [];
let stripWidth = 260;
const fit = (): void => {
  for (const observer of [...observers]) {
    if (observer.targets.size) observer.callback([], observer as unknown as ResizeObserver);
  }
};

const TOOLBAR = "test-slotted-toolbar";
const ICON = "test-slotted-icon-button";
const BUTTON = "test-slotted-button";
const FIELD = "test-slotted-field";
const COMPOSITE = "test-slotted-composite";

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  registerStyles({ ripple: "", "icon-button": "", button: "", progress: "", toolbar: "", menu: "" });
  registerDeferredStyle("menu", async () => {});
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined, configurable: true });
  dom.window.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function (): DOMRect {
    const width = this.classList.contains("mtrl-toolbar__strip")
      ? stripWidth
      : Number(this.getAttribute("data-w")) || 48;
    return { width, height: 48, top: 0, left: 0, right: width, bottom: 48, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  };
  const define = <C extends ElementComponent>(tag: string, spec: ElementSpec<C>) => {
    if (!dom.window.customElements.get(tag)) dom.window.customElements.define(tag, createElementClass(spec));
  };
  define(TOOLBAR, toolbarElement.spec);
  define(ICON, iconButtonElement.spec);
  define(BUTTON, buttonElement.spec);
  dom.window.customElements.define(FIELD, class extends dom.window.HTMLElement {});
  dom.window.customElements.define(COMPOSITE, class extends dom.window.HTMLElement {});
});

afterEach(async () => {
  dom.window.document.body.replaceChildren();
  observers = [];
  stripWidth = 260;
  await Promise.resolve();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

const iconButton = (label?: string, attrs: Record<string, string> = {}): HTMLElement => {
  const element = document.createElement(ICON);
  element.setAttribute("icon", '<svg><title>icon name</title></svg>');
  if (label !== undefined) element.setAttribute("aria-label", label);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
};
const button = (attrs: Record<string, string> = {}, text?: string): HTMLElement => {
  const element = document.createElement(BUTTON);
  if (text !== undefined) element.textContent = text;
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
};
const mount = (items: HTMLElement[], attrs: Record<string, string> = {}): HTMLElement => {
  const host = document.createElement(TOOLBAR);
  host.setAttribute("variant", "floating");
  host.setAttribute("placement", "bottom");
  host.setAttribute("aria-label", "Test");
  for (const [name, value] of Object.entries(attrs)) host.setAttribute(name, value);
  host.append(...items);
  document.body.append(host);
  return host;
};
const more = (host: HTMLElement): HTMLElement => host.shadowRoot!.querySelector(".mtrl-toolbar__overflow")!;

describe("slotted toolbar overflow", () => {
  test("named slotted buttons park with data-mtrl-parked and leave the page class alone", () => {
    const items = Array.from({ length: 9 }, (_, index) => {
      const item = iconButton(`Action ${index}`);
      item.className = "page-action";
      return item;
    });
    const host = mount(items);
    fit();
    expect(items.slice(0, 4).map((item) => item.hasAttribute("data-mtrl-parked"))).toEqual([false, false, false, false]);
    expect(items.slice(4).map((item) => [item.hasAttribute("data-mtrl-parked"), item.hasAttribute("inert")]))
      .toEqual(Array.from({ length: 5 }, () => [true, true]));
    expect(items.every((item) => !item.classList.contains("mtrl-toolbar__item--parked"))).toBe(true);
    expect(items.every((item) => item.className === "page-action")).toBe(true);
    expect(items.every((item) => item.hasAttribute("data-mtrl-icon-button"))).toBe(true);
    expect(more(host).classList.contains("mtrl-toolbar__item--parked")).toBe(false);
    expect(host.shadowRoot!.querySelector("slot:not([name])")).not.toBeNull();
  });

  test("markers, name sources and pinned controls", async () => {
    const icon = iconButton("Icon");
    document.body.append(icon);
    expect(icon.hasAttribute("data-mtrl-icon-button")).toBe(true);
    icon.remove();
    await Promise.resolve();
    const labelled = document.createElement("span");
    labelled.id = "toolbar-label";
    labelled.textContent = "From label";
    document.body.append(labelled);
    const named = [
      iconButton(undefined, { "aria-labelledby": "toolbar-label" }),
      iconButton("From aria-label"),
      button({ label: "From label attribute" }),
      button({}, "From visible text"),
    ];
    for (const item of named) {
      stripWidth = 40;
      const host = mount([item]);
      fit();
      expect(item.hasAttribute("data-mtrl-parked")).toBe(true);
      expect(item.hasAttribute("inert")).toBe(true);
      host.remove();
      await Promise.resolve();
    }
    const unnamedIcon = iconButton();
    const svgOnly = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
    title.textContent = "Icon only name";
    svgOnly.append(title);
    const unnamedButton = button({}, "");
    const buttonIcon = svgOnly.cloneNode(true) as SVGElement;
    buttonIcon.removeAttribute("id");
    unnamedButton.append(buttonIcon);
    const field = document.createElement(FIELD);
    field.setAttribute("data-w", "150");
    field.setAttribute("aria-label", "Field");
    const composite = document.createElement(COMPOSITE);
    composite.setAttribute("aria-label", "Composite");
    for (const item of [unnamedIcon, unnamedButton, field, composite]) {
      stripWidth = 40;
      const host = mount([item]);
      fit();
      expect(item.hasAttribute("data-mtrl-parked")).toBe(false);
      expect(item.hasAttribute("inert")).toBe(false);
      expect(more(host)).toBeNull();
      host.remove();
      await Promise.resolve();
    }
    expect(unnamedIcon.hasAttribute("data-mtrl-icon-button")).toBe(true);
    expect(unnamedButton.hasAttribute("data-mtrl-button")).toBe(true);
  });

  test("slot removal restores owned state; adding a named host parks it", () => {
    const items = Array.from({ length: 9 }, (_, index) => iconButton(`Action ${index}`));
    const host = mount(items);
    fit();
    const parked = items[8]!;
    expect(parked.hasAttribute("data-mtrl-parked")).toBe(true);
    expect(parked.hasAttribute("inert")).toBe(true);
    const slot = host.shadowRoot!.querySelector<HTMLSlotElement>("slot:not([name])")!;
    parked.remove();
    slot.dispatchEvent(new Event("slotchange", { bubbles: true }));
    fit();
    expect(parked.hasAttribute("data-mtrl-parked")).toBe(false);
    expect(parked.hasAttribute("inert")).toBe(false);
    const added = iconButton("Added");
    host.append(added);
    slot.dispatchEvent(new Event("slotchange", { bubbles: true }));
    fit();
    expect(added.hasAttribute("data-mtrl-parked")).toBe(true);
    expect(added.hasAttribute("inert")).toBe(true);
  });

  test("no-auto-overflow updates in place without recreating the component", () => {
    const items = Array.from({ length: 9 }, (_, index) => iconButton(`Action ${index}`));
    const host = mount(items);
    fit();
    expect(items.some((item) => item.hasAttribute("data-mtrl-parked"))).toBe(true);
    const component = (host as HTMLElement & { component: unknown }).component;
    host.setAttribute("no-auto-overflow", "");
    fit();
    expect(items.every((item) => !item.hasAttribute("data-mtrl-parked") && !item.hasAttribute("inert"))).toBe(true);
    expect((host as HTMLElement & { component: unknown }).component).toBe(component);
    expect(more(host).classList.contains("mtrl-toolbar__item--parked")).toBe(true);
    host.removeAttribute("no-auto-overflow");
    fit();
    expect(items.slice(4).every((item) => item.hasAttribute("data-mtrl-parked"))).toBe(true);
    expect((host as HTMLElement & { component: unknown }).component).toBe(component);
  });

  test("the manual overflow slot stays anchored and keeps slotted actions out of automatic movement", () => {
    const item = iconButton("Action");
    const menu = document.createElement("div");
    menu.setAttribute("slot", "overflow");
    stripWidth = 20;
    const host = mount([item, menu]);
    fit();
    expect(item.hasAttribute("data-mtrl-parked")).toBe(false);
    expect((menu as HTMLElement & { anchor?: HTMLElement }).anchor).toBe(more(host));
  });

  test("slotted row description resolves names in order and ignores icon text", async () => {
    const ref = document.createElement("span");
    ref.id = "leaf-label";
    ref.textContent = "From labelledby";
    document.body.append(ref);
    const byRef = iconButton(undefined, { "aria-labelledby": "leaf-label", "aria-label": "Ignored aria" });
    const byAria = button({ "aria-label": "Aria name", label: "Ignored label" }, "Ignored text");
    const byLabel = button({ label: "Label name" }, "Ignored text");
    const byText = button({}, "Visible text");
    const missingRef = button({ "aria-labelledby": "missing-label" }, "Plain text");
    const withSvg = button({}, "Save");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
    title.textContent = "Icon title";
    svg.append(title);
    withSvg.prepend(svg);
    for (const element of [byRef, byAria, byLabel, byText, missingRef, withSvg]) document.body.append(element);
    expect(describeRow(byRef)!.text).toBe("From labelledby");
    expect(describeRow(byAria)!.text).toBe("Aria name");
    expect(describeRow(byLabel)!.text).toBe("Label name");
    expect(describeRow(byText)!.text).toBe("Visible text");
    expect(describeRow(missingRef)!.text).toBe("Plain text");
    expect(describeRow(withSvg)!.text).toBe("Save");
    expect(describeRow(iconButton())).toBeUndefined();
  });

  test("slotted row description reads live toggle state, activates the original once and watches changes", async () => {
    const toggle = iconButton("Toggle", { toggle: "", selected: "" });
    document.body.append(toggle);
    let activations = 0;
    toggle.addEventListener("click", () => activations++);
    const row = describeRow(toggle)!;
    expect(row.toggle).toBe(true);
    expect(row._p).toBe(true);
    (toggle as HTMLElement & { selected: boolean }).selected = false;
    expect(describeRow(toggle)!._p).toBe(false);
    row._a();
    expect(activations).toBe(1);
    let updates = 0;
    const host = document.createElement("div") as HTMLElement & {
      component?: { bar?: HTMLElement; resources?: { destroyed: boolean; add(cleanup: () => void): void } };
    };
    const child = document.createElement("span");
    child.textContent = "one";
    host.append(child);
    document.body.append(host);
    const bar = { _u: () => updates++ } as unknown as HTMLElement & { _u?: () => void; _w?: boolean };
    host.component = { bar, resources: { destroyed: false, add() {} } };
    watchSlotted(host, bar);
    expect(updates).toBe(1);
    updates = 0;
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    child.setAttribute("label", "Two");
    await tick();
    expect(updates).toBe(1);
    child.setAttribute("icon", "<svg></svg>");
    await tick();
    expect(updates).toBe(2);
    child.setAttribute("aria-label", "Renamed");
    await tick();
    expect(updates).toBe(3);
    child.textContent = "changed";
    await tick();
    expect(updates).toBe(4);
  });

  test("private factory item callback feeds live rows and one action", () => {
    const menu = {
      element: document.createElement("div"),
      items: [] as unknown[],
      open: false,
      listeners: new Map<string, () => void>(),
      setItems(items: unknown[]) { this.items = items; },
      getItems() { return this.items; },
      isOpen() { return this.open; },
      on(name: string, callback: () => void) { this.listeners.set(name, callback); },
      close() { this.open = false; },
      destroy() {},
    };
    const host = document.createElement("div");
    host.setAttribute("data-w", "48");
    let pressed = false;
    let refresh: (() => void) | undefined;
    let clicks = 0;
    const toolbar = createToolbar({
      variant: "floating",
      placement: "bottom",
      items: [host],
      prepareMenu: () => true,
      overflow: () => menu,
      _i: (_element: HTMLElement, update: () => void) => {
        refresh = update;
        return {
          text: "Live action",
          icon: '<svg data-icon="live"></svg>',
          toggle: true,
          _p: pressed,
          _a: () => { clicks++; },
        };
      },
    } as ToolbarConfig);
    document.body.append(toolbar.element);
    stripWidth = 40;
    fit();
    expect(host.classList.contains("mtrl-toolbar__item--parked")).toBe(true);
    type Row = { text: string; role: string; checked: boolean; disabled: boolean; icon: string; action: () => void };
    const row = () => (menu.items as Row[])[0]!;
    expect(row()).toMatchObject({ text: "Live action", role: "menuitemcheckbox", checked: false, disabled: false, icon: '<svg data-icon="live"></svg>' });
    pressed = true;
    host.setAttribute("aria-disabled", "true");
    refresh?.();
    expect(row()).toMatchObject({ checked: true, disabled: true });
    host.removeAttribute("aria-disabled");
    refresh?.();
    row().action();
    expect(clicks).toBe(1);
    toolbar.destroy();
  });

  test("removing a parked factory item while the menu is open updates rows before the next fit", async () => {
    const menu = {
      element: document.createElement("div"),
      items: [] as unknown[],
      open: true,
      listeners: new Map<string, () => void>(),
      setItems(items: unknown[]) { this.items = items; },
      getItems() { return this.items; },
      isOpen() { return this.open; },
      on(name: string, callback: () => void) { this.listeners.set(name, callback); },
      close() { this.open = false; },
      destroy() {},
    };
    const toolbar = createToolbar({
      variant: "floating",
      placement: "bottom",
      items: Array.from({ length: 7 }, (_, index) => ({ icon: '<svg data-icon="a"></svg>', ariaLabel: `Item ${index}` })),
      prepareMenu: () => true,
      overflow: () => menu,
    });
    document.body.append(toolbar.element);
    fit();
    type Row = { text: string; checked: boolean; disabled: boolean };
    const rows = () => (menu.items as Row[]).map((row) => row.text);
    const parked = toolbar.getItems().filter((item) => item.classList.contains("mtrl-toolbar__item--parked"));
    expect(parked.length).toBeGreaterThan(1);
    expect(rows()).toEqual(parked.map((item) => item.getAttribute("aria-label")));
    const [removed, surviving] = [parked[0]!, parked[1]!];
    toolbar.remove(removed);
    surviving.setAttribute("aria-pressed", "true");
    surviving.setAttribute("aria-disabled", "true");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rows()).toEqual(["Item 5", "Item 6"]);
    expect((menu.items as Row[])[0]).toMatchObject({ checked: true, disabled: true });
    expect(() => fit()).not.toThrow();
    expect(rows()).toEqual(["Item 5", "Item 6"]);
    expect((menu.items as Row[])[0]).toMatchObject({ checked: true, disabled: true });
    toolbar.destroy();
  });

  test("a parked item losing its name skips its row and refits; a name gained parks it again", () => {
    const menu = {
      element: document.createElement("div"),
      items: [] as unknown[],
      open: true,
      listeners: new Map<string, () => void>(),
      setItems(items: unknown[]) { this.items = items; },
      getItems() { return this.items; },
      isOpen() { return this.open; },
      on(name: string, callback: () => void) { this.listeners.set(name, callback); },
      close() { this.open = false; },
      destroy() {},
    };
    let named = true;
    let refresh: (() => void) | undefined;
    const host = document.createElement("div");
    host.setAttribute("data-w", "48");
    const toolbar = createToolbar({
      variant: "floating",
      placement: "bottom",
      items: [host],
      prepareMenu: () => true,
      overflow: () => menu,
      _i: (_element: HTMLElement, update: () => void) => {
        refresh = update;
        return named ? { text: "Live action", icon: '<svg data-icon="live"></svg>' } : undefined;
      },
    } as ToolbarConfig);
    document.body.append(toolbar.element);
    stripWidth = 40;
    fit();
    expect(host.classList.contains("mtrl-toolbar__item--parked")).toBe(true);
    expect((menu.items as { text: string }[]).map((row) => row.text)).toEqual(["Live action"]);
    named = false;
    expect(() => refresh?.()).not.toThrow();
    expect(host.classList.contains("mtrl-toolbar__item--parked")).toBe(false);
    expect(menu.items).toEqual([]);
    named = true;
    expect(() => refresh?.()).not.toThrow();
    expect(host.classList.contains("mtrl-toolbar__item--parked")).toBe(true);
    expect((menu.items as { text: string }[]).map((row) => row.text)).toEqual(["Live action"]);
    toolbar.destroy();
  });

  test("slotted watch returns a cleanup that stops updates and ignores a nested toolbar", async () => {
    const host = document.createElement("div");
    const nested = document.createElement("m-toolbar");
    const nestedRoot = nested.attachShadow({ mode: "open" });
    nestedRoot.innerHTML = '<div role="toolbar"></div>';
    const nestedChild = document.createElement("span");
    nestedChild.setAttribute("label", "one");
    nested.append(nestedChild);
    const direct = document.createElement("span");
    direct.setAttribute("label", "one");
    host.append(nested, direct);
    document.body.append(host);
    let updates = 0;
    const bar = { _u: () => { updates++; } } as unknown as HTMLElement & { _u?: () => void; _w?: boolean };
    (host as HTMLElement & {
      component?: { bar?: HTMLElement; resources?: { destroyed: boolean; add(cleanup: () => void): void } };
    }).component = { bar, resources: { destroyed: false, add() {} } };
    const stop = watchSlotted(host, bar);
    expect(typeof stop).toBe("function");
    expect(updates).toBe(1);
    updates = 0;
    expect(typeof watchSlotted(host, bar)).toBe("function");
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    nestedChild.setAttribute("label", "two");
    await tick();
    nestedChild.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    expect(updates).toBe(0);
    direct.setAttribute("label", "two");
    await tick();
    expect(updates).toBe(1);
    stop();
    direct.setAttribute("label", "three");
    await tick();
    direct.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    expect(updates).toBe(1);
  });

  test("slotted watch registers its cleanup with toolbar resources and skips a destroyed toolbar", () => {
    const cleanups: (() => void)[] = [];
    const host = document.createElement("div") as HTMLElement & {
      component?: { bar?: HTMLElement; resources?: { destroyed: boolean; add(cleanup: () => void): void } };
    };
    let updates = 0;
    const bar = { _u: () => { updates++; } } as unknown as HTMLElement & { _u?: () => void; _w?: boolean };
    host.component = { bar, resources: { destroyed: false, add: (cleanup: () => void) => { cleanups.push(cleanup); } } };
    const stop = watchSlotted(host, bar);
    expect(cleanups).toHaveLength(1);
    expect(updates).toBe(1);
    stop();
    cleanups[0]!();
    expect(updates).toBe(1);
    const destroyedHost = document.createElement("div") as HTMLElement & {
      component?: { bar?: HTMLElement; resources?: { destroyed: boolean; add(cleanup: () => void): void } };
    };
    destroyedHost.component = {
      bar: document.createElement("div"),
      resources: { destroyed: true, add: (cleanup: () => void) => { cleanups.push(cleanup); } },
    };
    const skipped = watchSlotted(destroyedHost, { _u: () => { updates++; } } as unknown as HTMLElement & { _u?: () => void; _w?: boolean });
    expect(typeof skipped).toBe("function");
    expect(updates).toBe(1);
    expect(cleanups).toHaveLength(1);
  });

  test("pointerdown on More inside a shadow root does not cancel a pending load", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let loads = 0;
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    document.body.append(host);
    const toolbar = createToolbar({
      variant: "floating",
      placement: "bottom",
      items: Array.from({ length: 9 }, (_, index) => ({ icon: '<svg data-icon="a"></svg>', ariaLabel: `Item ${index}` })),
      prepareMenu: () => { loads++; return pending; },
    } as ToolbarConfig);
    shadow.append(toolbar.element);
    stripWidth = 220;
    fit();
    const more = toolbar.overflowButton!;
    expect(more).not.toBeNull();
    more.click();
    more.dispatchEvent(new dom.window.MouseEvent("pointerdown", { bubbles: true, composed: true }));
    more.click();
    expect(loads).toBe(1);
    release();
    await new Promise((resolve) => setTimeout(resolve, 80));
    toolbar.destroy();
  });

  test("parking restores the tabindex an item had before it was parked on remove and on destroy", () => {
    const toolbar = createToolbar({ variant: "floating", placement: "bottom", items: [], prepareMenu: () => true } as ToolbarConfig);
    document.body.append(toolbar.element);
    stripWidth = 40;
    fit();
    const item = toolbar.add({ icon: '<svg data-icon="a"></svg>', ariaLabel: "A" });
    expect(item.tabIndex).toBe(0);
    fit();
    expect(item.classList.contains("mtrl-toolbar__item--parked")).toBe(true);
    expect(item.getAttribute("tabindex")).toBe("-1");
    toolbar.remove(item);
    expect(item.getAttribute("tabindex")).toBe("0");
    const second = createToolbar({ variant: "floating", placement: "bottom", items: [], prepareMenu: () => true } as ToolbarConfig);
    document.body.append(second.element);
    fit();
    const other = second.add({ icon: '<svg data-icon="a"></svg>', ariaLabel: "B" });
    expect(other.tabIndex).toBe(0);
    fit();
    expect(other.getAttribute("tabindex")).toBe("-1");
    second.destroy();
    expect(other.getAttribute("tabindex")).toBe("0");
  });
  test("slotted watch installs nothing when the toolbar was removed before the leaf arrived", async () => {
    const host = document.createElement("div") as HTMLElement & {
      component?: { bar?: HTMLElement; resources?: { destroyed: boolean; add(cleanup: () => void): void } } | null;
    };
    host.component = null;
    const child = document.createElement("span");
    child.setAttribute("label", "one");
    host.append(child);
    document.body.append(host);
    let updates = 0;
    const bar = { _u: () => { updates++; } } as unknown as HTMLElement & { _u?: () => void; _w?: boolean };
    const stop = watchSlotted(host, bar);
    expect(typeof stop).toBe("function");
    expect(bar._w).toBeUndefined();
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    child.setAttribute("label", "two");
    await tick();
    child.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    expect(updates).toBe(0);
    stop();
  });

  test("slotted watch installs nothing on a stale bar after the toolbar was rebuilt before the leaf arrived", async () => {
    const host = document.createElement("div") as HTMLElement & {
      component?: { bar?: HTMLElement; resources?: { destroyed: boolean; add(cleanup: () => void): void } } | null;
    };
    const cleanups: (() => void)[] = [];
    host.component = {
      bar: document.createElement("div"),
      resources: { destroyed: false, add: (cleanup: () => void) => { cleanups.push(cleanup); } },
    };
    const child = document.createElement("span");
    child.setAttribute("label", "one");
    host.append(child);
    document.body.append(host);
    let updates = 0;
    const bar = { _u: () => { updates++; } } as unknown as HTMLElement & { _u?: () => void; _w?: boolean };
    const stop = watchSlotted(host, bar);
    expect(typeof stop).toBe("function");
    expect(bar._w).toBeUndefined();
    expect(cleanups).toHaveLength(0);
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    child.setAttribute("label", "two");
    await tick();
    child.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    expect(updates).toBe(0);
    stop();
  });
});
