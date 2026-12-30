// test/elements/radios.test.ts
// <m-radios>: declared <m-radio> children become the group's options, the
// attributes map onto the live group, change events carry the value, and
// in-place updates of value, disabled, required and aria-label keep the same
// inner radiogroup.
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineRadios, type RadiosElement } from "../../src/elements/radios";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const w = dom.window;
let restore: () => void;

const RADIOS =
  '<m-radio value="s">Small</m-radio>' +
  '<m-radio value="m">Medium</m-radio>' +
  '<m-radio value="l">Large</m-radio>';

beforeAll(() => {
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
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
  registerStyles({ radios: "", ripple: "" });
  defineRadios();
});

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore();
  w.close();
});

const create = (attributes: Record<string, string> = {}, children = RADIOS): RadiosElement => {
  const host = document.createElement("m-radios") as RadiosElement;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  host.innerHTML = children;
  document.body.append(host);
  return host;
};

const group = (host: RadiosElement): HTMLElement =>
  host.shadowRoot!.querySelector<HTMLElement>(".mtrl-radios")!;
const inputs = (host: RadiosElement): HTMLInputElement[] =>
  [...group(host).querySelectorAll<HTMLInputElement>('input[type="radio"]')];
const input = (host: RadiosElement, value: string): HTMLInputElement =>
  group(host).querySelector<HTMLInputElement>(`input[value="${value}"]`)!;

test("reads the declared m-radio children into a named radiogroup", () => {
  const host = create({ "aria-label": "Size", value: "m" });
  const root = group(host);

  expect(root.getAttribute("role")).toBe("radiogroup");
  expect(root.getAttribute("aria-label")).toBe("Size");
  expect(inputs(host).map((item) => [item.type, item.value, item.checked])).toEqual([
    ["radio", "s", false],
    ["radio", "m", true],
    ["radio", "l", false],
  ]);
  expect([...root.querySelectorAll(".mtrl-radios__text")].map((label) => label.textContent)).toEqual([
    "Small",
    "Medium",
    "Large",
  ]);
  expect(host.value).toBe("m");
});

test("value selects through the attribute and moves through the live property", () => {
  const host = create();
  const root = group(host);
  expect(host.value).toBeNull();
  expect(inputs(host).some((item) => item.checked)).toBe(false);

  host.setAttribute("value", "m");
  expect(group(host)).toBe(root);
  expect(host.value).toBe("m");
  expect(inputs(host).filter((item) => item.checked).map((item) => item.value)).toEqual(["m"]);

  host.removeAttribute("value");
  expect(group(host)).toBe(root);
  expect(host.value).toBeNull();
  expect(inputs(host).some((item) => item.checked)).toBe(false);

  host.value = "l";
  expect(group(host)).toBe(root);
  expect(host.value).toBe("l");
  expect(inputs(host).filter((item) => item.checked).map((item) => item.value)).toEqual(["l"]);

  host.value = null;
  expect(host.value).toBeNull();
  expect(inputs(host).filter((item) => item.checked).map((item) => item.value)).toEqual([]);

  const initial = create({ value: "s" });
  expect(initial.value).toBe("s");
  expect(input(initial, "s").checked).toBe(true);
});

test("disabled toggles the group in place while keeping per-option disables", () => {
  const children =
    '<m-radio value="s">Small</m-radio>' +
    '<m-radio value="m">Medium</m-radio>' +
    '<m-radio value="l" disabled>Large</m-radio>';
  const host = create({ disabled: "" }, children);
  const root = group(host);

  expect(host.disabled).toBe(true);
  expect(root.classList.contains("mtrl-radios--disabled")).toBe(true);
  expect(inputs(host).map((item) => item.disabled)).toEqual([true, true, true]);

  host.disabled = false;
  expect(group(host)).toBe(root);
  expect(host.disabled).toBe(false);
  expect(root.classList.contains("mtrl-radios--disabled")).toBe(false);
  expect(inputs(host).map((item) => item.disabled)).toEqual([false, false, true]);

  host.setAttribute("disabled", "");
  expect(group(host)).toBe(root);
  expect(root.classList.contains("mtrl-radios--disabled")).toBe(true);
  expect(inputs(host).map((item) => item.disabled)).toEqual([true, true, true]);

  host.removeAttribute("disabled");
  expect(group(host)).toBe(root);
  expect(inputs(host).map((item) => item.disabled)).toEqual([false, false, true]);
});

test("a radio added later follows the group as it is now", async () => {
  for (const disabled of [true, false]) {
    const host = create(disabled ? { disabled: "" } : {});
    const root = group(host);
    host.toggleAttribute("disabled", !disabled);
    host.insertAdjacentHTML("beforeend", '<m-radio value="xl">Extra large</m-radio>');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(group(host)).toBe(root);
    expect(input(host, "xl").disabled).toBe(!disabled);
  }
});

test("aria-disabled on the group follows the disabled attribute", () => {
  const host = create({ disabled: "" });
  const root = group(host);
  expect(root.getAttribute("aria-disabled")).toBe("true");

  host.removeAttribute("disabled");
  expect(root.hasAttribute("aria-disabled")).toBe(false);

  host.setAttribute("disabled", "");
  expect(root.getAttribute("aria-disabled")).toBe("true");
});

test("required sets and clears the group and native input flags in place", () => {
  const plain = create();
  expect(group(plain).hasAttribute("aria-required")).toBe(false);
  expect(inputs(plain).every((item) => !item.required)).toBe(true);

  const host = create({ required: "" });
  const root = group(host);
  expect(host.required).toBe(true);
  expect(root.getAttribute("aria-required")).toBe("true");
  expect(inputs(host).every((item) => item.required)).toBe(true);

  host.required = false;
  expect(group(host)).toBe(root);
  expect(host.required).toBe(false);
  expect(root.hasAttribute("aria-required")).toBe(false);
  expect(inputs(host).every((item) => !item.required)).toBe(true);

  host.setAttribute("required", "");
  expect(group(host)).toBe(root);
  expect(host.required).toBe(true);
  expect(root.getAttribute("aria-required")).toBe("true");
  expect(inputs(host).every((item) => item.required)).toBe(true);
});

test("direction applies its modifier class on the radiogroup", () => {
  expect(group(create()).classList.contains("mtrl-radios--vertical")).toBe(true);

  const host = create({ direction: "horizontal" });
  expect(group(host).classList.contains("mtrl-radios--horizontal")).toBe(true);

  host.setAttribute("direction", "vertical");
  expect(group(host).classList.contains("mtrl-radios--vertical")).toBe(true);
  expect(group(host).classList.contains("mtrl-radios--horizontal")).toBe(false);
});

test("aria-label sets and removes the radiogroup name in place", () => {
  const host = create();
  const root = group(host);
  expect(root.hasAttribute("aria-label")).toBe(false);

  host.setAttribute("aria-label", "Size");
  expect(group(host)).toBe(root);
  expect(root.getAttribute("aria-label")).toBe("Size");

  host.setAttribute("aria-label", "Choose a size");
  expect(group(host)).toBe(root);
  expect(root.getAttribute("aria-label")).toBe("Choose a size");

  host.removeAttribute("aria-label");
  expect(group(host)).toBe(root);
  expect(root.hasAttribute("aria-label")).toBe(false);
});

test("a user selection emits change with only the value detail", () => {
  const host = create();
  const details: unknown[] = [];
  host.addEventListener("change", (event) => details.push((event as CustomEvent).detail));

  input(host, "s").click();
  expect(details).toEqual([{ value: "s" }]);
  expect(host.value).toBe("s");
  expect(input(host, "s").checked).toBe(true);

  input(host, "m").click();
  expect(details).toEqual([{ value: "s" }, { value: "m" }]);
  expect(host.value).toBe("m");
  expect(inputs(host).filter((item) => item.checked).map((item) => item.value)).toEqual(["m"]);

  host.value = "l";
  expect(details).toHaveLength(2);
  expect(host.value).toBe("l");
});
