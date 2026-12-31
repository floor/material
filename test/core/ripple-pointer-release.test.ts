// test/core/ripple-pointer-release.test.ts
//
// Which pointer a ripple release ends (#1445): a touch lifting fades the
// touch's wave and never the wave of a mouse button still held; mouseleave,
// which carries no pointer identity, releases only the mouse's press. jsdom
// has no PointerEvent, so the test supplies the two properties the ripple
// reads on one.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});

// The stand-in: a MouseEvent with the pointer identity the ripple reads.
class StandInPointerEvent extends dom.window.MouseEvent {
  pointerId: number;
  pointerType: string;
  constructor(type: string, init: { pointerId?: number; pointerType?: string } & MouseEventInit = {}) {
    const { pointerId = 0, pointerType = "", ...mouse } = init;
    super(type, mouse);
    this.pointerId = pointerId;
    this.pointerType = pointerType;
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

  beforeEach(() => {
    document.body.innerHTML = "";
    element = document.createElement("div");
    document.body.append(element);
    createRipple({ duration: 60 }).mount(element);
  });

  const press = (pointerType: string, pointerId: number): void => {
    element.dispatchEvent(new StandInPointerEvent("pointerdown", { pointerType, pointerId, bubbles: true, clientX: 10, clientY: 10 }));
  };
  const pointerRelease = (pointerType: string, pointerId: number): void => {
    document.dispatchEvent(new StandInPointerEvent("pointerup", { pointerType, pointerId }));
  };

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
