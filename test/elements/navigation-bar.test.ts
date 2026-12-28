
import { expect, test } from "bun:test";
import type { NavigationBarComponent } from "../../src/components/navigation-bar/types";
import type { ElementHost } from "../../src/elements/define";
import { navigationBarElement } from "../../src/elements/navigation-bar";
import { callbacksFixture } from "../components/callbacks.fixture";

const mount = callbacksFixture();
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

  expect(update(element, component)).toBe(true);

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

  expect(update(element, component)).toBe(true);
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
