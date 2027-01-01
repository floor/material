import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { switchElement, type SwitchElement } from "../../src/elements/switch";
import { createElementClass } from "../../src/elements/define";
import { configureHTML } from "../../src/core/dom/html";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true, url: "http://localhost/" });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  HTMLDialogElement: dom.window.HTMLDialogElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  ResizeObserver: class { observe() {} disconnect() {} },
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  // JSDOM cannot submit form-associated custom elements.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("m-switch", createElementClass(switchElement.spec));
});

afterEach(async () => {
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

const make = (attributes: Record<string, string> = {}, content = ""): SwitchElement => {
  const host = document.createElement("m-switch");
  for (const [key, value] of Object.entries(attributes)) host.setAttribute(key, value);
  host.innerHTML = content;
  document.body.append(host);
  return host;
};

const native = (host: SwitchElement) => host.shadowRoot!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;

test("the checked attribute sets the default without overriding a dirty live state", () => {
  const host = make({ checked: "" });
  const input = native(host);
  expect(host.checked).toBe(true);
  expect(input.checked).toBe(true);
  host.removeAttribute("checked");
  expect(host.checked).toBe(false);
  host.setAttribute("checked", "");
  expect(input.checked).toBe(true);
  host.checked = false;
  expect(host.hasAttribute("checked")).toBe(true);
  host.removeAttribute("checked");
  host.setAttribute("checked", "");
  expect(host.checked).toBe(false);
  expect(input.checked).toBe(false);
  expect(native(host)).toBe(input);
});

test("disabled blocks native clicks and error updates aria-invalid independently of helper text", () => {
  const host = make({ disabled: "", error: "" });
  const input = native(host);
  expect(input.disabled).toBe(true);
  input.click();
  expect(host.checked).toBe(false);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  host.removeAttribute("disabled");
  input.click();
  expect(host.checked).toBe(true);
  host.removeAttribute("error");
  expect(input.hasAttribute("aria-invalid")).toBe(false);
  host.setAttribute("error", "");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(native(host)).toBe(input);
});

test("supporting-text is added, updated and removed with its description reference", () => {
  const host = make();
  const input = native(host);
  host.setAttribute("supporting-text", "First description");
  const helper = host.component!.supportingTextElement!;
  expect(helper.textContent).toBe("First description");
  expect(input.getAttribute("aria-describedby")).toBe(helper.id);
  host.setAttribute("supporting-text", "New description");
  expect(helper.textContent).toBe("New description");
  expect(host.component!.supportingTextElement).toBe(helper);
  host.removeAttribute("supporting-text");
  expect(helper.isConnected).toBe(false);
  expect(host.component!.supportingTextElement).toBeNull();
  expect(input.hasAttribute("aria-describedby")).toBe(false);
});

test("unselected-icon renders the off-state icon through the same markup path as icon", () => {
  const seen: string[] = [];
  configureHTML({
    sanitize(html) {
      seen.push(html);
      return html.replace("<svg", '<svg data-sanitized="1"');
    },
  });
  try {
    const host = make({ icon: '<svg data-on="1"></svg>', "unselected-icon": '<svg data-off="1"></svg>', "aria-label": "Sync" });
    const root = host.shadowRoot!;
    const selected = root.querySelector(".mtrl-switch__thumb-icon:not(.mtrl-switch__thumb-icon--unselected) svg")!;
    const unselected = root.querySelector(".mtrl-switch__thumb-icon--unselected svg")!;
    expect(root.querySelector(".mtrl-switch")!.classList.contains("mtrl-switch--icons")).toBe(true);
    expect(selected.getAttribute("data-sanitized")).toBe("1");
    expect(unselected.getAttribute("data-sanitized")).toBe("1");
    expect(unselected.getAttribute("data-off")).toBe("1");
    expect(seen).toContain('<svg data-on="1"></svg>');
    expect(seen).toContain('<svg data-off="1"></svg>');
  } finally {
    configureHTML(null);
  }
});

test("value reaches the native input without changing the checked model", () => {
  const host = make({ value: "initial", "aria-label": "Notifications" });
  expect(native(host).getAttribute("aria-label")).toBe("Notifications");
  expect(native(host).value).toBe("initial");
  host.value = "updated";
  expect(native(host).value).toBe("updated");
  expect(host.checked).toBe(false);
  host.setAttribute("aria-label", "Alerts");
  expect(native(host).getAttribute("aria-label")).toBe("Alerts");
  expect(host.checked).toBe(false);
});

test("toggle, check and uncheck update native state without a change event", () => {
  const host = make();
  const input = native(host);
  const events: Event[] = [];
  host.addEventListener("change", event => events.push(event));
  expect(host.toggle()).toBe(host);
  expect(input.checked).toBe(true);
  host.check();
  expect(host.checked).toBe(true);
  host.uncheck();
  expect(input.checked).toBe(false);
  expect(host.checked).toBe(false);
  expect(events).toHaveLength(0);
});

test("native activation dispatches one bubbling change with the checked state and value attribute", () => {
  const host = make({ value: "alerts" });
  const events: CustomEvent[] = [];
  const listener = (event: Event) => {
    if (event.target === host) events.push(event as CustomEvent);
  };
  document.body.addEventListener("change", listener);
  try {
    native(host).click();
    expect(events).toHaveLength(1);
    expect(events[0]!.detail).toMatchObject({ checked: true, value: true, valueAttribute: "alerts" });
    expect(events[0]!.bubbles).toBe(true);
    expect(events[0]!.composed).toBe(true);
    host.setAttribute("value", "disabled-alerts");
    native(host).click();
    expect(events).toHaveLength(2);
    expect(events[1]!.detail).toMatchObject({ checked: false, value: false, valueAttribute: "disabled-alerts" });
    host.setAttribute("checked", "");
    expect(native(host).checked).toBe(false);
  } finally {
    document.body.removeEventListener("change", listener);
  }
});
