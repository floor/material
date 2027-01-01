import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import type { NavigationBarComponent } from "../../src/components/navigation-bar/types";
import { createDeclarationClass, createElementClass, type ElementHost } from "../../src/elements/define";
import {
  navigationBarElement,
  navigationBarItemDeclaration,
  type NavigationBarElement,
} from "../../src/elements/navigation-bar";
import { callbacksFixture } from "../components/callbacks.fixture";
import { navigationDrawerElement, navigationDrawerItemDeclaration } from "../../src/elements/navigation-drawer";
import { navigationRailElement, navigationRailItemDeclaration } from "../../src/elements/navigation-rail";
import { registerStyles } from "../../src/elements/styles";

const elementSpec = navigationBarElement.spec;

type Host = ElementHost<NavigationBarComponent>;

const ITEMS =
  '<m-navigation-bar-item value="home" icon="<svg></svg>">Home</m-navigation-bar-item>' +
  '<m-navigation-bar-item value="search" icon="<svg></svg>">Search</m-navigation-bar-item>' +
  '<m-navigation-bar-item value="library" icon="<svg></svg>" href="/library">Library</m-navigation-bar-item>';

const host = (attributes: Record<string, string>, children = ITEMS): Host => {
  const element = document.createElement("m-navigation-bar");
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  element.innerHTML = children;
  return element as unknown as Host;
};

describe("navigation-bar element spec", () => {
  const mount = callbacksFixture();

  const create = (element: HTMLElement): NavigationBarComponent => {
    const config = { ...elementSpec.config(element) } as Record<string, unknown>;

    for (const [name, attribute] of Object.entries(elementSpec.attributes)) {
      if (!("config" in attribute) || !element.hasAttribute(name)) continue;
      config[attribute.config] =
        attribute.type === "boolean" ? true : element.getAttribute(name);
    }

    return mount(elementSpec.create(config));
  };

  test("reads navigation items and initial value from declared children", () => {
    const element = host({ value: "search" });
    const config = elementSpec.config(element) as {
      items: { id: string; label: string; active: boolean; href?: string }[];
    };

    expect(config.items).toMatchObject([
      { id: "home", label: "Home", active: false },
      { id: "search", label: "Search", active: true },
      { id: "library", label: "Library", active: false, href: "/library" },
    ]);

    const component = create(element);
    expect(component.getActive()).toBe("search");
    expect(component.getItems()).toHaveLength(3);
  });

  test("value attribute and property update selection without emitting change", () => {
    const element = host({ value: "home" });
    const component = create(element);
    const changes: unknown[] = [];

    const cleanup = elementSpec.setup(element, component);
    element.addEventListener("change", (event) => {
      changes.push((event as CustomEvent).detail);
    });

    const updateValue = elementSpec.attributes.value.update as (
      component: NavigationBarComponent,
      value: string | null,
    ) => void;

    updateValue(component, "search");
    expect(component.getActive()).toBe("search");

    elementSpec.properties.value.set(component, "library");
    expect(elementSpec.properties.value.get(component)).toBe("library");

    expect(changes).toEqual([]);
    if (typeof cleanup === "function") {
      cleanup();
    }
  });

  test("item activation emits change with the selected value", () => {
    const element = host({ value: "home" });
    const component = create(element);
    const changes: unknown[] = [];

    const cleanup = elementSpec.setup(element, component);

    element.addEventListener("change", (event) => {
      changes.push((event as CustomEvent).detail);
    });

    const search = component.element.querySelector<HTMLElement>(
      '[data-id="search"]',
    );

    expect(search).not.toBeNull();
    search!.click();

    expect(changes).toEqual([{ value: "search" }]);
    expect(component.getActive()).toBe("search");

    if (typeof cleanup === "function") {
      cleanup();
    }
  });

  test("hide and show emit visibility details only when visibility changes", () => {
    const component = create(host({}));
    const visibility: unknown[] = [];

    component.on("visibility", (payload) => {
      visibility.push(elementSpec.events.visibility.detail(payload));
    });

    component.hide();
    component.hide();

    expect(component.isHidden()).toBe(true);

    component.show();
    component.show();

    expect(component.isHidden()).toBe(false);
    expect(visibility).toEqual([
      { hidden: true },
      { hidden: false },
    ]);
  });

  test("aria-label is initialized, updated and restored to its default", () => {
    const element = host({ "aria-label": "Account navigation" });
    const component = create(element);

    expect(component.element.getAttribute("aria-label")).toBe(
      "Account navigation",
    );

    const updateLabel = elementSpec.attributes["aria-label"].update as (
      component: NavigationBarComponent,
      value: string | null,
    ) => void;

    updateLabel(component, "Main sections");
    expect(component.element.getAttribute("aria-label")).toBe("Main sections");

    updateLabel(component, null);
    expect(component.element.getAttribute("aria-label")).toBe(
      "Primary navigation",
    );
  });

  test("observes changed item labels, badges, disabled state and new children", () => {
    const element = host({});
    const component = create(element);

    const update = elementSpec.observeChildren as (
      host: Host,
      component: NavigationBarComponent,
    ) => boolean;

    const home = element.querySelector(
      'm-navigation-bar-item[value="home"]',
    )!;

    home.setAttribute("label", "Dashboard");
    home.setAttribute("badge", "5");
    home.setAttribute("badge-label", "Unread messages");
    home.setAttribute("disabled", "");

    update(element, component);

    expect(component.getItems()[0]).toMatchObject({
      id: "home",
      label: "Dashboard",
      badge: "5",
      badgeLabel: "Unread messages",
      disabled: true,
    });

    const settings = document.createElement("m-navigation-bar-item");
    settings.setAttribute("value", "settings");
    settings.setAttribute("icon", "<svg></svg>");
    settings.textContent = "Settings";
    element.append(settings);

    update(element, component);
    expect(component.getItems().map((item) => item.id)).toEqual([
      "home",
      "search",
      "library",
      "settings",
    ]);
  });

  test("disconnect cleanup stops forwarding item activation as change", () => {
    const element = host({});
    const component = create(element);
    const changes: unknown[] = [];

    const cleanup = elementSpec.setup(element, component);

    element.addEventListener("change", (event) => {
      changes.push((event as CustomEvent).detail);
    });

    if (typeof cleanup === "function") {
      cleanup();
    }

    component.element.querySelector<HTMLElement>(
      '[data-id="search"]',
    )!.click();

    expect(changes).toEqual([]);
    component.destroy();
  });
});

describe("mounted navigation elements", () => {
  const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    KeyboardEvent: dom.window.KeyboardEvent,
    MouseEvent: dom.window.MouseEvent,
    CustomEvent: dom.window.CustomEvent,
    MutationObserver: dom.window.MutationObserver,
    customElements: dom.window.customElements,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  };
  const previous = new Map<string, PropertyDescriptor | undefined>();

  beforeAll(() => {
    for (const [key, value] of Object.entries(globals)) {
      previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    registerStyles({ ripple: "", "navigation-rail": "", drawer: "" });
    // Each JSDOM needs constructors based on its own HTMLElement.
    const registry = dom.window.customElements;
    registry.define("m-navigation-bar-item", createDeclarationClass(navigationBarItemDeclaration.attributes));
    registry.define("m-navigation-bar", createElementClass(navigationBarElement.spec));
    registry.define("m-navigation-rail-item", createDeclarationClass(navigationRailItemDeclaration.attributes));
    registry.define("m-navigation-rail", createElementClass(navigationRailElement.spec));
    registry.define("m-navigation-drawer-item", createDeclarationClass(navigationDrawerItemDeclaration.attributes));
    registry.define("m-navigation-drawer", createElementClass(navigationDrawerElement.spec));
  });

  afterEach(async () => {
    clearGlobalDefaults();
    document.body.replaceChildren();
    await Promise.resolve();
  });

  afterAll(() => {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    dom.window.close();
  });

  const mount = (attributes: Record<string, string> = {}, children = ITEMS): NavigationBarElement => {
    const element = document.createElement("m-navigation-bar") as NavigationBarElement;
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    element.innerHTML = children;
    document.body.append(element);
    return element;
  };
  const barOf = (element: NavigationBarElement): HTMLElement =>
    element.shadowRoot!.querySelector<HTMLElement>("nav")!;
  const destination = (element: NavigationBarElement, id: string): HTMLElement =>
    barOf(element).querySelector<HTMLElement>(`[data-id="${id}"]`)!;
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  for (const ripple of [false, true]) {
    test(`no-ripple respects the ${ripple ? "library" : "app"} default across rebuilds`, () => {
      if (!ripple) {
        const setDefaults = setComponentDefaults as (name: string, config: object) => void;
        setDefaults("navigation-bar", { ripple: false });
      }
      const element = mount();
      const press = () => {
        destination(element, "home").dispatchEvent(new dom.window.MouseEvent("pointerdown", { bubbles: true }));
        return !!barOf(element).querySelector(".mtrl-navigation-bar__ripple");
      };
      const initial = press();
      element.setAttribute("no-ripple", "");
      const suppressed = press();
      element.removeAttribute("no-ripple");
      const restored = press();
      element.setAttribute("item-layout", "horizontal");
      expect([initial, suppressed, restored, press()]).toEqual([ripple, false, ripple, ripple]);
    });
  }

  test("updates value on a connected bar without replacing the inner bar or emitting change", () => {
    const element = mount({ value: "home" });
    const bar = barOf(element);
    const changes: unknown[] = [];
    element.addEventListener("change", (event) => changes.push((event as CustomEvent).detail));

    expect(element.value).toBe("home");
    expect(destination(element, "home").getAttribute("aria-current")).toBe("page");

    element.setAttribute("value", "search");
    expect(barOf(element)).toBe(bar);
    expect(element.value).toBe("search");
    expect(destination(element, "search").getAttribute("aria-current")).toBe("page");
    expect(destination(element, "home").hasAttribute("aria-current")).toBe(false);

    element.value = "library";
    expect(barOf(element)).toBe(bar);
    expect(element.value).toBe("library");
    expect(destination(element, "library").getAttribute("aria-current")).toBe("page");
    expect(changes).toEqual([]);
  });

  for (const tag of ["m-navigation-bar", "m-navigation-rail", "m-navigation-drawer"] as const) {
    const item = (id: string) => `<${tag}-item value="${id}" icon="<svg></svg>">${id.toUpperCase()}</${tag}-item>`;
    const navigation = () => {
      const element = document.createElement(tag);
      element.setAttribute("value", "a");
      element.innerHTML = item("a") + item("b");
      document.body.append(element);
      return element;
    };

    for (const source of ["component", "property"] as const) {
      test.each(["label", "addition"])(`${tag} keeps the ${source} selection after an item %s`, async change => {
        const element = navigation();
        if (source === "component") element.component!.setActive("b");
        else element.value = "b";
        expect(element.value).toBe("b");

        if (change === "label") element.firstElementChild!.setAttribute("label", "Updated");
        else element.insertAdjacentHTML("beforeend", item("c"));
        await settle();
        const labels = element.component!.getItems().map(entry => entry.label);
        expect(labels).toEqual(change === "label" ? ["Updated", "B"] : ["A", "B", "C"]);
        expect(element.value).toBe("b");
        expect(element.shadowRoot!.querySelector('[data-id="b"]')!.getAttribute("aria-current")).toBe("page");
      });
    }

    test.each(["b", "a"])(
      `${tag} keeps an explicit component selection of %s against an immediate attribute change`, id => {
        const element = navigation();
        const changes: Event[] = [];
        element.addEventListener("change", event => changes.push(event));
        const component = element.component!;
        expect(component.setActive(id)).toBe(component);
        element.setAttribute("value", id === "a" ? "b" : "a");
        expect(element.value).toBe(id);
        expect(element.dirty).toBe(true);
        expect(changes).toEqual([]);
      },
    );

    test(`${tag} stays clean after refused and repeated attribute selections`, () => {
      const element = navigation();
      const changes: Event[] = [];
      element.addEventListener("change", event => changes.push(event));
      expect(element.component!.setActive("missing")).toBe(element.component);
      expect(element.dirty).toBe(false);
      for (const id of ["b", "a", "b"]) {
        element.setAttribute("value", id);
        expect(element.value).toBe(id);
        expect(element.dirty).toBe(false);
      }
      expect(changes).toEqual([]);
    });

    test(`${tag} keeps an explicit clear without a change event`, () => {
      const element = navigation();
      const changes: Event[] = [];
      element.addEventListener("change", event => changes.push(event));
      const component = element.component!;
      if ("expandSection" in component) component.setActive("");
      else component.setActive(null);
      element.setAttribute("value", "b");
      expect(element.value).toBeNull();
      expect(element.dirty).toBe(true);
      expect(changes).toEqual([]);
    });
  }

  test("a rail header rebuild keeps the selection made through the component", async () => {
    const rail = document.createElement("m-navigation-rail");
    rail.setAttribute("value", "home");
    rail.innerHTML = ITEMS.replaceAll("navigation-bar", "navigation-rail");
    document.body.append(rail);
    const previous = rail.component!;
    previous.setActive("search");
    rail.insertAdjacentHTML("beforeend", '<button slot="header">Compose</button>');
    await settle();
    expect(rail.component).not.toBe(previous);
    expect(rail.value).toBe("search");
  });

  test("selection during the expanded attribute update leaves the rail clean", () => {
    const rail = document.createElement("m-navigation-rail");
    rail.setAttribute("value", "a");
    rail.innerHTML = '<m-navigation-rail-item value="a" icon="<svg></svg>">A</m-navigation-rail-item>' +
      '<m-navigation-rail-item value="b" icon="<svg></svg>">B</m-navigation-rail-item>' +
      '<m-navigation-rail-item value="c" icon="<svg></svg>">C</m-navigation-rail-item>';
    document.body.append(rail);
    const component = rail.component!;
    component.on("expand", () => { component.setActive("b"); });
    rail.setAttribute("expanded", "");
    expect(rail.value).toBe("b");
    expect(rail.dirty).toBe(false);
    rail.setAttribute("value", "c");
    expect(rail.value).toBe("c");
  });

  test("an old rail component cannot mark its successor after a header rebuild", async () => {
    const rail = document.createElement("m-navigation-rail");
    rail.setAttribute("value", "home");
    rail.innerHTML = ITEMS.replaceAll("navigation-bar", "navigation-rail");
    document.body.append(rail);
    const previous = rail.component!;
    const setActive = previous.setActive;
    rail.insertAdjacentHTML("beforeend", '<button slot="header">Compose</button>');
    await settle();
    expect(rail.component).not.toBe(previous);
    expect(previous.setActive).not.toBe(setActive);
    setActive("home");
    expect(rail.dirty).toBe(false);
    rail.setAttribute("value", "search");
    expect(rail.value).toBe("search");
  });

  test("a nested drawer destination selected through the component survives an item edit", async () => {
    const drawer = document.createElement("m-navigation-drawer");
    drawer.setAttribute("value", "a");
    drawer.innerHTML = '<m-navigation-drawer-item value="a">A</m-navigation-drawer-item>' +
      '<m-navigation-drawer-item value="group">Group<m-navigation-drawer-item value="b">B</m-navigation-drawer-item></m-navigation-drawer-item>';
    document.body.append(drawer);
    drawer.component!.setActive("b");
    expect(drawer.value).toBe("b");
    drawer.firstElementChild!.setAttribute("label", "Updated");
    await settle();
    expect(drawer.value).toBe("b");
    expect(drawer.shadowRoot!.querySelector('[data-id="b"]')!.getAttribute("aria-current")).toBe("page");
  });

  test("observes added and updated navigation bar item children on a connected bar", async () => {
    const element = mount({ value: "home" });
    const bar = barOf(element);
    expect([...bar.querySelectorAll<HTMLElement>("[data-id]")].map((item) => item.dataset.id)).toEqual([
      "home",
      "search",
      "library",
    ]);

    const home = element.querySelector<HTMLElement>('m-navigation-bar-item[value="home"]')!;
    home.setAttribute("label", "Dashboard");
    home.setAttribute("badge", "5");
    const settings = document.createElement("m-navigation-bar-item");
    settings.setAttribute("value", "settings");
    settings.setAttribute("icon", "<svg></svg>");
    settings.textContent = "Settings";
    element.append(settings);
    await settle();

    expect(barOf(element)).toBe(bar);
    expect([...bar.querySelectorAll<HTMLElement>("[data-id]")].map((item) => item.dataset.id)).toEqual([
      "home",
      "search",
      "library",
      "settings",
    ]);
    expect(destination(element, "home").querySelector(".mtrl-navigation-bar__label")?.textContent).toBe("Dashboard");
    expect(destination(element, "home").getAttribute("aria-label")).toBe("Dashboard, 5");
    expect(destination(element, "settings").querySelector(".mtrl-navigation-bar__label")?.textContent).toBe("Settings");
    expect(destination(element, "home").getAttribute("aria-current")).toBe("page");
  });

  test("disconnecting cleans up the bar and stops forwarding activation as change", async () => {
    const element = mount({ value: "home" });
    const bar = barOf(element);
    const changes: unknown[] = [];
    element.addEventListener("change", (event) => changes.push((event as CustomEvent).detail));

    const search = destination(element, "search");
    search.click();
    expect(changes).toEqual([{ value: "search" }]);

    element.remove();
    await settle();
    expect(element.component).toBeNull();
    expect(element.shadowRoot!.querySelector("nav")).toBeNull();
    expect(bar.isConnected).toBe(false);

    search.click();
    expect(changes).toEqual([{ value: "search" }]);
  });
});
