import { afterAll, afterEach, expect, spyOn, test } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../dom-globals";

// Install the DOM before importing the four client adapters.
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const w = dom.window;
Object.defineProperty(w.HTMLElement.prototype, "attachInternals", {
  value: () => ({ setFormValue() {}, setValidity() {}, validity: { valid: true }, states: new Set() }),
});
const restore = installGlobals({
  window: w,
  document: w.document,
  navigator: w.navigator,
  HTMLElement: w.HTMLElement,
  Element: w.Element,
  SVGElement: w.SVGElement,
  Node: w.Node,
  Event: w.Event,
  MouseEvent: w.MouseEvent,
  KeyboardEvent: w.KeyboardEvent,
  FocusEvent: w.FocusEvent,
  CustomEvent: w.CustomEvent,
  MutationObserver: w.MutationObserver,
  customElements: w.customElements,
  getComputedStyle: w.getComputedStyle.bind(w),
  HTMLInputElement: w.HTMLInputElement,
  HTMLButtonElement: w.HTMLButtonElement,
  HTMLDivElement: w.HTMLDivElement,
  HTMLDialogElement: w.HTMLDialogElement,
  DOMRect: w.DOMRect,
  DocumentFragment: w.DocumentFragment,
  DOMParser: w.DOMParser,
  requestAnimationFrame: w.requestAnimationFrame.bind(w),
  cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  IS_REACT_ACT_ENVIRONMENT: true,
});

w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
w.HTMLDialogElement.prototype.close = function () { this.open = false; };
const { setComponentDefaults, clearGlobalDefaults } = await import("../../src/core/config/global");
const { buttonElement, defineButton } = await import("../../src/elements/button");
const { sliderElement, defineSlider } = await import("../../src/elements/slider");
const { cardElement, defineCard } = await import("../../src/elements/card");
const { registerStyles } = await import("../../src/elements/styles");
const { navigationRailElement, defineNavigationRail } = await import("../../src/elements/navigation-rail");
const { navigationDrawerElement, defineNavigationDrawer } = await import("../../src/elements/navigation-drawer");
const { createComponent: react } = await import("../../src/react/create");
const { createComponent: solid } = await import("../../src/solid/create");
const { createComponent: vue } = await import("../../src/vue/create");
const { adapter } = await import("../../src/svelte/runtime");
const { describe, writeDefaults } = await import("../../src/elements/adapter");
const { Activity, createElement, act, StrictMode } = await import("react");
const { createRoot, hydrateRoot } = await import("react-dom/client");
const { createSignal, createComponent, sharedConfig } = await import("solid-js");
const { render, hydrate } = await import("solid-js/web");
const { createApp, createSSRApp, h, nextTick, ref } = await import("vue");
registerStyles({ ripple: "", progress: "", button: "", card: "", slider: "", drawer: "", "navigation-rail": "" });
afterEach(() => { w.document.body.replaceChildren(); clearGlobalDefaults(); });
afterAll(() => { restore(); w.close(); });

const mounts = [
  [buttonElement.spec, defineButton, "toggle"],
  [sliderElement.spec, defineSlider, "range"],
  [cardElement.spec, defineCard, "clickable"],
  [navigationDrawerElement.spec, defineNavigationDrawer, "open"],
] as const;

const frameworks = ["React", "Vue", "Solid", "Svelte"];
const testPath = (framework: string) => framework === "Svelte" ? "Svelte action" : framework;
const prepareSolidHydration = () => {
  sharedConfig.done = false;
  Object.assign(globalThis, { _$HY: { completed: new WeakSet(), events: [], r: {} } });
};
type Mount = (typeof mounts)[number];
const mountControl = async (framework: string, [spec, define, key]: Mount, container: HTMLElement, initial: boolean | undefined, hydrating = false) => {
  const props = (value: boolean | undefined) => value === undefined ? {} : { [key]: value };
  if (framework === "React") {
    const Component = react(spec, define, "Control");
    const draw = (value: boolean | undefined) => createElement(Component, props(value) as never);
    let root: ReturnType<typeof createRoot>;
    await act(() => {
      if (hydrating) root = hydrateRoot(container, draw(initial));
      else {
        root = createRoot(container);
        root.render(draw(initial));
      }
    });
    return {
      update: async (value: boolean | undefined) => { await act(() => root.render(draw(value))); },
      dispose: async () => { await act(() => root.unmount()); },
    };
  }
  if (framework === "Vue") {
    const Component = vue(spec, define, "Control");
    const value = ref<boolean | undefined>(initial);
    const app = (hydrating ? createSSRApp : createApp)({ render: () => h(Component, props(value.value)) });
    app.mount(container);
    await nextTick();
    return {
      update: async (next: boolean | undefined) => { value.value = next; await nextTick(); },
      dispose: () => app.unmount(),
    };
  }
  if (framework === "Solid") {
    const Component = solid(spec, define);
    const [value, update] = createSignal<boolean | undefined>(initial);
    if (hydrating) prepareSolidHydration();
    const dispose = (hydrating ? hydrate : render)(() => Component({
      get [key]() { return value(); },
    } as never), container);
    return { update, dispose };
  }
  const runtime = adapter(spec, define);
  const host = w.document.createElement(runtime.tag);
  const binding = (value: boolean | undefined) => ({ props: props(value), live: {}, set: {} });
  let previous: Record<string, unknown> = {};
  const spread = (value: boolean | undefined) => {
    const attributes = runtime.attributes(props(value), {});
    // Svelte assigns changed keys as properties and clears dropped keys with null.
    if (key in previous && !(key in attributes)) Reflect.set(host, key, null);
    else if (attributes[key] !== previous[key]) Reflect.set(host, key, attributes[key]);
    previous = attributes;
  };
  spread(initial);
  container.append(host);
  const action = runtime.action(host as HTMLElement, binding(initial));
  if (!action) throw new Error("Expected a control action");
  return {
    update: (value: boolean | undefined) => { spread(value); action.update?.(binding(value)); },
    dispose: () => action.destroy?.(),
  };
};

for (const control of mounts) {
  const [spec, define, key] = control;
  define();
  for (const configured of [undefined, true, false]) {
    for (const framework of frameworks) {
      test(`${testPath(framework)} first mount ${key} default=${configured}`, async () => {
        if (configured !== undefined) {
          (setComponentDefaults as (name: string, config: Record<string, unknown>) => void)(
            spec.configName ?? spec.name, { [key]: configured },
          );
        }
        const container = w.document.body.appendChild(w.document.createElement("div"));
        const builds = spyOn(spec, "create");
        let openEvents = 0;
        container.addEventListener("open", () => { openEvents++; }, true);
        const setup = navigationDrawerElement.spec.setup;
        const opened: boolean[] = [];
        const calls: ReturnType<typeof spyOn>[] = [];
        if (key === "open") {
          navigationDrawerElement.spec.setup = (host, component) => {
            opened.push(component.isOpen());
            calls.push(spyOn(component, "open"));
            return setup?.(host, component);
          };
        }
        let dispose: (() => void | Promise<void>) | undefined;
        try {
          ({ dispose } = await mountControl(framework, control, container, true));
          await Promise.resolve();
          const host = container.firstElementChild!;
          expect(Reflect.get(host, key)).toBe(true);
          expect({
            builds: builds.mock.calls.length, opened,
            openCalls: calls.reduce((sum, call) => sum + call.mock.calls.length, 0), openEvents,
          }).toEqual({ builds: 1, opened: key === "open" ? [true] : [], openCalls: 0, openEvents: 0 });
        } finally {
          builds.mockRestore();
          navigationDrawerElement.spec.setup = setup;
          for (const call of calls) call.mockRestore();
          await dispose?.();
        }
      });
    }
  }
}

for (const framework of frameworks) {
  for (const configured of [true, undefined]) {
    for (const next of [false, undefined]) {
      test(`${testPath(framework)} toggle true to ${next} default=${configured}`, async () => {
        if (configured) setComponentDefaults("button", { toggle: true });
        const container = w.document.body.appendChild(w.document.createElement("div"));
        const builds = spyOn(buttonElement.spec, "create");
        const { update, dispose } = await mountControl(framework, mounts[0], container, true);
        try {
          const host = container.querySelector("m-button")!;
          expect(host.hasAttribute("toggle")).toBe(true);
          expect(builds.mock.calls.length).toBe(1);
          builds.mockClear();
          await update(next);
          expect(host.hasAttribute("toggle")).toBe(false);
          expect(Reflect.get(host, "toggle")).toBe(next ?? !!configured);
          expect(host.shadowRoot!.querySelector("button")!.hasAttribute("aria-pressed")).toBe(next ?? !!configured);
          expect(builds.mock.calls.length).toBe(1);
          if (next === false) {
            builds.mockClear();
            await update(true);
            expect(host.hasAttribute("toggle")).toBe(true);
            expect(host.shadowRoot!.querySelector("button")!.hasAttribute("aria-pressed")).toBe(true);
            expect(builds.mock.calls.length).toBe(1);
          }
        } finally {
          builds.mockRestore();
          await dispose();
        }
      });
    }
  }

  for (const initial of [undefined, false]) {
    test(`${testPath(framework)} toggle ${initial} on a defined button with a true default`, async () => {
      setComponentDefaults("button", { toggle: true });
      const container = w.document.body.appendChild(w.document.createElement("div"));
      const builds = spyOn(buttonElement.spec, "create");
      const { dispose } = await mountControl(framework, mounts[0], container, initial);
      try {
        const host = container.querySelector("m-button")!;
        expect(host.hasAttribute("toggle")).toBe(false);
        expect(Reflect.get(host, "toggle")).toBe(initial ?? true);
        expect(host.shadowRoot!.querySelector("button")!.hasAttribute("aria-pressed")).toBe(initial ?? true);
        // Markup cannot express explicit false against a true default.
        expect(builds.mock.calls.length).toBe(initial === false ? 2 : 1);
      } finally {
        builds.mockRestore();
        await dispose();
      }
    });
  }

  // Svelte hydration runs through the generated component in empty-slot-label.test.ts.
  if (framework === "Svelte") continue;
  test(`${framework} hydrates a true toggle without changing the server host`, async () => {
    const container = w.document.body.appendChild(w.document.createElement("div"));
    container.innerHTML = `<m-button data-mtrl-ssr toggle${framework === "Solid" ? ' data-hk="0"' : ""}></m-button>`;
    const host = container.querySelector("m-button")!;
    const initial = host.component;
    const mutations: MutationRecord[] = [];
    const changes = new w.MutationObserver(records => { mutations.push(...records); });
    changes.observe(host, { attributes: true, attributeFilter: ["toggle"] });
    const { dispose } = await mountControl(framework, mounts[0], container, true, true);
    try {
      expect(container.firstElementChild).toBe(host);
      expect(host.component).toBe(initial);
      expect(host.hasAttribute("toggle")).toBe(true);
      expect([...mutations, ...changes.takeRecords()]).toHaveLength(0);
    } finally {
      changes.disconnect();
      await dispose();
    }
  });
}

test("Solid releases an explicit false back to the configured true default", () => {
  setComponentDefaults("button", { toggle: true });
  const Button = solid(buttonElement.spec, defineButton);
  const [toggle, setToggle] = createSignal<boolean | undefined>(false);
  const dispose = render(() => createComponent(Button as never, {
    get toggle() { return toggle(); },
  } as never), w.document.body);
  try {
    const host = w.document.querySelector("m-button")!;
    const toggles = () => host.shadowRoot!.querySelector("button")!.hasAttribute("aria-pressed");
    expect(toggles()).toBe(false);
    setToggle(undefined);
    expect(toggles()).toBe(true);
    expect(host.hasAttribute("toggle")).toBe(false);
  } finally {
    dispose();
  }
});

test("configured boolean writes treat null and omission alike and release changed values", () => {
  const described = describe(navigationRailElement.spec);
  const host = document.createElement("m-navigation-rail");
  const writes: unknown[] = [];
  Object.defineProperty(host, "expanded", { set: value => writes.push(value) });
  for (const value of [undefined, null, null, undefined, true, true, null, false, false, null, undefined, true, undefined, false, undefined]) {
    writeDefaults(host, described, { expanded: value });
  }
  expect(writes).toEqual([true, undefined, false, undefined, true, undefined, false, undefined]);
});

test("switching between null and omission preserves the user's rail state", () => {
  defineNavigationRail();
  const described = describe(navigationRailElement.spec);
  const host = w.document.body.appendChild(document.createElement("m-navigation-rail"));
  writeDefaults(host, described, {});
  host.expand();
  writeDefaults(host, described, { expanded: null });
  expect(host.component!.isExpanded()).toBe(true);
  host.collapse();
  writeDefaults(host, described, {});
  expect(host.component!.isExpanded()).toBe(false);
});

test("a true attribute already on the host needs no second build but can still be released", () => {
  const described = describe(buttonElement.spec);
  const host = document.createElement("m-button");
  host.setAttribute("toggle", "");
  w.document.body.append(host);
  const initial = host.component;
  writeDefaults(host, described, { toggle: true });
  expect(host.component).toBe(initial);
  writeDefaults(host, described, {});
  expect(host.hasAttribute("toggle")).toBe(false);
  expect(host.component).not.toBe(initial);
});

test("a true prop replaces a pre-upgrade false property even with server markup present", () => {
  const prefix = "before-boolean";
  w.document.body.innerHTML = `<${prefix}-button data-mtrl-ssr toggle></${prefix}-button>`;
  const host = w.document.body.firstElementChild as HTMLElement;
  Reflect.set(host, "toggle", false);
  writeDefaults(host, describe(buttonElement.spec), { toggle: true });
  defineButton({ prefix });
  expect(Object.hasOwn(host, "toggle")).toBe(false);
  expect(host.hasAttribute("toggle")).toBe(true);
  expect(host.shadowRoot!.querySelector("button")!.hasAttribute("aria-pressed")).toBe(true);
});

for (const [spec, define, key, layout] of [
  [navigationRailElement.spec, defineNavigationRail, "expanded", { layout: "modal" }],
  [navigationDrawerElement.spec, defineNavigationDrawer, "open", { modal: true }],
] as const) {
  for (const [label, value] of [["a false prop", false], ["a released prop", undefined], ["user dismissal", true]] as const) {
    test(`React Activity restores ${spec.name} after ${label}`, async () => {
      const container = w.document.body.appendChild(w.document.createElement("div"));
      const Component = react(spec, define, "Navigation");
      const root = createRoot(container);
      const draw = (mode: "visible" | "hidden", prop: boolean | undefined) => act(() => {
        const children = createElement(Component, { ...layout, [key]: prop } as never);
        root.render(createElement(Activity, { mode, children }));
      });
      try {
        await draw("visible", true);
        const host = container.firstElementChild as HTMLElement;
        const dialog = host.shadowRoot!.querySelector("dialog")!;
        const check = (open: boolean) => {
          expect(container.firstElementChild).toBe(host);
          expect(dialog.open).toBe(open);
          expect(host.hasAttribute(key)).toBe(open);
        };
        if (key === "open") {
          await new Promise<void>(resolve => w.requestAnimationFrame(() => resolve()));
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
        check(true);
        if (value === true) {
          dialog.dispatchEvent(new w.Event("cancel", { cancelable: true }));
        } else await draw("visible", value);
        check(false);
        await draw("hidden", value);
        expect(host.style.display).toBe("none");
        await draw("visible", true);
        expect(host.style.display).not.toBe("none");
        if (key === "open" && value !== true) await new Promise<void>(resolve => w.requestAnimationFrame(() => resolve()));
        check(value !== true);
      } finally { await act(() => root.unmount()); }
    });
  }

  for (const framework of ["React", "Solid"]) {
    test(`${framework} preserves a ${spec.name} closed before hydration until the prop changes`, async () => {
      const container = w.document.body.appendChild(w.document.createElement("div"));
      const tag = define();
      const mode = key === "expanded" ? 'layout="modal"' : "modal";
      container.innerHTML = `<${tag} data-mtrl-ssr ${framework === "Solid" ? 'data-hk="0"' : ""} ${mode} ${key} id="a"></${tag}>`;
      const host = container.firstElementChild as HTMLElement;
      const dialog = host.shadowRoot!.querySelector("dialog")!;
      await Promise.resolve();
      if (key === "open") {
        await new Promise<void>(resolve => w.requestAnimationFrame(() => resolve()));
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
      expect(dialog.open).toBe(true);
      dialog.dispatchEvent(new w.Event("cancel", { cancelable: true }));
      const check = (open: boolean) => {
        expect(container.firstElementChild).toBe(host);
        expect(dialog.open).toBe(open);
        expect(host.hasAttribute(key)).toBe(open);
      };
      check(false);
      let update: (value: boolean, id: string) => void | Promise<void>;
      let dispose: () => void | Promise<void>;
      if (framework === "React") {
        const Component = react(spec, define, "Navigation");
        const draw = (value: boolean, id: string) => createElement(StrictMode, null,
          createElement(Component, { ...layout, [key]: value, id } as never));
        let root: ReturnType<typeof hydrateRoot>;
        await act(() => { root = hydrateRoot(container, draw(true, "a")); });
        update = async (value, id) => { await act(() => root.render(draw(value, id))); };
        dispose = async () => { await act(() => root.unmount()); };
      } else {
        prepareSolidHydration();
        const Component = solid(spec, define);
        const [props, setProps] = createSignal({ value: true, id: "a" });
        dispose = hydrate(() => Component({
          ...layout, get [key]() { return props().value; }, get id() { return props().id; },
        } as never), container);
        update = (value, id) => { setProps({ value, id }); };
      }
      try {
        check(false);
        await update(true, "b");
        expect(host.id).toBe("b");
        check(false);
        await update(false, "b");
        check(false);
        await update(true, "b");
        check(true);
      } finally { await dispose(); }
    });
  }
}

for (const [rail, initial] of [[true, true], [false, true], [true, null], [true, undefined]] as const) {
  const { spec, define, key, name, layout } = rail
    ? { spec: navigationRailElement.spec, define: defineNavigationRail, key: "expanded", name: "navigation-rail", layout: { layout: "modal" } }
    : { spec: navigationDrawerElement.spec, define: defineNavigationDrawer, key: "open", name: "drawer", layout: { modal: true } };
  for (const configured of [false, true]) {
    for (const framework of ["React", "Solid", "Vue", "Svelte"]) {
      const path = framework === "Svelte" ? "Svelte action update" : framework;
      test(`${path} ${name} prop=${initial} default=${configured}`, async () => {
        if (configured) {
          if (rail) setComponentDefaults("navigation-rail", { expanded: true });
          // The drawer reads this registry key but has no ComponentConfigMap entry.
          else (setComponentDefaults as (name: string, config: Record<string, unknown>) => void)("drawer", { open: true });
        }
        const container = w.document.body.appendChild(w.document.createElement("div"));
        const props = initial === undefined ? layout : { ...layout, [key]: initial };
        let update: () => void | Promise<void>;
        let dispose: () => void | Promise<void>;
        if (framework === "React") {
          const Component = react(spec, define, "Navigation");
          const root = createRoot(container);
          const draw = (value: string) => act(() => root.render(createElement(Component, { ...props, value, id: value } as never)));
          await draw("a");
          update = async () => { await draw("b"); };
          dispose = async () => { await act(() => root.unmount()); };
        } else if (framework === "Solid") {
          const Component = solid(spec, define);
          const [value, setValue] = createSignal("a");
          dispose = render(() => createComponent(Component as never, {
            ...props, get value() { return value(); }, get id() { return value(); },
          } as never), container);
          update = () => { setValue("b"); };
        } else if (framework === "Vue") {
          const Component = vue(spec, define, "Navigation");
          const value = ref("a");
          const app = createApp({ render: () => h(Component, { ...props, value: value.value, id: value.value }) });
          app.mount(container);
          update = async () => { value.value = "b"; await nextTick(); };
          dispose = () => app.unmount();
        } else {
          const runtime = adapter(spec, define);
          const host = container.appendChild(w.document.createElement(runtime.tag));
          const binding = (value: string) => ({ props, live: { value }, set: {} });
          for (const [name, value] of Object.entries(runtime.attributes(props, {}))) {
            if (value !== undefined) host.setAttribute(name, String(value));
          }
          const action = runtime.action(host, binding("a"));
          if (!action) throw new Error("Expected a navigation action");
          update = () => action.update?.(binding("b"));
          dispose = () => action.destroy?.();
        }
        try {
          await Promise.resolve();
          const host = container.firstElementChild as HTMLElement;
          if (!rail) {
            await new Promise<void>(resolve => w.requestAnimationFrame(() => resolve()));
            // The drawer ignores cancel until the layer's opening timer has run.
            await new Promise<void>(resolve => setTimeout(resolve, 0));
          }
          const dialog = host.shadowRoot!.querySelector("dialog")!;
          const openedByUser = initial == null && !configured;
          if (openedByUser) {
            expect(dialog.open).toBe(false);
            (host as HTMLElementTagNameMap["m-navigation-rail"]).expand();
          }
          expect(dialog.open).toBe(true);
          if (!openedByUser) dialog.dispatchEvent(new w.Event("cancel", { cancelable: true }));
          expect(dialog.open).toBe(openedByUser);
          expect(host.hasAttribute(key)).toBe(openedByUser);
          await update();
          await Promise.resolve();
          if (framework !== "Svelte") expect(host.id).toBe("b");
          expect(dialog.open).toBe(openedByUser);
          expect(host.hasAttribute(key)).toBe(openedByUser);
        } finally { await dispose(); }
      });
    }
  }
}
