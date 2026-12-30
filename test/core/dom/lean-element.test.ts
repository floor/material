import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { parseHTML } from "linkedom";
import { installGlobals } from "../../dom-globals";
import { createBase, withElement } from "../../../src/core/compose/component";
import {
  createElement,
  createSVGElement,
  removeEventHandlers,
  type CreateElementOptions,
  type ForwardedEventPayload,
} from "../../../src/core/dom/create";

let dom: JSDOM;
let restore: (() => void) | undefined;

beforeEach(() => {
  dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
  restore = installGlobals({
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent,
    CustomEvent: dom.window.CustomEvent,
  }, () => dom.window.close());
});

afterEach(() => {
  restore?.();
  restore = undefined;
});

type EventCall = { type: string; passive: boolean; removed: boolean };

const captureEvents = () => {
  const calls: EventCall[] = [];
  const proto = dom.window.Element.prototype;
  const add = proto.addEventListener;
  const remove = proto.removeEventListener;
  proto.addEventListener = function (this: Element, type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions | boolean) {
    calls.push({ type, passive: !!(typeof options === "object" && options?.passive), removed: false });
    return add.call(this, type, listener, options);
  } as typeof proto.addEventListener;
  proto.removeEventListener = function (this: Element, type: string, listener: EventListenerOrEventListenerObject, options?: EventListenerOptions | boolean) {
    const call = calls.find((entry) => entry.type === type && !entry.removed);
    if (call) call.removed = true;
    return remove.call(this, type, listener, options);
  } as typeof proto.removeEventListener;
  return {
    calls,
    restore() { proto.addEventListener = add; proto.removeEventListener = remove; },
  };
};

const snapshot = (element: Element) => ({
  namespace: element.namespaceURI,
  outer: element.outerHTML,
  attrs: [...element.attributes].map((attr) => [attr.name, attr.value]),
  style: (element as HTMLElement).style?.cssText ?? "",
  children: [...element.children].map((child) => child.outerHTML),
  text: element.textContent,
});

const classesOf = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  return typeof value === "string" ? [value] : [];
};

describe("withElement lean element builder", () => {
  test("old createElement/createSVGElement vs lean builder table", () => {
    const table: Array<{
      name: string;
      options: CreateElementOptions;
      svg?: boolean;
      expectEvents?: string[];
      dispatch?: string[];
      expectWarning?: boolean;
      publicOnly?: boolean;
      note?: (publicElement: Element, leanElement?: Element) => void;
    }> = [
      {
        name: "all withElement fields and balanced class tokens",
        options: {
          tag: "button",
          id: "probe",
          name: "field",
          title: "Title <b>&\"",
          tabIndex: -1,
          style: { color: "red", marginTop: "4px" },
          data: { kind: "probe", value: "1" },
          role: "button",
          ariaLabel: "Label <x>",
          ariaDescribedBy: "described",
          ariaLabelledBy: "labelled",
          ariaHidden: false,
          className: ["  mtrl-probe  ", "extra  spaced", "extra", "", "spaced", "mtrl-probe"],
          attributes: {
            "aria-x": "a&b",
            "data-extra": "x",
            disabled: false,
            hidden: true,
            title: "Attr <title>",
          },
        },
      },
      {
        name: "name only on nameable tags (button)",
        options: { tag: "button", name: "field" },
      },
      {
        name: "name omitted on non-nameable tags (div)",
        options: { tag: "div", name: "field" },
      },
      {
        name: "unsafe URLs and boolean/omitted attributes",
        options: {
          tag: "a",
          attributes: {
            href: " javascript:alert(1)",
            src: "data:text/html,<script>alert(1)</script>",
            action: "https://example.test/ok",
            formaction: "/relative",
            poster: "mailto:user@example.test",
            disabled: false,
            checked: true,
            required: false,
            title: "T",
          },
        },
      },
      {
        name: "forwardEvents click/focus/touch with passive options and cleanup",
        options: {
          tag: "div",
          forwardEvents: {
            click: true,
            focus: false,
            keydown: (context, event) => context.element === event.target,
            touchstart: true,
            touchmove: true,
            touchend: true,
          },
        },
        expectEvents: ["click", "keydown", "touchstart", "touchmove", "touchend"],
      },
      {
        name: "forwardEvents condition throw warns once and drops that event",
        options: {
          tag: "div",
          forwardEvents: {
            click: () => { throw new Error("condition failed"); },
            mouseover: true,
          },
        },
        expectEvents: ["mouseover"],
        dispatch: ["click", "mouseover"],
        expectWarning: true,
      },
      {
        name: "html/text options stay public builder only (withElement ignores them)",
        options: {
          tag: "div",
          text: '<img src=x onerror="boom"> & "quoted"',
        },
        publicOnly: true,
        note: (publicElement) => {
          expect(publicElement.textContent).toBe('<img src=x onerror="boom"> & "quoted"');
          expect(publicElement.querySelector("img")).toBeNull();
          expect(publicElement.innerHTML).toContain("&lt;img");
          // withElement's options never passed html/text; it must not inject markup.
          const component = withElement({ text: '<img src=x onerror="boom">' } as never)(createBase({}));
          expect(component.element.innerHTML).toBe("");
          expect(component.element.querySelector("img")).toBeNull();
          component.destroy();
        },
      },
      {
        name: "SVG public builder keeps text/attributes/events/container/cleanup",
        options: {
          tag: "svg",
          text: "<not-html>&",
          id: "icon",
          attributes: { viewBox: "0 0 24 24", "aria-hidden": "true", href: "javascript:alert(1)" },
          forwardEvents: { click: true, touchstart: true },
        },
        svg: true,
        expectEvents: ["click", "touchstart"],
        publicOnly: true,
        note: (svg) => {
          expect(svg.namespaceURI).toBe("http://www.w3.org/2000/svg");
          expect(svg.textContent).toBe("<not-html>&");
          expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
          expect(svg.getAttribute("href")).toBe("");
        },
      },
    ];

    for (const row of table) {
      type RunResult = {
        element: Element;
        dom: ReturnType<typeof snapshot>;
        emitted: string[];
        warnings: string[];
        listeners: Array<readonly [string, boolean]>;
        handlersBefore: boolean;
        removed?: boolean;
        listenerCallsRemoved?: boolean;
        emittedAfterRemove?: number;
        emittedAfterRemoveDispatch?: number;
      };
      const run = (lean: boolean): RunResult => {
        const events = captureEvents();
        const warnings: string[] = [];
        const emitted: string[] = [];
        const originalWarn = console.warn;
        console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
        let destroy: (() => void) | undefined;
        let element: Element;
        try {
          const emit = (name: string, _payload: ForwardedEventPayload) => emitted.push(name);
          if (lean) {
            const base = createBase({ componentName: "probe", prefix: "mtrl" }) as ReturnType<typeof createBase> & {
              emit?: (name: string, payload: ForwardedEventPayload) => void;
            };
            base.emit = emit;
            const component = withElement(row.options as never)(base);
            element = component.element;
            destroy = () => component.destroy();
          } else if (row.svg) {
            element = createSVGElement({
              ...row.options,
              context: row.options.forwardEvents ? { emit } : undefined,
            } as unknown as Parameters<typeof createSVGElement>[0]);
          } else {
            element = createElement({
              ...row.options,
              className: ["mtrl-probe", ...classesOf(row.options.className)],
              forwardEvents: row.options.forwardEvents ?? {},
              context: { emit },
            });
          }
          for (const type of row.dispatch ?? row.expectEvents ?? []) {
            element.dispatchEvent(new dom.window.Event(type, { bubbles: true }));
          }
          const handlersBefore = !!(element as unknown as { __eventHandlers?: unknown }).__eventHandlers;
          const snapshotResult = {
            element,
            dom: snapshot(element),
            emitted: [...emitted],
            warnings: [...warnings],
            listeners: events.calls.map((call) => [call.type, call.passive] as const),
            handlersBefore,
          };
          if (row.expectEvents?.length) {
            if (lean) destroy?.();
            else removeEventHandlers(element as HTMLElement);
            const emittedAfterRemove = emitted.length;
            element.dispatchEvent(new dom.window.Event("click", { bubbles: true }));
            return {
              ...snapshotResult,
              removed: (element as unknown as { __eventHandlers?: unknown }).__eventHandlers === undefined,
              listenerCallsRemoved: events.calls.every((call) => call.removed),
              emittedAfterRemove,
              emittedAfterRemoveDispatch: emitted.length,
            };
          }
          return snapshotResult;
        } finally {
          destroy?.();
          console.warn = originalWarn;
          events.restore();
        }
      };

      const publicResult = run(false);
      expect(publicResult.emitted, `${row.name}: public emits`).toEqual(row.expectEvents ?? []);
      if (row.expectWarning) {
        expect(publicResult.warnings.some((line) => line.includes("Error in event condition"))).toBe(true);
      }
      let leanElement: Element | undefined;
      if (!row.publicOnly) {
        const leanResult = run(true);
        leanElement = leanResult.element;
        expect(leanResult.dom, row.name).toEqual(publicResult.dom);
        expect(leanResult.emitted, `${row.name}: lean emits`).toEqual(publicResult.emitted);
        expect(leanResult.warnings, `${row.name}: warnings`).toEqual(publicResult.warnings);
        expect(leanResult.listeners, `${row.name}: listeners`).toEqual(publicResult.listeners);
        expect(leanResult.handlersBefore, row.name).toBe(publicResult.handlersBefore);
        if (row.expectEvents?.length) {
          expect(leanResult.removed, `${row.name}: lean cleanup`).toBe(true);
          expect(publicResult.removed, `${row.name}: public cleanup`).toBe(true);
          expect(leanResult.listenerCallsRemoved, `${row.name}: lean listener removal`).toBe(true);
          expect(publicResult.listenerCallsRemoved, `${row.name}: public listener removal`).toBe(true);
          expect(leanResult.emittedAfterRemoveDispatch, row.name).toBe(leanResult.emittedAfterRemove);
          expect(publicResult.emittedAfterRemoveDispatch, row.name).toBe(publicResult.emittedAfterRemove);
        }
      }
      row.note?.(publicResult.element, leanElement);
    }
  });

  test("SVG public builder container appends and removeEventHandlers cleans up", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const emitted: string[] = [];
    const svg = createSVGElement({
      tag: "svg",
      id: "s",
      attributes: { viewBox: "0 0 10 10" },
      forwardEvents: { click: true, touchstart: true },
      context: { emit: (name) => emitted.push(name) },
      container: host,
    });
    expect(host.contains(svg)).toBe(true);
    expect((svg as unknown as { __eventHandlers?: Record<string, unknown> }).__eventHandlers?.click).toBeDefined();
    svg.dispatchEvent(new dom.window.Event("click", { bubbles: true }));
    expect(emitted).toEqual(["click"]);
    removeEventHandlers(svg);
    svg.dispatchEvent(new dom.window.Event("click", { bubbles: true }));
    expect(emitted).toEqual(["click"]);
  });

  test("withElement uses the lean path and keeps class/host cleanup semantics", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const component = withElement({
      tag: "button",
      componentName: "probe",
      id: "probe",
      name: "field",
      title: "Title",
      tabIndex: -1,
      style: { color: "red", marginTop: "4px" },
      data: { kind: "probe" },
      role: "button",
      ariaLabel: "Label",
      ariaDescribedBy: "described",
      ariaLabelledBy: "labelled",
      ariaHidden: false,
      className: ["extra  spaced", "extra"],
      attributes: { "data-extra": "x", disabled: false },
      forwardEvents: { click: true },
      parent: host,
    })(createBase({ componentName: "probe", prefix: "mtrl" }));
    expect(component.element.tagName).toBe("BUTTON");
    expect(component.element.className).toBe("mtrl-probe extra spaced");
    expect(component.element.id).toBe("probe");
    expect(component.element.getAttribute("name")).toBe("field");
    expect(component.element.getAttribute("aria-hidden")).toBe("false");
    expect(component.element.style.color).toBe("red");
    expect(component.element.dataset.kind).toBe("probe");
    expect(host.contains(component.element)).toBe(true);
    component.addClass("late", "extra");
    expect(component.element.classList.contains("late")).toBe(true);
    component.destroy();
    expect(host.contains(component.element)).toBe(false);
  });

  test("keeps the name attribute on uppercase tags in a linkedom/XML context", () => {
    const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const previousObserver = Object.getOwnPropertyDescriptor(globalThis, "MutationObserver");
    const { document: linkedomDocument } = parseHTML("<html><body></body></html>");
    const setGlobal = (name: string, value: unknown) => {
      Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    };
    setGlobal("document", linkedomDocument);
    setGlobal("MutationObserver", class { observe() {} disconnect() {} takeRecords() { return []; } });
    try {
      for (const tag of ["BUTTON", "INPUT"]) {
        const publicElement = createElement({ tag, name: "field" });
        expect(publicElement.getAttribute("name"), `public ${tag}`).toBe("field");
        const component = withElement({ tag, name: "field" } as never)(
          createBase({ componentName: "probe", prefix: "mtrl" }),
        );
        expect(component.element.getAttribute("name"), `withElement ${tag}`).toBe("field");
        component.destroy();
      }
    } finally {
      if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
      else delete (globalThis as unknown as Record<string, unknown>).document;
      if (previousObserver) Object.defineProperty(globalThis, "MutationObserver", previousObserver);
      else delete (globalThis as unknown as Record<string, unknown>).MutationObserver;
    }
  });

  test("pinned results from the baseline public builder", () => {
    // Captured from the public createElement/createSVGElement and withElement
    // in f6badfa6a, so a shared regression in both current paths still fails.
    const emitBase = () => {
      const base = createBase({ componentName: "probe", prefix: "mtrl" }) as ReturnType<typeof createBase> & {
        emit?: (name: string) => void;
      };
      base.emit = () => {};
      return base;
    };

    // Uppercase tag with name in a linkedom/XML context.
    const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const previousObserver = Object.getOwnPropertyDescriptor(globalThis, "MutationObserver");
    const { document: linkedomDocument } = parseHTML("<html><body></body></html>");
    Object.defineProperty(globalThis, "document", { value: linkedomDocument, configurable: true, writable: true });
    Object.defineProperty(globalThis, "MutationObserver", {
      value: class { observe() {} disconnect() {} takeRecords() { return []; } },
      configurable: true,
      writable: true,
    });
    try {
      for (const tag of ["BUTTON", "INPUT"]) {
        expect(createElement({ tag, name: "field" }).getAttribute("name"), `pinned public ${tag}`).toBe("field");
        const component = withElement({ tag, name: "field" } as never)(emitBase());
        expect(component.element.getAttribute("name"), `pinned withElement ${tag}`).toBe("field");
        component.destroy();
      }
    } finally {
      if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
      else delete (globalThis as unknown as Record<string, unknown>).document;
      if (previousObserver) Object.defineProperty(globalThis, "MutationObserver", previousObserver);
      else delete (globalThis as unknown as Record<string, unknown>).MutationObserver;
    }

    // The interactive touch class.
    const windowWithTouch = dom.window as unknown as { ontouchstart?: unknown };
    const previousTouch = windowWithTouch.ontouchstart;
    windowWithTouch.ontouchstart = null;
    try {
      const component = withElement({ tag: "div", componentName: "probe", interactive: true, className: ["extra"] })(
        emitBase(),
      );
      expect(component.element.className).toBe("mtrl-probe mtrl-interactive extra");
      component.destroy();
    } finally {
      if (previousTouch === undefined) delete windowWithTouch.ontouchstart;
      else windowWithTouch.ontouchstart = previousTouch;
    }

    // Parent append order: the new element goes after existing children.
    const host = document.createElement("div");
    host.innerHTML = '<span id="a"></span><span id="b"></span>';
    document.body.appendChild(host);
    const appended = withElement({ tag: "div", componentName: "probe", parent: host })(emitBase());
    expect([...host.children].map((child) => child.id || child.className)).toEqual(["a", "b", "mtrl-probe"]);
    appended.destroy();

    // Unknown keys: the public builder sets non-handler attributes, the
    // withElement options ignore them.
    const publicUnknown = createElement({ tag: "div", bogus: "x", "data-x": "y", onclick: "alert(1)" } as never);
    expect([...publicUnknown.attributes].map((attr) => [attr.name, attr.value])).toEqual([
      ["bogus", "x"],
      ["data-x", "y"],
    ]);
    const leanUnknown = withElement({ tag: "div", bogus: "x", "data-x": "y", onclick: "alert(1)" } as never)(emitBase());
    expect([...leanUnknown.element.attributes].map((attr) => [attr.name, attr.value])).toEqual([
      ["class", "mtrl-probe"],
    ]);
    leanUnknown.destroy();

    // __eventHandlers: withElement passes an empty forwardEvents object to the
    // builder when the emitter exists; without an emitter no bag is created.
    const handlersOf = (element: Element) =>
      Object.prototype.hasOwnProperty.call(element, "__eventHandlers")
        ? (element as unknown as { __eventHandlers?: unknown }).__eventHandlers
        : "absent";
    const withEmit = withElement({ tag: "div" })(emitBase());
    expect(handlersOf(withEmit.element)).toEqual({});
    withEmit.destroy();
    const withoutEmit = withElement({ tag: "div" })(createBase({ componentName: "probe", prefix: "mtrl" }));
    expect(handlersOf(withoutEmit.element)).toBe("absent");
    withoutEmit.destroy();
    const withForward = withElement({ tag: "div", forwardEvents: { click: true } })(emitBase());
    expect(Object.keys((withForward.element as unknown as { __eventHandlers: Record<string, unknown> }).__eventHandlers)).toEqual(["click"]);
    withForward.destroy();
    const withEmptyForward = withElement({ tag: "div", forwardEvents: {} } as never)(emitBase());
    expect(handlersOf(withEmptyForward.element)).toEqual({});
    withEmptyForward.destroy();
    expect(handlersOf(createElement({ tag: "div" }))).toBe("absent");
    expect(handlersOf(createElement({ tag: "div", context: { emit() {} } }))).toBe("absent");
    expect(handlersOf(createElement({ tag: "div", forwardEvents: {}, context: { emit() {} } }))).toEqual({});
  });

  test("withElement ignores html/text/onCreate/class aliases like before", () => {
    const component = withElement({
      tag: "div",
      componentName: "probe",
      className: "one  two one",
      text: '<img src=x onerror="boom">',
      html: "<b>raw</b>",
      class: "alias",
      onCreate: () => { throw new Error("must not run"); },
    } as never)(createBase({ componentName: "probe", prefix: "mtrl" }));
    expect(component.element.className).toBe("mtrl-probe one two");
    expect(component.element.innerHTML).toBe("");
    component.destroy();
  });

  test("withElement reads each option once through getters", () => {
    const reads: Record<string, number> = {};
    const options: Record<string, unknown> = {};
    const fields: Array<[string, unknown]> = [
      ["tag", "button"],
      ["componentName", "probe"],
      ["id", "probe-id"],
      ["name", "field"],
      ["title", "Title"],
      ["tabIndex", -1],
      ["style", { color: "red" }],
      ["role", "button"],
      ["ariaLabel", "Label"],
      ["ariaDescribedBy", "described"],
      ["ariaLabelledBy", "labelled"],
      ["ariaHidden", false],
      ["className", ["extra"]],
      ["data", { kind: "probe" }],
      ["attributes", { "data-extra": "x" }],
      ["interactive", false],
      ["forwardEvents", { click: true }],
      ["parent", undefined],
    ];
    for (const [name, value] of fields) {
      Object.defineProperty(options, name, {
        enumerable: true,
        get() {
          reads[name] = (reads[name] ?? 0) + 1;
          return value;
        },
      });
    }
    const component = withElement(options as never)(createBase({ componentName: "probe", prefix: "mtrl" }));
    expect(reads).toEqual(Object.fromEntries(fields.map(([name]) => [name, 1])));
    expect(component.element.id).toBe("probe-id");
    expect(component.element.className).toBe("mtrl-probe extra");
    component.destroy();
  });

  test("createElement reads className at its former moment after attribute writes", () => {
    let idWritten = false;
    class ClassTimingProbe extends dom.window.HTMLElement {
      static observedAttributes = ["id"];
      attributeChangedCallback(name: string) {
        if (name === "id") idWritten = true;
      }
    }
    dom.window.customElements.define("x-class-timing-probe", ClassTimingProbe);
    const element = createElement({
      tag: "x-class-timing-probe",
      id: "target",
      get className() {
        return idWritten ? "after" : "before";
      },
    });
    expect(element.className).toBe("after");
  });

  test("touch forwarding reads the current forwardEvents at dispatch while native forwarding keeps the captured map", () => {
    const windowWithTouch = dom.window as unknown as { ontouchstart?: unknown };
    const previousTouch = windowWithTouch.ontouchstart;
    windowWithTouch.ontouchstart = null;
    try {
      const emitted: string[] = [];
      const base = createBase({ componentName: "probe", prefix: "mtrl" }) as ReturnType<typeof createBase> & {
        emit?: (name: string) => void;
      };
      base.emit = (name) => emitted.push(name);
      const options = {
        tag: "div",
        componentName: "probe",
        interactive: true,
        forwardEvents: { touchstart: true } as Record<string, unknown>,
      };
      const component = withElement(options as never)(base);
      options.forwardEvents = {};
      component.element.dispatchEvent(new dom.window.Event("touchstart", { bubbles: true }));
      expect(emitted).toEqual(["touchstart"]);
      component.destroy();
    } finally {
      if (previousTouch === undefined) delete windowWithTouch.ontouchstart;
      else windowWithTouch.ontouchstart = previousTouch;
    }
  });

  test("withElement captures forwardEvents before attribute writes", () => {
    let idWritten = false;
    class ForwardTimingProbe extends dom.window.HTMLElement {
      static observedAttributes = ["id"];
      attributeChangedCallback(name: string) {
        if (name === "id") idWritten = true;
      }
    }
    dom.window.customElements.define("x-forward-timing-probe", ForwardTimingProbe);
    const base = createBase({ componentName: "probe", prefix: "mtrl" }) as ReturnType<typeof createBase> & {
      emit?: (name: string) => void;
    };
    const emitted: string[] = [];
    base.emit = (name) => emitted.push(name);
    const component = withElement({
      tag: "x-forward-timing-probe",
      componentName: "probe",
      id: "target",
      get forwardEvents() {
        return idWritten ? { mouseover: true } : { click: true };
      },
    } as never)(base);
    expect(Object.keys((component.element as unknown as { __eventHandlers?: Record<string, unknown> }).__eventHandlers ?? {})).toEqual(["click"]);
    component.element.dispatchEvent(new dom.window.Event("click", { bubbles: true }));
    expect(emitted).toEqual(["click"]);
    component.destroy();
  });
});
