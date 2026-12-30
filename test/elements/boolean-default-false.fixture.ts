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
const { registerStyles } = await import("../../src/elements/styles");
const { createComponent } = await import("../../src/react/create");
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");

registerStyles({ ripple: "", progress: "", button: "", checkbox: "" });
defineButton();
defineCheckbox();

const mount = w.document.body.appendChild(w.document.createElement("div"));
afterEach(async () => {
  mount.replaceChildren();
  await Promise.resolve();
  clearGlobalDefaults();
});
afterAll(() => { w.close(); restore(); });

const cases = [
  {
    label: "button.toggle",
    create: () => document.createElement("m-button"),
    adapter: createComponent(buttonElement.spec, defineButton, "Button"),
    property: "toggle",
    setDefault: () => setComponentDefaults("button", { toggle: true }),
    readBehavior: (host: HTMLElement) => host.shadowRoot!.querySelector("button")!.hasAttribute("aria-pressed"),
  },
  {
    label: "checkbox.disabled",
    create: () => document.createElement("m-checkbox"),
    adapter: createComponent(checkboxElement.spec, defineCheckbox, "Checkbox"),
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
    } finally {
      await act(() => root.unmount());
    }
  });
}
