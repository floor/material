import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { buttonElement, type ButtonElement } from "../../src/elements/button";
import { createElementClass } from "../../src/elements/define";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("test-button", createElementClass(buttonElement.spec));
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

test.each([
  { before: "", after: "Save", expected: true },
  { before: "Save", after: "", expected: false },
])("component.setText updates the icon modifier from '$before' to '$after'", ({ before, after, expected }) => {
  const host = document.createElement("test-button");
  host.setAttribute("icon", "<svg></svg>");
  host.textContent = before;
  document.body.append(host);
  const component = (host as ButtonElement).component!;
  expect(component.element.classList.contains("mtrl-button--icon")).toBe(!expected);
  component.setText(after);
  expect(component.element.classList.contains("mtrl-button--icon")).toBe(expected);
});

test("nested label text controls whether the icon is decorative", async () => {
  const host = document.createElement("test-button");
  host.setAttribute("icon", "<svg></svg>");
  host.innerHTML = "<span><b>Save</b></span>";
  document.body.append(host);
  const label = host.querySelector("b")!;
  const icon = host.shadowRoot!.querySelector(".mtrl-button__icon")!;
  expect(icon.getAttribute("aria-hidden")).toBe("true");
  label.firstChild!.textContent = "";
  await Promise.resolve();
  expect(icon.hasAttribute("aria-hidden")).toBe(false);
  label.textContent = "Save";
  await Promise.resolve();
  expect(icon.getAttribute("aria-hidden")).toBe("true");
});

test("button retains focus when its icon changes, clears and returns", async () => {
  const host = document.createElement("test-button");
  host.textContent = "Save";
  host.setAttribute("icon", "<svg data-i='1'></svg>");
  document.body.append(host);
  await Promise.resolve();
  const root = host.shadowRoot!;
  const button = root.querySelector("button")!;
  button.focus();
  expect(button.querySelector("[data-i]")?.getAttribute("data-i")).toBe("1");

  for (const id of ["2", null, "3"]) {
    if (id) host.setAttribute("icon", `<svg data-i='${id}'></svg>`);
    else host.removeAttribute("icon");
    await Promise.resolve();
    expect(root.querySelector("button")).toBe(button);
    expect(root.activeElement).toBe(button);
    expect(button.querySelector("[data-i]")?.getAttribute("data-i") ?? null).toBe(id);
    expect(Array.from(button.classList).some(c => c.endsWith("--icon"))).toBe(Boolean(id));
  }
});

test("a live glyph keeps its own slot and restores the latest markup on removal", async () => {
  const host = document.createElement("test-button");
  host.setAttribute("label", "Search");
  host.setAttribute("icon", "<svg id='first'></svg>");
  const glyph = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  glyph.setAttribute("slot", "icon");
  host.append(glyph);
  document.body.append(host);
  const button = host.shadowRoot!.querySelector("button")!;
  const slot = button.querySelector<HTMLSlotElement>('slot[name="icon"]')!;
  expect(slot.assignedNodes()).toEqual([glyph]);
  expect(button.querySelector("slot:not([name])")?.textContent).toBe("Search");
  expect(button.classList.contains("mtrl-button--icon")).toBe(true);
  expect(button.querySelector("#first")).toBeNull();
  button.focus();
  host.setAttribute("icon", "<svg id='latest'></svg>");
  expect(button.querySelector("#latest")).toBeNull();
  const next = glyph.cloneNode() as Element;
  glyph.replaceWith(next);
  await Promise.resolve();
  expect(button.querySelector<HTMLSlotElement>('slot[name="icon"]')).toBe(slot);
  expect(slot.assignedNodes()).toEqual([next]);
  next.removeAttribute("slot");
  await Promise.resolve();
  expect(button.querySelector("#latest")).not.toBeNull();
  next.setAttribute("slot", "icon");
  await Promise.resolve();
  expect(button.querySelector("#latest")).toBeNull();
  next.remove();
  await Promise.resolve();
  expect(button.querySelector("#latest")).not.toBeNull();
  expect(host.shadowRoot!.activeElement).toBe(button);
});

test("the public icon readers never expose the live slot or its stored fallback", () => {
  const host = document.createElement("test-button");
  const button = buttonElement.spec.create({ text: "Search", icon: "<svg id='old'></svg>" });
  const glyph = document.createElement("span");
  glyph.slot = "icon";
  host.append(glyph);
  buttonElement.spec.directSlot.sync(host, button, true);
  expect(button.hasIcon()).toBe(true);
  expect(button.getIcon()).toBe("");
  expect(button.icon.getIcon()).toBe("");
  button.icon.setIcon("<svg id='latest'></svg>");
  expect(button.icon.getIcon()).toBe("");
  glyph.remove();
  buttonElement.spec.directSlot.sync(host, button, true);
  expect(button.getIcon()).toContain('id="latest"');
  button.destroy();
});

test("late glyphs and labels change the modifier independently across reconnects", async () => {
  const host = document.createElement("test-button");
  host.setAttribute("aria-label", "Search");
  document.body.append(host);
  const glyph = document.createElement("span");
  glyph.slot = "icon";
  host.append(glyph);
  await Promise.resolve();
  const button = host.shadowRoot!.querySelector("button")!;
  expect(button.querySelector<HTMLSlotElement>('slot[name="icon"]')).not.toBeNull();
  expect(button.classList.contains("mtrl-button--icon")).toBe(false);
  const label = document.createTextNode("Search");
  host.append(label);
  await Promise.resolve();
  expect(button.classList.contains("mtrl-button--icon")).toBe(true);
  label.remove();
  await Promise.resolve();
  expect(button.classList.contains("mtrl-button--icon")).toBe(false);
  host.remove();
  await Promise.resolve();
  document.body.append(host);
  expect(host.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="icon"]')?.assignedNodes()).toEqual([glyph]);
});
