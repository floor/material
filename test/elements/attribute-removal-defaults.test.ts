// Removing an attribute puts the element back to what a new one gets: the
// default configured with setGlobalDefaults, not the library's own.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setGlobalDefaults } from "../../src/core/config/global";
import { buttonElement } from "../../src/elements/button";
import { bottomSheetElement } from "../../src/elements/bottom-sheet";
import { menuElement } from "../../src/elements/menu";
import { searchElement } from "../../src/elements/search";
import { sideSheetElement } from "../../src/elements/side-sheet";
import { registerStyles } from "../../src/elements/styles";
import { createElementClass } from "../../src/elements/define";
import { dialogElement } from "../../src/elements/dialog";
import { drawerElement } from "../../src/elements/drawer";
import { navigationDrawerElement } from "../../src/elements/navigation-drawer";
import { navigationRailElement } from "../../src/elements/navigation-rail";
import { progressElement } from "../../src/elements/progress";
import { sliderElement } from "../../src/elements/slider";
import { textFieldElement } from "../../src/elements/text-field";
import { topAppBarElement } from "../../src/elements/top-app-bar";
import { toolbarElement } from "../../src/elements/toolbar";
import { tooltipElement } from "../../src/elements/tooltip";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const win = dom.window as unknown as Record<string, unknown>;
const names = ["window", "document", "HTMLElement", "SVGElement", "Element", "Node", "Event", "KeyboardEvent", "MouseEvent", "CustomEvent", "MutationObserver", "getComputedStyle"];
const previous = new Map<string, PropertyDescriptor | undefined>();
const element = {
  "bottom-sheet": bottomSheetElement, menu: menuElement, search: searchElement, "side-sheet": sideSheetElement,
  button: buttonElement, dialog: dialogElement, drawer: navigationDrawerElement, progress: progressElement,
  "drawer-alias": drawerElement,
  "navigation-rail": navigationRailElement,
  slider: sliderElement, "text-field": textFieldElement, "top-app-bar": topAppBarElement, toolbar: toolbarElement,
  tooltip: tooltipElement,
};
type Name = keyof typeof element;
type Host = HTMLElement & { component: { element: HTMLElement } & Record<string, () => unknown> };

beforeAll(() => {
  const bound: Record<string, unknown> = {
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  };
  for (const name of [...names, "requestAnimationFrame", "cancelAnimationFrame"]) {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    const value = bound[name] ?? win[name];
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({ ripple: "", progress: "", button: "", "icon-button": "", divider: "", dialog: "",
    "bottom-sheet": "", "side-sheet": "", search: "", menu: "", tooltip: "" });
  for (const [name, { spec }] of Object.entries(element)) {
    dom.window.customElements.define(`removal-${name}`, createElementClass(spec as typeof buttonElement.spec));
  }
});

afterEach(async () => {
  clearGlobalDefaults();
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  for (const [name, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  dom.window.close();
});

const mount = (name: Name, attributes: Record<string, string> = {}): Host => {
  const host = dom.window.document.createElement(`removal-${name}`) as unknown as Host;
  for (const [attribute, value] of Object.entries(attributes)) host.setAttribute(attribute, value);
  if (name === "menu") host.innerHTML = "<removal-menu-item>Cut</removal-menu-item>";
  dom.window.document.body.append(host as unknown as Node);
  return host;
};

/** A new element's reading, and one's that had the attribute and lost it. */
const both = (name: Name, attribute: string, value: string, read: (host: Host) => unknown): [fresh: unknown, removed: unknown] => {
  const host = mount(name, { [attribute]: value });
  const { component } = host;
  host.removeAttribute(attribute);
  expect(host.component).toBe(component);
  return [read(mount(name)), read(host)];
};
const root = (host: Host): HTMLElement => host.component.element;

for (const enabled of [false, true]) {
  const source = enabled ? "library" : "app";
  test(`bottom sheet: no-drag-handle respects the ${source} default across rebuilds`, () => {
    if (!enabled) setGlobalDefaults({ "bottom-sheet": { dragHandle: false } } as Parameters<typeof setGlobalDefaults>[0]);
    const host = mount("bottom-sheet");
    const handle = () => !!root(host).querySelector(".mtrl-bottom-sheet__handle");
    const initial = handle();
    host.setAttribute("no-drag-handle", "");
    const suppressed = handle();
    host.removeAttribute("no-drag-handle");
    expect([initial, suppressed, handle()]).toEqual([enabled, false, enabled]);
  });

  test(`navigation rail: no-ripple respects the ${source} default across rebuilds`, () => {
    if (!enabled) setGlobalDefaults({ "navigation-rail": { ripple: false } });
    const host = mount("navigation-rail");
    const press = () => {
      root(host).querySelector(".mtrl-navigation-rail__toggle")!.dispatchEvent(
        new dom.window.MouseEvent("pointerdown", { bubbles: true }),
      );
      return !!root(host).querySelector(".mtrl-navigation-rail__ripple");
    };
    const initial = press();
    host.setAttribute("no-ripple", "");
    const suppressed = press();
    host.removeAttribute("no-ripple");
    const restored = press();
    host.setAttribute("collapsed-width", "80");
    expect([initial, suppressed, restored, press()]).toEqual([enabled, false, enabled, enabled]);
  });

  test(`navigation rail: no-toggle respects the ${source} default across rebuilds`, () => {
    if (!enabled) setGlobalDefaults({ "navigation-rail": { showToggle: false } });
    const host = mount("navigation-rail");
    const toggle = () => !!root(host).querySelector(".mtrl-navigation-rail__toggle");
    const initial = toggle();
    host.setAttribute("no-toggle", "");
    const suppressed = toggle();
    host.removeAttribute("no-toggle");
    const restored = toggle();
    host.setAttribute("collapsed-width", "80");
    expect([initial, suppressed, restored, toggle()]).toEqual([enabled, false, enabled, enabled]);
  });

  test(`floating toolbar: flat respects the ${source} default across rebuilds`, () => {
    if (!enabled) setGlobalDefaults({ toolbar: { elevated: false } } as Parameters<typeof setGlobalDefaults>[0]);
    const host = mount("toolbar", { variant: "floating" });
    const elevated = () => root(host).classList.contains("mtrl-toolbar--elevated");
    const initial = elevated();
    host.setAttribute("flat", "");
    const suppressed = elevated();
    host.removeAttribute("flat");
    const restored = elevated();
    host.setAttribute("orientation", "vertical");
    expect([initial, suppressed, restored, elevated()]).toEqual([enabled, false, enabled, enabled]);
  });
}

describe("an attribute removed at runtime", () => {
  test("button: variant", () => {
    setGlobalDefaults({ button: { variant: "outlined" } });
    const outlined = (host: Host): boolean => root(host).classList.contains("mtrl-button--outlined");
    expect(both("button", "variant", "tonal", outlined)).toEqual([true, true]);
  });

  test("text field: density", () => {
    setGlobalDefaults({ "text-field": { density: "compact" } });
    expect(both("text-field", "density", "default", host => host.component.getDensity!())).toEqual(["compact", "compact"]);
  });

  test("an on/off attribute: absent means off, also with a default of on", () => {
    const disabled = (host: Host): unknown => host.component.element.querySelector("input")!.disabled;
    setGlobalDefaults({ "text-field": { disabled: true } });
    expect(both("text-field", "disabled", "", disabled)).toEqual([true, false]);
    setGlobalDefaults({ "text-field": { disabled: false } });
    expect(both("text-field", "disabled", "", disabled)).toEqual([false, false]);
  });

  test("a rail that starts expanded by default still collapses", () => {
    setGlobalDefaults({ "navigation-rail": { expanded: true } });
    expect(both("navigation-rail", "expanded", "", host => host.component.isExpanded!())).toEqual([true, false]);
    const reflected = mount("navigation-rail", { expanded: "" });
    reflected.removeAttribute("expanded");
    expect(Reflect.get(reflected, "expanded")).toBe(false);
    expect(reflected.component.isExpanded!()).toBe(false);

    const defaulted = mount("navigation-rail");
    expect(Reflect.get(defaulted, "expanded")).toBe(true);
    defaulted.component.collapse!();
    expect(defaulted.hasAttribute("expanded")).toBe(false);
    expect(Reflect.get(defaulted, "expanded")).toBe(false);
    expect(defaulted.component.isExpanded!()).toBe(false);
  });

  test("falsy values are defaults too", () => {
    setGlobalDefaults({ slider: { max: 0, min: -10, value: -5 } });
    expect(both("slider", "max", "50", host => host.component.getMax!())).toEqual([0, 0]);
    setGlobalDefaults({ "text-field": { supportingText: "" } });
    const supporting = (host: Host): string | null => root(host).querySelector(".mtrl-text-field__helper")?.textContent ?? null;
    const [fresh, removed] = both("text-field", "supporting-text", "Help", supporting);
    expect(removed).toBe(fresh);
  });

  test("a component configured under another name than its tag", () => {
    // The app bar reads its defaults under a name the typed map does not list.
    setGlobalDefaults({ "top-app-bar": { title: "Inbox" }, drawer: { ariaLabel: "Folders" } } as Parameters<typeof setGlobalDefaults>[0]);
    expect(both("top-app-bar", "headline", "Sent", host => root(host).querySelector(".mtrl-top-app-bar__headline")!.textContent)).toEqual(["Inbox", "Inbox"]);
    expect(both("drawer", "aria-label", "Mail", host => root(host).getAttribute("aria-label"))).toEqual(["Folders", "Folders"]);
  });

  test("without a configured default, the library's own", () => {
    expect(both("button", "variant", "tonal", host => root(host).classList.contains("mtrl-button--filled"))).toEqual([true, true]);
    setGlobalDefaults({ button: { size: "l" } });
    expect(both("button", "variant", "tonal", host => root(host).classList.contains("mtrl-button--filled"))).toEqual([true, true]);
  });

  test("a default the element does not read at creation stays unread", () => {
    setGlobalDefaults({ dialog: { footerAlignment: "center" } });
    const footer = (host: Host): string => root(host).querySelector(".mtrl-dialog__footer")!.className;
    const [fresh, removed] = both("dialog", "footer-alignment", "left", footer);
    expect(removed).toBe(fresh);
  });
});

const reflectedStates = [
  {
    name: "navigation-rail",
    attributes: {},
    property: "expanded",
    on: "expand",
    off: "collapse",
    state: "isExpanded",
    reflectsBeforeEvent: true,
    defaults: { "navigation-rail": { expanded: true } },
  },
  ...(["drawer", "drawer-alias"] as const).map(name => ({
    name,
    attributes: { modal: "" },
    property: "open",
    on: "open",
    off: "close",
    state: "isOpen",
    reflectsBeforeEvent: false,
    defaults: { drawer: { open: true } },
  })),
] as const;

for (const fixture of reflectedStates) {
  test(`${fixture.name}: self-reflected state overrides a true configured default`, () => {
    // The drawer reads its defaults under a key absent from the typed map.
    setGlobalDefaults(fixture.defaults as Parameters<typeof setGlobalDefaults>[0]);
    const host = mount(fixture.name, fixture.attributes);
    const state = host.component[fixture.state]!;
    expect([host.hasAttribute(fixture.property), Reflect.get(host, fixture.property), state()]).toEqual([false, true, true]);

    const events: string[] = [];
    for (const event of [fixture.on, fixture.off]) host.addEventListener(event, e => events.push(e.type));
    host.component[fixture.off]!();
    expect([host.hasAttribute(fixture.property), Reflect.get(host, fixture.property), state(), events])
      .toEqual([false, false, false, [fixture.off]]);

    Reflect.set(host, fixture.property, undefined);
    expect([Reflect.get(host, fixture.property), state(), events]).toEqual([true, true, [fixture.off]]);
  });

  test(`${fixture.name}: self-reflection keeps HTML attributes and events without app defaults`, () => {
    const host = mount(fixture.name, fixture.attributes);
    const state = host.component[fixture.state]!;
    const events: Array<[string, boolean]> = [];
    for (const event of [fixture.on, fixture.off]) {
      host.addEventListener(event, e => events.push([e.type, host.hasAttribute(fixture.property)]));
    }
    expect([host.hasAttribute(fixture.property), Reflect.get(host, fixture.property), state()]).toEqual([false, false, false]);
    host.component[fixture.on]!();
    expect([host.hasAttribute(fixture.property), Reflect.get(host, fixture.property), state()]).toEqual([true, true, true]);
    host.component[fixture.off]!();
    expect([host.hasAttribute(fixture.property), Reflect.get(host, fixture.property), state()]).toEqual([false, false, false]);
    Reflect.set(host, fixture.property, undefined);
    expect([host.hasAttribute(fixture.property), Reflect.get(host, fixture.property), state(), events])
      .toEqual([false, false, false, [[fixture.on, fixture.reflectsBeforeEvent], [fixture.off, !fixture.reflectsBeforeEvent]]]);
  });
}

describe("opt-out attributes", () => {
  const cases = [
    ["search", "showClearButton", "no-clear-button", ".mtrl-search__clear-button"],
    ["search", "expandOnFocus", "no-expand-on-focus", "focus"],
    ["search", "collapseOnBlur", "no-collapse-on-blur", "blur"],
    ["menu", "closeOnSelect", "no-close-on-select", "select"],
    ["tooltip", "showOnHover", "no-show-on-hover", "mouseenter"],
    ["tooltip", "showOnFocus", "no-show-on-focus", "focus"],
    ["dialog", "closeOnOverlayClick", "no-close-on-scrim-click", "scrim"],
    ["dialog", "closeOnEscape", "no-close-on-escape", "escape"],
    ["bottom-sheet", "dragHandle", "no-drag-handle", ".mtrl-bottom-sheet__handle"],
    ["bottom-sheet", "closeOnScrimClick", "no-close-on-scrim-click", "scrim"],
    ["bottom-sheet", "closeOnEscape", "no-close-on-escape", "escape"],
    ["side-sheet", "closeButton", "no-close-button", ".mtrl-side-sheet__close"],
    ["side-sheet", "closeOnScrimClick", "no-close-on-scrim-click", "scrim"],
    ["side-sheet", "closeOnEscape", "no-close-on-escape", "escape"],
  ] as const;

  for (const [name, key, attribute, action] of cases) {
    test(`${name}.${key}`, async () => {
      const read = async (off = false, remove = false): Promise<boolean> => {
        dom.window.document.body.replaceChildren();
        const attrs: Record<string, string> = off ? { [attribute]: "" } : {};
        if (name.endsWith("-sheet")) attrs.modal = "";
        if (name === "tooltip") {
          const target = document.createElement("button");
          target.id = "trigger";
          document.body.append(target);
          const host = mount(name, { ...attrs, for: target.id, text: "Help", "show-delay": "0" });
          if (remove) host.removeAttribute(attribute);
          target.dispatchEvent(new Event(action));
          await new Promise(resolve => setTimeout(resolve, 0));
          return !!host.component.isVisible();
        }
        const host = mount(name, attrs);
        const root = host.shadowRoot!;
        const component = host.component;
        if (action.startsWith(".")) return !!root.querySelector(action);
        if (name === "search") await new Promise(resolve => setTimeout(resolve, 0));
        if (action === "focus") {
          root.querySelector("input")!.dispatchEvent(new Event("focus"));
          return !!component.isExpanded();
        }
        component.show();
        if (action === "blur") {
          // Let show() focus the input before taking focus away.
          const input = root.querySelector("input")!;
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          expect(root.activeElement).toBe(input);
          input.blur();
          await new Promise(resolve => setTimeout(resolve, 0));
          expect(root.activeElement).not.toBe(input);
          return !component.isExpanded();
        }
        if (action === "select") root.querySelector<HTMLElement>(".mtrl-menu__item")!.click();
        if (action === "escape") document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        if (action === "scrim") {
          const target = root.querySelector<HTMLElement>(`.mtrl-${name}__scrim`) ?? document.querySelector<HTMLElement>(".mtrl-dialog__overlay") ?? component.element;
          target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true, clientX: -1 }));
          target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, composed: true, clientX: -1 }));
          target.click();
        }
        return !component.isOpen();
      };
      if (name === "search") setGlobalDefaults({ search: { collapseDelay: 0 } } as Parameters<typeof setGlobalDefaults>[0]);
      expect(await read()).toBe(true);
      expect(await read(true)).toBe(false);
      if (name === "tooltip") expect(await read(true, true)).toBe(true);
      setGlobalDefaults({ [name]: { [key]: false, ...(name === "search" ? { collapseDelay: 0 } : {}) } });
      expect(await read()).toBe(false);
      if (name === "tooltip") expect(await read(true, true)).toBe(false);
    });
  }
});
