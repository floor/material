import { afterAll, afterEach, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import { checkboxElement } from "../../src/elements/checkbox";
import { selectElement } from "../../src/elements/select";
import { sliderElement } from "../../src/elements/slider";
import { switchElement } from "../../src/elements/switch";
import { defineElement } from "../../src/elements/define";
import { registerStyles } from "../../src/elements/styles";
import { textFieldElement } from "../../src/elements/text-field";
import { adapter, prepareSliderDefaults } from "../../src/svelte/runtime";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("", { url: "http://localhost/", pretendToBeVisual: true });
const w = dom.window;
// jsdom provides ElementInternals but lacks these form methods.
Object.defineProperty(w.HTMLElement.prototype, "attachInternals", {
  value: () => ({ setFormValue() {}, setValidity() {}, validity: { valid: true } }),
});
let restore: () => void;

function setup(markup: string): Document {
  restore = installGlobals({
    window: w, document: w.document, HTMLElement: w.HTMLElement, Element: w.Element,
    Node: w.Node, Event: w.Event, MouseEvent: w.MouseEvent, KeyboardEvent: w.KeyboardEvent,
    FocusEvent: w.FocusEvent, CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    customElements: w.customElements, getComputedStyle: w.getComputedStyle.bind(w),
  });
  w.document.body.innerHTML = markup;
  registerStyles({
    ripple: "", "text-field": "", checkbox: "", switch: "", select: "", menu: "", slider: "",
  });
  return w.document;
}

afterEach(async () => {
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
  restore();
});

afterAll(() => w.close());

// Build the real element classes against this suite's DOM realm.
const defineTextField = defineElement(textFieldElement.spec).define;

test.each([false, true])("adopts the pre-hydration edit and caret into the binding (already upgraded=%p)", (upgraded) => {
  const name = upgraded ? "hydration-peer-text-field" : "m-text-field";
  const doc = setup(`<${name} label="Name" value="Ada" data-mtrl-ssr></${name}>`);
  const host = doc.querySelector<HTMLElement>(name)!;
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = '<input part="input" value="Ada" data-mtrl-text-origin="editable">';
  // Defining an element may re-attach its declarative root in a browser.
  // Model that operation in jsdom while using the real element's upgrade.
  Object.defineProperty(host, "attachShadow", {
    value: () => { root.replaceChildren(); return root; },
  });
  const before = root.querySelector("input")!;
  before.value = "Ada!!";
  before.focus();
  before.setSelectionRange(4, 4);
  const define = () => defineTextField(upgraded ? { prefix: "hydration-peer" } : undefined);
  const runtime = adapter(textFieldElement.spec, define);
  doc.body.append(host);
  expect(doc.activeElement === doc.body).toBe(true);
  if (upgraded) define();
  let bound = "Ada";
  runtime.action(host, { props: {}, live: { value: bound }, set: { value: v => { bound = String(v); } } });

  const after = root.querySelector("input")!;
  expect([after.value, after.selectionStart, after.selectionEnd, bound]).toEqual(["Ada!!", 4, 4, "Ada!!"]);
});

const checkables = [defineElement(checkboxElement.spec), defineElement(switchElement.spec)];
test.each(checkables)("adopts checked before hydration ($spec.name)", ({ spec, define }) => {
  const name = `m-${spec.name}`;
  const doc = setup(`<${name} data-mtrl-ssr></${name}>`);
  const host = doc.querySelector<HTMLElement & { checked: boolean }>(name)!;
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = '<input part="input" type="checkbox">';
  Object.defineProperty(host, "attachShadow", {
    value: () => { root.replaceChildren(); return root; },
  });
  root.querySelector("input")!.click();
  expect(root.querySelector("input")!.checked).toBe(true);
  let checked = false;
  adapter(spec, define).action(host, {
    props: {}, live: { checked }, set: { checked: value => { checked = Boolean(value); } },
  });
  expect([host.checked, checked]).toEqual([true, true]);
});

const key = (node: Element, value: string) => node.dispatchEvent(new w.KeyboardEvent("keydown", {
  key: value, bubbles: true, cancelable: true,
}));

const defineSlider = defineElement(sliderElement.spec).define;

test("the action ignores bubbled child events when only the host owns the binding", () => {
  const doc = setup("<m-slider><span></span></m-slider>");
  const host = doc.querySelector("m-slider")!;
  const calls: string[] = [];
  const action = adapter(sliderElement.spec, defineSlider, true).action(host, {
    props: { oninput: () => calls.push("input") }, live: { value: 10 },
    set: { value: () => calls.push("set") },
  });
  if (!action) throw new Error("Expected a slider action");
  host.querySelector("span")!.dispatchEvent(new w.Event("input", { bubbles: true }));
  expect(calls).toEqual([]);
  host.dispatchEvent(new w.Event("input"));
  expect(calls).toEqual(["input"]);
  action.destroy?.();
});

test.each([10, undefined])("a handler can restore or release the binding (%p)", (override) => {
  const doc = setup("<m-slider></m-slider>");
  const host = doc.querySelector("m-slider")!;
  let value: number | undefined = 10;
  const published: unknown[] = [];
  const action = adapter(sliderElement.spec, defineSlider).action(host, {
    props: { oninput: () => { value = override; } },
    get live() { return { value }; },
    set: { value: next => { published.push(next); value = Number(next); } },
  });
  if (!action) throw new Error("Expected a slider action");
  host.value = 20;
  host.dispatchEvent(new w.Event("input"));
  expect([host.value, value]).toEqual([override ?? 20, override]);
  host.dispatchEvent(new w.Event("change"));
  expect(published).toEqual([20]);
  action.destroy?.();
});

test("the slider writes new bounds before a value outside the old range", () => {
  const doc = setup('<m-slider min="10" max="50"></m-slider>');
  const host = doc.querySelector("m-slider")!;
  const action = adapter(sliderElement.spec, defineSlider, false, prepareSliderDefaults).action(host, {
    props: {}, live: { value: 25 }, set: {},
  });
  if (!action) throw new Error("Expected a slider action");
  expect([host.getAttribute("min"), host.getAttribute("max")]).toEqual(["10", "50"]);
  action.update?.({ props: { min: 0, max: 200 }, live: { value: 150 }, set: {} });
  expect([host.getAttribute("min"), host.getAttribute("max"), host.value]).toEqual(["0", "200", 150]);
  action.update?.({ props: {}, live: { value: 25 }, set: {} });
  expect([host.hasAttribute("min"), host.hasAttribute("max")]).toEqual([false, false]);
  action.destroy?.();
});

test("both handles can move past the old maximum in the same update", () => {
  const doc = setup("<m-slider></m-slider>");
  const host = doc.querySelector("m-slider")!;
  const runtime = adapter(sliderElement.spec, defineSlider, false, prepareSliderDefaults);
  const action = runtime.action(host, {
    props: { range: true, max: 100 }, live: { value: 25, secondValue: 75 }, set: {},
  });
  if (!action) throw new Error("Expected a slider action");
  expect([host.value, host.secondValue]).toEqual([25, 75]);
  action.update?.({
    props: { range: true, max: 200 }, live: { value: 120, secondValue: 160 }, set: {},
  });
  expect([host.getAttribute("max"), host.value, host.secondValue]).toEqual(["200", 120, 160]);
  action.destroy?.();
});

test("adopts a range slider changed after upgrade but before hydration", () => {
  const doc = setup('<m-slider data-mtrl-ssr value="25" range second-value="75"></m-slider>');
  const host = doc.querySelector("m-slider")!;
  defineSlider();
  const [, upper] = host.shadowRoot!.querySelectorAll('[role="slider"]');
  key(upper, "ArrowRight");
  expect(host.secondValue).toBe(76);
  let value = 30; // The app updated the lower handle after rendering the HTML.
  let secondValue = 75;
  adapter(sliderElement.spec, defineSlider).action(host, {
    props: { range: true }, live: { value, secondValue },
    set: {
      value: next => { value = Number(next); },
      secondValue: next => { secondValue = Number(next); },
    },
  });
  expect([host.value, host.secondValue, value, secondValue]).toEqual([30, 76, 30, 76]);
});

test("releasing a Svelte range prop restores the configured range and both handle values", () => {
  const doc = setup("<m-slider></m-slider>");
  const host = doc.querySelector("m-slider")!;
  const runtime = adapter(sliderElement.spec, defineSlider, false, prepareSliderDefaults);
  setComponentDefaults("slider", { range: true });
  try {
    const action = runtime.action(host, {
      props: { range: true, min: 10, max: 90, step: 5 }, live: { value: 25, secondValue: 75 }, set: {},
    });
    expect([host.value, host.secondValue]).toEqual([25, 75]);
    if (!action) throw new Error("Expected a slider action");
    action.update?.({
      props: { range: undefined, min: 10, max: 90, step: 5 }, live: { value: 30, secondValue: 80 }, set: {},
    });
    expect(host.hasAttribute("range")).toBe(false);
    expect([host.value, host.secondValue]).toEqual([30, 80]);
    action.destroy?.();
  } finally {
    clearGlobalDefaults();
  }
});

test("adopts a select changed after upgrade but before hydration", async () => {
  const doc = setup(`<m-select data-mtrl-ssr value="a"><m-select-option value="a">A</m-select-option>
    <m-select-option value="b">B</m-select-option></m-select>`);
  const host = doc.querySelector("m-select")!;
  const define = defineElement(selectElement.spec).define;
  define();
  const input = host.shadowRoot!.querySelector("input")!;
  host.component!.open("keyboard");
  expect(host.component!.isOpen()).toBe(true);
  await new Promise<void>((resolve, reject) => {
    const ready = () => {
      if (!host.shadowRoot!.querySelector('[role="option"]') && !doc.querySelector('[role="option"]')) return;
      clearTimeout(timeout);
      observer.disconnect();
      resolve();
    };
    const observer = new w.MutationObserver(ready);
    const timeout = setTimeout(() => {
      observer.disconnect();
      reject(new Error("Select options did not mount"));
    }, 1000);
    observer.observe(host.shadowRoot!, { childList: true, subtree: true });
    observer.observe(doc.body, { childList: true, subtree: true });
    ready();
  });
  key(input, "ArrowDown");
  key(input, "Enter");
  expect(host.value).toBe("b");
  let value = "a";
  adapter(selectElement.spec, define).action(host, {
    props: {}, live: { value }, set: { value: next => { value = String(next); } },
  });
  expect([host.value, value]).toEqual(["b", "b"]);
});

test.each([false, true])("adopts a form value restored by the browser (after upgrade=%p)", (upgraded) => {
  const prefix = upgraded ? "restore-upgraded" : "restore-declared";
  const name = `${prefix}-text-field`;
  const doc = setup(`<${name} label="Name" value="Ada" data-mtrl-ssr></${name}>`);
  const host = doc.querySelector<HTMLElement & { value: string; formStateRestoreCallback(state: string): void }>(name)!;
  const define = () => defineTextField({ prefix });
  if (upgraded) {
    define();
    host.formStateRestoreCallback("Grace");
  } else {
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = '<input part="input" value="Ada" data-mtrl-text-origin="editable">';
    Object.defineProperty(host, "attachShadow", {
      value: () => { root.replaceChildren(); return root; },
    });
    // Browser autofill can change the native control before the element is defined.
    root.querySelector("input")!.value = "Grace";
  }
  expect(doc.activeElement === doc.body).toBe(true);
  let value = "Ada";
  adapter(textFieldElement.spec, define).action(host, {
    props: {}, live: { value }, set: { value: next => { value = String(next); } },
  });
  expect([host.value, value]).toEqual(["Grace", "Grace"]);
});
