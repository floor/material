// test/ssr/construct.fixture.ts
import { installGlobals } from "../dom-globals";
import { expect, test, beforeEach, afterEach } from "bun:test";
import * as linkedom from "linkedom";
import { cases } from "../../scripts/fixtures/preupgrade-cases";

const view = linkedom.parseHTML("<!doctype html><html><head></head><body></body></html>");
// Install only linkedom's DOM, without layout, animation or observer shims.
const globals = {
  ...Object.fromEntries(Object.entries(linkedom).filter(
    ([name, value]) => typeof value === "function" && /^[A-Z]/.test(name),
  )),
  window: view,
  self: view,
  document: view.document,
  customElements: view.customElements,
  MutationObserver: view.MutationObserver,
};

// Import and register with the DOM installed: element classes extend its HTMLElement.
const { elements, setHTML } = await (async () => {
  const restoreDOM = installGlobals(globals);
  try {
    const { defineAll, elements } = await import("../../src/elements");
    const { setHTML } = await import("../../src/core/dom/html");
    defineAll();
    return { elements, setHTML };
  } finally {
    restoreDOM();
  }
})();

let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  restoreDOM = installGlobals(globals);
});
afterEach(() => restoreDOM?.());

test("the server DOM has no browser-only APIs", () => {
  for (const name of ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "ResizeObserver", "matchMedia"]) {
    expect(Reflect.get(globalThis, name), name).toBeUndefined();
    expect(Reflect.get(view, name), name).toBeUndefined();
  }
  expect(view.HTMLElement.prototype.attachInternals).toBeUndefined();
});

test("default fixtures cover all 39 registered elements", () => {
  expect(Object.keys(elements)).toHaveLength(39);
  expect(cases.filter(({ variant }) => variant === "default").map(({ element }) => element).sort())
    .toEqual(Object.values(elements).map(({ spec }) => spec.name).sort());
});

for (const { spec } of Object.values(elements)) {
  test(`${spec.name} constructs and cleans up without browser-only APIs`, async () => {
    const fixture = cases.find(({ element, variant }) => element === spec.name && variant === "default");
    expect(fixture).toBeDefined();
    const container = document.createElement("div");
    try {
      setHTML(container, fixture!.html);
      document.body.append(container); // connectedCallback builds the real factory.
      const host = container.firstElementChild as HTMLElement & { component: unknown };
      expect(host.component).toBeTruthy();
      expect(host.shadowRoot?.childElementCount).toBeGreaterThan(0);
      // Include construction's deferred work (notably tabs' 50 ms timer).
      await new Promise((resolve) => setTimeout(resolve, 60));
    } finally {
      container.remove();
      // Element teardown runs in a microtask after disconnection.
      await Promise.resolve();
    }
  });
}
