// test/core/ripple-pointer-release.test.ts
//
// Which pointer a ripple release ends (#1445): a touch lifting fades the
// touch's wave and never the wave of a mouse button still held; mouseleave,
// which carries no pointer identity, releases only the mouse's press. jsdom
// has no PointerEvent, so the test supplies the two properties the ripple
// reads on one.
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});

// The stand-in: a MouseEvent with the pointer identity the ripple reads.
class StandInPointerEvent extends dom.window.MouseEvent {
  pointerId: number;
  pointerType: string;
  isPrimary: boolean;
  constructor(type: string, init: PointerEventInit = {}) {
    const { pointerId = 0, pointerType = "", isPrimary = false, ...mouse } = init;
    super(type, mouse);
    this.pointerId = pointerId;
    this.pointerType = pointerType;
    this.isPrimary = isPrimary;
  }
}
(dom.window as unknown as Record<string, unknown>).PointerEvent = StandInPointerEvent;

const g = globalThis as Record<string, unknown>;
const keys = ["window", "document", "HTMLElement", "Element", "Node", "Event", "CustomEvent", "MutationObserver", "getComputedStyle"];
const previous = new Map(keys.map((key) => [key, g[key]]));
for (const key of keys) g[key] = (dom.window as unknown as Record<string, unknown>)[key];
afterAll(() => {
  for (const [key, value] of previous) {
    if (value === undefined) delete g[key];
    else g[key] = value;
  }
  dom.window.close();
});

const { createRipple } = await import("../../src/core/compose/features/ripple");
const { PREFIX } = await import("../../src/core/config");

const waveState = (element: HTMLElement): ("active" | "fading" | "gone")[] =>
  [...element.querySelectorAll(`.${PREFIX}-ripple-wave`)].map((wave) => {
    const list = wave.classList;
    if (list.contains("fade-out")) return "fading";
    if (list.contains("active")) return "active";
    return "gone";
  });

describe("ripple release follows the pointer that pressed (#1445)", () => {
  let element: HTMLElement;
  const ripple = createRipple({ duration: 60 });

  beforeEach(() => {
    document.body.innerHTML = "";
    element = document.createElement("div");
    document.body.append(element);
    ripple.mount(element);
  });
  afterEach(() => ripple.unmount(element));

  const press = (pointerType: string, pointerId: number, isPrimary = false): void => {
    element.dispatchEvent(new StandInPointerEvent("pointerdown", { pointerType, pointerId, isPrimary, bubbles: true, clientX: 10, clientY: 10 }));
  };
  const pointerRelease = (pointerType: string, pointerId: number): void => {
    document.dispatchEvent(new StandInPointerEvent("pointerup", { pointerType, pointerId }));
  };

  test("a container stopping pointerup cannot strand a touch wave", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    parent.append(element);
    parent.addEventListener("pointerup", event => event.stopPropagation());
    press("touch", 7, true);
    element.dispatchEvent(new StandInPointerEvent("pointerup", { pointerType: "touch", pointerId: 7, bubbles: true }));
    expect(waveState(element)).toEqual(["fading"]);
  });

  test.each(["pointerup", "pointercancel", "pointerdown"])("window capture still sees %s when propagation stops there", type => {
    const stop = (event: Event) => event.stopPropagation();
    press("touch", 7, true);
    dom.window.addEventListener(type, stop, true);
    try {
      if (type === "pointerdown") press("touch", 8, true);
      else element.dispatchEvent(new StandInPointerEvent(type, { pointerType: "touch", pointerId: 7, bubbles: true }));
      expect(waveState(element)).toEqual(["fading"]);
    } finally {
      dom.window.removeEventListener(type, stop, true);
    }
  });

  test.each(["touch", "pen", "mouse"])("a new primary %s press retires a lost release of the same type", type => {
    press(type, 7, true);
    press(type, 8, true);
    expect(waveState(element)).toEqual(["fading", "active"]);
    pointerRelease(type, 8);
    expect(waveState(element)).toEqual(["fading", "fading"]);
  });

  test("a second finger releases only its own wave", () => {
    press("touch", 7, true);
    press("touch", 8);
    pointerRelease("touch", 8);
    expect(waveState(element)).toEqual(["active", "fading"]);
    pointerRelease("touch", 7);
    expect(waveState(element)).toEqual(["fading", "fading"]);
  });

  test("a new primary touch on another component retires the abandoned wave", () => {
    const other = document.createElement("div");
    document.body.append(other);
    ripple.mount(other);
    try {
      press("touch", 7, true);
      press("mouse", 0, true);
      other.dispatchEvent(new StandInPointerEvent("pointerdown", { pointerType: "touch", pointerId: 8, isPrimary: true }));
      expect(waveState(element)).toEqual(["fading", "active"]);
      expect(waveState(other)).toEqual(["active"]);
      pointerRelease("touch", 8);
      expect(waveState(other)).toEqual(["fading"]);
      expect(waveState(element)).toEqual(["fading", "active"]);
    } finally {
      ripple.unmount(other);
    }
  });

  test("window blur releases all waves, but a control losing focus does not", () => {
    press("touch", 7, true);
    press("mouse", 0, true);
    element.dispatchEvent(new dom.window.Event("blur", { bubbles: true }));
    expect(waveState(element)).toEqual(["active", "active"]);
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    expect(waveState(element)).toEqual(["fading", "fading"]);
  });

  test("only a hidden page ends the wave", () => {
    press("touch", 7, true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(waveState(element)).toEqual(["active"]);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      expect(waveState(element)).toEqual(["fading"]);
    } finally {
      Reflect.deleteProperty(document, "visibilityState");
    }
  });

  test("touch cancellation uses the pointer's real type and id", () => {
    press("touch", 7, true);
    document.dispatchEvent(new StandInPointerEvent("pointercancel", { pointerType: "touch", pointerId: 7 }));
    expect(waveState(element)).toEqual(["fading"]);
  });

  test("release after removal disposes the wave and all its listeners immediately", () => {
    const active: { target: EventTarget; name: string; fn: EventListenerOrEventListenerObject; capture: boolean }[] = [];
    const capture = (options?: boolean | EventListenerOptions) => typeof options === "boolean" ? options : !!options?.capture;
    const targets = [document, dom.window] as EventTarget[];
    const restore = targets.map(target => {
      const { addEventListener: add, removeEventListener: remove } = target;
      target.addEventListener = (name, fn, options) => {
        if (fn) active.push({ target, name, fn, capture: capture(options) });
        add.call(target, name, fn, options);
      };
      target.removeEventListener = (name, fn, options) => {
        const index = active.findIndex(item =>
          item.target === target && item.name === name && item.fn === fn && item.capture === capture(options));
        if (index >= 0) active.splice(index, 1);
        remove.call(target, name, fn, options);
      };
      return () => { target.addEventListener = add; target.removeEventListener = remove; };
    });
    try {
      press("touch", 7, true);
      expect(active.length).toBeGreaterThan(0);
      element.remove();
      pointerRelease("touch", 7);
      expect(active).toEqual([]);
      expect(waveState(element)).toEqual([]);
    } finally {
      restore.forEach(fn => fn());
    }
  });

  test("a touch release fades only the touch wave, not a held mouse wave", () => {
    press("mouse", 0);
    press("touch", 7);
    expect(waveState(element)).toEqual(["active", "active"]);

    pointerRelease("touch", 7);
    expect(waveState(element)).toEqual(["active", "fading"]);
  });

  test("a mouse release fades only the mouse wave", () => {
    press("mouse", 0);
    press("touch", 7);
    pointerRelease("mouse", 0);
    expect(waveState(element)).toEqual(["fading", "active"]);
  });

  test("another touch's release fades nothing it did not press", () => {
    press("touch", 7);
    pointerRelease("touch", 8);
    expect(waveState(element)).toEqual(["active"]);
    pointerRelease("touch", 7);
    expect(waveState(element)).toEqual(["fading"]);
  });

  test("a touch release with Firefox's zero pointerId still keys on its type", () => {
    press("mouse", 0);
    press("touch", 0);
    pointerRelease("touch", 0);
    expect(waveState(element)).toEqual(["active", "fading"]);
  });

  test("mouseleave releases the mouse press and never a touch press", () => {
    press("mouse", 0);
    element.dispatchEvent(new dom.window.MouseEvent("mouseleave"));
    expect(waveState(element)).toEqual(["active"]);
    document.dispatchEvent(new dom.window.MouseEvent("mouseleave"));
    expect(waveState(element)).toEqual(["fading"]);

    press("touch", 7);
    document.dispatchEvent(new dom.window.MouseEvent("mouseleave"));
    expect(waveState(element)).toEqual(["fading", "active"]);
  });

  test("a release without pointer data ends a press without pointer data", () => {
    element.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    document.dispatchEvent(new dom.window.Event("pointerup"));
    expect(waveState(element)).toEqual(["fading"]);
  });

  test.each([
    ["a real mouse pointerup", () => new StandInPointerEvent("pointerup", { pointerType: "mouse", pointerId: 1 })],
    ["mouseleave", () => new dom.window.MouseEvent("mouseleave")],
    ["a plain pointerup event", () => new dom.window.Event("pointerup")],
  ] as const)("%s ends a default PointerEvent press", (_label, release) => {
    element.dispatchEvent(new StandInPointerEvent("pointerdown"));
    expect(waveState(element)).toEqual(["active"]);
    document.dispatchEvent(release());
    expect(waveState(element)).toEqual(["fading"]);
  });

  test.each(["pointerup", "pointercancel"])("a default %s ends a real mouse press", (type) => {
    press("mouse", 1);
    document.dispatchEvent(new StandInPointerEvent(type));
    expect(waveState(element)).toEqual(["fading"]);
  });

  test.each(["touch", "pen"])("identity-less releases leave a %s press active", (type) => {
    press(type, 1);
    document.dispatchEvent(new StandInPointerEvent("pointerup"));
    document.dispatchEvent(new dom.window.MouseEvent("mouseleave"));
    expect(waveState(element)).toEqual(["active"]);
  });
});
