import { expect, test } from "bun:test";
import * as dom from "linkedom";
import { JSDOM } from "jsdom";
import "./css.fixture";
import { carouselElement } from "../../src/elements/carousel";
import { createElementClass } from "../../src/elements/define";
import { disposeElement } from "../../src/elements/lifecycle";
import { renderElement } from "../../src/ssr";
import { withServerScope, type ServerScope } from "../../src/ssr/server-dom";
import type { ServerResources } from "../../src/ssr/resources";

const tag = "m-carousel";
const attributes = { style: "width: 600px; height: 200px" };
const children = '<m-carousel-item title="Alpha"></m-carousel-item>'
  + '<m-carousel-item label="Beta" title="Ignored">Ignored</m-carousel-item>'
  + '<m-carousel-item> Gamma </m-carousel-item>';
const layer = '[part="layer"]';
const slide = ".mtrl-carousel__item";
const render = () => renderElement(tag, attributes, children);
const template = () => dom.parseHTML(render()).document.querySelector<HTMLTemplateElement>("m-carousel > template[shadowrootmode]");
const slides = () => Array.from(template()?.content.querySelector(layer)?.children ?? []);

const realm = [
  globalThis, dom.HTMLElement, dom.HTMLElement.prototype, dom.Element.prototype,
  dom.EventTarget.prototype, dom.HTMLInputElement.prototype, dom.HTMLTextAreaElement.prototype,
  dom.HTMLButtonElement.prototype, dom.HTMLLabelElement.prototype, dom.HTMLCanvasElement.prototype,
  dom.DocumentFragment.prototype, dom.ShadowRoot.prototype,
  Object.getPrototypeOf(dom.parseHTML("").document),
];
const descriptors = () => realm.map(target =>
  new Map(Reflect.ownKeys(target).map(key => [key, Object.getOwnPropertyDescriptor(target, key)])));
const baseline = descriptors();
const restored = () => descriptors().forEach((current, index) => {
  const before = baseline[index];
  expect(current.size).toBe(before.size);
  for (const [key, descriptor] of before) {
    const actual = current.get(key);
    expect(actual, String(key)).toBeDefined();
    for (const field of Object.keys(descriptor!) as (keyof PropertyDescriptor)[]) {
      expect(actual![field], String(key)).toBe(descriptor![field]);
    }
    expect(Object.keys(actual!)).toEqual(Object.keys(descriptor!));
  }
});
const empty = (resources: ServerResources) => expect(resources.snapshot()).toEqual({ tasks: 0, observers: 0, listeners: 0 });

const mount = (scope: ServerScope) => {
  customElements.define(tag, createElementClass(carouselElement.spec));
  const holder = scope.document.createElement("div");
  holder.innerHTML = `<${tag} style="${attributes.style}">${children}</${tag}>`;
  const host = holder.querySelector(tag)!;
  scope.mount(host);
  return host;
};

test("carousel writes a declarative open shadow root", () => {
  expect(template()?.getAttribute("shadowrootmode")).toBe("open");
});

test("carousel writes exactly one layer", () => {
  expect(Array.from(template()?.content.querySelectorAll(layer) ?? [])).toHaveLength(1);
});

test("carousel writes one wrapper per initial slide", () => {
  expect(slides()).toHaveLength(3);
});

test("carousel wrappers carry the item class", () => {
  expect(slides().map(node => node.matches(slide))).toEqual([true, true, true]);
});

for (const [name, values] of Object.entries({
  part: ["item", "item", "item"],
  "data-index": ["0", "1", "2"],
  role: ["group", "group", "group"],
  "aria-roledescription": ["slide", "slide", "slide"],
  "aria-label": ["Alpha, 1 of 3", "Beta, 2 of 3", "Gamma, 3 of 3"],
  tabindex: ["0", "0", "0"],
})) {
  test(`carousel wrappers have the expected ${name} values`, () => {
    expect(slides().map(node => node.getAttribute(name))).toEqual(values);
  });
}

test("carousel renders the same markup twice without retaining state or changing realm descriptors", () => {
  const first = render();
  restored();
  // Render different content between the two identical inputs.
  expect(renderElement(tag, attributes, '<m-carousel-item>Other</m-carousel-item>')).not.toBe(first);
  restored();
  expect(render()).toBe(first);
  restored();
});

test("server mounting a carousel does not read measured geometry", () => {
  const reads: string[] = [];
  withServerScope(scope => {
    for (const key of ["offsetWidth", "offsetHeight", "clientWidth", "clientHeight", "scrollWidth", "scrollHeight"]) {
      const current = Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)!;
      Object.defineProperty(HTMLElement.prototype, key, {
        ...current,
        get(this: HTMLElement) {
          reads.push(key);
          return current.get!.call(this);
        },
      });
    }
    for (const key of ["getBoundingClientRect", "getClientRects"] as const) {
      const current = Element.prototype[key];
      Object.defineProperty(Element.prototype, key, {
        value(this: Element) {
          reads.push(key);
          return Reflect.apply(current, this, []);
        },
      });
    }
    mount(scope);
  });
  expect(reads).toEqual([]);
});

test("server mounting a carousel does not add window or document listeners", () => {
  const registrations: string[] = [];
  withServerScope(scope => {
    // The window facade forwards to a private EventTarget. Identify it by dispatch.
    let windowTarget: EventTarget | null = null;
    const probe = (event: Event) => { windowTarget = event.currentTarget; };
    scope.window.addEventListener("probe", probe);
    scope.window.dispatchEvent(new Event("probe"));
    scope.window.removeEventListener("probe", probe);
    expect(windowTarget).not.toBeNull();

    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, callback, options) {
      if (this === windowTarget) registrations.push(`window:${type}`);
      if (this === scope.document) registrations.push(`document:${type}`);
      add.call(this, type, callback, options);
    };
    mount(scope);
  });
  expect(registrations).toEqual([]);
});

test("server mounting a carousel leaves no pending scheduling tasks", () => {
  withServerScope(scope => {
    mount(scope);
    expect(scope.resources.snapshot().tasks).toBe(0);
  });
});

test("the carousel factory leaves no observers pending after its server mount", () => {
  withServerScope(scope => {
    // The host lifecycle owns its own MutationObservers. Measure the factory
    // inside that lifecycle so those observers cannot mask an engine leak.
    const { spec } = carouselElement;
    const create = spec.create;
    let pending: number | undefined;
    spec.create = config => {
      const before = scope.resources.snapshot().observers;
      const component = create(config);
      pending = scope.resources.snapshot().observers - before;
      return component;
    };
    try {
      mount(scope);
      expect(pending).toBe(0);
    } finally {
      spec.create = create;
    }
  });
});

test("a mounted server carousel leaves the scope resource snapshot empty", () => {
  withServerScope(scope => {
    mount(scope);
    empty(scope.resources);
  });
});

test("disposing a server carousel leaves no live component or scope resources", () => {
  const resources = withServerScope(scope => {
    const host = mount(scope);
    expect(host.shadowRoot?.querySelector("[part=carousel]")).toBeTruthy();
    disposeElement(host);
    expect(host.shadowRoot?.querySelector("[part=carousel]")).toBeNull();
    const { tasks, observers } = scope.resources.snapshot();
    expect({ tasks, observers }).toEqual({ tasks: 0, observers: 0 });
    return scope.resources;
  });
  empty(resources);
  restored();
});

test("carousel upgrade adopts the same server slide elements", () => {
  const { window: view } = new JSDOM(render(), { pretendToBeVisual: true });
  const keys = ["window", "document", "HTMLElement", "Element", "Node", "customElements",
    "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"];
  const previous = keys.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  const host = view.document.querySelector(tag)!;
  try {
    const declaration = host.querySelector<HTMLTemplateElement>("template[shadowrootmode]");
    expect(declaration).not.toBeNull();
    // Model the browser consuming the declarative template and attachShadow
    // clearing its existing declarative root during custom-element upgrade.
    const root = host.attachShadow({ mode: "open" });
    root.append(declaration!.content);
    declaration!.remove();
    Object.defineProperty(host, "attachShadow", {
      value() {
        root.replaceChildren();
        return root;
      },
    });
    const serverSlides = Array.from(root.querySelectorAll(slide));
    expect(serverSlides).toHaveLength(3);
    for (const key of keys) {
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: Reflect.get(view, key) });
    }
    const definition = createElementClass(carouselElement.spec);
    customElements.define(tag, definition);
    expect(host).toBeInstanceOf(definition);
    const upgraded = Array.from(root.querySelectorAll(slide));
    expect(upgraded).toHaveLength(serverSlides.length);
    upgraded.forEach((node, index) => expect(node).toBe(serverSlides[index]));
  } finally {
    try {
      const definition = view.customElements.get(tag);
      if (definition && host instanceof definition) disposeElement(host);
    } finally {
      view.close();
      keys.forEach((key, index) => {
        const descriptor = previous[index];
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      });
    }
  }
});

test("carousel server renders emit no console errors or unhandled rejections after late callbacks", async () => {
  const errors: unknown[] = [];
  const onError = (...args: unknown[]) => { errors.push(args); };
  const error = console.error;
  console.error = onError;
  process.on("unhandledRejection", onError);
  try {
    render();
    render();
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(errors).toEqual([]);
  } finally {
    console.error = error;
    process.off("unhandledRejection", onError);
  }
});
