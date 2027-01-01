import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import { buttonGroupElement, buttonGroupItemDeclaration, type ButtonGroupElement } from "../../src/elements/button-group";
import { createDeclarationClass, createElementClass } from "../../src/elements/define";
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
  // Use fresh constructors for this JSDOM realm, without caching a class
  // that another file would try to register in a different window.
  w.customElements.define("disabled-test-button-group-item", createDeclarationClass(buttonGroupItemDeclaration.attributes));
  w.customElements.define("disabled-test-button-group", createElementClass(buttonGroupElement.spec));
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
  const host = document.createElement("disabled-test-button-group") as ButtonGroupElement;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  host.innerHTML = '<disabled-test-button-group-item value="a">A</disabled-test-button-group-item><disabled-test-button-group-item value="b">B</disabled-test-button-group-item>';
  document.body.append(host);
  return host;
};
const disabledGroup = (enabled = false): ButtonGroupElement => {
  setDefaults("button-group", { disabled: true });
  const host = document.createElement("disabled-test-button-group") as ButtonGroupElement;
  host.innerHTML = '<disabled-test-button-group-item value="a">A</disabled-test-button-group-item><disabled-test-button-group-item value="b" disabled>B</disabled-test-button-group-item>';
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
  host.insertAdjacentHTML("beforeend", '<disabled-test-button-group-item value="c">C</disabled-test-button-group-item>');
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
