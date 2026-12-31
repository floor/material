// Spawned by adapter-hydration.test.ts. Install the DOM before loading the client runtimes.
import { afterAll, afterEach, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import type { TextFieldElement, TextFieldSpec } from "../../src/elements/text-field";
import { installGlobals } from "../dom-globals";

const w = new JSDOM("", { url: "http://localhost/", pretendToBeVisual: true }).window;
Object.defineProperty(w.HTMLElement.prototype, "attachInternals", {
  value: () => ({ setFormValue() {}, setValidity() {}, validity: { valid: true } }),
});
const restore = installGlobals({
  IS_REACT_ACT_ENVIRONMENT: true, window: w, document: w.document, HTMLElement: w.HTMLElement, Element: w.Element, SVGElement: w.SVGElement,
  Node: w.Node, Event: w.Event, MouseEvent: w.MouseEvent, KeyboardEvent: w.KeyboardEvent,
  FocusEvent: w.FocusEvent, CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
  customElements: w.customElements, getComputedStyle: w.getComputedStyle.bind(w),
});
let cleanup: (() => void) | undefined;
afterEach(async () => {
  cleanup?.();
  cleanup = undefined;
  mount.replaceChildren();
  await Promise.resolve();
});
afterAll(() => { w.close(); restore(); });

const { textFieldElement } = await import("../../src/elements/text-field");
const { checkboxElement } = await import("../../src/elements/checkbox");
const { selectElement, defineSelect } = await import("../../src/elements/select");
const { registerStyles } = await import("../../src/elements/styles");
registerStyles(Object.fromEntries(["ripple", "text-field", "checkbox", "select", "menu", "slider", "scroll-field"].map(k => [k, ""])));
const { configure, writeLive } = await import("../../src/elements/adapter");
const { createApp, createSSRApp, h, nextTick, ref } = await import("vue");
const { createComponent: vue, adoptTextEdit } = await import("../../src/vue/create");
const { sliderElement, defineSlider } = await import("../../src/elements/slider");
const { scrollFieldElement, defineScrollField } = await import("../../src/elements/scroll-field");
const Field = vue<TextFieldSpec, TextFieldElement>(textFieldElement.spec, textFieldElement.define, "MTextField", false, undefined, adoptTextEdit);
const { createSignal, sharedConfig } = await import("solid-js");
const { hydrate } = await import("solid-js/web");
const { createComponent: solid } = await import("../../src/solid/create");

const mount = w.document.body.appendChild(w.document.createElement("div"));
let serial = 0;
const serverHost = (name: string, attrs: string, control = "") => {
  const prefix = "hydrate" + ++serial;
  configure({ prefix });
  const tag = prefix + "-" + name;
  mount.innerHTML = `<${tag} data-mtrl-ssr data-hk="0" ${attrs}></${tag}>`;
  const host = mount.firstElementChild as HTMLElement;
  if (control) {
    // Simulate reattaching a declarative shadow root, which jsdom lacks.
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = control;
    Object.defineProperty(host, "attachShadow", {
      value: () => { root.replaceChildren(); return root; },
    });
  }
  const input = () => host.shadowRoot!.querySelector("input")!;
  return { host, prefix, input };
};

// Observe the host as well as adapter handlers, which may only attach after sync.
const watch = (host: HTMLElement) => {
  const events: Event[] = [];
  for (const type of ["input", "change"]) host.addEventListener(type, e => events.push(e));
  return events;
};

const text = (early: boolean) => {
  const field = serverHost("text-field", 'value="Ada"', '<input part="input" value="Ada" data-mtrl-text-origin="editable">');
  if (early) textFieldElement.define({ prefix: field.prefix });
  const input = field.input();
  input.value = "Ada!!";
  input.setSelectionRange(4, 4);
  input.dispatchEvent(new w.Event("input", { bubbles: true, composed: true }));
  return field;
};

test.each([false, true])("Vue adopts edited text into v-model once (defined before edit=%p)", async early => {
  const { host, input } = text(early);
  const value = ref("Ada");
  const updates: string[] = [];
  const events = watch(host);
  const app = createSSRApp({
    render: () => h(Field, {
      modelValue: value.value,
      "onUpdate:modelValue": (next: string) => { updates.push(next); value.value = next; },
      onInput: (e: Event) => events.push(e), onChange: (e: Event) => events.push(e),
    }),
  });
  app.mount(mount);
  cleanup = () => app.unmount();
  await nextTick();
  expect(mount.firstElementChild).toBe(host);
  expect([input().value, input().selectionStart, value.value, updates, events]).toEqual(["Ada!!", 4, "Ada!!", ["Ada!!"], []]);
  value.value = "Bea";
  await nextTick();
  expect(input().value).toBe("Bea");
});

test("Vue leaves default-only text uncontrolled", async () => {
  const { input } = text(false);
  const updates: string[] = [];
  const app = createSSRApp({
    render: () => h(Field, { defaultValue: "Ada", "onUpdate:modelValue": (next: string) => updates.push(next) }),
  });
  app.mount(mount);
  cleanup = () => app.unmount();
  await nextTick();
  expect([input().value, input().selectionStart, updates]).toEqual(["Ada!!", 4, []]);
});

test("Vue attribute-only cards keep defaults, slots and hydration in step with live cards", async () => {
  const { cardElement, defineCard } = await import("../../src/elements/card");
  const { createPlainComponent } = await import("../../src/vue/create");
  const { renderToString } = await import("@vue/server-renderer");
  const { setComponentDefaults, clearGlobalDefaults } = await import("../../src/core/config/global");
  configure({ prefix: "parity-card" });
  registerStyles({ card: "", ripple: "" });
  setComponentDefaults("card", { fullWidth: true });
  const exercise = async (factory: typeof vue) => {
    const Card = factory(cardElement.spec, defineCard, "MCard");
    const fullWidth = ref<boolean | undefined>(false);
    const title = ref("Before");
    const app = createSSRApp({ render: () => h(Card, { fullWidth: fullWidth.value }, {
      headline: () => title.value, default: () => h("p", "Body"),
    }) });
    const markup = await renderToString(app);
    mount.innerHTML = markup;
    const host = mount.firstElementChild as import("../../src/elements/card").CardElement;
    app.mount(mount);
    try {
      expect(mount.firstElementChild).toBe(host);
      const read = () => [host.fullWidth, host.hasAttribute("full-width"),
        host.querySelector("[slot=headline]")?.textContent, host.querySelector("p")?.textContent];
      const initial = read();
      fullWidth.value = undefined;
      title.value = "After";
      await nextTick();
      return { markup, initial, released: read() };
    } finally {
      app.unmount();
    }
  };
  try {
    const live = await exercise(vue);
    expect(live.initial).toEqual([false, false, "Before", "Body"]);
    expect(live.released).toEqual([true, false, "After", "Body"]);
    expect(await exercise(createPlainComponent)).toEqual(live);
  } finally {
    clearGlobalDefaults();
  }
});

test("Vue dialog dismissal survives a render and only the latest handler listens until unmount", async () => {
  const { dialogElement, defineDialog } = await import("../../src/elements/dialog");
  const { createPlainComponent } = await import("../../src/vue/create");
  configure({ prefix: "parity-dialog" });
  registerStyles({ dialog: "", progress: "", button: "", "icon-button": "", divider: "" });
  const exercise = async (factory: typeof vue) => {
    const Dialog = factory(dialogElement.spec, defineDialog, "MDialog");
    const open = ref(true);
    const label = ref("Before");
    const events: string[] = [];
    const app = createApp({ render: () => h(Dialog, {
      open: open.value, id: label.value,
      onClose: label.value === "Before" ? () => events.push("old") : () => events.push("new"),
    }) });
    app.mount(mount);
    const host = mount.firstElementChild as import("../../src/elements/dialog").DialogElement;
    try {
      expect(host.component!.isOpen()).toBe(true);
      label.value = "After";
      await nextTick();
      host.component!.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
      await nextTick();
      label.value = "Later";
      await nextTick();
      expect(host.component!.isOpen()).toBe(false);
      expect(host.hasAttribute("open")).toBe(false);
      open.value = false;
      await nextTick();
      open.value = true;
      await nextTick();
      expect(host.component!.isOpen()).toBe(true);
    } finally {
      app.unmount();
    }
    host.dispatchEvent(new CustomEvent("close"));
    return events;
  };
  const live = await exercise(vue);
  expect(live).toEqual(["new"]);
  expect(await exercise(createPlainComponent)).toEqual(live);
});

test("Vue toolbar keeps the overflow anchor when a handler updates the label", async () => {
  const { toolbarElement, defineToolbar } = await import("../../src/elements/toolbar");
  const { createPlainComponent } = await import("../../src/vue/create");
  configure({ prefix: "parity-toolbar" });
  registerStyles({ toolbar: "", "icon-button": "", ripple: "" });
  const exercise = async (factory: typeof vue) => {
    const Toolbar = factory(toolbarElement.spec, defineToolbar, "MToolbar");
    const label = ref("Before");
    const app = createApp({ render: () => h(Toolbar, {
      ariaLabel: label.value, onHide: () => { label.value = "After"; },
    }, { overflow: () => h("span", "More") }) });
    app.mount(mount);
    const host = mount.firstElementChild as import("../../src/elements/toolbar").ToolbarElement;
    try {
      const overflow = host.querySelector("[slot=overflow]") as HTMLElement & { anchor: HTMLElement };
      expect(overflow.anchor).toBe(host.component!.overflowButton);
      host.hide();
      await nextTick();
      return [host.component!.bar.getAttribute("aria-label"), overflow.textContent, overflow.anchor === host.component!.overflowButton];
    } finally {
      app.unmount();
    }
  };
  const live = await exercise(vue);
  expect(live).toEqual(["After", "More", true]);
  expect(await exercise(createPlainComponent)).toEqual(live);
});

test("Vue moves both slider handles above the old range", async () => {
  configure({ prefix: "range" });
  const MSlider = vue(sliderElement.spec, defineSlider, "MSlider", false, writeLive);
  const range = ref([10, 20]);
  const app = createApp({
    render: () => h(MSlider, { range: true, modelValue: range.value[0], secondValue: range.value[1] }),
  });
  app.mount(mount);
  cleanup = () => app.unmount();
  const slider = mount.firstElementChild as import("../../src/elements/slider").SliderElement;
  expect([slider.value, slider.secondValue]).toEqual([10, 20]);
  range.value = [60, 80];
  await nextTick();
  expect([slider.value, slider.secondValue]).toEqual([60, 80]);
  range.value = [10, 20];
  await nextTick();
  expect([slider.value, slider.secondValue]).toEqual([10, 20]);
});

test("Vue writes new scroll field choices before their selected value", async () => {
  configure({ prefix: "choices" });
  const MScrollField = vue(scrollFieldElement.spec, defineScrollField, "MScrollField");
  const choices = ref([1, 2]);
  const app = createApp({
    render: () => h(MScrollField, { values: choices.value, modelValue: choices.value[1] }),
  });
  app.mount(mount);
  cleanup = () => app.unmount();
  const field = mount.firstElementChild as import("../../src/elements/scroll-field").ScrollFieldElement;
  expect(field.value).toBe(2);
  choices.value = [3, 4];
  await nextTick();
  expect(field.value).toBe(4);
});

test("Vue still applies its checkbox model on mount", () => {
  const { input } = serverHost("checkbox", "", '<input part="input" type="checkbox">');
  input().click();
  expect(input().checked).toBe(true);
  const Box = vue(checkboxElement.spec, checkboxElement.define, "MCheckbox");
  const app = createSSRApp({ render: () => h(Box, { modelValue: false }) });
  app.mount(mount);
  cleanup = () => app.unmount();
  expect(input().checked).toBe(false);
});

const bind = <T>(
  host: HTMLElement, spec: Parameters<typeof solid>[0], define: Parameters<typeof solid>[1], key: string, initial: T
) => {
  // Solid's hydration bootstrap for one server-rendered host.
  sharedConfig.done = false;
  Object.assign(globalThis, { _$HY: { completed: new WeakSet(), events: [], r: {} } });
  const Field = solid(spec, define);
  const [value, set] = createSignal(initial);
  const events = watch(host);
  cleanup = hydrate(() => Field({
    get [key]() { return value(); },
    onInput: (e: Event) => events.push(e), onChange: (e: Event) => events.push(e),
  }), mount);
  expect(mount.firstElementChild).toBe(host);
  expect([value(), events]).toEqual([initial, []]);
  return set;
};

test.each([false, true])("Solid preserves the text and caret (defined before edit=%p)", early => {
  const { host, input } = text(early);
  const set = bind(host, textFieldElement.spec, textFieldElement.define, "value", "Ada");
  expect([input().value, input().selectionStart]).toEqual(["Ada!!", 4]);
  set("Bea");
  expect(input().value).toBe("Bea");
});

test.each([false, true])("Solid preserves checked state (defined before edit=%p)", early => {
  const { host, input, prefix } = serverHost("checkbox", "", '<input part="input" type="checkbox">');
  if (early) checkboxElement.define({ prefix });
  input().click();
  expect(input().checked).toBe(true);
  const set = bind(host, checkboxElement.spec, checkboxElement.define, "checked", false);
  expect(input().checked).toBe(true);
  set(true);
  set(false);
  expect(input().checked).toBe(false);
});

test("Solid preserves a choice made on an already interactive select", async () => {
  const { host, prefix, input } = serverHost("select", 'value="a"');
  host.innerHTML = `<${prefix}-select-option value="a">A</${prefix}-select-option>
    <${prefix}-select-option value="b">B</${prefix}-select-option>`;
  defineSelect({ prefix });
  input().click();
  const root = host.shadowRoot!;
  const option = await new Promise<HTMLElement>(resolve => {
    const find = () => {
      const row = [...root.querySelectorAll<HTMLElement>('[role="option"]')].find(o => o.textContent?.trim() === "B");
      if (row) { observer.disconnect(); resolve(row); }
    };
    const observer = new w.MutationObserver(find);
    observer.observe(root, { subtree: true, childList: true });
    find();
  });
  option.click();
  const select = host as HTMLElement & { value: string };
  expect(select.value).toBe("b");
  const set = bind(host, selectElement.spec, defineSelect, "value", "a");
  expect(select.value).toBe("b");
  set("b");
  set("a");
  expect(select.value).toBe("a");
});

test("Solid retains an accepted form restoration made after upgrade", () => {
  const { host, prefix, input } = serverHost("text-field", 'value="Ada"');
  textFieldElement.define({ prefix });
  (host as HTMLElement & { formStateRestoreCallback(state: string): void }).formStateRestoreCallback("Saved");
  expect(input().value).toBe("Saved");
  const set = bind(host, textFieldElement.spec, textFieldElement.define, "value", "Ada");
  expect(input().value).toBe("Saved");
  set("Bea");
  expect(input().value).toBe("Bea");
});

test("Solid still writes an initial prop if the visitor did not edit the server value", () => {
  const { host, input } = serverHost("text-field", 'value="Ada"');
  bind(host, textFieldElement.spec, textFieldElement.define, "value", "Bea");
  expect(input().value).toBe("Bea");
});

test("Solid leaves default-only text uncontrolled", () => {
  const { host, input } = text(false);
  bind(host, textFieldElement.spec, textFieldElement.define, "defaultValue", "Ada");
  expect([input().value, input().selectionStart]).toEqual(["Ada!!", 4]);
});

test("React preserves edited text on hydration and restores the controlled value on render", async () => {
  const { createElement, act, StrictMode } = await import("react");
  const { hydrateRoot } = await import("react-dom/client");
  const { createComponent } = await import("../../src/react/create");
  const { host, input } = text(false);
  const Field = createComponent<TextFieldSpec, TextFieldElement>(textFieldElement.spec, textFieldElement.define, "TextField");
  const events = watch(host);
  const render = () => createElement(StrictMode, null, createElement(Field, { value: "Ada" }));
  let root!: ReturnType<typeof hydrateRoot>;
  await act(async () => { root = hydrateRoot(mount, render()); });
  cleanup = () => { act(() => root.unmount()); };
  expect(mount.firstElementChild).toBe(host);
  expect([input().value, input().selectionStart]).toEqual(["Ada!!", 4]);
  expect(events).toEqual([]);
  await act(async () => root.render(render()));
  expect(input().value).toBe("Ada");
});
