// The wrapper runs this fixture in a fresh process for React's client runtime.
import { afterAll, afterEach, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../dom-globals";

const w = new JSDOM("<!doctype html><body></body>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
}).window;
Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
const restore = installGlobals({
  IS_REACT_ACT_ENVIRONMENT: true,
  window: w,
  document: w.document,
  HTMLElement: w.HTMLElement,
  Element: w.Element,
  SVGElement: w.SVGElement,
  Node: w.Node,
  Event: w.Event,
  CustomEvent: w.CustomEvent,
  MutationObserver: w.MutationObserver,
  customElements: w.customElements,
  getComputedStyle: w.getComputedStyle.bind(w),
  requestAnimationFrame: w.requestAnimationFrame.bind(w),
  cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
});
const { setComponentDefaults, clearGlobalDefaults } = await import("../../src/core/config/global");
const { buttonElement, defineButton } = await import("../../src/elements/button");
const { checkboxElement, defineCheckbox } = await import("../../src/elements/checkbox");
const { navigationDrawerElement, defineNavigationDrawer } = await import("../../src/elements/navigation-drawer");
const { defineSlider } = await import("../../src/elements/slider");
const { scrollFieldElement, defineScrollField } = await import("../../src/elements/scroll-field");
const { registerStyles } = await import("../../src/elements/styles");
const { createComponent } = await import("../../src/react/create");
const { act, createElement } = await import("react");
const { createRoot, hydrateRoot } = await import("react-dom/client");
const { createApp, createSSRApp, h, nextTick, ref } = await import("vue");
const { createComponent: vueComponent } = await import("../../src/vue/create");
const { configure } = await import("../../src/elements/adapter");

registerStyles({ ripple: "", progress: "", button: "", checkbox: "", slider: "", drawer: "" });
defineButton();
defineCheckbox();
defineSlider();

const mount = w.document.body.appendChild(w.document.createElement("div"));
afterEach(async () => {
  mount.replaceChildren();
  await Promise.resolve();
  clearGlobalDefaults();
});
afterAll(() => { w.close(); restore(); });

const NavigationDrawer = createComponent(navigationDrawerElement.spec, defineNavigationDrawer, "NavigationDrawer");
for (const key of ["drawer", "navigation-drawer"] as const) {
  test(`${key} defaults reach the React navigation drawer`, async () => {
    setComponentDefaults(key, { headline: "Inbox" });
    const root = createRoot(mount);
    try {
      await act(async () => root.render(createElement(NavigationDrawer)));
      const host = mount.querySelector("m-navigation-drawer")!;
      expect(host.shadowRoot!.querySelector('[role="navigation"]')!.getAttribute("aria-label")).toBe("Inbox");
    } finally {
      await act(async () => root.unmount());
    }
  });
}

const cases = [
  {
    label: "button.toggle",
    create: () => document.createElement("m-button"),
    name: "button",
    define: defineButton,
    rebuildAttribute: "icon-position",
    rebuildValue: "end",
    adapter: createComponent(buttonElement.spec, defineButton, "Button"),
    vue: vueComponent(buttonElement.spec, defineButton, "Button"),
    property: "toggle",
    setDefault: () => setComponentDefaults("button", { toggle: true }),
    readBehavior: (host: HTMLElement) => host.shadowRoot!.querySelector("button")!.hasAttribute("aria-pressed"),
  },
  {
    label: "checkbox.disabled",
    create: () => document.createElement("m-checkbox"),
    name: "checkbox",
    define: defineCheckbox,
    rebuildAttribute: "label-position",
    rebuildValue: "left",
    adapter: createComponent(checkboxElement.spec, defineCheckbox, "Checkbox"),
    vue: vueComponent(checkboxElement.spec, defineCheckbox, "Checkbox"),
    property: "disabled",
    setDefault: () => setComponentDefaults("checkbox", { disabled: true }),
    readBehavior: (host: HTMLElement) => host.shadowRoot!.querySelector("input")!.disabled,
  },
] as const;

for (const fixture of cases) {
  for (const timing of ["before mount", "after mount"] as const) {
    test(`${fixture.label}: false ${timing} overrides a true component default`, () => {
      fixture.setDefault();
      const control = fixture.create();
      mount.append(control);
      expect(fixture.readBehavior(control)).toBe(true);
      expect(Reflect.get(control, fixture.property)).toBe(true);
      expect(control.hasAttribute(fixture.property)).toBe(false);

      const host = fixture.create();
      if (timing === "after mount") {
        mount.append(host);
        expect(fixture.readBehavior(host)).toBe(true);
      }
      Reflect.set(host, fixture.property, false);
      if (timing === "before mount") mount.append(host);
      expect(host.hasAttribute(fixture.property)).toBe(false);
      expect(Reflect.get(host, fixture.property)).toBe(false);
      expect(fixture.readBehavior(host)).toBe(false);
    });
  }

  test(`${fixture.label}: false through the React adapter overrides a true component default`, async () => {
    fixture.setDefault();
    const root = createRoot(mount);
    try {
      await act(() => root.render(createElement(fixture.adapter, {})));
      const control = mount.firstElementChild as HTMLElement;
      expect(fixture.readBehavior(control)).toBe(true);
      expect(control.hasAttribute(fixture.property)).toBe(false);

      await act(() => root.render(createElement(fixture.adapter, { key: "false", [fixture.property]: false })));
      const host = mount.firstElementChild as HTMLElement;
      expect(host.hasAttribute(fixture.property)).toBe(false);
      expect(Reflect.get(host, fixture.property)).toBe(false);
      expect(fixture.readBehavior(host)).toBe(false);

      await act(() => root.render(createElement(fixture.adapter, { key: "false" })));
      expect(mount.firstElementChild).toBe(host);
      expect(host.hasAttribute(fixture.property)).toBe(false);
      expect(Reflect.get(host, fixture.property)).toBe(true);
      expect(fixture.readBehavior(host)).toBe(true);
    } finally {
      await act(() => root.unmount());
    }
  });

  test(`${fixture.label}: Vue distinguishes an omitted prop from explicit false`, async () => {
    fixture.setDefault();
    const value = ref<boolean | undefined>(undefined);
    const app = createApp({ render: () => h(fixture.vue, { [fixture.property]: value.value }) });
    app.mount(mount);
    try {
      const host = mount.firstElementChild as HTMLElement;
      expect(host.hasAttribute(fixture.property)).toBe(false);
      expect(fixture.readBehavior(host)).toBe(true);

      value.value = false;
      await nextTick();
      expect(host.hasAttribute(fixture.property)).toBe(false);
      expect(Reflect.get(host, fixture.property)).toBe(false);
      expect(fixture.readBehavior(host)).toBe(false);

      value.value = undefined;
      await nextTick();
      expect(host.hasAttribute(fixture.property)).toBe(false);
      expect(Reflect.get(host, fixture.property)).toBe(true);
      expect(fixture.readBehavior(host)).toBe(true);
    } finally {
      app.unmount();
    }
  });

  test(`${fixture.label}: Vue hydration preserves omitted markup and releases explicit false`, async () => {
    fixture.setDefault();
    mount.innerHTML = `<m-${fixture.name} data-mtrl-ssr ${fixture.property}></m-${fixture.name}>`;
    const host = mount.firstElementChild as HTMLElement;
    const value = ref<boolean | undefined>(undefined);
    const app = createSSRApp({
      render: () => h(fixture.vue, value.value === undefined ? {} : { [fixture.property]: value.value }),
    });
    app.mount(mount);
    try {
      expect(mount.firstElementChild).toBe(host);
      expect(host.hasAttribute(fixture.property)).toBe(true);
      expect(fixture.readBehavior(host)).toBe(true);
      value.value = false;
      await nextTick();
      expect(host.hasAttribute(fixture.property)).toBe(false);
      expect(fixture.readBehavior(host)).toBe(false);
      value.value = undefined;
      await nextTick();
      expect(mount.firstElementChild).toBe(host);
      expect(host.hasAttribute(fixture.property)).toBe(false);
      expect(fixture.readBehavior(host)).toBe(true);
    } finally {
      app.unmount();
    }
  });

  test(`${fixture.label}: an own false property survives upgrade and rebuild`, () => {
    fixture.setDefault();
    const prefix = "before-upgrade";
    const host = document.createElement(`${prefix}-${fixture.name}`);
    Reflect.set(host, fixture.property, false);
    mount.append(host);
    fixture.define({ prefix });
    expect(Object.hasOwn(host, fixture.property)).toBe(false);
    expect(host.hasAttribute(fixture.property)).toBe(false);
    expect(fixture.readBehavior(host)).toBe(false);

    const root = host.shadowRoot!.querySelector("button,input");
    host.setAttribute(fixture.rebuildAttribute, fixture.rebuildValue);
    expect(host.shadowRoot!.querySelector("button,input") === root).toBe(false);
    expect(fixture.readBehavior(host)).toBe(false);
    Reflect.set(host, fixture.property, undefined);
    expect(Reflect.get(host, fixture.property)).toBe(true);
    expect(fixture.readBehavior(host)).toBe(true);
  });

  test(`${fixture.label}: React hydrates explicit false on the existing server host`, async () => {
    fixture.setDefault();
    const prefix = "false-hydration";
    const name = `${prefix}-${fixture.name}`;
    configure({ prefix });
    mount.innerHTML = `<${name} data-mtrl-ssr></${name}>`;
    const host = mount.firstElementChild as HTMLElement;
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(() => {
        root = hydrateRoot(mount, createElement(fixture.adapter, { [fixture.property]: false }));
      });
      expect(mount.firstElementChild).toBe(host);
      expect(host.hasAttribute(fixture.property)).toBe(false);
      expect(Reflect.get(host, fixture.property)).toBe(false);
      expect(fixture.readBehavior(host)).toBe(false);
    } finally {
      if (root) await act(() => root?.unmount());
      configure({});
    }
  });

  test(`${fixture.label}: HTML boolean removal remains off and clearing the property restores defaults`, () => {
    fixture.setDefault();
    const host = fixture.create();
    host.setAttribute(fixture.property, "false");
    mount.append(host);
    expect(fixture.readBehavior(host)).toBe(true);
    host.removeAttribute(fixture.property);
    expect(Reflect.get(host, fixture.property)).toBe(false);
    expect(fixture.readBehavior(host)).toBe(false);
    Reflect.set(host, fixture.property, undefined);
    expect(Reflect.get(host, fixture.property)).toBe(true);
    expect(fixture.readBehavior(host)).toBe(true);

    Reflect.set(host, fixture.property, true);
    Reflect.set(host, fixture.property, undefined);
    expect(host.hasAttribute(fixture.property)).toBe(false);
    expect(Reflect.get(host, fixture.property)).toBe(true);
    expect(fixture.readBehavior(host)).toBe(true);
  });
}

test.each([undefined, null])("slider show-value remains opt-in when released with %p", async released => {
  setComponentDefaults("slider", { showValue: true });
  const host = mount.appendChild(document.createElement("m-slider"));
  const check = (expected: boolean) => {
    expect(Reflect.get(host, "showValue")).toBe(expected);
    const root = host.shadowRoot!;
    const handle = root.querySelector('[role="slider"]')!;
    handle.dispatchEvent(new w.FocusEvent("focus"));
    expect(root.querySelector(".mtrl-slider__value--visible") !== null).toBe(expected);
  };
  check(false);
  Reflect.set(host, "showValue", true);
  check(true);
  // Let the indicator finish its normal linger after blur before the next focus.
  host.shadowRoot!.querySelector('[role="slider"]')!.dispatchEvent(new w.FocusEvent("blur"));
  await new Promise<void>(resolve => setTimeout(resolve, 200));
  expect(host.shadowRoot!.querySelector(".mtrl-slider__value--visible")).toBeNull();
  Reflect.set(host, "showValue", released);
  check(false);
  const original = host.component;
  host.setAttribute("range", "");
  expect(host.component).not.toBe(original);
  check(false);
});

test("form reset preserves an explicit false over a true disabled default", () => {
  setComponentDefaults("checkbox", { disabled: true });
  const host = document.createElement("m-checkbox");
  mount.append(host);
  host.disabled = false;
  expect(host.component!.input.disabled).toBe(false);
  Reflect.get(host, "formResetCallback").call(host);
  expect(host.hasAttribute("disabled")).toBe(false);
  expect(host.disabled).toBe(false);
  expect(host.component!.input.disabled).toBe(false);
});

test("Vue keeps a disabled scroll field disabled after its fieldset is enabled", () => {
  const ScrollField = vueComponent(scrollFieldElement.spec, defineScrollField, "ScrollField");
  registerStyles({ "scroll-field": "" });
  defineScrollField();
  const fieldset = mount.appendChild(document.createElement("fieldset"));
  fieldset.disabled = true;
  // JSDOM does not match :disabled on form-associated custom elements.
  const matches = w.HTMLElement.prototype.matches;
  w.HTMLElement.prototype.matches = function (selector: string) {
    return selector === ":disabled" && this.localName === "m-scroll-field"
      ? fieldset.disabled || this.hasAttribute("disabled")
      : matches.call(this, selector);
  };
  const app = createApp({ render: () => h(ScrollField, { disabled: true }) });
  try {
    app.mount(fieldset);
    const host = fieldset.querySelector("m-scroll-field")!;
    expect(host.isDisabled()).toBe(true);
    fieldset.disabled = false;
    if (!host.matches(":disabled")) Reflect.get(host, "formDisabledCallback").call(host, false);
    expect(host.isDisabled()).toBe(true);
    expect(host.hasAttribute("disabled")).toBe(true);
  } finally {
    app.unmount();
    w.HTMLElement.prototype.matches = matches;
  }
});

test("Vue keeps explicit false through form reset and a later render", async () => {
  setComponentDefaults("checkbox", { disabled: true });
  const Checkbox = vueComponent(checkboxElement.spec, defineCheckbox, "Checkbox");
  const id = ref("before");
  const app = createApp({ render: () => h(Checkbox, { disabled: false, id: id.value }) });
  app.mount(mount);
  try {
    const host = mount.querySelector("m-checkbox")!;
    expect(host.component!.input.disabled).toBe(false);
    Reflect.get(host, "formResetCallback").call(host);
    expect(host.component!.input.disabled).toBe(false);
    id.value = "after";
    await nextTick();
    expect(host.id).toBe("after");
    expect(host.component!.input.disabled).toBe(false);
  } finally {
    app.unmount();
  }
});
