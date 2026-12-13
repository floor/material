// src/components/carousel/engine/input.ts
//
// What the hand and the wheel do to a core, on any viewport and either axis.
// It knows nothing of what is inside: its owner says which presses are its
// own, where a release lands and what a click of the wheel is worth.

import { effectiveZoom } from "../../../core/dom/zoom";
import { startDragSession, type DragSession } from "../../../core/scroll/input";
import type { Motion } from "../../../core/scroll/motion";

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
  core: Motion;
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
  /** A press released within the slop without dragging. Return true to suppress release snap and click. */
  onTap?: (event: PointerEvent) => boolean;
  /** A wheel event along the axis is about to move it. False leaves it to the page. */
  onWheel: () => boolean;
  /** A snapping surface can consume the whole turn before pixel tracking. */
  onWheelTurn?: (event: WheelEvent, delta: number) => void;
  /** There is nothing to land on: what a wheel moves stays where it is */
  fine: boolean;
  /** A wheel's line or page asks to go this far */
  onTurn: (travel: number) => void;
  /** A wheel's notches are over: it goes on to a stop, this way */
  onClicks: (way: number) => void;
  /** A wheel event across the axis */
  onCross: (event: WheelEvent) => void;
}

const handleDragStart = (e: DragEvent): void => e.preventDefault();

export const createInput = (options: InputOptions) => {
  const { viewport, core, axis, sign } = options;
  let origin = 0;
  let zoom = 1;
  /** The pointer of the press, and its active window-level drag session */
  let held: number | null = null;
  let session: DragSession | undefined;
  let dragging = false;
  /** The press is not a click */
  let swallow = false;
  let wheelTimer = 0;
  let wheeling = false;

  // A pointer's travel is in zoomed pixels and the position in its own.
  const along = (e: PointerEvent): number => {
    const at = axis === "x" ? e.clientX : e.clientY;
    return sign() * (origin + (at - origin) / zoom);
  };
  const across = (e: PointerEvent): number => axis === "x" ? e.clientY : e.clientX;
  const endWheel = (): void => {
    wheeling = false;
    window.clearTimeout(wheelTimer);
    wheelTimer = 0;
  };

  /** The press is over, whatever ended it: nothing of it stays. */
  const end = (): void => {
    if (held === null) return;
    held = null;
    session?.end();
    session = undefined;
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
    const moving = core.moving();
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
    session = startDragSession({
      target: viewport,
      pointerId: held,
      onMove: follow,
      shouldFollowLeave: (event) => core.moves(event.timeStamp, along(event)),
      onLift: (event) => lift(event),
      onCancel: () => drop(),
      onEnd: () => {
        // Nor in the core, when nothing that follows moves it.
        if (core.pressed()) core.lift(0);
        if (dragging) options.onDrag((dragging = false));
      },
    });
  };
  /** The strip goes where the hand is, once the press is a drag. */
  const follow = (e: PointerEvent): void => {
    if (held === null) return;
    if (!core.move(held, along(e), across(e), e.timeStamp)) {
      // It went across: the page's gesture.
      if (!core.pressed()) drop();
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
  const lift = (event: Event): void => {
    if (held === null) return;
    const speed = core.lift(event.timeStamp);
    end();
    if (speed === null && event.type === "pointerup" && options.onTap?.(event as PointerEvent)) { swallow = false; return; }
    options.onRelease(speed ?? 0);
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

  const handleWheel = (e: WheelEvent): void => {
    // With Ctrl it zooms the page.
    if (e.ctrlKey || core.pressed()) return;
    const [delta, cross] = axis === "x" ? [e.deltaX, e.deltaY] : [e.deltaY, e.deltaX];
    if (Math.abs(delta) < Math.abs(cross)) {
      options.onCross(e);
      return;
    }
    if (!delta) return;
    if (options.onWheelTurn) {
      options.onWheelTurn(e, sign() * delta);
      return;
    }
    if (!options.onWheel()) return;
    e.preventDefault();
    endWheel();
    wheeling = true;
    const way = sign() * Math.sign(delta);
    const travel = core.wheel(sign() * delta, e.deltaMode, e.timeStamp);
    if (travel !== null) {
      wheeling = false;
      options.onTurn(travel);
    } else {
      const goesOn = core.notched() && !options.fine;
      // With nothing to land on it has come to rest all the same.
      wheelTimer = window.setTimeout(() => {
        wheelTimer = 0;
        wheeling = false;
        if (core.pressed() || core.moving()) return;
        if (goesOn) options.onClicks(way);
        else options.onRelease(0);
      }, goesOn ? NOTCH_QUIET : WHEEL_QUIET);
    }
  };

  const clickOptions = { capture: true };
  const wheelOptions: AddEventListenerOptions = { passive: false };
  const keyOptions = { capture: true };
  viewport.addEventListener("pointerdown", handleDown);
  viewport.addEventListener("click", handleClick, clickOptions);
  viewport.addEventListener("dragstart", handleDragStart);
  viewport.addEventListener("wheel", handleWheel, wheelOptions);
  const keyboardWindow = window;
  keyboardWindow.addEventListener("keydown", handleKey, keyOptions);

  let destroyed = false;

  return {
    /** Whether a pixel-wheel gesture is still in flight or awaiting settle. */
    wheeling(): boolean {
      return wheeling;
    },
    /** Ends a press and a wheel's gesture: something else moves the position. */
    end(): void {
      endWheel();
      end();
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      endWheel();
      end();
      viewport.removeEventListener("pointerdown", handleDown);
      viewport.removeEventListener("click", handleClick, clickOptions);
      viewport.removeEventListener("dragstart", handleDragStart);
      viewport.removeEventListener("wheel", handleWheel, wheelOptions);
      keyboardWindow.removeEventListener("keydown", handleKey, keyOptions);
    },
  };
};
