// src/components/carousel/engine/input.ts
//
// What the hand and the wheel do to a core, on any viewport and either axis.
// It knows nothing of what is inside: its owner says which presses are its
// own, where a release lands and what a click of the wheel is worth.

import { effectiveZoom } from "../../../core/dom/zoom";
import type { Core } from "./core";

/**
 * Whether a control that takes no text still uses the arrows, Home and End
 * itself: a select, a range or a radio button changes its value with them,
 * and a media player with controls seeks.
 */
export const keepsArrows = (element: Element | null): boolean => {
  const name = element?.localName;
  if (name === "select") return true;
  if (name === "input") {
    const type = (element as HTMLInputElement).type;
    return type === "range" || type === "radio";
  }
  return (name === "video" || name === "audio") && (element as Element).hasAttribute("controls");
};

/** This long (ms) without a wheel event ends its gesture. */
export const WHEEL_QUIET = 120;
/** And this long one of notches, which have no momentum. Fingers are not silent for as long. */
const NOTCH_QUIET = 48;

export interface InputOptions {
  viewport: HTMLElement;
  core: Core;
  axis: "x" | "y";
  /** 1, or -1 where the axis runs the other way: right to left */
  sign: () => number;
  /** Whether a press on an element is the viewport's */
  takes: (target: Element | null) => boolean;
  /** A press: a primary one, which the viewport takes if it can, or any other */
  onPress: (event: PointerEvent, primary: boolean) => void;
  /** A press it has taken has stopped a movement */
  onCatch: (event: PointerEvent) => void;
  /** A press has become a drag, or the drag is over */
  onDrag: (dragging: boolean) => void;
  /** The hand has let go at a speed; none for a press that ends without a release */
  onRelease: (speed: number) => void;
  /** A wheel event along the axis is about to move it. False leaves it to the page. */
  onWheel: () => boolean;
  /** There is nothing to land on: what a wheel moves stays where it is */
  fine: boolean;
  /** A wheel's line or page asks to go this far */
  onTurn: (travel: number) => void;
  /** A wheel's notches are over: it goes on to a stop, this way */
  onClicks: (way: number) => void;
  /** A wheel event across the axis */
  onCross: (event: WheelEvent) => void;
}

export const createInput = (options: InputOptions) => {
  const { viewport, core, axis, sign } = options;
  let origin = 0;
  let zoom = 1;
  /** The pointer of the press, and what takes its listeners off */
  let held: number | null = null;
  let unlisten: Array<() => void> = [];
  let dragging = false;
  /** The press is not a click */
  let swallow = false;
  let wheelTimer = 0;

  // A pointer's travel is in zoomed pixels and the position in its own.
  const along = (e: PointerEvent): number => {
    const at = axis === "x" ? e.clientX : e.clientY;
    return sign() * (origin + (at - origin) / zoom);
  };
  const across = (e: PointerEvent): number => axis === "x" ? e.clientY : e.clientX;
  const endWheel = (): void => window.clearTimeout(wheelTimer);

  /** The press is over, whatever ended it: nothing of it stays. */
  const end = (): void => {
    if (held === null) return;
    const pointer = held;
    held = null;
    unlisten.forEach((off) => off());
    unlisten = [];
    // Nor in the core, when nothing that follows moves it.
    if (core.pressed) core.lift(0);
    if (dragging) options.onDrag((dragging = false));
    if (viewport.hasPointerCapture?.(pointer)) viewport.releasePointerCapture(pointer);
  };
  /** Lets go without a release. */
  const drop = (): void => {
    if (held === null) return;
    core.lift(0);
    swallow = false;
    end();
    options.onRelease(0);
  };

  const handleDown = (e: PointerEvent): void => {
    // Another finger is not a press of this one's.
    if (!e.isPrimary) return;
    // Another button, or Control, which on a Mac opens a menu: not a drag.
    const primary = e.button === 0 && !(e.ctrlKey && e.pointerType === "mouse");
    swallow = false;
    if (primary) {
      // Pressed again: its last release was never seen.
      end();
      endWheel();
    }
    const moving = core.moving;
    options.onPress(e, primary);
    if (!primary || !options.takes((e.composedPath?.()[0] ?? e.target) as Element | null)) return;
    // A press that stops a movement is not a choice of what is under it.
    swallow = moving;
    if (moving) options.onCatch(e);
    origin = axis === "x" ? e.clientX : e.clientY;
    zoom = effectiveZoom(viewport) || 1;
    held = e.pointerId;
    // A finger or a pen across the axis pans the page. A mouse does not: its
    // flicks are the strip's at any angle.
    core.press(held, along(e), across(e), e.timeStamp, e.pointerType !== "mouse");
    // On the window, for a press is released anywhere, and only while there is one.
    const doc = viewport.ownerDocument;
    const on = (target: EventTarget, type: string, handler: (e: never) => void): void => {
      target.addEventListener(type, handler as EventListener, true);
      unlisten.push(() => target.removeEventListener(type, handler as EventListener, true));
    };
    on(window, "pointermove", handleMove);
    on(window, "pointerup", handleUp);
    on(window, "pointercancel", handleCancel);
    on(viewport, "lostpointercapture", handleLost);
    on(window, "blur", (event: Event) => { if (event.target === window) leave(event); });
    on(doc, "visibilitychange", (event: Event) => { if (doc.visibilityState === "hidden") leave(event); });
  };
  /** The strip goes where the hand is, once the press is a drag. */
  const follow = (e: PointerEvent): void => {
    if (held === null) return;
    if (!core.move(held, along(e), across(e), e.timeStamp)) {
      // It went across: the page's gesture.
      if (!core.pressed) drop();
      return;
    }
    if (!dragging) {
      swallow = true;
      options.onDrag((dragging = true));
      // From here and not from the press: a click belongs to what is inside.
      try { viewport.setPointerCapture(held); } catch { /* the pointer is gone, the drag goes on without it */ }
    }
    e.preventDefault();
  };
  /** Lets go at the hand's speed. */
  const lift = (time: number): void => {
    if (held === null) return;
    const speed = core.lift(time) ?? 0;
    end();
    options.onRelease(speed);
  };
  /**
   * The press has ended and its pointerup is late or unseen. A hand that moves
   * has let go there: Chrome on macOS ends a mouse's throw with a lost capture
   * and a move with the button up, before its pointerup, late on a busy page.
   * One that had stopped, or whose end comes too late to tell, rests where it
   * was. The click that follows a drag is not a choice either way.
   */
  const leave = (e: Event): void => {
    // A blur has no position, nor has WebKit's lost capture, which is at 0, 0.
    const { clientX, clientY } = e as PointerEvent;
    if ((clientX || clientY) && core.moves(e.timeStamp, along(e as PointerEvent))) follow(e as PointerEvent);
    lift(e.timeStamp);
  };
  const handleMove = (e: PointerEvent): void => {
    if (e.pointerId !== held) return;
    // The button is up: late as above, or its release went unseen, outside the
    // window, in a menu, or in a chord, whose release comes with its last button.
    (e.buttons & 1 ? follow : leave)(e);
  };
  const handleUp = (e: PointerEvent): void => {
    if (e.pointerId === held) lift(e.timeStamp);
  };
  const handleCancel = (e: PointerEvent): void => {
    if (e.pointerId === held) drop();
  };
  const handleLost = (e: PointerEvent): void => {
    // A touch is captured by what it presses until the drag takes it: losing
    // that capture is not losing the viewport's.
    if (e.pointerId === held && e.target === viewport) leave(e);
  };
  const handleClick = (e: MouseEvent): void => {
    if (!swallow) return;
    swallow = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  // A key's click is not the press's.
  const handleKey = (): void => { swallow = false; };
  // What is inside is not dragged out, as with native scrolling.
  const handleDragStart = (e: DragEvent): void => e.preventDefault();

  const handleWheel = (e: WheelEvent): void => {
    // With Ctrl it zooms the page.
    if (e.ctrlKey || core.pressed) return;
    const [delta, cross] = axis === "x" ? [e.deltaX, e.deltaY] : [e.deltaY, e.deltaX];
    if (Math.abs(delta) < Math.abs(cross)) {
      options.onCross(e);
      return;
    }
    if (!delta || !options.onWheel()) return;
    e.preventDefault();
    endWheel();
    const way = sign() * Math.sign(delta);
    const travel = core.wheel(sign() * delta, e.deltaMode, e.timeStamp);
    if (travel !== null) options.onTurn(travel);
    else {
      const goesOn = core.notched && !options.fine;
      // With nothing to land on it has come to rest all the same.
      wheelTimer = window.setTimeout(() => {
        if (core.pressed || core.moving) return;
        if (goesOn) options.onClicks(way);
        else options.onRelease(0);
      }, goesOn ? NOTCH_QUIET : WHEEL_QUIET);
    }
  };

  const off: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, handler: (e: never) => void, how?: AddEventListenerOptions): void => {
    target.addEventListener(type, handler as EventListener, how);
    off.push(() => target.removeEventListener(type, handler as EventListener, how));
  };
  listen(viewport, "pointerdown", handleDown);
  listen(viewport, "click", handleClick, { capture: true });
  listen(viewport, "dragstart", handleDragStart);
  listen(viewport, "wheel", handleWheel, { passive: false });
  listen(window, "keydown", handleKey, { capture: true });

  return {
    /** Ends a press and a wheel's gesture: something else moves the position. */
    end(): void {
      endWheel();
      end();
    },
    destroy(): void {
      endWheel();
      end();
      off.forEach((remove) => remove());
    },
  };
};
