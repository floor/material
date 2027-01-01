import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../dom-globals";
import { clearGlobalDefaults, setComponentDefaults, type ComponentConfigMap } from "../../src/core/config/global";
import { defineCheckbox } from "../../src/elements/checkbox";
import { defineProgress } from "../../src/elements/progress";
import { registerStyles } from "../../src/elements/styles";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const w = dom.window;
let restore: () => void;

beforeAll(() => {
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  w.HTMLCanvasElement.prototype.getContext = () => null;
  restore = installGlobals({
    window: w, document: w.document, HTMLElement: w.HTMLElement, Element: w.Element,
    Node: w.Node, Event: w.Event, CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    customElements: w.customElements, getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  registerStyles({ ripple: "", checkbox: "", progress: "" });
  defineCheckbox();
  defineProgress();
});

afterEach(async () => {
  w.document.body.replaceChildren();
  await Promise.resolve();
  clearGlobalDefaults();
});

afterAll(() => {
  restore();
  w.close();
});

test.each([
  ["checkbox", true, true, false],
  ["checkbox", true, false, false],
  ["checkbox", true, undefined, false],
  ["checkbox", true, false, true],
  ["checkbox", false, true, false],
  ["progress", true, true, false],
] as const)("%s default=%p, queued=%p, restored attribute=%p", async (name, fallback, queued, readd) => {
  // The progress factory reads this registry key but has no TS augmentation.
  setComponentDefaults(name as keyof ComponentConfigMap, { indeterminate: fallback });
  const host = w.document.createElement("m-" + name) as HTMLElement & { indeterminate: boolean; component: unknown };
  host.setAttribute("indeterminate", "");
  w.document.body.append(host);
  if (queued !== undefined) host.indeterminate = queued;
  expect(host.indeterminate).toBe(queued ?? true);
  host.remove();
  if (queued === undefined) await Promise.resolve();
  else if (name === "checkbox") host.setAttribute("label-position", "before");
  else host.setAttribute("variant", "circular");
  expect(host.component).toBeNull();
  host.removeAttribute("indeterminate");
  if (readd) host.setAttribute("indeterminate", "");
  w.document.body.append(host);
  expect(host.indeterminate).toBe(readd);
  if (name === "checkbox") expect(host.shadowRoot!.querySelector("input")!.indeterminate).toBe(readd);
});

test.each([true, false])("a detached boolean removal respects write order with a true default, property last: %p", propertyLast => {
  setComponentDefaults("checkbox", { indeterminate: true });
  const host = document.createElement("m-checkbox");
  host.setAttribute("indeterminate", "");
  document.body.append(host);
  host.remove();
  host.setAttribute("label-position", "before");
  expect(host.component).toBeNull();
  if (!propertyLast) host.indeterminate = true;
  host.removeAttribute("indeterminate");
  if (propertyLast) host.indeterminate = true;
  document.body.append(host);
  expect(host.indeterminate).toBe(propertyLast);
  expect(host.shadowRoot!.querySelector("input")!.indeterminate).toBe(propertyLast);
});

test.each([
  ["removal restores the indicator", true, undefined, true, true],
  ["addition hides the indicator", false, undefined, true, false],
  ["the attribute wins over an earlier property write", false, "before", true, false],
  ["the property wins over an earlier attribute write", false, "after", true, true],
  ["removal respects a hidden app default", true, undefined, false, false],
] as const)("hide-stop-indicator after a detached rebuild: %s", (_, remove, write, fallback, expected) => {
  if (!fallback) {
    setComponentDefaults("progress" as keyof ComponentConfigMap, { showStopIndicator: false });
  }
  const host = document.createElement("m-progress");
  if (remove) host.setAttribute("hide-stop-indicator", "");
  document.body.append(host);
  expect(host.showStopIndicator).toBe(!remove);
  host.remove();
  host.setAttribute("variant", "circular");
  expect(host.component).toBeNull();
  if (write === "before") host.showStopIndicator = true;
  host.toggleAttribute("hide-stop-indicator", !remove);
  if (write === "after") host.showStopIndicator = true;
  document.body.append(host);
  expect(host.showStopIndicator).toBe(expected);
});
