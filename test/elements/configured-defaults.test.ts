import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setGlobalDefaults } from "../../src/core/config/global";
import { appBarElement, appBarSpec } from "../../src/elements/app-bar";
import { buttonElement } from "../../src/elements/button";
import { checkboxElement } from "../../src/elements/checkbox";
import { createElementClass, type ElementComponent, type ElementSpec } from "../../src/elements/define";
import { navigationDrawerElement, navigationDrawerSpec } from "../../src/elements/navigation-drawer";
import { textFieldElement } from "../../src/elements/text-field";
import { timepickerElement } from "../../src/elements/timepicker";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();
const setDefaults = setGlobalDefaults as unknown as (configs: Record<string, Record<string, unknown>>) => void;

type RecorderComponent = ElementComponent & { seen: Array<[string, unknown]> };
const recorderSpec: ElementSpec<RecorderComponent> = {
  name: "recorder",
  create: () => {
    const element = document.createElement("div");
    return {
      element,
      destroy: () => {},
      seen: [],
    };
  },
  styles: [],
  attributes: {
    flag: { type: "boolean", config: "flag", update: (c, v) => c.seen.push(["flag", v]) },
    truthy: { type: "boolean", config: "truthy", update: (c, v) => c.seen.push(["truthy", v]) },
    "flag-value": { type: "boolean-value", config: "flagValue", update: (c, v) => c.seen.push(["flagValue", v]) },
    count: { type: "number", config: "count", update: (c, v) => c.seen.push(["count", v]) },
    text: { type: "string", config: "text", update: (c, v) => c.seen.push(["text", v]) },
    tags: { type: "tokens", config: "tags", update: (c, v) => c.seen.push(["tags", v]) },
  },
};

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("test-button", createElementClass(buttonElement.spec));
  dom.window.customElements.define("test-checkbox", createElementClass(checkboxElement.spec));
  dom.window.customElements.define("test-text-field", createElementClass(textFieldElement.spec));
  dom.window.customElements.define("test-navigation-drawer", createElementClass(navigationDrawerElement.spec));
  dom.window.customElements.define("test-app-bar", createElementClass(appBarElement.spec));
  dom.window.customElements.define("test-recorder", createElementClass(recorderSpec));
});

afterEach(async () => {
  clearGlobalDefaults();
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

describe("configured defaults on attribute removal", () => {
  test("<m-button> removing variant restores the configured global default", () => {
    setDefaults({ button: { variant: "outlined" } });
    const host = document.createElement("test-button") as HTMLElement & { component: { getVariant(): string } };
    host.setAttribute("variant", "text");
    document.body.append(host);
    expect(host.component.getVariant()).toBe("text");
    host.removeAttribute("variant");
    expect(host.component.getVariant()).toBe("outlined");
  });

  test("<m-text-field> removing density restores the configured global default", () => {
    setDefaults({ "text-field": { density: "compact" } });
    const host = document.createElement("test-text-field") as HTMLElement & { component: { getDensity(): string } };
    host.setAttribute("density", "default");
    document.body.append(host);
    expect(host.component.getDensity()).toBe("default");
    host.removeAttribute("density");
    expect(host.component.getDensity()).toBe("compact");
  });

  test("falsy and typed configured look defaults are coerced by attribute type", () => {
    setDefaults({
      recorder: {
        count: 0,
        text: "",
        tags: ["a", "b"],
      },
    });
    const host = document.createElement("test-recorder") as HTMLElement & { component: RecorderComponent };
    host.setAttribute("count", "5");
    host.setAttribute("text", "explicit");
    host.setAttribute("tags", "x y");
    document.body.append(host);
    host.removeAttribute("count");
    host.removeAttribute("text");
    host.removeAttribute("tags");
    expect(host.component.seen).toEqual([
      ["count", 0],
      ["text", ""],
      ["tags", ["a", "b"]],
    ]);
  });

  test("state, property-backed, model-backed, and aria attributes never fall back to configured defaults", () => {
    const withHost = <T extends HTMLElement>(tag: string, setup: (host: T) => void, act: (host: T) => void) => {
      const host = document.createElement(tag) as T;
      setup(host);
      document.body.append(host);
      act(host);
      return host;
    };

    setDefaults({ drawer: { open: true } });
    for (const action of ["remove", "property"] as const) {
      const host = withHost<HTMLElement & { component: { isOpen(): boolean }; open: boolean }>(
        "test-navigation-drawer",
        (el) => el.setAttribute("open", ""),
        (el) => {
          expect(el.component.isOpen()).toBe(true);
          if (action === "remove") el.removeAttribute("open");
          else el.open = false;
        },
      );
      expect(host.component.isOpen(), action).toBe(false);
    }
    clearGlobalDefaults();

    setDefaults({ button: { disabled: true } });
    for (const action of ["remove", "property"] as const) {
      const host = withHost<HTMLElement & { component: { isDisabled(): boolean }; disabled: boolean }>(
        "test-button",
        (el) => el.setAttribute("disabled", ""),
        (el) => {
          expect(el.component.isDisabled()).toBe(true);
          if (action === "remove") el.removeAttribute("disabled");
          else el.disabled = false;
        },
      );
      expect(host.component.isDisabled(), action).toBe(false);
    }
    clearGlobalDefaults();

    setDefaults({ checkbox: { checked: true } });
    for (const action of ["remove", "property"] as const) {
      const host = withHost<HTMLElement & { component: { isChecked(): boolean }; checked: boolean }>(
        "test-checkbox",
        (el) => el.setAttribute("checked", ""),
        (el) => {
          expect(el.component.isChecked()).toBe(true);
          if (action === "remove") el.removeAttribute("checked");
          else el.checked = false;
        },
      );
      expect(host.component.isChecked(), action).toBe(false);
    }
    clearGlobalDefaults();

    setDefaults({ "text-field": { value: "configured", ariaLabel: "configured" } });
    const valueHost = document.createElement("test-text-field") as HTMLElement & {
      component: { input: HTMLInputElement };
    };
    valueHost.setAttribute("value", "initial");
    document.body.append(valueHost);
    expect(valueHost.component.input.defaultValue).toBe("initial");
    valueHost.removeAttribute("value");
    expect(valueHost.component.input.defaultValue).toBe("");

    const ariaHost = document.createElement("test-text-field") as HTMLElement & {
      component: { input: HTMLInputElement };
    };
    ariaHost.setAttribute("aria-label", "Explicit");
    document.body.append(ariaHost);
    expect(ariaHost.component.input.getAttribute("aria-label")).toBe("Explicit");
    ariaHost.removeAttribute("aria-label");
    expect(ariaHost.component.input.getAttribute("aria-label")).not.toBe("configured");
    clearGlobalDefaults();

    setDefaults({ recorder: { flagValue: true } });
    const recorder = document.createElement("test-recorder") as HTMLElement & { component: RecorderComponent };
    recorder.setAttribute("flag-value", "");
    document.body.append(recorder);
    recorder.removeAttribute("flag-value");
    expect(recorder.component.seen).toEqual([["flagValue", null]]);
  });

  test("numeric configured defaults keep read()'s NaN and whitespace rules", () => {
    setDefaults({ recorder: { count: "not-a-number" } });
    const host = document.createElement("test-recorder") as HTMLElement & { component: RecorderComponent };
    host.setAttribute("count", "5");
    document.body.append(host);
    host.removeAttribute("count");
    expect(host.component.seen).toEqual([["count", null]]);

    setDefaults({ recorder: { count: "  " } });
    const whitespace = document.createElement("test-recorder") as HTMLElement & { component: RecorderComponent };
    whitespace.setAttribute("count", "5");
    document.body.append(whitespace);
    whitespace.removeAttribute("count");
    expect(whitespace.component.seen).toEqual([["count", 0]]);
  });

  test("elements with a different config key read their configured component defaults", () => {
    expect(timepickerElement.spec.configName).toBe("time-picker");
    expect(navigationDrawerSpec.configName).toBe("drawer");
    expect(appBarSpec.configName).toBe("top-app-bar");

    setDefaults({ drawer: { headline: "Configured drawer" } });
    const drawer = document.createElement("test-navigation-drawer") as HTMLElement & { component: { getHeadline(): string } };
    drawer.setAttribute("headline", "Explicit drawer");
    document.body.append(drawer);
    expect(drawer.component.getHeadline()).toBe("Explicit drawer");
    drawer.removeAttribute("headline");
    expect(drawer.component.getHeadline()).toBe("Configured drawer");

    setDefaults({ "top-app-bar": { subtitle: "Configured bar" } });
    const bar = document.createElement("test-app-bar");
    bar.setAttribute("subtitle", "Explicit bar");
    document.body.append(bar);
    const subtitle = bar.shadowRoot!.querySelector('[part="subtitle"]')!;
    expect(subtitle.textContent).toBe("Explicit bar");
    bar.removeAttribute("subtitle");
    expect(subtitle.textContent).toBe("Configured bar");
  });

  test("without a configured global default, removals keep the existing built-in behavior", () => {
    const button = document.createElement("test-button") as HTMLElement & { component: { getVariant(): string } };
    button.setAttribute("variant", "text");
    document.body.append(button);
    button.removeAttribute("variant");
    expect(button.component.getVariant()).toBe("filled");

    const field = document.createElement("test-text-field") as HTMLElement & { component: { getDensity(): string } };
    field.setAttribute("density", "compact");
    document.body.append(field);
    field.removeAttribute("density");
    expect(field.component.getDensity()).toBe("default");

    const drawer = document.createElement("test-navigation-drawer") as HTMLElement & { component: { getHeadline(): string } };
    drawer.setAttribute("headline", "Explicit drawer");
    document.body.append(drawer);
    drawer.removeAttribute("headline");
    expect(drawer.component.getHeadline()).toBe("");
  });
});
