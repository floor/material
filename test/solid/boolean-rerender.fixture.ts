import { afterAll, afterEach, expect, test } from "bun:test";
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
const { registerStyles } = await import("../../src/elements/styles");
const { navigationRailElement, defineNavigationRail } = await import("../../src/elements/navigation-rail");
const { navigationDrawerElement, defineNavigationDrawer } = await import("../../src/elements/navigation-drawer");
const { createComponent: react } = await import("../../src/react/create");
const { createComponent: solid } = await import("../../src/solid/create");
const { createComponent: vue } = await import("../../src/vue/create");
const { adapter } = await import("../../src/svelte/runtime");
const { describe, writeDefaults } = await import("../../src/elements/adapter");
const { createElement, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { createSignal, createComponent } = await import("solid-js");
const { render } = await import("solid-js/web");
const { createApp, h, nextTick, ref } = await import("vue");
registerStyles({ ripple: "", progress: "", button: "", drawer: "", "navigation-rail": "" });
afterEach(() => { w.document.body.replaceChildren(); clearGlobalDefaults(); });
afterAll(() => { restore(); w.close(); });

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

test("configured boolean writes distinguish null, omission and changes", () => {
  const described = describe(navigationRailElement.spec);
  const host = document.createElement("m-navigation-rail");
  const writes: unknown[] = [];
  Object.defineProperty(host, "expanded", { set: value => writes.push(value) });
  for (const value of [undefined, null, null, undefined, true, true, null, false, false, null, undefined, true, undefined, false, undefined]) {
    writeDefaults(host, described, { expanded: value });
  }
  expect(writes).toEqual([null, true, null, false, null, true, undefined, false, undefined]);
});

for (const [rail, initial] of [[true, true], [false, true], [true, null]] as const) {
  const { spec, define, key, name, layout } = rail
    ? { spec: navigationRailElement.spec, define: defineNavigationRail, key: "expanded", name: "navigation-rail", layout: { layout: "modal" } }
    : { spec: navigationDrawerElement.spec, define: defineNavigationDrawer, key: "open", name: "drawer", layout: { modal: true } };
  for (const configured of [false, true]) {
    for (const framework of ["React", "Solid", "Vue", "Svelte"]) {
      test(`${framework} ${name} prop=${initial} default=${configured}`, async () => {
        if (configured) {
          if (rail) setComponentDefaults("navigation-rail", { expanded: true });
          // The drawer reads this registry key but has no ComponentConfigMap entry.
          else (setComponentDefaults as (name: string, config: Record<string, unknown>) => void)("drawer", { open: true });
        }
        const container = w.document.body.appendChild(w.document.createElement("div"));
        const props = { ...layout, [key]: initial };
        let update: () => void | Promise<void>;
        let dispose: () => void | Promise<void>;
        if (framework === "React") {
          const Component = react(spec, define, "Navigation");
          const root = createRoot(container);
          const draw = (value: string) => act(() => root.render(createElement(Component, { ...props, value } as never)));
          await draw("a");
          update = async () => { await draw("b"); };
          dispose = async () => { await act(() => root.unmount()); };
        } else if (framework === "Solid") {
          const Component = solid(spec, define);
          const [value, setValue] = createSignal("a");
          dispose = render(() => createComponent(Component as never, { ...props, get value() { return value(); } } as never), container);
          update = () => { setValue("b"); };
        } else if (framework === "Vue") {
          const Component = vue(spec, define, "Navigation");
          const value = ref("a");
          const app = createApp({ render: () => h(Component, { ...props, value: value.value }) });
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
          const openedByUser = initial === null && !configured;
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
          expect(dialog.open).toBe(openedByUser);
          expect(host.hasAttribute(key)).toBe(openedByUser);
        } finally { await dispose(); }
      });
    }
  }
}
