// test/elements/radios-direction.test.ts
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineRadios } from "../../src/elements/radios";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const w = dom.window;
let restore: () => void;

beforeAll(() => {
  restore = installGlobals({
    window: w, document: w.document, customElements: w.customElements,
    HTMLElement: w.HTMLElement, HTMLInputElement: w.HTMLInputElement, Element: w.Element, Node: w.Node, Event: w.Event,
    CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({ ripple: "", radios: "" });
  defineRadios({ prefix: "test" });
});

afterEach(async () => {
  w.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore();
  w.close();
});

const mount = (): HTMLElement & { component?: { element: HTMLElement } } => {
  const host = w.document.createElement("test-radios") as HTMLElement & { component?: { element: HTMLElement } };
  host.innerHTML = '<test-radio value="a">Alpha</test-radio><test-radio value="b">Beta</test-radio>';
  w.document.body.append(host);
  return host;
};

test("changing direction updates the group in place and keeps focus", () => {
  const host = mount();
  const beforeInput = host.shadowRoot!.querySelector<HTMLInputElement>('input[value="a"]')!;
  beforeInput.focus();
  expect(w.document.activeElement).toBe(host);
  expect(host.shadowRoot!.activeElement).toBe(beforeInput);
  const beforeComponent = host.component;
  host.setAttribute("direction", "horizontal");
  expect(host.shadowRoot!.activeElement === beforeInput).toBe(true);
  expect(host.shadowRoot!.querySelector<HTMLInputElement>('input[value="a"]') === beforeInput).toBe(true);
  expect(host.component === beforeComponent).toBe(true);
  expect(host.component!.element.classList.contains("mtrl-radios--horizontal")).toBe(true);
  expect(host.component!.element.classList.contains("mtrl-radios--vertical")).toBe(false);
});
