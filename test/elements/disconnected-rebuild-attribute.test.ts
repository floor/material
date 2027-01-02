// test/elements/disconnected-rebuild-attribute.test.ts
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import {
  createElementClass,
  defineElement,
  type Config,
  type ElementComponent,
  type ElementSpec,
} from "../../src/elements/define";
import { registerStyles } from "../../src/elements/styles";
import { tooltipElement, type TooltipElement } from "../../src/elements/tooltip";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  customElements: dom.window.customElements,
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

interface FakeField extends ElementComponent {
  mode: string;
  labelPosition: string;
  value: string;
}

const fakeSpec: ElementSpec<FakeField> = {
  name: "fake-field",
  styles: [],
  model: "value",
  create(config: Config): FakeField {
    return {
      element: dom.window.document.createElement("div"),
      mode: (config.mode as string) ?? "scroll",
      labelPosition: (config.labelPosition as string) ?? "bottom",
      value: (config.value as string) ?? "1",
      destroy() {},
    };
  },
  attributes: {
    size: { type: "string", config: "size" },
    mode: {
      type: "string",
      config: "mode",
      update(c, v) {
        c.mode = String(v ?? "scroll");
      },
    },
    "label-position": {
      type: "string",
      config: "labelPosition",
    },
    value: {
      type: "string",
      config: "value",
      update(c, v) {
        c.value = String(v ?? "1");
      },
    },
  },
  properties: {
    mode: {
      get: (c) => c.mode,
      set: (c, v) => {
        c.mode = String(v);
      },
      config: "mode",
    },
    labelPosition: {
      get: (c) => c.labelPosition,
      set: (c, v) => {
        c.labelPosition = String(v);
      },
      config: "labelPosition",
    },
    value: {
      get: (c) => c.value,
      set: (c, v) => {
        c.value = String(v);
      },
      config: "value",
    },
  },
};

type FakeHost = HTMLElement & {
  getProperty: (name: string) => unknown;
  setProperty: (name: string, value: unknown) => void;
};

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({ button: "", tooltip: "", ripple: "" });
  // The shared definition caches its constructor against the first DOM's HTMLElement.
  defineElement(tooltipElement.spec).define({ prefix: "rebuild" });
  dom.window.customElements.define(
    "test-fake-field",
    createElementClass(fakeSpec),
  );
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

describe("disconnected rebuild preserves later attribute changes (#2653)", () => {
  test("attribute changed after a disconnected rebuild is not overwritten on reconnect", () => {
    const field = dom.window.document.createElement("test-fake-field") as FakeHost;
    dom.window.document.body.append(field);
    expect(field.getProperty("mode")).toBe("scroll");

    field.remove();
    field.setAttribute("size", "large"); // triggers #rebuild(true) while disconnected
    field.setAttribute("mode", "input"); // must win over queued "scroll"
    dom.window.document.body.append(field);

    expect(field.getProperty("mode")).toBe("input");
  });

  test("rebuilding attribute with a matching live property reflects the new value on reconnect", () => {
    const field = dom.window.document.createElement("test-fake-field") as FakeHost;
    field.setAttribute("label-position", "bottom");
    dom.window.document.body.append(field);
    expect(field.getProperty("labelPosition")).toBe("bottom");

    field.remove();
    field.setAttribute("label-position", "top");
    dom.window.document.body.append(field);

    expect(field.getProperty("labelPosition")).toBe("top");
  });

  test("a connected rebuild takes the new attribute instead of replaying the old property", () => {
    const field = dom.window.document.createElement("test-fake-field") as FakeHost;
    dom.window.document.body.append(field);
    expect(field.getProperty("labelPosition")).toBe("bottom");
    field.setAttribute("label-position", "top");
    expect(field.getProperty("labelPosition")).toBe("top");
  });

  test("dirty model property still wins over its backing attribute across a disconnected rebuild", () => {
    const field = dom.window.document.createElement("test-fake-field") as FakeHost;
    dom.window.document.body.append(field);
    field.setProperty("value", "user-edited");

    field.remove();
    field.setAttribute("size", "large");
    field.setAttribute("value", "attr-default");
    dom.window.document.body.append(field);

    expect(field.getProperty("value")).toBe("user-edited");
  });
});

test.each(["a", "d"])("a target set to %s after ordinary removal wins over for", async id => {
  const a = document.createElement("button");
  const b = document.createElement("button");
  const d = document.createElement("button");
  a.id = "a";
  b.id = "b";
  d.id = "d";
  const host = document.createElement("rebuild-tooltip") as TooltipElement;
  host.setAttribute("text", "Help");
  host.setAttribute("for", "a");
  document.body.append(a, b, d, host);
  expect(host.target).toBe(a);
  host.remove();
  await Promise.resolve();
  expect(host.component).toBeNull();
  host.setAttribute("for", "b");
  const target = id === "a" ? a : d;
  host.target = target;
  document.body.append(host);
  expect(host.target?.id).toBe(id);
  expect(target.getAttribute("aria-describedby")).toBe(host.id);
  expect(b.hasAttribute("aria-describedby")).toBe(false);
});

for (const detached of [true, false]) {
  test.each([
    ["the tooltip follows for", undefined, false, "b", "c"],
    ["an explicit tooltip target wins over for", "d", false, "d", "d"],
    ["clearing the target restores for", "d", true, "b", "c"],
    ["an explicit target matching for stays explicit", "a", false, "a", "a"],
  ] as const)(`%s across a ${detached ? "detached" : "connected"} rebuild`, (_, target, clear, first, second) => {
    const a = document.createElement("button");
    const b = document.createElement("button");
    const c = document.createElement("button");
    const d = document.createElement("button");
    a.id = "a";
    b.id = "b";
    c.id = "c";
    d.id = "d";
    const host = document.createElement("rebuild-tooltip") as TooltipElement;
    host.setAttribute("text", "Help");
    host.setAttribute("for", "a");
    document.body.append(a, b, c, d, host);
    if (target) host.target = target === "a" ? a : d;
    expect(host.target?.id).toBe(target ?? "a");
    if (clear) {
      host.target = null;
      expect(host.target).toBe(a);
    }

    if (detached) host.remove();
    host.setAttribute("variant", "rich");
    if (detached) expect(host.component).toBeNull();
    if (detached) expect(host.target).toBe(target === "d" && !clear ? d : a);
    host.setAttribute("for", "b");
    if (detached) document.body.append(host);
    const described = () => [a, b, c, d].filter(node => node.getAttribute("aria-describedby") === host.id).map(node => node.id);
    const reconnected = [host.target?.id, described()];
    host.setAttribute("for", "c");
    expect([reconnected, [host.target?.id, described()]]).toEqual([[first, [first]], [second, [second]]]);
  });
}
