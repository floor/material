import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import { defineButtonGroup, type ButtonGroupElement } from "../../src/elements/button-group";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
let restore: (() => void) | undefined;
const setDefaults = setComponentDefaults as (name: string, config: Record<string, unknown>) => void;

beforeAll(() => {
  const w = dom.window;
  restore = installGlobals({
    window: w,
    document: w.document,
    customElements: w.customElements,
    HTMLElement: w.HTMLElement,
    Element: w.Element,
    Node: w.Node,
    Event: w.Event,
    CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({ ripple: "", progress: "", button: "", "icon-button": "", "button-group": "" });
  defineButtonGroup();
});

afterEach(async () => {
  clearGlobalDefaults();
  document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore?.();
  dom.window.close();
});

const mount = (attributes: Record<string, string> = {}): ButtonGroupElement => {
  const host = document.createElement("m-button-group") as ButtonGroupElement;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  host.innerHTML = '<m-button-group-item value="a">A</m-button-group-item><m-button-group-item value="b">B</m-button-group-item>';
  document.body.append(host);
  return host;
};
const rootOf = (host: ButtonGroupElement): HTMLElement => host.shadowRoot!.querySelector<HTMLElement>(".mtrl-button-group")!;
const childButtons = (host: ButtonGroupElement): HTMLElement[] =>
  [...host.shadowRoot!.querySelectorAll<HTMLElement>(".mtrl-button")];

const disabledGroup = (enabled = false): ButtonGroupElement => {
  setDefaults("button-group", { disabled: true });
  const host = document.createElement("m-button-group");
  host.innerHTML = '<m-button-group-item value="a">A</m-button-group-item><m-button-group-item value="b" disabled>B</m-button-group-item>';
  if (enabled) host.disabled = false;
  document.body.append(host);
  return host;
};

const expectDisabled = (host: ButtonGroupElement, disabled: boolean) => {
  expect(host.hasAttribute("disabled")).toBe(false);
  expect(host.disabled).toBe(disabled);
  expect(host.component!.isDisabled()).toBe(disabled);
  expect(host.component!.buttons.map(button => button.disabled!.isDisabled())).toEqual([disabled, true]);
};

test("a disabled default survives an in-place item edit", async () => {
  const host = disabledGroup();
  const component = host.component;
  expectDisabled(host, true);
  host.firstElementChild!.textContent = "First";
  await Promise.resolve();
  expect(host.component).toBe(component);
  expectDisabled(host, true);
});

test("clearing an explicit false restores the disabled default", () => {
  const host = disabledGroup();
  host.disabled = false;
  expectDisabled(host, false);
  host.disabled = undefined;
  expectDisabled(host, true);
});

test("an explicit false survives an item edit and a rebuild", async () => {
  const host = disabledGroup(true);
  const component = host.component;
  expectDisabled(host, false);
  host.firstElementChild!.textContent = "First";
  await Promise.resolve();
  expectDisabled(host, false);
  host.insertAdjacentHTML("beforeend", '<m-button-group-item value="c">C</m-button-group-item>');
  await Promise.resolve();
  expect(host.component).not.toBe(component);
  expect(host.component!.isDisabled()).toBe(false);
  expect(host.component!.buttons.map(button => button.disabled!.isDisabled())).toEqual([false, true, false]);
});

test("item disabled changes made under a disabled group take effect when it is enabled", async () => {
  const host = disabledGroup();
  host.firstElementChild!.setAttribute("disabled", "");
  host.lastElementChild!.removeAttribute("disabled");
  await Promise.resolve();
  expectDisabled(host, true);
  host.disabled = false;
  expect(host.component!.isDisabled()).toBe(false);
  expect(host.component!.buttons.map(button => button.disabled!.isDisabled())).toEqual([true, false]);
});

test("an item edit restores the disabled attribute after component.enable()", async () => {
  const host = mount({ disabled: "" });
  const component = host.component!;
  component.enable();
  expect(component.isDisabled()).toBe(false);
  host.firstElementChild!.textContent = "First";
  await Promise.resolve();
  expect(host.component).toBe(component);
  expect(component.isDisabled()).toBe(true);
  expect(component.buttons.map(button => button.disabled!.isDisabled())).toEqual([true, true]);
});

test("normalizes empty and invalid variant and density attributes on initial <m-button-group> markup", () => {
  for (const bad of ["", "bogus"]) {
    const host = mount({ variant: bad });
    const root = rootOf(host);
    expect(root.getAttribute("data-variant")).toBe("outlined");
    expect(root.classList.contains("mtrl-button-group--outlined")).toBe(true);
    expect(root.classList.contains(`mtrl-button-group--${bad}`)).toBe(false);
    expect(host.component?.getVariant()).toBe("outlined");
    for (const button of childButtons(host)) {
      expect(button.classList.contains("mtrl-button--outlined")).toBe(true);
      expect(button.classList.contains(`mtrl-button--${bad}`)).toBe(false);
    }
    host.remove();
  }
  for (const bad of ["", "tiny"]) {
    const host = mount({ density: bad });
    const root = rootOf(host);
    expect(root.getAttribute("data-density")).toBe("default");
    expect(root.classList.contains(`mtrl-button-group--density-${bad}`)).toBe(false);
    expect(root.style.getPropertyValue("--mtrl-density")).toBe("");
    expect(host.component?.getDensity()).toBe("default");
    host.remove();
  }
});

test("fallback respects valid global defaults on <m-button-group> markup and restores them", () => {
  setDefaults("button-group", { variant: "tonal", density: "compact" });
  try {
    for (const attributes of [
      { variant: "bogus", density: "tiny" },
      { variant: "", density: "" },
      {},
    ]) {
      const host = mount(attributes);
      const root = rootOf(host);
      expect(root.getAttribute("data-variant")).toBe("tonal");
      expect(root.classList.contains("mtrl-button-group--tonal")).toBe(true);
      expect(root.getAttribute("data-density")).toBe("compact");
      expect(root.classList.contains("mtrl-button-group--density-compact")).toBe(true);
      expect(root.style.getPropertyValue("--mtrl-density")).toBe("-2");
      for (const button of childButtons(host)) expect(button.classList.contains("mtrl-button--tonal")).toBe(true);
      host.remove();
    }
    const host = mount({ variant: "filled", density: "comfortable" });
    const root = rootOf(host);
    expect(root.getAttribute("data-variant")).toBe("filled");
    expect(root.getAttribute("data-density")).toBe("comfortable");
    host.setAttribute("variant", "");
    host.setAttribute("density", "tiny");
    expect(root.getAttribute("data-variant")).toBe("tonal");
    expect(root.getAttribute("data-density")).toBe("compact");
    for (const button of childButtons(host)) expect(button.classList.contains("mtrl-button--tonal")).toBe(true);
    host.remove();
  } finally {
    clearGlobalDefaults();
  }
});
