// test/core/ripple-mount.test.ts
//
// What mounting a ripple costs, and when its element is checked
// (core/compose/features/ripple). The ripple's container is absolutely
// positioned, so its element must not be `static`: a static one is made
// `relative`, which takes one computed-style read. That read used to happen
// inside mount: with a write before it and a write after it, creating many
// components under a connected parent forced a style recalculation for each.
// The elements mounted in one task are now read together in a microtask at
// its end, every read before any write: the layout is the same before the
// first paint, for one recalculation. A first press still checks an element
// the microtask did not (scheduling that never runs, or an element that was
// still detached).
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM(
  "<!DOCTYPE html><html><head><style>.placed, .places > * { position: absolute; }</style></head><body></body></html>",
  { url: "http://localhost/", pretendToBeVisual: true },
);
const g = globalThis as Record<string, unknown>;
const keys = ["window", "document", "HTMLElement", "Element", "Node", "Event", "CustomEvent", "MutationObserver", "navigator", "getComputedStyle"];
const previous = new Map(keys.map((key) => [key, g[key]]));

// Every style read goes through the window: the ripple asks its element's own
// view, the components ask the global. `log` keeps the order of reads and of
// the writes the ripple makes.
let styleReads = 0;
let log: string[] = [];
const realGetComputedStyle = dom.window.getComputedStyle.bind(dom.window);
dom.window.getComputedStyle = ((element: Element, pseudo?: string | null) => {
  styleReads++;
  log.push("read");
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

const host = (className = ""): HTMLElement => {
  const element = dom.window.document.createElement("div");
  element.className = className;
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
/** The end of the running task: the microtasks queued so far have run. */
const taskEnd = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};
/** Records a write of `position` on the element's inline style. */
const watchWrites = (element: HTMLElement): void => {
  const style = element.style;
  Object.defineProperty(element, "style", {
    get: () =>
      new Proxy(style, {
        set: (target, key, value) => {
          if (key === "position") log.push("write");
          return Reflect.set(target, key, value);
        },
        get: (target, key) => {
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
  });
};
/** Runs with scheduling that never runs, as under a server render or a held clock. */
const withInertMicrotasks = (run: () => void): void => {
  const kept = g.queueMicrotask;
  g.queueMicrotask = () => {};
  try {
    run();
  } finally {
    g.queueMicrotask = kept;
  }
};

beforeEach(() => {
  dom.window.document.body.replaceChildren();
  styleReads = 0;
  log = [];
});

afterAll(() => {
  for (const [key, value] of previous) g[key] = value;
  dom.window.close();
});

describe("mounting a ripple", () => {
  test("mount itself reads no computed style and writes none", () => {
    const element = host();
    const ripple = createRipple();
    ripple.mount(element);

    expect(styleReads).toBe(0);
    expect(element.style.position).toBe("");
    expect(element.querySelector(`.${PREFIX}-ripple`)).not.toBeNull();
    ripple.unmount(element);
  });

  test("a static element is relative by the end of the task that mounted it", async () => {
    const element = host();
    const ripple = createRipple();
    ripple.mount(element);
    await taskEnd();

    expect(styleReads).toBe(1);
    expect(element.style.position).toBe("relative");
    ripple.unmount(element);
  });

  test("elements mounted while the document is loading are read together on the next frame", async () => {
    const doc = dom.window.document;
    const frames: FrameRequestCallback[] = [];
    const keptFrame = dom.window.requestAnimationFrame;
    const keptReadyState = Object.getOwnPropertyDescriptor(doc, "readyState");
    const keptHidden = Object.getOwnPropertyDescriptor(doc, "hidden");
    Object.defineProperty(doc, "readyState", { configurable: true, value: "loading" });
    Object.defineProperty(doc, "hidden", { configurable: true, value: false });
    dom.window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }) as typeof dom.window.requestAnimationFrame;
    try {
      const elements = [host(), host()];
      const ripples = elements.map((element) => {
        const ripple = createRipple();
        ripple.mount(element);
        return ripple;
      });
      await taskEnd();
      expect(styleReads).toBe(0);
      expect(frames).toHaveLength(1);

      frames[0]!(0);
      expect(styleReads).toBe(2);
      for (const element of elements) expect(element.style.position).toBe("relative");
      ripples.forEach((ripple, index) => ripple.unmount(elements[index]!));
    } finally {
      dom.window.requestAnimationFrame = keptFrame;
      if (keptReadyState) Object.defineProperty(doc, "readyState", keptReadyState);
      else delete (doc as unknown as { readyState?: unknown }).readyState;
      if (keptHidden) Object.defineProperty(doc, "hidden", keptHidden);
      else delete (doc as unknown as { hidden?: unknown }).hidden;
    }
  });

  test("a hidden loading document waits for the frame, with no microtask read", async () => {
    const doc = dom.window.document;
    const frames: FrameRequestCallback[] = [];
    const timers: Array<() => void> = [];
    const keptFrame = dom.window.requestAnimationFrame;
    const keptTimeout = dom.window.setTimeout;
    const keptReadyState = Object.getOwnPropertyDescriptor(doc, "readyState");
    const keptHidden = Object.getOwnPropertyDescriptor(doc, "hidden");
    Object.defineProperty(doc, "readyState", { configurable: true, value: "loading" });
    Object.defineProperty(doc, "hidden", { configurable: true, value: true });
    dom.window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }) as typeof dom.window.requestAnimationFrame;
    dom.window.setTimeout = ((callback: () => void) => {
      timers.push(callback);
      return timers.length;
    }) as typeof dom.window.setTimeout;
    try {
      const elements = [host(), host()];
      const ripples = elements.map((element) => {
        const ripple = createRipple();
        ripple.mount(element);
        return ripple;
      });
      await taskEnd();
      expect(styleReads).toBe(0);
      expect(frames).toHaveLength(1);
      expect(timers).toHaveLength(0);

      frames[0]!(0);
      expect(styleReads).toBe(2);
      for (const element of elements) expect(element.style.position).toBe("relative");
      ripples.forEach((ripple, index) => ripple.unmount(elements[index]!));
    } finally {
      dom.window.requestAnimationFrame = keptFrame;
      dom.window.setTimeout = keptTimeout;
      if (keptReadyState) Object.defineProperty(doc, "readyState", keptReadyState);
      else delete (doc as unknown as { readyState?: unknown }).readyState;
      if (keptHidden) Object.defineProperty(doc, "hidden", keptHidden);
      else delete (doc as unknown as { hidden?: unknown }).hidden;
    }
  });

  test("without a frame loop a loading document reads together on a timer", async () => {
    const doc = dom.window.document;
    const timers: Array<() => void> = [];
    const keptFrame = Object.getOwnPropertyDescriptor(dom.window, "requestAnimationFrame");
    const keptTimeout = dom.window.setTimeout;
    const keptReadyState = Object.getOwnPropertyDescriptor(doc, "readyState");
    Object.defineProperty(dom.window, "requestAnimationFrame", { configurable: true, value: undefined });
    Object.defineProperty(doc, "readyState", { configurable: true, value: "loading" });
    dom.window.setTimeout = ((callback: () => void) => {
      timers.push(callback);
      return timers.length;
    }) as typeof dom.window.setTimeout;
    try {
      const elements = [host(), host()];
      const ripples = elements.map((element) => {
        const ripple = createRipple();
        ripple.mount(element);
        return ripple;
      });
      await taskEnd();
      expect(styleReads).toBe(0);
      expect(timers).toHaveLength(1);

      timers[0]!();
      expect(styleReads).toBe(2);
      for (const element of elements) expect(element.style.position).toBe("relative");
      ripples.forEach((ripple, index) => ripple.unmount(elements[index]!));
    } finally {
      if (keptFrame) Object.defineProperty(dom.window, "requestAnimationFrame", keptFrame);
      else delete (dom.window as unknown as { requestAnimationFrame?: unknown }).requestAnimationFrame;
      dom.window.setTimeout = keptTimeout;
      if (keptReadyState) Object.defineProperty(doc, "readyState", keptReadyState);
      else delete (doc as unknown as { readyState?: unknown }).readyState;
    }
  });

  test("a frame requested while loading still settles after the document finishes loading", async () => {
    const doc = dom.window.document;
    const frames: FrameRequestCallback[] = [];
    const keptFrame = dom.window.requestAnimationFrame;
    const keptReadyState = Object.getOwnPropertyDescriptor(doc, "readyState");
    Object.defineProperty(doc, "readyState", { configurable: true, value: "loading" });
    dom.window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }) as typeof dom.window.requestAnimationFrame;
    try {
      const element = host();
      const ripple = createRipple();
      ripple.mount(element);
      await taskEnd();
      expect(styleReads).toBe(0);
      expect(frames).toHaveLength(1);

      Object.defineProperty(doc, "readyState", { configurable: true, value: "complete" });
      frames[0]!(0);
      expect(styleReads).toBe(1);
      expect(element.style.position).toBe("relative");
      ripple.unmount(element);
    } finally {
      dom.window.requestAnimationFrame = keptFrame;
      if (keptReadyState) Object.defineProperty(doc, "readyState", keptReadyState);
      else delete (doc as unknown as { readyState?: unknown }).readyState;
    }
  });

  test("a host mounted after load does not wait behind the parser's pending frame", async () => {
    const doc = dom.window.document;
    const frames: FrameRequestCallback[] = [];
    const keptFrame = dom.window.requestAnimationFrame;
    const keptReadyState = Object.getOwnPropertyDescriptor(doc, "readyState");
    Object.defineProperty(doc, "readyState", { configurable: true, value: "loading" });
    dom.window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }) as typeof dom.window.requestAnimationFrame;
    try {
      const parsed = host();
      const parsedRipple = createRipple();
      parsedRipple.mount(parsed);
      await taskEnd();
      expect(frames).toHaveLength(1);
      expect(styleReads).toBe(0);

      Object.defineProperty(doc, "readyState", { configurable: true, value: "complete" });
      const late = host();
      const lateRipple = createRipple();
      lateRipple.mount(late);
      await taskEnd();
      expect(styleReads).toBe(1);
      expect(late.style.position).toBe("relative");
      expect(parsed.style.position).toBe("");
      expect(frames).toHaveLength(1);

      frames[0]!(0);
      expect(styleReads).toBe(2);
      expect(parsed.style.position).toBe("relative");
      parsedRipple.unmount(parsed);
      lateRipple.unmount(late);
    } finally {
      dom.window.requestAnimationFrame = keptFrame;
      if (keptReadyState) Object.defineProperty(doc, "readyState", keptReadyState);
      else delete (doc as unknown as { readyState?: unknown }).readyState;
    }
  });

  test("after loading, hosts stay on the microtask path with no frame", async () => {
    const doc = dom.window.document;
    const frames: FrameRequestCallback[] = [];
    const keptFrame = dom.window.requestAnimationFrame;
    const keptReadyState = Object.getOwnPropertyDescriptor(doc, "readyState");
    Object.defineProperty(doc, "readyState", { configurable: true, value: "complete" });
    dom.window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }) as typeof dom.window.requestAnimationFrame;
    try {
      const element = host();
      const ripple = createRipple();
      ripple.mount(element);
      await taskEnd();
      expect(styleReads).toBe(1);
      expect(frames).toHaveLength(0);
      expect(element.style.position).toBe("relative");
      ripple.unmount(element);
    } finally {
      dom.window.requestAnimationFrame = keptFrame;
      if (keptReadyState) Object.defineProperty(doc, "readyState", keptReadyState);
      else delete (doc as unknown as { readyState?: unknown }).readyState;
    }
  });

  test("an element its stylesheet positions is read once and left as it is", async () => {
    const element = host("placed");
    const ripple = createRipple();
    ripple.mount(element);
    await taskEnd();
    press(element);

    expect(styleReads).toBe(1);
    expect(element.style.position).toBe("");
    ripple.unmount(element);
  });

  test("the elements mounted in one task are all read before any is written", async () => {
    const elements = Array.from({ length: 40 }, () => host());
    elements.forEach(watchWrites);
    const ripples = elements.map((element) => {
      const ripple = createRipple();
      ripple.mount(element);
      return ripple;
    });
    expect(log).toEqual([]);
    await taskEnd();

    expect(log.filter((entry) => entry === "read").length).toBe(40);
    expect(log.filter((entry) => entry === "write").length).toBe(40);
    expect(log.lastIndexOf("read")).toBeLessThan(log.indexOf("write"));
    for (const element of elements) expect(element.style.position).toBe("relative");
    ripples.forEach((ripple, index) => ripple.unmount(elements[index]!));
  });

  test("an element moved before the end of the task is checked where it ends up", async () => {
    // Under `.places` a rule positions the element; under a plain parent it is static.
    const plain = host();
    const placing = host("places");
    const toStatic = dom.window.document.createElement("div");
    const toPlaced = dom.window.document.createElement("div");
    placing.append(toStatic);
    plain.append(toPlaced);
    const ripple = createRipple();
    ripple.mount(toStatic);
    ripple.mount(toPlaced);
    plain.append(toStatic);
    placing.append(toPlaced);
    await taskEnd();

    expect(toStatic.style.position).toBe("relative");
    expect(toPlaced.style.position).toBe("");
    ripple.unmount(toStatic);
    ripple.unmount(toPlaced);
  });

  test("an element pressed before the end of the task is checked by the press, once", async () => {
    const element = host();
    const ripple = createRipple();
    ripple.mount(element);
    press(element);
    expect(element.style.position).toBe("relative");
    await taskEnd();
    press(element);
    expect(styleReads).toBe(1);
    ripple.unmount(element);
  });

  test("the first wave is placed after the check", () => {
    const element = host();
    const ripple = createRipple();
    withInertMicrotasks(() => ripple.mount(element));
    let positionAtWave = "unset";
    const container = element.querySelector(`.${PREFIX}-ripple`) as HTMLElement;
    const append = container.appendChild.bind(container);
    container.appendChild = ((node: Node) => {
      positionAtWave = element.style.position;
      return append(node);
    }) as typeof container.appendChild;

    press(element);
    expect(positionAtWave).toBe("relative");
    expect(waves(element)).toBe(1);
    ripple.unmount(element);
  });

  test("where scheduling never runs, the first press still checks the element", async () => {
    const element = host();
    const ripple = createRipple();
    withInertMicrotasks(() => ripple.mount(element));
    await taskEnd();
    expect(styleReads).toBe(0);
    expect(element.style.position).toBe("");

    press(element);
    expect(styleReads).toBe(1);
    expect(element.style.position).toBe("relative");
    ripple.unmount(element);
  });

  test("an element still detached at the end of the task is left for its first press", async () => {
    const element = dom.window.document.createElement("div");
    const ripple = createRipple();
    ripple.mount(element);
    await taskEnd();
    expect(styleReads).toBe(0);
    expect(element.style.position).toBe("");

    dom.window.document.body.append(element);
    press(element);
    expect(element.style.position).toBe("relative");
    ripple.unmount(element);
  });

  test("an element unmounted in the task that mounted it is never read or changed", async () => {
    const element = host();
    const ripple = createRipple();
    ripple.mount(element);
    ripple.unmount(element);
    await taskEnd();
    press(element);

    expect(styleReads).toBe(0);
    expect(element.style.position).toBe("");
    expect(waves(element)).toBe(0);
  });

  // A document exposes its named forms, images and embeds as properties of
  // its own, ahead of anything a script stored there: nothing the ripple
  // keeps may live on the document under a name a page can take.
  for (const name of ["_r", "_m", "_d", "_f", "ripple"]) {
    test(`a page with a form named "${name}" mounts and checks as any other`, async () => {
      const form = dom.window.document.createElement("form");
      form.setAttribute("name", name);
      dom.window.document.body.append(form);
      // jsdom does not implement named access on the document. A browser
      // answers for the name with the form, whatever a script assigned.
      Object.defineProperty(dom.window.document, name, { configurable: true, get: () => form, set: () => {} });
      try {
        const element = host();
        const ripple = createRipple();
        expect(() => ripple.mount(element)).not.toThrow();
        await taskEnd();
        expect(element.style.position).toBe("relative");
        expect(() => press(element)).not.toThrow();
        expect(waves(element)).toBe(1);
        ripple.unmount(element);
      } finally {
        delete (dom.window.document as unknown as Record<string, unknown>)[name];
      }
    });
  }

  test("each document settles its own elements", async () => {
    const other = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true });
    const here = host();
    const there = other.window.document.createElement("div");
    other.window.document.body.append(there);
    const ripple = createRipple();
    ripple.mount(here);
    ripple.mount(there);
    await taskEnd();

    expect(here.style.position).toBe("relative");
    // jsdom computes no position for the other window either; it is not wrapped, so nothing is static there.
    expect(there.querySelector(`.${PREFIX}-ripple`)).not.toBeNull();
    ripple.unmount(here);
    ripple.unmount(there);
    other.window.close();
  });

  test("a view with no getComputedStyle still shows the wave", async () => {
    const element = host();
    const ripple = createRipple();
    const kept = dom.window.getComputedStyle;
    (dom.window as unknown as { getComputedStyle?: unknown }).getComputedStyle = undefined;
    try {
      ripple.mount(element);
      await taskEnd();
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

  test("with the ripple off, nothing is mounted and nothing is read", async () => {
    const made = withRipple({ ripple: false })(component());
    await taskEnd();
    expect(made.element.querySelector(`.${PREFIX}-ripple`)).toBeNull();
    press(made.element);
    expect(styleReads).toBe(0);
  });

  test("with the ripple on, creation reads nothing; the check follows at the end of the task", async () => {
    const made = withRipple({ ripple: true })(component());
    expect(made.element.querySelector(`.${PREFIX}-ripple`)).not.toBeNull();
    expect(styleReads).toBe(0);
    await taskEnd();
    expect(styleReads).toBe(1);
    expect(made.element.style.position).toBe("relative");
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
    test(`a ${name} created under a connected parent reads no computed style while it is created`, async () => {
      const parent = host();
      const made = create(parent);

      expect(made.element.isConnected).toBe(true);
      expect(styleReads).toBe(0);
      expect(made.element.style.position).toBe("");
      await taskEnd();
      expect(styleReads).toBe(1);
      made.destroy();
    });
  }

  test("a button its page makes static is relative before the task ends, with no press", async () => {
    const parent = host();
    const button = createButton({ text: "Save", parent });
    await taskEnd();
    expect(button.element.style.position).toBe("relative");
    button.destroy();
  });

  test("a button destroyed in the task that created it is never read or changed", async () => {
    const parent = host();
    const button = createButton({ text: "Save", parent });
    const element = button.element;
    button.destroy();
    parent.append(element);
    await taskEnd();
    press(element);
    expect(styleReads).toBe(0);
    expect(element.style.position).toBe("");
  });
});

// Browser companion: test/pages/components/button/index.html, Interaction.
test("releasing a button ripple and then destroying it removes each release listener once", () => {
  const button = createButton({ text: "Save" });
  document.body.append(button.element);
  const removals: string[] = [];
  const restore = ([document, window] as EventTarget[]).map(target => {
    const remove = target.removeEventListener;
    target.removeEventListener = (name, handler, options) => {
      if (["pointerup", "pointercancel", "pointerdown", "mouseleave", "blur", "visibilitychange"].includes(name)) {
        removals.push(name);
      }
      remove.call(target, name, handler, options);
    };
    return () => { target.removeEventListener = remove; };
  });
  try {
    press(button.element);
    expect(waves(button.element)).toBe(1);
    release();
    button.destroy();
    button.destroy();
    expect(removals).toEqual(["pointerup", "pointercancel", "mouseleave", "pointerdown", "blur", "visibilitychange"]);
    expect(waves(button.element)).toBe(0);
  } finally {
    restore.forEach(fn => fn());
    button.destroy();
  }
});
