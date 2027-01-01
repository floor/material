// test/elements/define-shared-isolation.test.ts
//
// The wrapper's callbacks are shared per element class: the dirty marker and
// the activate listener resolve the host from the event's current target, the
// children and parts observers from a per-class WeakMap keyed by the single
// observer each instance owns. Two instances of one class must stay isolated:
// an event, a light-DOM change and a click each reach exactly one host.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { checkboxElement } from "../../src/elements/checkbox";
import { createElementClass, defineElement, type ElementComponent, type ElementSpec } from "../../src/elements/define";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MouseEvent: dom.window.MouseEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

type CheckboxHost = HTMLElement & { dirty: boolean; getProperty: (name: string) => unknown };

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("iso-checkbox", createElementClass(checkboxElement.spec as ElementSpec<ElementComponent>));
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

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

/** Waits for a condition, so a mutation record delivered late still lands. */
const waitFor = async (condition: () => boolean): Promise<void> => {
  const deadline = Date.now() + 500;
  while (!condition() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
};

const slotIn = (host: Element): HTMLSlotElement | null => host.shadowRoot?.querySelector("slot") ?? null;

test("a custom element's setup reads its spec as the receiver", () => {
  let name: string | undefined;
  const definition = defineElement({
    name: "receiver-probe",
    styles: [],
    create: () => ({ element: document.createElement("div"), destroy() {} }),
    setup() { name = this?.name; },
  });
  dom.window.customElements.define("test-receiver-probe", definition.element);
  document.body.append(document.createElement("test-receiver-probe"));
  expect(name).toBe("receiver-probe");
});

describe("shared per-class callbacks stay per instance", () => {
  test("a change event marks only its own host dirty", async () => {
    const first = document.createElement("iso-checkbox") as CheckboxHost;
    const second = document.createElement("iso-checkbox") as CheckboxHost;
    document.body.append(first, second);
    await flush();
    expect(first.dirty).toBe(false);
    expect(second.dirty).toBe(false);

    first.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    expect(first.dirty).toBe(true);
    expect(second.dirty).toBe(false);
  });

  test("light-DOM content places a slot on only its own host", async () => {
    const first = document.createElement("iso-checkbox") as CheckboxHost;
    const second = document.createElement("iso-checkbox") as CheckboxHost;
    document.body.append(first, second);
    await flush();
    expect(slotIn(first)).toBeNull();
    expect(slotIn(second)).toBeNull();

    first.append(document.createTextNode("Accept"));
    await waitFor(() => slotIn(first) !== null);
    expect(slotIn(first), "the host that gained content places its slot").not.toBeNull();
    expect(slotIn(second), "the untouched host gains nothing").toBeNull();
  });

  test("a click on one host activates only its own control", async () => {
    const first = document.createElement("iso-checkbox") as CheckboxHost;
    const second = document.createElement("iso-checkbox") as CheckboxHost;
    document.body.append(first, second);
    await flush();
    expect(first.getProperty("checked")).toBeFalsy();
    expect(second.getProperty("checked")).toBeFalsy();

    first.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, composed: true }));
    await flush();
    expect(first.getProperty("checked")).toBe(true);
    expect(second.getProperty("checked")).toBeFalsy();
  });
});
