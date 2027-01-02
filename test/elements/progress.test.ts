import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import { progressElement, type ProgressElement } from "../../src/elements/progress";
import { createElementClass } from "../../src/elements/define";
import type { ProgressInternals } from "../../src/components/progress/types";

// <m-progress>: the attributes of src/elements/progress.ts on the live custom
// element. jsdom has no canvas 2D context, so the context is a stub; the
// assertions read the element's state, its aria attributes and the shadow DOM.
const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true, url: "http://localhost/" });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLCanvasElement: dom.window.HTMLCanvasElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: () => 1,
  cancelAnimationFrame: () => {},
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.HTMLCanvasElement.prototype.getContext = (() => ({
    clearRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    arc() {}, stroke() {}, fill() {}, fillRect() {}, setTransform() {}, scale() {},
  })) as unknown as typeof dom.window.HTMLCanvasElement.prototype.getContext;
  dom.window.customElements.define("test-progress", createElementClass(progressElement.spec));
});

afterEach(async () => {
  clearGlobalDefaults();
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

const make = (attributes: Record<string, string> = {}): ProgressElement => {
  const host = document.createElement("test-progress") as ProgressElement;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  dom.window.document.body.append(host);
  return host;
};
const bar = (host: ProgressElement): HTMLElement =>
  host.shadowRoot!.querySelector("[role='progressbar']") as HTMLElement;
const labelText = (host: ProgressElement): string | null =>
  host.shadowRoot!.querySelector(".mtrl-progress__label")?.textContent ?? null;
const canvasHeight = (host: ProgressElement): string =>
  (host.shadowRoot!.querySelector("canvas") as HTMLElement).style.height;
const stopIndicator = (host: ProgressElement): boolean =>
  (host.component as unknown as ProgressInternals).getStopIndicator();

describe("<m-progress>: value and buffer", () => {
  test("max=0 announces the empty range on mount", () => {
    const host = make({ max: "0", "show-label": "" });
    expect(host.component!.getMax()).toBe(0);
    expect(labelText(host)).toBe("0%");
    expect(bar(host).getAttribute("aria-valuemax")).toBe("0");
    expect(bar(host).getAttribute("aria-valuenow")).toBe("0");
    expect(bar(host).getAttribute("aria-valuetext")).toBe("0%");
  });

  test("changing max to zero rebuilds with the clamped announcement", () => {
    const host = make({ value: "50", "show-label": "" });
    expect(bar(host).getAttribute("aria-valuemax")).toBe("100");
    expect(bar(host).hasAttribute("aria-valuetext")).toBe(false);
    host.setAttribute("max", "0");
    expect(host.component!.getValue()).toBe(0);
    expect(labelText(host)).toBe("0%");
    expect(bar(host).getAttribute("aria-valuenow")).toBe("0");
    expect(bar(host).getAttribute("aria-valuemax")).toBe("0");
    expect(bar(host).getAttribute("aria-valuetext")).toBe("0%");
  });

  test("the attributes set the initial state and update it live", () => {
    const host = make({ value: "40", buffer: "60" });
    const component = host.component!;
    expect(component.getValue()).toBe(40);
    expect(component.getBuffer()).toBe(60);
    expect(bar(host).getAttribute("aria-valuenow")).toBe("40");

    host.setAttribute("value", "70");
    host.setAttribute("buffer", "80");
    expect(component.getValue()).toBe(70);
    expect(component.getBuffer()).toBe(80);
    expect(bar(host).getAttribute("aria-valuenow")).toBe("70");
  });

  test("the value property writes the same state as the attribute", () => {
    const host = make({ value: "40" });
    host.value = 25;
    expect(host.component!.getValue()).toBe(25);
    expect(bar(host).getAttribute("aria-valuenow")).toBe("25");
  });
});

describe("<m-progress>: indeterminate", () => {
  test("the attribute and the property toggle the state live and remove aria-valuenow while indeterminate", () => {
    const host = make({ value: "40", indeterminate: "" });
    const component = host.component!;
    expect(component.isIndeterminate()).toBe(true);
    expect(bar(host).getAttribute("aria-valuenow")).toBeNull();
    expect(bar(host).classList.contains("mtrl-progress--indeterminate")).toBe(true);

    host.removeAttribute("indeterminate");
    expect(component.isIndeterminate()).toBe(false);
    expect(bar(host).getAttribute("aria-valuenow")).toBe("40");
    expect(bar(host).classList.contains("mtrl-progress--indeterminate")).toBe(false);

    host.setAttribute("indeterminate", "");
    expect(component.isIndeterminate()).toBe(true);
    expect(bar(host).getAttribute("aria-valuenow")).toBeNull();

    host.indeterminate = false;
    expect(component.isIndeterminate()).toBe(false);
    expect(bar(host).getAttribute("aria-valuenow")).toBe("40");
  });
});

describe("<m-progress>: thickness", () => {
  test("the attribute accepts thin, thick and a pixel number, and falls back to thin for an invalid value", () => {
    const cases: [string, number][] = [
      ["thin", 4],
      ["thick", 8],
      ["12", 12],
      ["bogus", 4],
      ["", 4],
    ];
    for (const [value, pixels] of cases) {
      const host = make({ thickness: value });
      expect(host.component!.getThickness()).toBe(pixels);
      expect(canvasHeight(host)).toBe(`${pixels}px`);
    }
  });

  test("a live change updates the thickness and the canvas height", () => {
    const host = make({ thickness: "thick" });
    const component = host.component!;
    expect(component.getThickness()).toBe(8);
    expect(canvasHeight(host)).toBe("8px");

    host.setAttribute("thickness", "thin");
    expect(component.getThickness()).toBe(4);
    expect(canvasHeight(host)).toBe("4px");

    host.setAttribute("thickness", "20");
    expect(component.getThickness()).toBe(20);
    expect(canvasHeight(host)).toBe("20px");

    host.setAttribute("thickness", "bogus");
    expect(component.getThickness()).toBe(4);
    expect(canvasHeight(host)).toBe("4px");
  });
});

describe("<m-progress>: shape", () => {
  test("the attribute sets flat and wavy", () => {
    const flat = make({ shape: "flat", indeterminate: "" });
    expect(flat.component!.getShape()).toBe("flat");
    expect(bar(flat).classList.contains("mtrl-progress--wavy")).toBe(false);

    const wavy = make({ shape: "wavy", indeterminate: "" });
    expect(wavy.component!.getShape()).toBe("wavy");
    expect(bar(wavy).classList.contains("mtrl-progress--wavy")).toBe(true);
  });

  test("an unknown initial shape normalizes to flat", () => {
    const host = make({ shape: "bogus", indeterminate: "" });
    expect(host.component!.getShape()).toBe("flat");
    expect(bar(host).classList.contains("mtrl-progress--wavy")).toBe(false);
    expect(bar(host).classList.contains("mtrl-progress--bogus")).toBe(false);
  });

  test("a live change reads back the requested shape and keeps the wavy class in sync", () => {
    const host = make({ shape: "flat", indeterminate: "" });
    const component = host.component!;

    host.setAttribute("shape", "wavy");
    expect(component.getShape()).toBe("wavy");
    expect(bar(host).classList.contains("mtrl-progress--wavy")).toBe(true);

    host.setAttribute("shape", "bogus");
    expect(component.getShape()).toBe("flat");
    expect(bar(host).classList.contains("mtrl-progress--wavy")).toBe(false);
    expect(bar(host).classList.contains("mtrl-progress--bogus")).toBe(false);

    host.setAttribute("shape", "wavy");
    expect(component.getShape()).toBe("wavy");
    expect(bar(host).classList.contains("mtrl-progress--wavy")).toBe(true);

    host.setAttribute("shape", "flat");
    expect(component.getShape()).toBe("flat");
    expect(bar(host).classList.contains("mtrl-progress--wavy")).toBe(false);
  });
});

describe("<m-progress>: disabled", () => {
  test("the attribute sets the disabled state, aria-disabled and the disabled class, and clears them live", () => {
    const host = make({ disabled: "" });
    const component = host.component!;
    expect(component.isDisabled()).toBe(true);
    expect(bar(host).getAttribute("aria-disabled")).toBe("true");
    expect(bar(host).classList.contains("mtrl-progress--disabled")).toBe(true);

    host.removeAttribute("disabled");
    expect(component.isDisabled()).toBe(false);
    expect(bar(host).getAttribute("aria-disabled")).toBeNull();
    expect(bar(host).classList.contains("mtrl-progress--disabled")).toBe(false);

    host.setAttribute("disabled", "");
    expect(component.isDisabled()).toBe(true);
    expect(bar(host).getAttribute("aria-disabled")).toBe("true");
  });
});

describe("<m-progress>: show-label", () => {
  test("the attribute shows the percentage label of the current value and hides it again", () => {
    const host = make({ value: "40" });
    expect(labelText(host)).toBeNull();

    host.setAttribute("show-label", "");
    expect(labelText(host)).toBe("40%");

    host.setAttribute("value", "55");
    expect(labelText(host)).toBe("55%");

    host.removeAttribute("show-label");
    expect(labelText(host)).toBeNull();

    host.setAttribute("show-label", "");
    expect(labelText(host)).toBe("55%");

    host.setAttribute("value", "70");
    expect(labelText(host)).toBe("70%");
  });
});

describe("<m-progress>: hide-stop-indicator and showStopIndicator", () => {
  test("a hidden stop indicator default survives attribute removal and a rebuild", () => {
    const setDefaults = setComponentDefaults as (name: string, config: object) => void;
    setDefaults("progress", { showStopIndicator: false });
    const host = make({ value: "30" });
    const initial = stopIndicator(host);
    host.setAttribute("hide-stop-indicator", "");
    const hidden = stopIndicator(host);
    host.removeAttribute("hide-stop-indicator");
    const restored = stopIndicator(host);
    const component = host.component;
    host.setAttribute("max", "200");
    expect(host.component).not.toBe(component);
    expect([initial, hidden, restored, stopIndicator(host)]).toEqual([false, false, false, false]);
  });

  test("the attribute hides the stop indicator while present and the property controls it too", () => {
    const host = make({ value: "30", "hide-stop-indicator": "" });
    expect(stopIndicator(host)).toBe(false);
    expect(host.showStopIndicator).toBe(false);

    host.removeAttribute("hide-stop-indicator");
    expect(stopIndicator(host)).toBe(true);
    expect(host.showStopIndicator).toBe(true);

    host.showStopIndicator = false;
    expect(stopIndicator(host)).toBe(false);
    expect(host.showStopIndicator).toBe(false);

    host.showStopIndicator = true;
    expect(stopIndicator(host)).toBe(true);
    expect(host.showStopIndicator).toBe(true);

    host.setAttribute("hide-stop-indicator", "");
    expect(stopIndicator(host)).toBe(false);
    expect(host.showStopIndicator).toBe(false);
  });
});
