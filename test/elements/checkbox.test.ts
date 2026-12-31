import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { checkboxElement } from "../../src/elements/checkbox";
import { createElementClass } from "../../src/elements/define";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MouseEvent: dom.window.MouseEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  // JSDOM exposes attachInternals but cannot set a form value.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("m-checkbox", createElementClass(checkboxElement.spec));
});

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

const create = (attributes: Record<string, string> = {}, label?: Node) => {
  const host = document.createElement("m-checkbox");
  for (const [key, value] of Object.entries(attributes)) host.setAttribute(key, value);
  if (label) host.append(label);
  document.body.append(host);
  return host;
};
const input = (host: HTMLElement) => host.shadowRoot!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
const control = (host: HTMLElement) => host.shadowRoot!.querySelector<HTMLElement>(".mtrl-checkbox")!;

test("checked sets the default and only moves the clean live checked state", () => {
  const host = create({ checked: "" });
  const native = input(host);
  expect(host.checked).toBe(true);
  expect(native.checked).toBe(true);

  host.removeAttribute("checked");
  expect(host.checked).toBe(false);
  expect(native.checked).toBe(false);
  host.setAttribute("checked", "");
  expect(host.checked).toBe(true);

  host.checked = false;
  expect(host.hasAttribute("checked")).toBe(true);
  expect(native.checked).toBe(false);
  host.removeAttribute("checked");
  host.setAttribute("checked", "");
  expect(host.checked).toBe(false);
  expect(native.checked).toBe(false);

  // Assigning the live property does not reflect into the default attribute.
  host.removeAttribute("checked");
  host.checked = true;
  expect(host.hasAttribute("checked")).toBe(false);
  expect(native.checked).toBe(true);
  expect(input(host)).toBe(native);
});

test("indeterminate markup, attribute changes and property follow the native input", () => {
  const host = create({ indeterminate: "" });
  const native = input(host);
  const mixed = () => control(host).classList.contains("mtrl-checkbox--indeterminate");
  expect(host.indeterminate).toBe(true);
  expect(native.indeterminate).toBe(true);
  expect(mixed()).toBe(true);

  host.removeAttribute("indeterminate");
  expect(host.indeterminate).toBe(false);
  expect(native.indeterminate).toBe(false);
  expect(mixed()).toBe(false);
  host.setAttribute("indeterminate", "");
  expect(native.indeterminate).toBe(true);
  host.indeterminate = false;
  expect(host.hasAttribute("indeterminate")).toBe(true);
  expect(native.indeterminate).toBe(false);
  expect(mixed()).toBe(false);

  host.removeAttribute("indeterminate");
  host.indeterminate = true;
  expect(host.hasAttribute("indeterminate")).toBe(false);
  expect(native.indeterminate).toBe(true);
  native.click();
  expect(host.indeterminate).toBe(false);
  expect(mixed()).toBe(false);
});

test("disabled prevents native activation and re-enabling restores it", () => {
  const host = create({ disabled: "" });
  const native = input(host);
  const changes: Event[] = [];
  host.addEventListener("change", event => changes.push(event));
  expect(native.disabled).toBe(true);
  native.click();
  expect(host.checked).toBe(false);
  expect(changes).toHaveLength(0);

  host.removeAttribute("disabled");
  expect(native.disabled).toBe(false);
  native.click();
  expect(host.checked).toBe(true);
  expect(changes).toHaveLength(1);
  host.setAttribute("disabled", "");
  expect(native.disabled).toBe(true);
  native.click();
  expect(host.checked).toBe(true);
  expect(changes).toHaveLength(1);
});

test("error updates the visible and accessible invalid state", () => {
  const host = create({ error: "" });
  const native = input(host);
  const invalid = () => control(host).classList.contains("mtrl-checkbox--error");
  expect(invalid()).toBe(true);
  expect(native.getAttribute("aria-invalid")).toBe("true");

  host.removeAttribute("error");
  expect(invalid()).toBe(false);
  expect(native.hasAttribute("aria-invalid")).toBe(false);
  host.setAttribute("error", "");
  expect(invalid()).toBe(true);
  expect(native.getAttribute("aria-invalid")).toBe("true");
});

test("value stays distinct from checked and reaches the native input", () => {
  const host = create({ value: "accepted" });
  const native = input(host);
  expect(host.value).toBe("accepted");
  expect(native.value).toBe("accepted");
  expect(host.checked).toBe(false);

  host.value = "consent";
  expect(host.getAttribute("value")).toBe("consent");
  expect(native.value).toBe("consent");
  expect(host.checked).toBe(false);
  host.checked = true;
  expect(native.value).toBe("consent");
});

test("toggle, check and uncheck update the live state without emitting change", () => {
  const host = create({ indeterminate: "" });
  const native = input(host);
  const changes: Event[] = [];
  host.addEventListener("change", event => changes.push(event));
  expect(host.checked).toBe(false);
  expect(host.toggle()).toBe(host);
  expect(native.checked).toBe(true);
  expect(host.checked).toBe(true);
  expect(host.indeterminate).toBe(false);

  host.check();
  expect(native.checked).toBe(true);
  host.uncheck();
  expect(native.checked).toBe(false);
  expect(host.checked).toBe(false);
  host.check();
  expect(host.checked).toBe(true);
  expect(host.hasAttribute("checked")).toBe(false);
  expect(changes).toHaveLength(0);
});

test("native activation emits one bubbling change event with the checked model and form value", () => {
  const host = create({ value: "accepted" });
  const native = input(host);
  const events: CustomEvent[] = [];
  const listener = (event: Event) => {
    if (event.target === host) events.push(event as CustomEvent);
  };
  document.body.addEventListener("change", listener);
  try {
    native.click();
    expect(events).toHaveLength(1);
    expect(events[0]!.detail.checked).toBe(true);
    expect(events[0]!.detail.value).toBe(true);
    expect(events[0]!.detail.valueAttribute).toBe("accepted");
    expect(events[0]!.bubbles).toBe(true);
    expect(events[0]!.composed).toBe(true);
    expect(host.checked).toBe(true);

    host.setAttribute("value", "updated");
    native.click();
    expect(events).toHaveLength(2);
    expect(events[1]!.detail.checked).toBe(false);
    expect(events[1]!.detail.value).toBe(false);
    expect(events[1]!.detail.valueAttribute).toBe("updated");
    expect(host.checked).toBe(false);

    // A native edit also dirties the model: a subsequent default is not a live edit.
    host.setAttribute("checked", "");
    expect(host.checked).toBe(false);
    expect(native.checked).toBe(false);
  } finally {
    document.body.removeEventListener("change", listener);
  }
});

test("the light-DOM label is slotted into the label associated with the checkbox", () => {
  const text = document.createElement("strong");
  text.textContent = "Accept terms";
  const host = create({}, text);
  const label = host.shadowRoot!.querySelector("label")!;
  const slot = label.querySelector("slot")!;
  expect(label.htmlFor).toBe(input(host).id);
  expect(slot.assignedNodes()).toEqual([text]);
  expect(text.parentNode).toBe(host);
});
