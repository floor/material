// test/core/ripple-mount.test.ts
//
// What mounting a ripple costs, and when its element is checked
// (core/compose/features/ripple). The ripple's container is absolutely
// positioned, so its element must not be `static`. That is checked with one
// computed-style read, and a static element is made `relative`. The read used
// to happen when the ripple was mounted: under a connected parent it forces a
// style recalculation for each element created. It now happens on the first
// press, before the first wave is placed: creation reads nothing, and an
// element whose page makes it static still keeps its wave inside itself.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM(
  "<!DOCTYPE html><html><head><style>.placed { position: absolute; }</style></head><body></body></html>",
  { url: "http://localhost/", pretendToBeVisual: true },
);
const g = globalThis as Record<string, unknown>;
const keys = ["window", "document", "HTMLElement", "Element", "Node", "Event", "CustomEvent", "MutationObserver", "navigator", "getComputedStyle"];
const previous = new Map(keys.map((key) => [key, g[key]]));

// Every style read goes through the window: the ripple asks its element's own
// view, the components ask the global.
let styleReads = 0;
const realGetComputedStyle = dom.window.getComputedStyle.bind(dom.window);
dom.window.getComputedStyle = ((element: Element, pseudo?: string | null) => {
  styleReads++;
  // jsdom computes no `position` for an element no rule positions; a browser
  // reports `static`.
  const style = realGetComputedStyle(element, pseudo);
  return new Proxy(style, {
    get: (target, key) => (key === "position" ? target.position || "static" : Reflect.get(target, key)),
  });
}) as typeof dom.window.getComputedStyle;
for (const key of keys) g[key] = (dom.window as unknown as Record<string, unknown>)[key];

const { createRipple, withRipple } = await import("../../src/core/compose/features/ripple");
const { PREFIX } = await import("../../src/core/config");
const { createBase, withElement } = await import("../../src/core/compose/component");
const { createButton } = await import("../../src/components/button");
const { createIconButton } = await import("../../src/components/icon-button");
const { createFab } = await import("../../src/components/fab");
const { createExtendedFab } = await import("../../src/components/extended-fab");
const { createAssistChip } = await import("../../src/components/chips");

const host = (): HTMLElement => {
  const element = dom.window.document.createElement("div");
  dom.window.document.body.append(element);
  return element;
};
const press = (element: HTMLElement): void => {
  element.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
};
const release = (): void => {
  dom.window.document.dispatchEvent(new dom.window.Event("pointerup"));
};
const waves = (element: HTMLElement): number => element.querySelectorAll(`.${PREFIX}-ripple-wave`).length;
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  dom.window.document.body.replaceChildren();
  styleReads = 0;
});

afterAll(() => {
  for (const [key, value] of previous) g[key] = value;
  dom.window.close();
});

describe("mounting a ripple", () => {
  test("mounting reads no computed style and leaves the element as it is", () => {
    const element = host();
    const ripple = createRipple();
    ripple.mount(element);

    expect(styleReads).toBe(0);
    expect(element.style.position).toBe("");
    expect(element.querySelector(`.${PREFIX}-ripple`)).not.toBeNull();
    ripple.unmount(element);
    expect(element.querySelector(`.${PREFIX}-ripple`)).toBeNull();
    expect(styleReads).toBe(0);
  });

  test("the first press makes a static element relative, before its wave is placed", () => {
    const element = host();
    const ripple = createRipple();
    ripple.mount(element);
    // The wave is appended after the check: when it arrives, the element is already relative.
    let positionAtWave = "unset";
    const container = element.querySelector(`.${PREFIX}-ripple`) as HTMLElement;
    const append = container.appendChild.bind(container);
    container.appendChild = ((node: Node) => {
      positionAtWave = element.style.position;
      return append(node);
    }) as typeof container.appendChild;

    press(element);
    expect(styleReads).toBe(1);
    expect(element.style.position).toBe("relative");
    expect(positionAtWave).toBe("relative");
    expect(waves(element)).toBe(1);
    ripple.unmount(element);
  });

  test("an element its stylesheet positions is read once and left as it is", () => {
    const element = host();
    element.className = "placed";
    const ripple = createRipple();
    ripple.mount(element);
    press(element);

    expect(styleReads).toBe(1);
    expect(element.style.position).toBe("");
    ripple.unmount(element);
  });

  test("the element is read once, on the first press only", () => {
    const element = host();
    const ripple = createRipple();
    ripple.mount(element);
    press(element);
    release();
    press(element);
    press(element);
    expect(styleReads).toBe(1);
    ripple.unmount(element);
  });

  test("an element mounted while detached is checked when it is pressed in the document", () => {
    const element = dom.window.document.createElement("div");
    const ripple = createRipple();
    ripple.mount(element);
    expect(styleReads).toBe(0);

    dom.window.document.body.append(element);
    press(element);
    expect(element.style.position).toBe("relative");
    ripple.unmount(element);
  });

  test("an element unmounted before any press is never read, and a later press does nothing", () => {
    const element = host();
    const ripple = createRipple();
    ripple.mount(element);
    ripple.unmount(element);
    press(element);

    expect(styleReads).toBe(0);
    expect(element.style.position).toBe("");
    expect(waves(element)).toBe(0);
  });

  test("a view with no getComputedStyle still shows the wave", () => {
    const element = host();
    const ripple = createRipple();
    ripple.mount(element);
    const kept = dom.window.getComputedStyle;
    (dom.window as unknown as { getComputedStyle?: unknown }).getComputedStyle = undefined;
    try {
      press(element);
    } finally {
      dom.window.getComputedStyle = kept;
    }
    expect(waves(element)).toBe(1);
    expect(element.style.position).toBe("");
    ripple.unmount(element);
  });

  test("a press, a release and an unmount", () => {
    const element = host();
    const ripple = createRipple({ duration: 10 });
    ripple.mount(element);
    // Unmounted before any press: there is no wave to dispose of.
    ripple.unmount(element);
    ripple.mount(element);

    press(element);
    const wave = element.querySelector(`.${PREFIX}-ripple-wave`);
    expect(wave).not.toBeNull();
    release();
    expect(wave?.classList.contains("fade-out")).toBe(true);

    press(element);
    ripple.unmount(element);
    expect(waves(element)).toBe(0);
    expect(element.querySelector(`.${PREFIX}-ripple`)).toBeNull();
  });
});

describe("withRipple", () => {
  const component = () =>
    withElement({ tag: "div" })(createBase({ componentName: "probe", prefix: PREFIX, parent: host() }));

  test("with the ripple off, nothing is mounted and nothing is read", () => {
    const made = withRipple({ ripple: false })(component());
    expect(made.element.querySelector(`.${PREFIX}-ripple`)).toBeNull();
    press(made.element);
    expect(styleReads).toBe(0);
  });

  test("with the ripple on, creation reads nothing", () => {
    const made = withRipple({ ripple: true })(component());
    expect(made.element.querySelector(`.${PREFIX}-ripple`)).not.toBeNull();
    expect(styleReads).toBe(0);
  });

  // The caller's rippleConfig reaches the ripple as the object it is: a
  // duration it inherits, or one that is not enumerable, still counts.
  const durations: Record<string, () => { duration?: number }> = {
    "an own duration": () => ({ duration: 15 }),
    "an inherited duration": () => Object.create({ duration: 15 }),
    "a non-enumerable duration": () => Object.defineProperty({}, "duration", { value: 15, enumerable: false }),
  };
  for (const [name, make] of Object.entries(durations)) {
    test(`${name} sets how long a released wave lingers`, async () => {
      const made = withRipple({ ripple: true, rippleConfig: make() })(component());
      press(made.element);
      release();
      expect(waves(made.element)).toBe(1);
      await wait(120);
      expect(waves(made.element)).toBe(0);
    });
  }
});

describe("components with a ripple", () => {
  const factories: Record<string, (parent: HTMLElement) => { element: HTMLElement; destroy(): void }> = {
    button: (parent) => createButton({ text: "Save", parent }),
    "icon button": (parent) => createIconButton({ icon: "<svg></svg>", ariaLabel: "Add", parent }),
    fab: (parent) => createFab({ icon: "<svg></svg>", ariaLabel: "Add", parent }),
    "extended fab": (parent) => createExtendedFab({ icon: "<svg></svg>", text: "Create", parent }),
    "assist chip": (parent) => {
      const chip = createAssistChip({ label: "Label" });
      parent.append(chip.element);
      return chip;
    },
  };

  for (const [name, create] of Object.entries(factories)) {
    test(`a ${name} created under a connected parent reads no computed style`, () => {
      const parent = host();
      const made = create(parent);

      expect(made.element.isConnected).toBe(true);
      expect(styleReads).toBe(0);
      expect(made.element.style.position).toBe("");
      made.destroy();
    });
  }

  test("a button its page makes static keeps its wave: the first press makes it relative", () => {
    const parent = host();
    const button = createButton({ text: "Save", parent });
    expect(button.element.style.position).toBe("");
    press(button.element);
    expect(button.element.style.position).toBe("relative");
    button.destroy();
  });

  test("a destroyed button is not read or changed by a later press", () => {
    const parent = host();
    const button = createButton({ text: "Save", parent });
    const element = button.element;
    button.destroy();
    parent.append(element);
    press(element);
    expect(styleReads).toBe(0);
    expect(element.style.position).toBe("");
  });
});
